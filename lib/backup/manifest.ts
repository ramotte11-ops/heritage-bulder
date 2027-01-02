// COR-03 — Manifeste d'une sauvegarde : ce qui a été copié, avec les
// empreintes, scellé et signé. Écrit EN DERNIER : une sauvegarde sans
// manifeste n'existe pas. Les fichiers des hommages sont décrits par
// « feuillets » (un par hommage) : un hommage inchangé garde son feuillet, et
// le manifeste du jour reste petit même avec des millions de photographies.
import { createHmac, createPrivateKey, createPublicKey, hkdfSync, randomBytes, sign, verify, type KeyObject } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { identityFromSeed, open, parseRecipient, seal, sha256, type Identity, type Recipient } from "./age";
import { read, type Vault, type VaultEntry } from "./vault";

/** Objet du coffre : nom opaque, taille et empreinte du contenu chiffré puis du contenu d'origine. */
export type Stored = { key: string; sealedSize: number; sealedSha256: string; size: number; sha256: string };
export type FileEntry = Stored & { bucket: string; path: string; type: string; cache: string; etag: string; version: string };
/** Feuillet : tous les fichiers d'un hommage, dans un état précis (`state`). */
export type Sheet = { format: "heritage-sheet/1"; group: string; state: string; files: FileEntry[] };
export type SheetRef = { group: string; state: string; files: number; bytes: number; sheet: Stored };
export type RegisterCopy = { store: string; entries: number; pages: Stored[] };
export type Problem = { kind: "file_unreadable" | "file_altered" | "register_unreadable" | "code_unreadable"; what: string };

export type Manifest = {
  format: "heritage-backup/1";
  id: string;
  origin: string;
  startedAt: string;
  finishedAt: string;
  /** Faux : au moins un élément n'a pas pu être copié ; la sauvegarde ne compte pas comme valide. */
  complete: boolean;
  problems: Problem[];
  database: { dump: Stored; server: string; rows: Record<string, string>; structure: Record<string, string>; migration: string | null };
  sheets: SheetRef[];
  registers: RegisterCopy[];
  code: { commit: string; parts: Stored[] } | null;
  /** État de la source, pas de la copie : à signaler, sans invalider la sauvegarde. */
  notices: { mediaMissingAtSource: string[]; videosAtProvider: number; registersCopied: boolean; codeCopied: boolean };
};

/** Relevé léger et fréquent : retraits de publication et reçus de suppression définitive (docs/cor03 §6). */
export type Statement = {
  format: "heritage-statement/1";
  origin: string;
  takenAt: string;
  /** Vrai : pris source fermée au public, rien n'a pu changer ensuite. */
  final: boolean;
  memorials: { id: string; state: "public" | "withdrawn" | "deleted"; revision: string; since: string | null }[];
  deletions: { epoch: string | null; rank: number; digest: string; envelopes: { rank: number; envelope: string }[] };
};

/**
 * Droits de la machine qui sauvegarde, tirés d'un seul secret : signer, nommer
 * et relire ses propres manifestes. Jamais ouvrir une photo ni une base.
 */
export type Worker = { identity: Identity; recipient: Recipient; signing: KeyObject; verifyKey: string; name(...parts: string[]): string };

export const newWorkerSecret = (): string => randomBytes(32).toString("hex");

export function worker(secret: string | undefined): Worker {
  if (!/^[0-9a-f]{64}$/.test(secret ?? "")) throw new Error("sauvegarde : clé de travail absente ou illisible");
  const derive = (use: string) => Buffer.from(hkdfSync("sha256", Buffer.from(secret as string, "hex"), Buffer.alloc(0), `heritage-backup/${use}`, 32));
  const signing = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), derive("sign")]), format: "der", type: "pkcs8" });
  const identity = identityFromSeed(derive("read"));
  const names = derive("names");
  return { identity, recipient: parseRecipient(identity.recipient), signing,
    verifyKey: createPublicKey(signing).export({ format: "der", type: "spki" }).subarray(-32).toString("base64url"),
    name: (...parts) => createHmac("sha256", names).update(JSON.stringify(parts)).digest("hex").slice(0, 40) };
}

const verifier = (raw: string) => createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(raw, "base64url")]),
  format: "der", type: "spki" });

/** Écrit un document signé puis scellé, et vérifie que le coffre le rend à l'identique. */
export async function writeDocument(vault: Vault, key: string, value: unknown, by: Worker, recipients: readonly Recipient[]): Promise<Stored> {
  const body = gzipSync(JSON.stringify(value));
  const signature = sign(null, Buffer.concat([Buffer.from(`${key.split("/")[0]}\n`), body]), by.signing);
  const sealed = seal(Buffer.concat([signature, body]), [...recipients, by.recipient]);
  await vault.put(key, sealed);
  const stored = { key, sealedSize: sealed.length, sealedSha256: sha256(sealed), size: body.length, sha256: sha256(body) };
  if (sha256(await read(vault, key)) !== stored.sealedSha256) throw new Error("sauvegarde : le coffre ne rend pas ce qu'il a reçu");
  return stored;
}

/** Relit un document : scellé intact, et signé par la machine de sauvegarde (un faux déposé dans le coffre est refusé). */
export async function readDocument<T>(vault: Vault, key: string, identities: readonly Identity[], verifyKey: string): Promise<{ value: T; stored: Stored }> {
  const sealed = await read(vault, key);
  const clear = open(sealed, identities);
  const body = clear.subarray(64);
  if (!verify(null, Buffer.concat([Buffer.from(`${key.split("/")[0]}\n`), body]), verifier(verifyKey), clear.subarray(0, 64))) {
    throw new Error("sauvegarde : document non signé par la machine de sauvegarde, refusé");
  }
  return { value: JSON.parse(gunzipSync(body).toString("utf8")) as T,
    stored: { key, sealedSize: sealed.length, sealedSha256: sha256(sealed), size: body.length, sha256: sha256(body) } };
}

export const MANIFESTS = "manifestes/";
export const STATEMENTS = "releves/";
/** `2027-01-02T03-00-00Z` : l'ordre des noms est l'ordre du temps. */
export const stamp = (at: Date): string => `${at.toISOString().slice(0, 19).replaceAll(":", "-")}Z`;
export function stampedAt(key: string): Date {
  const found = /\/(\d{4}-\d\d-\d\dT)(\d\d)-(\d\d)-(\d\d)Z/.exec(key);
  if (!found) throw new Error("coffre : nom inattendu");
  return new Date(`${found[1]}${found[2]}:${found[3]}:${found[4]}Z`);
}

export type Reader = { identities: readonly Identity[]; verifyKey: string };

export async function keys(vault: Vault, prefix: string): Promise<VaultEntry[]> {
  const found: VaultEntry[] = [];
  for await (const entry of vault.list(prefix)) found.push(entry);
  return found.sort((a, b) => (a.key < b.key ? -1 : 1));
}

export async function readManifest(vault: Vault, key: string, reader: Reader): Promise<Manifest> {
  const { value } = await readDocument<Manifest>(vault, key, reader.identities, reader.verifyKey);
  if (value.format !== "heritage-backup/1" || key !== manifestKey(value)) throw new Error("sauvegarde : manifeste inattendu, refusé");
  return value;
}
export const manifestKey = (manifest: Pick<Manifest, "startedAt" | "id">): string => `${MANIFESTS}${stamp(new Date(manifest.startedAt))}-${manifest.id}.age`;

/** Manifestes lisibles, du plus récent au plus ancien ; un manifeste illisible est signalé, jamais ignoré en silence. */
export async function manifests(vault: Vault, reader: Reader): Promise<{ key: string; manifest: Manifest | null }[]> {
  const out: { key: string; manifest: Manifest | null }[] = [];
  for (const { key } of (await keys(vault, MANIFESTS)).reverse()) out.push({ key, manifest: await readManifest(vault, key, reader).catch(() => null) });
  return out;
}
export async function latestComplete(vault: Vault, reader: Reader): Promise<Manifest | null> {
  for (const { key } of (await keys(vault, MANIFESTS)).reverse()) {
    const manifest = await readManifest(vault, key, reader).catch(() => null);
    if (manifest?.complete) return manifest;
  }
  return null;
}
export async function latestStatement(vault: Vault, reader: Reader): Promise<Statement | null> {
  const last = (await keys(vault, STATEMENTS)).at(-1);
  return last ? (await readDocument<Statement>(vault, last.key, reader.identities, reader.verifyKey)).value : null;
}
export async function readSheet(vault: Vault, ref: SheetRef, reader: Reader): Promise<Sheet> {
  const { value, stored } = await readDocument<Sheet>(vault, ref.sheet.key, reader.identities, reader.verifyKey);
  if (stored.sha256 !== ref.sheet.sha256 || value.group !== ref.group || value.state !== ref.state) throw new Error(`sauvegarde : feuillet altéré ou échangé, refusé (${ref.sheet.key})`);
  return value;
}

/** Objets dont dépend une sauvegarde, hors fichiers des feuillets. */
export const ownObjects = (manifest: Manifest): Stored[] => [manifest.database.dump, ...manifest.sheets.map((s) => s.sheet),
  ...manifest.registers.flatMap((r) => r.pages), ...(manifest.code?.parts ?? [])];
