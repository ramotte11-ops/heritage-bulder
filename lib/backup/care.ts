// COR-03 — Entretien du coffre : vérifier, compter, recopier sur un disque,
// faire expirer. Le ménage est fait avec une clé d'accès DISTINCTE, par un
// travail distinct : la machine qui sauvegarde ne peut rien effacer.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { sha256, type Identity } from "./age";
import { keys, latestStatement, MANIFESTS, manifests, ownObjects, readManifest, readSheet, stampedAt, STATEMENTS, type Manifest, type Reader, type Statement, type Stored } from "./manifest";
import { readStored } from "./restore";
import { read, type Vault, type VaultEntry } from "./vault";

/** 21 copies quotidiennes, puis 7 jours de corbeille au coffre (versions effacées) : une suppression définitive est partie en 29 jours au plus. */
export const KEEP_DAYS = 21;
export const TRASH_DAYS = 7;
const KEEP_AT_LEAST = 3;
const STATEMENT_DAYS = 7;
const IN_PROGRESS_HOURS = 48;
const STALE_DAYS = 3;
const MAX_SHARE = 0.25;
export const LATE_HOURS = 36;
/** Le relevé est horaire : au-delà, un retrait récent pourrait manquer. */
export const STATEMENT_LATE_HOURS = 3;
const DAY = 86_400_000;
const MARGIN = DAY / 2;
export const STATE_FILE = "ETAT.txt";
/** Seuls les objets que cet outil écrit peuvent être effacés : un disque peut porter d'autres fichiers. */
const OURS = /^(bases|fichiers|feuillets|registres|code|manifestes|releves)\/[\w./-]+\.age$/;

export async function everyObject(vault: Vault, manifest: Manifest, reader: Reader, seen = new Set<string>()): Promise<Stored[]> {
  const out = ownObjects(manifest);
  const waiting = manifest.sheets.filter(({ sheet }) => !seen.has(sheet.key));
  for (const { sheet } of waiting) seen.add(sheet.key);
  let next = 0;
  await Promise.all(Array.from({ length: 12 }, async () => { while (next < waiting.length) for (const file of (await readSheet(vault, waiting[next++], reader)).files) out.push(file); }));
  return out;
}

export type Check = { objects: number; bytes: number; missing: string[]; altered: string[] };
/**
 * `presence` : chaque objet existe à la bonne taille. `empreintes` : chaque
 * objet est relu et son empreinte comparée. Avec une clé hors ligne, chaque
 * objet est en plus déchiffré (exercice de restauration).
 */
export async function verifyBackup(vault: Vault, manifest: Manifest, reader: Reader, level: "presence" | "empreintes", offline?: readonly Identity[]): Promise<Check> {
  const expected = new Map((await everyObject(vault, manifest, reader)).map((stored) => [stored.key, stored]));
  const out: Check = { objects: expected.size, bytes: 0, missing: [], altered: [] };
  const sizes = new Map<string, number>();
  for await (const entry of vault.list("")) if (expected.has(entry.key)) sizes.set(entry.key, entry.size);
  const queue = [...expected.values()];
  let next = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < queue.length) {
      const stored = queue[next++];
      out.bytes += stored.sealedSize;
      if (!sizes.has(stored.key)) { out.missing.push(stored.key); continue; }
      if (sizes.get(stored.key) !== stored.sealedSize) { out.altered.push(stored.key); continue; }
      if (level === "presence") continue;
      const intact = offline && !stored.key.startsWith("feuillets/")
        ? await readStored(vault, stored, offline).then(() => true, () => false) : sha256(await read(vault, stored.key)) === stored.sealedSha256;
      if (!intact) out.altered.push(stored.key);
    }
  }));
  return out;
}

export type Pruning = { kept: string[]; expired: string[]; removed: number; bytes: number };
/** Fait expirer ce qu'aucune sauvegarde gardée n'utilise. S'arrête de lui-même si les sauvegardes ne se font plus. */
export async function prune(vault: Vault, reader: Reader, { now = new Date(), confirmed = false, dryRun = false }: { now?: Date; confirmed?: boolean; dryRun?: boolean } = {}): Promise<Pruning> {
  const all = await manifests(vault, reader);
  if (all.some(({ manifest }) => manifest === null)) throw new Error("ménage : un manifeste est illisible. Rien n'a été effacé.");
  const complete = all.filter(({ manifest }) => manifest?.complete);
  if (!complete.length || now.getTime() - stampedAt(complete[0].key).getTime() > STALE_DAYS * DAY) {
    throw new Error("ménage : aucune sauvegarde complète récente. Rien n'a été effacé.");
  }
  const kept = new Map(all.filter(({ key, manifest }) => manifest?.complete && now.getTime() - stampedAt(key).getTime() <= KEEP_DAYS * DAY - MARGIN).map((m) => [m.key, m.manifest as Manifest]));
  for (const { key, manifest } of complete.slice(0, KEEP_AT_LEAST)) kept.set(key, manifest as Manifest);

  const needed = new Set([STATE_FILE, ...kept.keys()]);
  const seen = new Set<string>();
  for (const manifest of kept.values()) for (const stored of await everyObject(vault, manifest, reader, seen)) needed.add(stored.key);
  const statements = await keys(vault, STATEMENTS);
  for (const { key } of [...statements.filter((s) => now.getTime() - stampedAt(s.key).getTime() <= STATEMENT_DAYS * DAY), ...statements.slice(-1)]) needed.add(key);

  let total = 0;
  const leaving: VaultEntry[] = [];
  for await (const entry of vault.list("")) {
    total += 1;
    if (!needed.has(entry.key) && OURS.test(entry.key) && now.getTime() - entry.modified.getTime() > IN_PROGRESS_HOURS * 3_600_000) leaving.push(entry);
  }
  if (!confirmed && leaving.length > 20 && leaving.length > total * MAX_SHARE) {
    throw new Error(`ménage : ${leaving.length} objets sur ${total} partiraient, c'est anormal. Rien n'a été effacé ; vérifier puis confirmer.`);
  }
  // Le manifeste part avant ses objets : jamais de sauvegarde annoncée dont un morceau manque.
  leaving.sort((a, b) => Number(b.key.startsWith(MANIFESTS)) - Number(a.key.startsWith(MANIFESTS)));
  if (!dryRun) for (const entry of leaving) await vault.remove(entry.key);
  return { kept: [...kept.keys()].sort(), expired: leaving.filter((e) => e.key.startsWith(MANIFESTS)).map((e) => e.key), removed: leaving.length, bytes: leaving.reduce((sum, e) => sum + e.size, 0) };
}

export type Mirroring = { backup: string; copied: number; bytes: number; present: number; removed: number };
/** Au-delà, un objet (base, code) transite par un fichier de travail plutôt que par la mémoire. */
const LARGE = 64 * 1024 * 1024;

/**
 * Recopie sur un disque la DERNIÈRE sauvegarde valide, déjà chiffrée. Chaque
 * objet est contrôlé avant d'être écrit ; l'ancien contenu n'est retiré
 * qu'ensuite. Une seule sauvegarde par disque : rafraîchi toutes les quatre
 * semaines, il ne garde pas plus longtemps que le coffre ce qu'une famille a supprimé.
 */
export async function mirror(from: Vault, to: Vault, reader: Reader, { confirmed = false }: { confirmed?: boolean } = {}): Promise<Mirroring> {
  const last = (await manifests(from, reader)).find(({ manifest }) => manifest?.complete);
  if (!last?.manifest) throw new Error("copie : le coffre ne contient aucune sauvegarde complète lisible. Le disque n'a pas été modifié.");
  const digests = new Map((await everyObject(from, last.manifest, reader)).map((stored) => [stored.key, stored.sealedSha256]));
  const wanted = new Set([...digests.keys(), ...(await keys(from, STATEMENTS)).slice(-1).map((entry) => entry.key), last.key, STATE_FILE]);
  const source = new Map<string, number>(), target = new Map<string, number>();
  for await (const entry of from.list("")) if (wanted.has(entry.key)) source.set(entry.key, entry.size);
  for await (const entry of to.list("")) target.set(entry.key, entry.size);
  const missing = [...wanted].filter((key) => !source.has(key));
  if (missing.length) throw new Error(`copie : ${missing.length} objet(s) manquent au coffre (${missing[0]}). Le disque n'a pas été modifié ; lancer « verifier ».`);
  const leaving = [...target.keys()].filter((key) => OURS.test(key) && !source.has(key));
  if (!confirmed && leaving.length > 20 && leaving.length > target.size * MAX_SHARE) {
    throw new Error(`copie : ${leaving.length} objets du disque n'existent plus au coffre, c'est anormal. Le disque n'a pas été modifié ; vérifier puis confirmer.`);
  }

  const out: Mirroring = { backup: last.manifest.startedAt, copied: 0, bytes: 0, present: 0, removed: 0 };
  const folder = await mkdtemp(join(tmpdir(), "heritage-copie-"));
  const copy = async (key: string) => {
    const size = source.get(key) as number, expected = digests.get(key);
    if (size > LARGE) {
      const path = join(folder, sha256(key));
      const hash = createHash("sha256");
      await pipeline(await from.get(key), async function* (parts) { for await (const part of parts) { hash.update(part as Buffer); yield part; } }, createWriteStream(path, { mode: 0o600 }));
      const digest = hash.digest("hex");
      if (expected && digest !== expected) throw new Error(`copie : objet altéré au coffre, refusé (${key})`);
      await to.put(key, { path, size, sha256: digest });
      await rm(path);
    } else {
      const body = await read(from, key);
      if (expected && sha256(body) !== expected) throw new Error(`copie : objet altéré au coffre, refusé (${key})`);
      await to.put(key, body);
    }
    out.copied += 1;
    out.bytes += size;
  };
  try {
    // La liste en dernier : un disque débranché en route ne prétend pas contenir cette sauvegarde.
    const waiting = [...source].filter(([key, size]) => key !== last.key && (key === STATE_FILE || target.get(key) !== size)).map(([key]) => key);
    out.present = source.size - waiting.length - (target.has(last.key) ? 0 : 1);
    let next = 0;
    await Promise.all(Array.from({ length: 8 }, async () => { while (next < waiting.length) await copy(waiting[next++]); }));
    if (!target.has(last.key)) await copy(last.key);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
  for (const key of leaving) { await to.remove(key); out.removed += 1; }
  return out;
}

const number = (value: number) => value.toLocaleString("fr-FR").replace(/[  ]/g, " ");
export const size = (bytes: number): string => bytes < 1e6 ? `${number(Math.ceil(bytes / 1e3))} Ko` : bytes < 1e9 ? `${number(Math.round(bytes / 1e5) / 10)} Mo` : `${number(Math.round(bytes / 1e8) / 10)} Go`;
const when = (at: Date) => at.toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "long", timeStyle: "short" });
const rowsOf = (manifest: Manifest, table: string) => Number(manifest.database.rows[table]?.split(":")[0] ?? 0);

/** État lisible par la PO : des dates et des nombres, aucun nom ni identifiant. */
export function describe(valid: Manifest | null, last: { key: string; manifest: Manifest | null } | null, statement: Statement | null, now: Date): { ok: boolean; text: string } {
  const lines: string[] = ["SAUVEGARDE HERITAGE", `État établi le ${when(now)} (heure de Paris).`, "Si cette date a plus de deux jours, prévenir le contact technique : plus rien ne s'écrit ici.", ""];
  const late = valid ? now.getTime() - Date.parse(valid.startedAt) > LATE_HOURS * 3_600_000 : true;
  const failed = last !== null && last.manifest?.complete !== true;
  const stale = statement === null || now.getTime() - Date.parse(statement.takenAt) > STATEMENT_LATE_HOURS * 3_600_000;
  const ok = valid !== null && !late && !failed && !stale;
  lines.push(ok ? "TOUT VA BIEN." : valid ? "ATTENTION : prévenir le contact technique." : "ALERTE : AUCUNE SAUVEGARDE VALIDE. Prévenir le contact technique.", "");
  if (valid) {
    lines.push(`Dernière sauvegarde valide : ${when(new Date(valid.startedAt))}${late ? " — EN RETARD" : ""}`, "", "Ce qu'elle contient :",
      `- base de données : ${number(rowsOf(valid, "public.memorials"))} hommages, ${number(rowsOf(valid, "auth.users"))} comptes, ${number(Object.keys(valid.database.rows).length)} tables`,
      `- photographies et musiques : ${number(valid.sheets.reduce((n, s) => n + s.files, 0))} fichiers, ${size(valid.sheets.reduce((n, s) => n + s.bytes, 0))}`,
      valid.notices.registersCopied ? `- registres (droits Premium, suppressions) : ${number(valid.registers.reduce((n, r) => n + r.entries, 0))} entrées` : "- registres (droits Premium, suppressions) : NON COPIÉS",
      valid.notices.codeCopied ? "- code et décors du site : oui" : "- code et décors du site : NON COPIÉS", "", "Ce qu'elle ne contient pas :",
      `- vidéos : ${valid.notices.videosAtProvider ? `${number(valid.notices.videosAtProvider)} vidéo(s) chez Mux, sans copie` : "aucune vidéo à ce jour ; elles ne seraient pas copiées"}`,
      "- réglages et mots de passe des services : voir la fiche de reconstruction");
    if (valid.notices.mediaMissingAtSource.length) lines.push("", `À signaler : ${number(valid.notices.mediaMissingAtSource.length)} fichier(s) cité(s) par un hommage mais déjà absent(s) du site.`);
  }
  if (failed) lines.push("", last?.manifest ? `La dernière tentative (${when(new Date(last.manifest.startedAt))}) est INCOMPLÈTE : ${number(last.manifest.problems.length)} élément(s) non copié(s).` : "Le dernier manifeste est ILLISIBLE.");
  lines.push("", statement ? `Dernier relevé des retraits et suppressions : ${when(new Date(statement.takenAt))}${stale ? " — EN RETARD" : ""}` : "Aucun relevé des retraits et suppressions.");
  return { ok, text: `${lines.join("\n")}\n` };
}

export async function status(vault: Vault, reader: Reader, now = new Date()): Promise<{ ok: boolean; text: string; valid: Manifest | null }> {
  const listed = (await keys(vault, MANIFESTS)).reverse();
  let valid: Manifest | null = null, last: { key: string; manifest: Manifest | null } | null = null;
  for (const { key } of listed) {
    const manifest = await readManifest(vault, key, reader).catch(() => null);
    last ??= { key, manifest };
    if (manifest?.complete) { valid = manifest; break; }
  }
  return { ...describe(valid, last, await latestStatement(vault, reader).catch(() => null), now), valid };
}
