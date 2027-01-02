// COR-03 — Coffre de sauvegarde : un dossier (disque chiffré hors ligne) ou un
// stockage objet S3 (signature AWS v4, comprise par tous les fournisseurs
// étudiés). Le coffre ne reçoit que du contenu déjà chiffré, sous des noms
// opaques, et un objet écrit n'est jamais réécrit.
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createReadStream, openAsBlob } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { Readable } from "node:stream";

export type VaultEntry = { key: string; size: number; modified: Date };
/** Octets en mémoire (photos) ou fichier de travail déjà chiffré (base, code). */
export type Body = Uint8Array | { path: string; size: number; sha256: string };
export interface Vault {
  readonly name: string;
  list(prefix: string): AsyncIterable<VaultEntry>;
  get(key: string): Promise<Readable>;
  put(key: string, body: Body): Promise<void>;
  /** Absent des droits de la machine qui sauvegarde : seul le ménage en dispose. */
  remove(key: string): Promise<void>;
}

const KEY = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
function safeKey(key: string): string {
  if (!KEY.test(key) || key.split("/").some((part) => part === "" || part === "." || part === "..")) throw new Error("coffre : nom refusé");
  return key;
}

export async function read(vault: Vault, key: string): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of await vault.get(key)) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

// — Dossier ———————————————————————————————————————————————————————————————
export function folderVault(root: string): Vault {
  async function* walk(folder: string): AsyncIterable<VaultEntry> {
    const entries = await readdir(folder, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
      throw error;
    });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(folder, entry.name);
      if (entry.isDirectory()) yield* walk(path);
      else if (!entry.name.startsWith(".")) {
        const { size, mtime } = await stat(path);
        yield { key: relative(root, path).split(sep).join("/"), size, modified: mtime };
      }
    }
  }
  return {
    name: `dossier ${root}`,
    async *list(prefix) {
      const folder = prefix.slice(0, prefix.lastIndexOf("/") + 1);
      for await (const entry of walk(join(root, folder))) if (entry.key.startsWith(prefix)) yield entry;
    },
    async get(key) {
      const handle = await open(join(root, safeKey(key)), "r").catch(() => { throw new Error(`coffre : objet absent (${key})`); });
      return handle.createReadStream();
    },
    async put(key, body) {
      const path = join(root, safeKey(key));
      await mkdir(dirname(path), { recursive: true });
      // Écrit à côté, vérifié sur le disque, puis renommé : une coupure ne laisse jamais un objet à moitié écrit.
      const draft = join(dirname(path), `.${randomUUID()}`);
      try {
        const handle = await open(draft, "wx", 0o600);
        try {
          for await (const part of body instanceof Uint8Array ? [body] : createReadStream(body.path)) await handle.writeFile(part as Uint8Array);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(draft, path);
      } catch (error) {
        await rm(draft, { force: true });
        throw error;
      }
    },
    async remove(key) {
      await rm(join(root, safeKey(key)));
    },
  };
}

// — Stockage objet S3 ——————————————————————————————————————————————————————
export type S3Settings = { endpoint: string; bucket: string; region: string; keyId: string; secret: string;
  fetch?: typeof fetch; attempts?: number };

const hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();
const rfc3986 = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const unxml = (text: string) => text.replace(/&(lt|gt|quot|apos|amp);/g, (_, n: string) => ({ lt: "<", gt: ">", quot: "\"", apos: "'", amp: "&" })[n] ?? "");
const MAX_OBJECT = 5 * 1024 ** 3;

export function s3Vault(settings: S3Settings): Vault {
  const origin = new URL(settings.endpoint);
  const call = settings.fetch ?? fetch;
  const attempts = settings.attempts ?? 4;

  async function request(method: string, key: string, query: Record<string, string> = {}, body?: Body): Promise<Response> {
    const path = `/${[settings.bucket, ...key.split("/").filter(Boolean)].map(rfc3986).join("/")}`;
    const search = Object.entries(query).map(([k, v]) => `${rfc3986(k)}=${rfc3986(v)}`).sort().join("&");
    // Le service refuse un envoi dont le contenu ne correspond pas à cette empreinte.
    const payload = body === undefined ? hex("") : body instanceof Uint8Array ? hex(body) : body.sha256;
    for (let attempt = 1; ; attempt += 1) {
      const date = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "");
      const scope = `${date.slice(0, 8)}/${settings.region}/s3/aws4_request`;
      const headers = { host: origin.host, "x-amz-content-sha256": payload, "x-amz-date": date };
      const names = Object.keys(headers).join(";");
      const canonical = [method, path, search, ...Object.entries(headers).map(([k, v]) => `${k}:${v}`), "", names, payload].join("\n");
      const signing = [date.slice(0, 8), settings.region, "s3", "aws4_request"].reduce<string | Buffer>(hmac, `AWS4${settings.secret}`) as Buffer;
      const signature = hmac(signing, ["AWS4-HMAC-SHA256", date, scope, hex(canonical)].join("\n")).toString("hex");
      let failure: string;
      try {
        const file = body !== undefined && !(body instanceof Uint8Array);
        const response = await call(`${origin.origin}${path}${search ? `?${search}` : ""}`, {
          method, redirect: "error", signal: AbortSignal.timeout(file ? 3_600_000 : 120_000),
          headers: { "x-amz-content-sha256": payload, "x-amz-date": date,
            ...(body ? { "content-type": "application/octet-stream" } : {}),
            authorization: `AWS4-HMAC-SHA256 Credential=${settings.keyId}/${scope}, SignedHeaders=${names}, Signature=${signature}` },
          ...(body ? { body: (file ? await openAsBlob(body.path) : body) as BodyInit } : {}),
        });
        if (response.ok) return response;
        const code = /<Code>(\w+)<\/Code>/.exec(await response.text())?.[1] ?? "";
        failure = `${method} ${response.status}${code ? ` ${code}` : ""}`;
        if (response.status < 500 && response.status !== 429 && response.status !== 408) throw new Error(`coffre : refus (${failure})`);
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("coffre : ")) throw error;
        failure = `${method} sans réponse`;
      }
      if (attempt >= attempts) throw new Error(`coffre : injoignable (${failure})`);
      await new Promise((resolve) => setTimeout(resolve, 250 * 4 ** (attempt - 1)));
    }
  }

  return {
    name: `${origin.host}/${settings.bucket}`,
    async *list(prefix) {
      for (let token: string | undefined; ;) {
        const text = await (await request("GET", "", { "list-type": "2", prefix, ...(token ? { "continuation-token": token } : {}) })).text();
        for (const [, item] of text.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          const field = (name: string) => unxml(new RegExp(`<${name}>([^<]*)</${name}>`).exec(item)?.[1] ?? "");
          yield { key: field("Key"), size: Number(field("Size")), modified: new Date(field("LastModified")) };
        }
        if (!/<IsTruncated>true</.test(text)) return;
        token = unxml(/<NextContinuationToken>([^<]+)</.exec(text)?.[1] ?? "");
        if (!token) throw new Error("coffre : liste interrompue");
      }
    },
    async get(key) {
      const response = await request("GET", safeKey(key));
      if (!response.body) throw new Error("coffre : réponse vide");
      return Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
    },
    async put(key, body) {
      if (!(body instanceof Uint8Array) && body.size > MAX_OBJECT) throw new Error("coffre : objet de plus de 5 Gio, à découper");
      await request("PUT", safeKey(key), {}, body);
    },
    async remove(key) {
      await request("DELETE", safeKey(key));
    },
  };
}

/** `dossier:/chemin` ou `https://serveur/compartiment?region=…`. */
export function openVault(address: string, keyId?: string, secret?: string): Vault {
  if (address.startsWith("dossier:")) return folderVault(address.slice("dossier:".length));
  const url = new URL(address);
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  const bucket = url.pathname.replace(/^\/|\/$/g, "");
  if ((url.protocol !== "https:" && !local) || !bucket || bucket.includes("/")) throw new Error("coffre : adresse refusée");
  if (!keyId || !secret) throw new Error("coffre : clé d'accès absente");
  return s3Vault({ endpoint: url.origin, bucket, region: url.searchParams.get("region") ?? "us-east-1", keyId, secret });
}
