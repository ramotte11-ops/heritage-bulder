// COR-03 — Réalise une sauvegarde complète et incrémentale.
//
// Ordre : instant figé de la base → base, comptes et liste des fichiers du même
// instant → seuls les hommages modifiés sont copiés → registres externes, lus
// APRÈS la base (jamais en retard sur elle) → manifeste, écrit en dernier et
// relu. Une interruption ne laisse aucune sauvegarde « valide » ; relancer
// reprend aux hommages déjà copiés.
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import { Sealer, seal, sha256, type Recipient } from "./age";
import { bundle } from "./code";
import { applicationSchemas, all, feed, rows, snapshot, structure, tableDigests, tool, type Session } from "./postgres";
import { keys, latestComplete, manifestKey, readDocument, readManifest, readSheet, stamp, STATEMENTS, writeDocument, type FileEntry, type Manifest, type Problem,
  type Reader, type RegisterCopy, type Sheet, type SheetRef, type Statement, type Stored, type Worker } from "./manifest";
import { REGISTER_STORES, type RegisterSource } from "./registers";
import { FileGone, type Storage } from "./storage";
import type { Vault } from "./vault";

export type BackupSource = { origin: string; database: Session; storage: Storage; registers: RegisterSource | null; code: string | null };
export type BackupOptions = { source: BackupSource; vault: Vault; worker: Worker; recipients: readonly Recipient[]; now?: () => Date; concurrency?: number;
  log?: (text: string) => void;
  /** Objets du coffre signalés absents ou altérés par « verifier » : leur hommage, registre ou dépôt est recopié en entier. */ redo?: readonly string[] | "all" };
export type BackupResult = { manifest: Manifest; copied: { files: number; bytes: number; groups: number; duplicates: number }; kept: { files: number; bytes: number; groups: number } };

const opaque = () => randomBytes(20).toString("hex");

/** Scelle un flux vers un fichier de travail : aucun contenu en clair n'est posé sur le disque. */
async function sealStream(stream: AsyncIterable<Buffer>, path: string, recipients: readonly Recipient[], tee?: NodeJS.WritableStream) {
  const sealer = new Sealer(recipients);
  const [clear, sealed] = [createHash("sha256"), createHash("sha256")];
  const file = createWriteStream(path, { mode: 0o600 });
  let size = 0, sealedSize = 0;
  const write = async (data: Buffer) => {
    if (data.length === 0) return;
    sealed.update(data);
    sealedSize += data.length;
    if (!file.write(data)) await once(file, "drain");
  };
  const give = feed(tee);
  for await (const part of stream) {
    clear.update(part);
    size += part.length;
    await write(sealer.update(part));
    await give(part);
  }
  await write(sealer.final());
  tee?.end();
  file.end();
  await once(file, "close");
  return { path, size, sha256: clear.digest("hex"), sealedSize, sealedSha256: sealed.digest("hex") };
}

async function putFile(vault: Vault, key: string, work: Awaited<ReturnType<typeof sealStream>>): Promise<Stored> {
  await vault.put(key, { path: work.path, size: work.sealedSize, sha256: work.sealedSha256 });
  return { key, sealedSize: work.sealedSize, sealedSha256: work.sealedSha256, size: work.size, sha256: work.sha256 };
}

async function pool<T>(items: AsyncIterable<T>, limit: number, each: (item: T) => Promise<void>): Promise<void> {
  const running = new Set<Promise<void>>();
  for await (const item of items) {
    const task = each(item).finally(() => running.delete(task));
    task.catch(() => undefined);
    running.add(task);
    if (running.size >= limit) await Promise.race(running);
  }
  await Promise.all(running);
}

type Listed = { bucket: string; path: string; size: number; etag: string; version: string; type: string; cache: string };
const LISTING = `select json_build_object('bucket', bucket_id, 'path', name, 'size', coalesce((metadata->>'size')::bigint, -1), 'etag', coalesce(metadata->>'eTag', ''),
  'version', coalesce(version, ''), 'type', coalesce(metadata->>'mimetype', 'application/octet-stream'), 'cache', coalesce(metadata->>'cacheControl', 'no-cache'))
  from storage.objects order by bucket_id collate "C", name collate "C"`;

/** Fichiers regroupés par hommage (premier dossier du chemin), dans l'ordre de la liste. */
async function* grouped(listing: AsyncIterable<string>): AsyncIterable<{ group: string; files: Listed[] }> {
  let group = "", files: Listed[] = [];
  for await (const line of listing) {
    const file = JSON.parse(line) as Listed;
    const own = `${file.bucket}/${file.path.split("/")[0]}`;
    if (own !== group && files.length) { yield { group, files }; files = []; }
    group = own;
    files.push(file);
  }
  if (files.length) yield { group, files };
}
const stateOf = (files: readonly Listed[]) => sha256(files.map((f) => [f.path, f.size, f.etag, f.version, f.type, f.cache].join("\t")).join("\n"));

const MISSING = `select m.storage_path from public.media m where m.status = 'ready' and not exists (select from storage.objects o where o.name = m.storage_path)
  union all select s.storage_path from public.memorial_music s where s.status = 'ready' and not exists (select from storage.objects o where o.name = s.storage_path) order by 1`;

export async function createBackup({ source, vault, worker, recipients, now = () => new Date(), concurrency = 12, log = () => undefined, redo = [] }: BackupOptions): Promise<BackupResult> {
  const reader: Reader = { identities: [worker.identity], verifyKey: worker.verifyKey };
  const startedAt = now().toISOString();
  const id = opaque().slice(0, 8);
  const folder = await mkdtemp(join(tmpdir(), "heritage-sauvegarde-"));
  const problems: Problem[] = [];
  const again = (...prefixes: string[]) => redo === "all" || redo.some((key) => prefixes.some((prefix) => key.startsWith(prefix)));
  const copied = { files: 0, bytes: 0, groups: 0, duplicates: 0 }, kept = { files: 0, bytes: 0, groups: 0 };
  try {
    const previous = await latestComplete(vault, reader);
    const known = new Map(previous?.sheets.map((sheet) => [sheet.group, sheet]));

    // — Base : un seul instant pour tout ce qui la décrit ————————————————
    const at = await snapshot(source.database);
    const { database, listing, missing, videos } = await (async () => {
      try {
        const schemas = await applicationSchemas(source.database, at.id);
        const copy = async () => {
          const dump = tool("pg_dump", ["--format=custom", "--compress=6", `--snapshot=${at.id}`, ...[...schemas, "auth", "storage"].flatMap((s) => ["--schema", s])], source.database);
          // Relue en entier au vol par l'outil de restauration : une copie illisible ne part pas au coffre.
          const check = tool("pg_restore", ["--file=-"], null, "pipe");
          check.stdout.resume();
          check.process.stdin?.on("error", () => undefined);
          const work = await sealStream(dump.stdout as AsyncIterable<Buffer>, join(folder, "base.age"), recipients, check.process.stdin ?? undefined);
          await Promise.all([dump.done, check.done]);
          return work;
        };
        const list = async () => {
          // Comprimée : des millions de fichiers ne doivent pas remplir le disque d'une petite machine.
          const path = join(folder, "fichiers.jsonl.gz");
          const lines = async function* () { for await (const line of rows(source.database, LISTING, at.id)) yield `${line}\n`; };
          await pipeline(lines, createGzip({ level: 1 }), createWriteStream(path, { mode: 0o600 }));
          return path;
        };
        const tables = schemas.includes("public") && (await all(source.database, "select to_regclass('public.media') is not null and to_regclass('public.memorial_music') is not null", at.id))[0] === "t";
        const [work, contents, shape, server, migration, listed, absent, video] = await Promise.all([copy(), tableDigests(source.database, [...schemas, "auth"], at.id),
          structure(source.database, schemas, at.id), all(source.database, "show server_version", at.id),
          all(source.database, "select coalesce((select table_name::text from information_schema.tables where table_schema = 'supabase_migrations' and table_name = 'schema_migrations'), '')", at.id),
          list(), tables ? all(source.database, MISSING, at.id) : [], tables ? all(source.database, "select count(*) from public.memorial_videos", at.id) : ["0"]]);
        const version = migration[0] ? (await all(source.database, "select coalesce(max(version), '') from supabase_migrations.schema_migrations", at.id))[0] || null : null;
        return { database: { work, server: server[0], rows: contents, structure: shape, migration: version }, listing: listed, missing: absent, videos: Number(video[0]) };
      } finally {
        await at.release().catch(() => undefined);
      }
    })();
    const { work, ...described } = database;
    const dump = await putFile(vault, `bases/${stamp(new Date(startedAt))}-${id}.age`, work);
    log(`base copiée : ${Object.keys(described.rows).length} tables`);

    // — Fichiers : seuls les hommages dont la liste a changé sont relus ————
    const sheets: SheetRef[] = [];
    await pool(grouped(createInterface({ input: createReadStream(listing).pipe(createGunzip()) })), Math.max(1, Math.ceil(concurrency / 4)), async ({ group, files }) => {
      const state = stateOf(files);
      const folderKey = worker.name("group", group);
      const repair = again(`fichiers/${folderKey}/`, `feuillets/${folderKey}/`);
      const before = repair ? undefined : known.get(group);
      const bytes = files.reduce((sum, file) => sum + Math.max(0, file.size), 0);
      const reuse = (ref: SheetRef) => { sheets.push(ref); kept.groups += 1; kept.files += ref.files; kept.bytes += ref.bytes; };
      if (before?.state === state) return reuse(before);
      // Une réparation écrit un feuillet de plus : ceux des sauvegardes précédentes ne sont jamais réécrits.
      const key = `feuillets/${folderKey}/${worker.name("sheet", group, state, ...(repair ? [id] : []))}.age`;
      // Copie interrompue puis relancée : le feuillet existe déjà pour cet état exact.
      const resumed = await readDocument<Sheet>(vault, key, reader.identities, reader.verifyKey).catch(() => null);
      if (resumed?.value.state === state && resumed.value.group === group) return reuse({ group, state, files: resumed.value.files.length, bytes, sheet: resumed.stored });

      const old = before ? (await readSheet(vault, before, reader)).files : [];
      const byPath = new Map(old.map((file) => [`${file.path}\t${file.etag}\t${file.size}\t${file.version}`, file]));
      const byContent = new Map<string, Stored>(old.map((file) => [file.sha256, file]));
      const entries: FileEntry[] = [];
      let failed = false;
      async function* each() { yield* files; }
      await pool(each(), 4, async (file) => {
        const { bucket, path, type, cache, etag, version } = file;
        const same = byPath.get(`${path}\t${etag}\t${file.size}\t${version}`);
        if (same) { entries.push({ ...same, bucket, type, cache }); kept.files += 1; kept.bytes += same.size; return; }
        let clear: Buffer;
        try {
          clear = await source.storage.read(bucket, path);
        } catch (error) {
          // Supprimé entre-temps par une famille ou par le ménage : ce n'est pas un échec.
          if (error instanceof FileGone && (await all(source.database, `select count(*) from storage.objects where bucket_id = '${bucket.replaceAll("'", "''")}' and name = '${path.replaceAll("'", "''")}'`))[0] === "0") return;
          problems.push({ kind: "file_unreadable", what: `${bucket}/${path}` });
          failed = true;
          return;
        }
        if (file.size >= 0 && clear.length !== file.size) { problems.push({ kind: "file_altered", what: `${bucket}/${path}` }); failed = true; return; }
        const digest = sha256(clear);
        let stored = byContent.get(digest);
        if (stored) copied.duplicates += 1;
        else {
          const sealed = seal(clear, recipients);
          stored = { key: `fichiers/${folderKey}/${opaque()}.age`, sealedSize: sealed.length, sealedSha256: sha256(sealed), size: clear.length, sha256: digest };
          await vault.put(stored.key, sealed);
          byContent.set(digest, stored);
          copied.files += 1;
          copied.bytes += clear.length;
        }
        entries.push({ key: stored.key, sealedSize: stored.sealedSize, sealedSha256: stored.sealedSha256, size: stored.size, sha256: stored.sha256, bucket, path, type, cache, etag, version });
      });
      entries.sort((a, b) => (a.path < b.path ? -1 : 1));
      // Un hommage incomplet garde un feuillet d'état différent : il sera repris au prochain passage.
      const reached = failed ? sha256(`${state}:incomplet:${id}`) : state;
      const sheet: Sheet = { format: "heritage-sheet/1", group, state: reached, files: entries };
      const target = failed ? `feuillets/${folderKey}/${worker.name("sheet", group, reached)}.age` : key;
      sheets.push({ group, state: reached, files: entries.length, bytes: entries.reduce((sum, e) => sum + e.size, 0), sheet: await writeDocument(vault, target, sheet, worker, recipients) });
      copied.groups += 1;
    });
    sheets.sort((a, b) => (a.group < b.group ? -1 : 1));
    log(`fichiers : ${copied.files} copié(s), ${copied.duplicates} identique(s) à un autre du même hommage, ${kept.files} inchangé(s)`);

    // — Registres externes, lus après la base ————————————————————————————
    const registers: RegisterCopy[] = [];
    for (const store of source.registers ? REGISTER_STORES : []) {
      const already = new Map(again("registres/") ? [] : previous?.registers.find((r) => r.store === store)?.pages.map((page) => [page.sha256, page]));
      const copy: RegisterCopy = { store, entries: 0, pages: [] };
      try {
        for (let after: string | null = ""; after !== null;) {
          const page = await (source.registers as RegisterSource)(store, after);
          if (!/^[0-9a-f]{64}$/.test(page.sha256) || !Number.isSafeInteger(page.entries)) throw new Error("registre : réponse illisible");
          let stored = already.get(page.sha256);
          if (!stored) {
            stored = { key: `registres/${stamp(new Date(startedAt))}-${id}/${store}-${String(copy.pages.length).padStart(5, "0")}.age`, sealedSize: page.sealed.length,
              sealedSha256: sha256(page.sealed), size: page.size, sha256: page.sha256 };
            await vault.put(stored.key, page.sealed);
          }
          copy.pages.push(stored);
          copy.entries += page.entries;
          after = page.next;
        }
        registers.push(copy);
      } catch {
        problems.push({ kind: "register_unreadable", what: store });
      }
    }

    // — Code et Masters ——————————————————————————————————————————————————
    let code = again("code/") ? null : previous?.code ?? null;
    if (source.code) {
      try {
        const file = join(folder, "code.bundle");
        const made = await bundle(source.code, file, code?.commit ?? null);
        if (made) {
          const sealed = await sealStream(createReadStream(file) as AsyncIterable<Buffer>, join(folder, "code.age"), recipients);
          const part = await putFile(vault, `code/${stamp(new Date(startedAt))}-${id}.age`, sealed);
          code = { commit: made.commit, parts: made.whole ? [part] : [...(code?.parts ?? []), part] };
        }
      } catch {
        problems.push({ kind: "code_unreadable", what: "dépôt" });
      }
    }

    const manifest: Manifest = { format: "heritage-backup/1", id, origin: source.origin, startedAt, finishedAt: now().toISOString(), complete: problems.length === 0, problems,
      database: { dump, ...described }, sheets, registers, code,
      notices: { mediaMissingAtSource: missing, videosAtProvider: videos, registersCopied: registers.length === REGISTER_STORES.length, codeCopied: code !== null } };
    // Le coffre détient bien chaque objet nouveau, à la bonne taille, avant de déclarer quoi que ce soit.
    await confirm(vault, manifest, previous);
    await writeDocument(vault, manifestKey(manifest), manifest, worker, recipients);
    await readManifest(vault, manifestKey(manifest), reader);
    return { manifest, copied, kept };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }

  async function confirm(target: Vault, manifest: Manifest, previous: Manifest | null) {
    const before = new Set(previous?.sheets.map((s) => s.sheet.key));
    const expected = new Map<string, number>([[manifest.database.dump.key, manifest.database.dump.sealedSize]]);
    for (const page of [...manifest.registers.flatMap((r) => r.pages), ...(manifest.code?.parts ?? [])]) expected.set(page.key, page.sealedSize);
    for (const ref of manifest.sheets) {
      if (before.has(ref.sheet.key)) continue;
      const folderKey = ref.sheet.key.split("/")[1];
      const present = new Map((await keys(target, `fichiers/${folderKey}/`)).map((entry) => [entry.key, entry.size]));
      for (const file of (await readSheet(target, ref, reader)).files) {
        if (present.get(file.key) !== file.sealedSize) throw new Error("sauvegarde : un fichier manque au coffre, sauvegarde non déclarée");
      }
    }
    for (const prefix of new Set([...expected.keys()].map((key) => `${key.split("/")[0]}/`))) {
      for (const entry of await keys(target, prefix)) if (expected.get(entry.key) === entry.size) expected.delete(entry.key);
    }
    if (expected.size) throw new Error("sauvegarde : un objet manque au coffre, sauvegarde non déclarée");
  }
}

/**
 * Relevé horaire : quels hommages sont retirés ou supprimés, et les reçus de
 * suppression déjà scellés. C'est lui qui empêche une sauvegarde de la nuit de
 * remettre en ligne un hommage retiré dans la journée.
 */
export async function takeStatement({ source, vault, worker, recipients, now = () => new Date(), final = false }:
  Pick<BackupOptions, "vault" | "worker" | "recipients" | "now"> & { source: Pick<BackupSource, "origin" | "database">; final?: boolean }): Promise<Statement> {
  const takenAt = now().toISOString();
  const at = await snapshot(source.database);
  try {
    const memorials = (await all(source.database, `select json_build_object('id', m.id, 'state', case when m.permanently_deleted_at is not null then 'deleted'
        when m.voluntarily_withdrawn_at is not null or m.conversion_kept_private_at is not null then 'withdrawn' else 'public' end,
        'revision', m.publication_visibility_revision::text, 'since', coalesce(m.permanently_deleted_at, m.voluntarily_withdrawn_at, m.conversion_kept_private_at))
      from public.memorials m where m.first_published_at is not null or m.permanently_deleted_at is not null order by m.id`, at.id)).map((line) => JSON.parse(line) as Statement["memorials"][number]);
    const [head] = (await all(source.database, `select json_build_object('epoch', epoch, 'rank', last_rank, 'digest', last_digest) from public.memorial_deletion_register`, at.id))
      .map((line) => JSON.parse(line) as Omit<Statement["deletions"], "envelopes">);
    const envelopes = (await all(source.database, `select json_build_object('rank', rank, 'envelope', envelope) from public.memorial_deletion_operations where finalized_at is not null order by rank`, at.id))
      .map((line) => JSON.parse(line) as Statement["deletions"]["envelopes"][number]);
    const statement: Statement = { format: "heritage-statement/1", origin: source.origin, takenAt, final, memorials, deletions: { ...head, envelopes } };
    await writeDocument(vault, `${STATEMENTS}${stamp(new Date(takenAt))}-${opaque().slice(0, 8)}.age`, statement, worker, recipients);
    return statement;
  } finally {
    await at.release().catch(() => undefined);
  }
}
