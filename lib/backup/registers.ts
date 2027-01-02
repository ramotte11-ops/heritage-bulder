// COR-03 — Copie et restitution des registres Netlify Blobs : journal Premium
// (S2) et registre des suppressions définitives (Chef 11). Une page est
// scellée là où elle est lue : qui la transporte ne peut pas l'ouvrir.
import { getStore, type GetStoreOptions } from "@netlify/blobs";
import { seal, sha256, type Recipient } from "./age";

export const REGISTER_STORES = ["heritage-premium-journal-v1", "heritage-deletion-register-v1"] as const;
export type RegisterName = (typeof REGISTER_STORES)[number];

export type RegisterStore = {
  list(): Promise<string[]>;
  get(key: string): Promise<string | null>;
  /** Création seule : une entrée existante n'est jamais remplacée. */
  create(key: string, value: string): Promise<boolean>;
};
export type RegisterAccess = { siteID: string; token: string; apiURL?: string; edgeURL?: string; uncachedEdgeURL?: string; region?: GetStoreOptions["region"] };

export function blobsRegister(access: RegisterAccess, name: string): RegisterStore {
  const { apiURL, edgeURL, uncachedEdgeURL, siteID, token, region } = access;
  const store = getStore({ name, siteID, token, consistency: "strong", ...(apiURL ? { apiURL } : {}), ...(region ? { region } : {}),
    ...(edgeURL ? { edgeURL, uncachedEdgeURL } : {}) });
  return {
    async list() { return (await store.list()).blobs.map((blob) => blob.key).sort(); },
    async get(key) { return store.get(key, { type: "text" }); },
    async create(key, value) { return (await store.set(key, value, { onlyIfNew: true })).modified; },
  };
}

export const PAGE = 400;
export type RegisterPage = { sealed: Buffer; entries: number; size: number; sha256: string; next: string | null };

/** Une page d'entrées, dans l'ordre des clés, scellée pour les clés hors ligne. */
export async function registerPage(store: Pick<RegisterStore, "list" | "get">, after: string, recipients: readonly Recipient[], limit = PAGE): Promise<RegisterPage> {
  const waiting = (await store.list()).filter((key) => key > after);
  const keys = waiting.slice(0, limit);
  const lines: string[] = new Array(keys.length);
  let next = 0;
  await Promise.all(Array.from({ length: 20 }, async () => {
    while (next < keys.length) {
      const at = next++;
      const value = await store.get(keys[at]);
      if (value === null) throw new Error("registre : une entrée n'a pas pu être lue");
      lines[at] = JSON.stringify({ k: keys[at], v: value });
    }
  }));
  const clear = Buffer.from(lines.map((line) => `${line}\n`).join(""));
  return { sealed: seal(clear, recipients), entries: keys.length, size: clear.length, sha256: sha256(clear), next: waiting.length > keys.length ? keys[keys.length - 1] : null };
}

export const parsePage = (clear: Buffer): { k: string; v: string }[] =>
  clear.toString("utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as { k: string; v: string });

export type RegisterSource = (store: RegisterName, after: string) => Promise<RegisterPage>;

/** Lecture directe (poste opérateur, jeton Blobs créé pour l'intervention puis révoqué). */
export const directSource = (access: RegisterAccess, recipients: readonly Recipient[]): RegisterSource =>
  (store, after) => registerPage(blobsRegister(access, store), after, recipients);

/** Lecture par la fonction `backup-registers` du site : ce qui transite est déjà scellé. */
export const endpointSource = (url: string, token: string, call: typeof fetch = fetch): RegisterSource => async (store, after) => {
  const target = new URL(url);
  target.searchParams.set("store", store);
  target.searchParams.set("after", after);
  const response = await call(target, { headers: { authorization: `Bearer ${token}` }, redirect: "error", signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`registre : lecture refusée (${response.status})`);
  const header = (name: string) => response.headers.get(`x-heritage-${name}`) ?? "";
  const next = header("next");
  return { sealed: Buffer.from(await response.arrayBuffer()), entries: Number(header("entries")), size: Number(header("size")), sha256: header("sha256"),
    next: next ? Buffer.from(next, "base64url").toString("utf8") : null };
};
