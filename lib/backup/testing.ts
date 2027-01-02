// Coffre et sauvegardes de test : vrais manifestes signés, sans base ni réseau.
import { randomUUID } from "node:crypto";
import { mkdtempSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newIdentity, parseIdentity, parseRecipient, seal, sha256 } from "./age";
import { manifestKey, newWorkerSecret, worker, writeDocument, type FileEntry, type Manifest, type Reader, type Sheet, type Statement, type Stored } from "./manifest";
import { stamp, STATEMENTS } from "./manifest";
import { folderVault } from "./vault";

export function bench() {
  const root = mkdtempSync(join(tmpdir(), "heritage-coffre-"));
  const own = worker(newWorkerSecret()), offline = [newIdentity(), newIdentity()];
  const recipients = offline.map((key) => parseRecipient(key.recipient));
  const vault = folderVault(root);
  const reader: Reader = { identities: [own.identity], verifyKey: own.verifyKey };
  const age = (key: string, at: Date) => utimesSync(join(root, key), at, at);

  async function store(key: string, clear: Buffer, at: Date): Promise<Stored> {
    const sealed = seal(clear, recipients);
    await vault.put(key, sealed);
    age(key, at);
    return { key, sealedSize: sealed.length, sealedSha256: sha256(sealed), size: clear.length, sha256: sha256(clear) };
  }
  /** Feuillet d'un hommage ; `files` : chemin → contenu. */
  async function sheet(memorial: string, files: Record<string, string>, at: Date) {
    const group = `memorial-media/${memorial}`, folder = own.name("group", group), state = sha256(JSON.stringify(files));
    const entries: FileEntry[] = [];
    for (const [path, content] of Object.entries(files)) {
      entries.push({ ...await store(`fichiers/${folder}/${sha256(memorial + path + content).slice(0, 40)}.age`, Buffer.from(content), at),
        bucket: "memorial-media", path: `${memorial}/${path}`, type: "image/webp", cache: "no-cache", etag: "", version: "1" });
    }
    const body: Sheet = { format: "heritage-sheet/1", group, state, files: entries };
    const stored = await writeDocument(vault, `feuillets/${folder}/${own.name("sheet", group, state)}.age`, body, own, recipients);
    age(stored.key, at);
    return { group, state, files: entries.length, bytes: entries.reduce((n, f) => n + f.size, 0), sheet: stored };
  }
  async function backup(at: Date, sheets: Manifest["sheets"] = [], changes: Partial<Manifest> = {}): Promise<Manifest> {
    const id = randomUUID().slice(0, 8);
    const manifest: Manifest = { format: "heritage-backup/1", id, origin: "local", startedAt: at.toISOString(), finishedAt: at.toISOString(), complete: true, problems: [],
      database: { dump: await store(`bases/${stamp(at)}-${id}.age`, Buffer.from(`base ${id}`), at), server: "17", rows: { "public.memorials": "3:1", "auth.users": "2:1" }, structure: {}, migration: null },
      sheets, registers: [], code: null, notices: { mediaMissingAtSource: [], videosAtProvider: 0, registersCopied: true, codeCopied: true }, ...changes };
    await writeDocument(vault, manifestKey(manifest), manifest, own, recipients);
    age(manifestKey(manifest), at);
    return manifest;
  }
  async function statement(at: Date, changes: Partial<Statement> = {}): Promise<Statement> {
    const value: Statement = { format: "heritage-statement/1", origin: "local", takenAt: at.toISOString(), final: false, memorials: [],
      deletions: { epoch: null, rank: 0, digest: "0".repeat(64), envelopes: [] }, ...changes };
    const key = `${STATEMENTS}${stamp(at)}-${randomUUID().slice(0, 8)}.age`;
    await writeDocument(vault, key, value, own, recipients);
    age(key, at);
    return value;
  }
  const all = async () => { const out: string[] = []; for await (const entry of vault.list("")) out.push(entry.key); return out; };
  return { root, vault, own, recipients, reader, offline: offline.map((key) => parseIdentity(key.secret)), secrets: offline, store, sheet, backup, statement, all, age };
}
