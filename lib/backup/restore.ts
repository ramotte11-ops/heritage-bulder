// COR-03 — Restauration dans un environnement NEUF (jamais la production :
// guard.ts). La base revient fermée : chaque hommage publié est retiré de la
// vue publique jusqu'à ce qu'un relevé plus récent que la sauvegarde confirme
// qu'il l'était encore. Les suppressions définitives et les droits Premium sont
// ensuite rejoués par les outils existants (docs/11e-3-b-5-restauration.md,
// docs/s2-journal-premium.md §8) : commande « rejouer », rien de réinventé ici.
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Writable } from "node:stream";
import { Opener, open, sha256, type Identity } from "./age";
import { deletionDigest, signDeletionEvidence, type DeletionRegister } from "@/lib/owner/deletion-ledger";
import { readSheet, type FileEntry, type Manifest, type Reader, type Statement, type Stored } from "./manifest";
import { all, applicationSchemas, compare, execute, feed, identical, literal, structure, tableDigests, tool, type Difference, type Session } from "./postgres";
import { parsePage, type RegisterStore } from "./registers";
import type { Storage } from "./storage";
import { read, type Vault } from "./vault";

/** Contenu d'origine d'un objet, vérifié trois fois : empreinte du scellé, scellé lui-même, empreinte d'origine. */
export async function readStored(vault: Vault, stored: Stored, identities: readonly Identity[]): Promise<Buffer> {
  const sealed = await read(vault, stored.key);
  if (sealed.length !== stored.sealedSize || sha256(sealed) !== stored.sealedSha256) throw new Error(`sauvegarde : objet altéré, refusé (${stored.key})`);
  const clear = open(sealed, identities);
  if (sha256(clear) !== stored.sha256) throw new Error(`sauvegarde : contenu inattendu, refusé (${stored.key})`);
  return clear;
}

/** Déchiffre un grand objet vers l'entrée d'un outil, en vérifiant ses empreintes au passage. Un objet altéré ferme l'outil. */
async function pour(vault: Vault, stored: Stored, identities: readonly Identity[], target: Writable | null): Promise<void> {
  const opener = new Opener(identities);
  const [sealed, clear] = [createHash("sha256"), createHash("sha256")];
  const give = feed(target);
  const write = async (data: Buffer) => { clear.update(data); await give(data); };
  try {
    for await (const part of await vault.get(stored.key)) { sealed.update(part as Buffer); await write(opener.update(part as Buffer)); }
    await write(opener.final());
    if (sealed.digest("hex") !== stored.sealedSha256 || clear.digest("hex") !== stored.sha256) throw new Error(`sauvegarde : objet altéré, refusé (${stored.key})`);
  } catch (error) {
    target?.destroy();
    throw error;
  }
  target?.end();
}

const ENTRY = /^\d+; \d+ \d+ ([A-Z]+(?: [A-Z]+)*) (\S+) (.*)$/;
/** Ce qui revient de la copie : tout pour l'application ; pour la plateforme, les comptes et le compartiment de fichiers seulement. */
function plan(list: readonly string[], schemas: readonly string[]): { application: string[]; accounts: string[]; buckets: string[] } {
  const out = { application: [] as string[], accounts: [] as string[], buckets: [] as string[] };
  for (const line of list) {
    const [, type, schema, rest] = ENTRY.exec(line) ?? [];
    if (!type) continue;
    if (schemas.includes(schema)) {
      if (!(type === "DEFAULT ACL" && !/ postgres$/.test(rest))) out.application.push(line);
    } else if (schema === "-") {
      const name = type === "SCHEMA" ? rest.split(" ")[0] : /^SCHEMA (\S+)/.exec(rest)?.[1];
      if (name && schemas.includes(name) && name !== "public") out.application.push(line);
    } else if (schema === "auth" && (type === "TABLE DATA" || type === "SEQUENCE SET") && !rest.startsWith("schema_migrations ")) out.accounts.push(line);
    else if (schema === "storage" && type === "TABLE DATA" && rest.startsWith("buckets ")) out.buckets.push(line);
  }
  return out;
}

/**
 * Un projet neuf accorde par avance à tout visiteur l'usage de chaque nouvelle
 * fonction. HERITAGE a retiré ces droits : ils sont donc neutralisés AVANT la
 * restauration, sinon les fonctions réservées au serveur redeviendraient publiques.
 */
const CLOSE_DEFAULTS = (schemas: readonly string[]) => `do $$
declare d record;
begin
  for d in select n.nspname, a.defaclobjtype as kind, g.grantee::regrole::text as grantee
    from pg_catalog.pg_default_acl a join pg_catalog.pg_namespace n on n.oid = a.defaclnamespace, pg_catalog.aclexplode(a.defaclacl) g
    where a.defaclrole = current_user::regrole and n.nspname = any (array[${schemas.map(literal).join(",")}]) and g.grantee <> a.defaclrole and g.grantee <> 0
    group by 1, 2, 3
  loop
    execute format('alter default privileges in schema %I revoke all on %s from %s', d.nspname,
      case d.kind when 'f' then 'functions' when 'S' then 'sequences' when 'T' then 'types' else 'tables' end, d.grantee);
  end loop;
end $$;`;

export type DatabaseRestore = { rows: Difference; structure: Difference; identical: boolean; tables: number };

export async function restoreDatabase({ vault, manifest, identities, target }: { vault: Vault; manifest: Manifest; identities: readonly Identity[]; target: Session }): Promise<DatabaseRestore> {
  const occupied = await all(target, `select count(*) from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname in ('public', 'heritage_c3', 'heritage_hh1') and c.relkind in ('r', 'p') union all select count(*) from auth.users`);
  if (occupied.some((count) => count !== "0")) throw new Error("restauration : la destination contient déjà des données. Rien n'a été fait.");

  const folder = await mkdtemp(join(tmpdir(), "heritage-restauration-"));
  try {
    // Lue, déchiffrée et vérifiée en entier une première fois, avant la première écriture.
    const toc = tool("pg_restore", ["--list"], null, "pipe");
    const list: Buffer[] = [];
    toc.stdout.on("data", (part: Buffer) => list.push(part));
    await pour(vault, manifest.database.dump, identities, toc.process.stdin ?? null);
    await toc.done;
    const lines = Buffer.concat(list).toString("utf8").split("\n");
    const schemas = [...new Set(Object.keys(manifest.database.structure).filter((k) => k.startsWith("schéma ")).map((k) => k.slice("schéma ".length)))];
    const { application, accounts, buckets } = plan(lines, schemas);
    await execute(target, CLOSE_DEFAULTS(schemas));
    const run = async (chosen: string[], accountsOnly: boolean) => {
      const file = join(folder, "liste");
      await writeFile(file, `${chosen.join("\n")}\n`);
      // Passage par psql : sur Supabase, suspendre les déclencheurs n'est permis qu'une fois connecté.
      const script = tool("pg_restore", ["--no-owner", `--use-list=${file}`, "--file=-", ...(accountsOnly ? ["--data-only"] : [])], null, "pipe");
      const apply = tool("psql", ["-X", "-q", "-o", "/dev/null", "-v", "ON_ERROR_STOP=1", "-f", "-"], target, "pipe");
      const input = apply.process.stdin as NodeJS.WritableStream & { end(text?: string): void };
      input.on("error", () => undefined);
      input.write(`begin;\n${accountsOnly ? "set local session_replication_role = replica;\n" : ""}`);
      script.stdout.pipe(input, { end: false });
      try {
        await pour(vault, manifest.database.dump, identities, script.process.stdin ?? null);
        await script.done;
      } catch (error) {
        // Jamais validée à moitié : sans le mot final, tout est annulé.
        apply.process.kill();
        throw error;
      }
      input.end("\ncommit;\n");
      await apply.done;
    };
    await run(application, false);
    // Comptes et compartiment : données seules, dans les tables que la plateforme a créées.
    await run([...accounts, ...buckets], true);

    const restored = await applicationSchemas(target);
    const [contents, shape] = await Promise.all([tableDigests(target, [...schemas, "auth"]), structure(target, schemas)]);
    // Une plateforme plus récente peut avoir ajouté des tables vides à `auth` : ce n'est pas un écart.
    const expected = manifest.database.rows;
    const seen = Object.fromEntries(Object.entries(contents).filter(([table, value]) => table in expected || !(table.startsWith("auth.") && value === "0:0")));
    const rows = compare(expected, seen), difference = compare(manifest.database.structure, shape);
    return { rows, structure: difference, identical: identical(rows) && identical(difference) && schemas.every((s) => restored.includes(s)), tables: Object.keys(expected).length };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export type Closed = { id: string; revision: string }[];
/** Retire de la vue publique tout hommage publié. Rend la liste de ceux que la restauration a fermés (aucun nom). */
export const closeAll = async (target: Session): Promise<Closed> => (await execute(target, `with closed as (
  update public.memorials set voluntarily_withdrawn_at = clock_timestamp(), publication_visibility_revision = publication_visibility_revision + 1
   where first_published_at is not null and permanently_deleted_at is null and voluntarily_withdrawn_at is null and conversion_kept_private_at is null
   returning id, publication_visibility_revision) select json_build_object('id', id, 'revision', publication_visibility_revision::text) from closed order by id;`))
  .map((line) => JSON.parse(line) as Closed[number]);

export type Reopening = { reopened: string[]; keptWithdrawn: string[]; deletedSince: string[]; unknown: string[]; touchedByFamily: string[] };
/**
 * Rouvre les hommages fermés par `closeAll` que le relevé dit publics. Un
 * hommage retiré depuis la sauvegarde reste retiré, à sa vraie date ; un
 * hommage supprimé ou inconnu du relevé reste fermé.
 */
export async function reopen(target: Session, incident: Incident, statement: Statement, acceptWindow: boolean): Promise<Reopening> {
  const current = new Map((await all(target, "select id || '|' || publication_visibility_revision from public.memorials where permanently_deleted_at is null")).map((l) => l.split("|") as [string, string]));
  const { script, ...out } = planReopening(current, incident, statement, acceptWindow);
  if (script.length) await execute(target, script.join("\n"));
  return out;
}

export type Incident = { backupAt: string; origin: string; closed: Closed };
/** `current` : révision de visibilité de chaque hommage encore présent à la destination. */
export function planReopening(current: ReadonlyMap<string, string>, { closed, backupAt, origin }: Incident, statement: Statement, acceptWindow: boolean): Reopening & { script: string[] } {
  if (Date.parse(statement.takenAt) < Date.parse(backupAt)) throw new Error("restauration : ce relevé est plus ancien que la sauvegarde. Rien n'a été rouvert.");
  if (statement.origin !== origin) throw new Error("restauration : ce relevé vient d'un autre projet. Rien n'a été rouvert.");
  if (!statement.final && !acceptWindow) {
    throw new Error(`restauration : un hommage retiré par sa famille après ce relevé (${statement.takenAt}) reviendrait en ligne. Il faut un relevé final, ou laisser chaque famille rouvrir, ou l'accord écrit de la PO (--accepter-fenetre). Rien n'a été rouvert.`);
  }
  const said = new Map(statement.memorials.map((m) => [m.id, m]));
  const out: Reopening = { reopened: [], keptWithdrawn: [], deletedSince: [], unknown: [], touchedByFamily: [] };
  const script: string[] = [];
  for (const { id, revision } of closed) {
    const state = said.get(id);
    if (!/^[0-9a-f-]{36}$/.test(id) || !state) { out.unknown.push(id); continue; }
    if (!current.has(id) || state.state === "deleted") { out.deletedSince.push(id); continue; }
    if (current.get(id) !== revision) { out.touchedByFamily.push(id); continue; }
    const next = `greatest(publication_visibility_revision, ${BigInt(state.revision)}) + 1`;
    if (state.state === "withdrawn") {
      out.keptWithdrawn.push(id);
      script.push(`update public.memorials set voluntarily_withdrawn_at = ${literal(state.since ?? statement.takenAt)}::timestamptz, publication_visibility_revision = ${next} where id = '${id}';`);
    } else {
      out.reopened.push(id);
      script.push(`update public.memorials set voluntarily_withdrawn_at = null, publication_visibility_revision = ${next} where id = '${id}';`);
    }
  }
  return { ...out, script };
}

export type FilesRestore = { written: number; bytes: number; present: number; skippedDeleted: number; skippedUnknown: number; failed: string[];
  /** Attendus à la destination, et contrôlés identiques (taille et empreinte). */ expected: number; verified: number;
  /** Cités par un hommage vivant et absents, alors que la sauvegarde les avait vus : à examiner. */ stillMissing: string[];
  /** Déjà absents du site au moment de la sauvegarde. */ missingBefore: number };
/** Rend les fichiers des hommages encore existants. Relancée après une coupure, elle ne renvoie que ce qui manque. */
export async function restoreFiles({ vault, manifest, reader, target, files, only, statement, concurrency = 12 }: { vault: Vault; manifest: Manifest; reader: Reader; target: Session; files: Storage;
  only?: (group: string) => boolean; statement?: Statement | null; concurrency?: number }): Promise<FilesRestore> {
  // Supabase garde la taille et l'empreinte MD5 de chaque fichier reçu : la destination se contrôle sans rien retélécharger.
  const held = async () => new Map((await all(target, "select json_build_array(bucket_id || '/' || name, metadata->>'size', metadata->>'eTag') from storage.objects")).map((line) => {
    const [name, size, etag] = JSON.parse(line) as [string, string, string | null];
    return [name, { size, etag }] as const;
  }));
  const same = (file: FileEntry, there: { size: string; etag: string | null } | undefined) => there?.size === String(file.size)
    && (!/^"?[0-9a-f]{32}"?$/.test(file.etag) || !/^"?[0-9a-f]{32}"?$/.test(there.etag ?? "") || there.etag === file.etag);
  const present = await held(), wanted: FileEntry[] = [];
  const alive = new Set(await all(target, "select id from public.memorials where permanently_deleted_at is null"));
  for (const m of statement?.memorials ?? []) if (m.state === "deleted") alive.delete(m.id);
  const deleted = new Set([...await all(target, "select memorial_id from public.memorial_deletion_tombstones"), ...(statement?.memorials ?? []).filter((m) => m.state === "deleted").map((m) => m.id)]);
  const out: FilesRestore = { written: 0, bytes: 0, present: 0, skippedDeleted: 0, skippedUnknown: 0, failed: [], expected: 0, verified: 0, stillMissing: [], missingBefore: 0 };
  const queue: FileEntry[] = [];
  for (const ref of manifest.sheets) {
    if (only && !only(ref.group)) continue;
    const memorial = ref.group.split("/")[1];
    // Un hommage supprimé ne récupère aucun fichier ; un dossier sans hommage est devenu inutile.
    if (!alive.has(memorial)) { if (deleted.has(memorial)) out.skippedDeleted += ref.files; else out.skippedUnknown += ref.files; continue; }
    for (const file of (await readSheet(vault, ref, reader)).files) {
      wanted.push(file);
      if (same(file, present.get(`${file.bucket}/${file.path}`))) out.present += 1;
      else queue.push(file);
    }
  }
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < queue.length) {
      const file = queue[next++];
      try {
        const wrote = await files.write(file.bucket, file.path, await readStored(vault, file, reader.identities), file.type, file.cache);
        // Arrivé entre-temps (envoi répété, seconde restauration en parallèle) : accepté seulement s'il est identique.
        if (!wrote && sha256(await files.read(file.bucket, file.path)) !== file.sha256) throw new Error("un autre contenu occupe déjà cette place");
        if (wrote) { out.written += 1; out.bytes += file.size; } else out.present += 1;
      } catch (error) {
        out.failed.push(`${file.bucket}/${file.path} : ${error instanceof Error ? error.message : "échec"}`);
      }
    }
  }));
  const after = await held();
  out.expected = wanted.length;
  for (const file of wanted) if (same(file, after.get(`${file.bucket}/${file.path}`))) out.verified += 1;
  const before = new Set(manifest.notices.mediaMissingAtSource);
  const missing = (await all(target, `select m.storage_path from public.media m where m.status = 'ready' and not exists (select from storage.objects o where o.name = m.storage_path)
    union all select s.storage_path from public.memorial_music s where s.status = 'ready' and not exists (select from storage.objects o where o.name = s.storage_path) order by 1`))
    .filter((path) => alive.has(path.split("/")[0]) && (!only || only(`memorial-media/${path.split("/")[0]}`)));
  out.stillMissing = missing.filter((path) => !before.has(path));
  out.missingBefore = missing.length - out.stillMissing.length;
  return out;
}

/** Fichiers d'un hommage (ou un seul), vérifiés et rendus à l'appelant : récupération ponctuelle, sans toucher à aucun projet. */
export async function* extract(vault: Vault, manifest: Manifest, reader: Reader, wanted: string): AsyncIterable<{ path: string; content: Buffer }> {
  for (const ref of manifest.sheets) {
    if (!ref.group.includes(wanted.split("/")[0])) continue;
    for (const file of (await readSheet(vault, ref, reader)).files) {
      if (file.path === wanted || file.path.startsWith(`${wanted}/`) || ref.group.endsWith(`/${wanted}`)) yield { path: file.path, content: await readStored(vault, file, reader.identities) };
    }
  }
}

export async function registerEntries(vault: Vault, manifest: Manifest, store: string, identities: readonly Identity[]): Promise<{ k: string; v: string }[]> {
  const copy = manifest.registers.find((register) => register.store === store);
  if (!copy) throw new Error(`restauration : registre absent de cette sauvegarde (${store})`);
  const entries: { k: string; v: string }[] = [];
  for (const page of copy.pages) entries.push(...parsePage(await readStored(vault, page, identities)));
  if (entries.length !== copy.entries) throw new Error("restauration : registre incomplet, refusé");
  return entries;
}

/**
 * Registre encore en ligne comparé à la copie : il doit contenir au moins tout
 * ce qu'elle contient. Un journal vidé ou tronqué se relit sans erreur : rejoué
 * tel quel, il perdrait des droits Premium ou ferait revenir un hommage supprimé.
 */
export function compareRegister(live: ReadonlyMap<string, string>, copied: readonly { k: string; v: string }[]): { missing: string[]; changed: string[]; later: number } {
  const missing = copied.filter(({ k }) => !live.has(k)).map(({ k }) => k);
  // Seule une réclamation de clé (`key/`) évolue ; toute autre entrée est écrite une fois pour toutes.
  const changed = copied.filter(({ k, v }) => !k.startsWith("key/") && live.has(k) && live.get(k) !== v).map(({ k }) => k);
  return { missing, changed, later: live.size - (copied.length - missing.length) };
}

/** Recrée un registre dans un magasin neuf : création seule, puis relecture de chaque entrée. */
export async function restoreRegister(target: RegisterStore, entries: readonly { k: string; v: string }[]): Promise<{ created: number; present: number; conflicts: string[] }> {
  const out = { created: 0, present: 0, conflicts: [] as string[] };
  let next = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < entries.length) {
      const { k, v } = entries[next++];
      if (await target.create(k, v)) out.created += 1;
      else if (await target.get(k) === v) out.present += 1;
      else { out.conflicts.push(k); continue; }
      if (await target.get(k) !== v) out.conflicts.push(k);
    }
  }));
  return out;
}

/**
 * Registre des suppressions reconstitué sans Netlify : copie de la nuit, plus
 * les reçus du relevé le plus récent. Un reçu différent au même rang arrête tout.
 */
export function offlineDeletionRegister(entries: readonly { k: string; v: string }[], statement: Statement | null):
  { register: DeletionRegister; entries: { k: string; v: string }[]; head: { epoch: string; rank: number; digest: string } | null } {
  const known = new Map(entries.map(({ k, v }) => [k, v]));
  const epoch = statement?.deletions.epoch ?? entries.at(-1)?.k.split("/")[0] ?? null;
  for (const { rank, envelope } of statement?.deletions.envelopes ?? []) {
    const key = `${epoch}/${rank}`;
    if (known.has(key) && known.get(key) !== envelope) throw new Error("restauration : deux reçus de suppression se contredisent. Rien n'a été rejoué.");
    known.set(key, envelope);
  }
  let rank = 0;
  while (epoch && known.has(`${epoch}/${rank + 1}`)) rank += 1;
  if (statement && rank < statement.deletions.rank) throw new Error("restauration : il manque des reçus de suppression. Rien n'a été rejoué.");
  const last = epoch && rank ? known.get(`${epoch}/${rank}`) : undefined;
  return { register: { async add() { throw new Error("restauration : registre en lecture seule"); }, async read(of, at) { return known.get(`${of}/${at}`) ?? null; } },
    entries: [...known].map(([k, v]) => ({ k, v })), head: epoch ? { epoch, rank, digest: last ? deletionDigest(last) : "0".repeat(64) } : null };
}

/**
 * Dernière marche, après les contrôles humains : dégèle le registre des
 * suppressions de la base rendue et signe le permis qu'exige la barrière
 * existante du site (lib/owner/deletion-recovery-gate.ts). Sans ce permis, un
 * site raccordé à une base restaurée ne répond que « 503 ».
 * `register` : le registre que ce site utilisera ; il doit finir au même rang.
 */
export async function release({ target, origin, register, configuration, privateKey, now }: { target: Session; origin: string; register: Pick<RegisterStore, "list" | "get">;
  configuration: { epoch: string; digest: string }; privateKey: string; now: Date }): Promise<{ incident: string; permit: string; rank: number }> {
  const [line] = await all(target, `select json_build_object('epoch', r.epoch, 'rank', r.last_rank, 'digest', r.last_digest, 'incident',
      (select p.incident from public.memorial_deletion_recovery_replays p where p.epoch = r.epoch and p.last_rank = r.last_rank and p.last_digest = r.last_digest order by p.replayed_at desc limit 1))
    from public.memorial_deletion_register r where r.singleton`);
  const { epoch, rank, digest, incident } = JSON.parse(line ?? "{}") as { epoch?: string; rank: number; digest: string; incident: string | null };
  if (!epoch || !incident) throw new Error("autorisation : les suppressions définitives n'ont pas été rejouées sur cette base. Rien n'a été autorisé.");
  if (epoch !== configuration.epoch) throw new Error("autorisation : ce registre est d'une autre époque. Rien n'a été autorisé.");
  const receipts = (await register.list()).filter((key) => key.startsWith(`${epoch}/`)), last = rank ? await register.get(`${epoch}/${rank}`) : null;
  if (receipts.length !== rank || (rank > 0 && (last === null || deletionDigest(last) !== digest))) {
    throw new Error("autorisation : le registre des suppressions et la base ne s'arrêtent pas au même reçu. Relancer « rejouer ». Rien n'a été autorisé.");
  }
  const scope = [literal(incident), literal(epoch), String(rank), literal(digest)].join(", ");
  await execute(target, `do $autorisation$
begin
  if not public.qualify_memorial_deletion_register_v1(${literal(epoch)}, ${literal(configuration.digest)})
    or not public.release_memorial_deletion_register_v1(${scope}) then raise exception 'autorisation refusée'; end if;
end
$autorisation$;`);
  return { incident, rank, permit: signDeletionEvidence(privateKey, "release", { incident, target: origin, digest, rank, verifiedAt: now.toISOString() }) };
}
