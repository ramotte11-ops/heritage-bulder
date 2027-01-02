import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import { deletionDigest } from "@/lib/owner/deletion-ledger";
import { newIdentity, open, parseIdentity } from "./age";
import type { Statement } from "./manifest";
import { endpointSource, PAGE, parsePage, registerPage, type RegisterStore } from "./registers";
import { serveRegisterPage } from "./register-endpoint";
import { compareRegister, offlineDeletionRegister, restoreRegister } from "./restore";

const key = newIdentity(), identities = [parseIdentity(key.secret)];
let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

const register = (name: string): RegisterStore => {
  const store = emulator.store(name);
  return { async list() { return (await store.list()).blobs.map((blob) => blob.key).sort(); }, get: (k) => store.get(k, { type: "text" }),
    async create(k, v) { return (await store.set(k, v, { onlyIfNew: true })).modified; } };
};
const access = { mode: "operator" } as never, token = "jeton-de-lecture-0123456789-0123456789";
const env = { HERITAGE_BACKUP_REGISTERS: "enabled", HERITAGE_BACKUP_REGISTERS_TOKEN_SHA256: createHash("sha256").update(token).digest("hex"), HERITAGE_BACKUP_RECIPIENTS: key.recipient };
const ask = (settings: Record<string, string | undefined>, { bearer = token, store = "heritage-premium-journal-v1", method = "GET", who = access } = {}) =>
  serveRegisterPage(new Request(`https://x.test/?store=${store}&after=`, { method, headers: { authorization: `Bearer ${bearer}` } }), settings, who, register);

describe("COR-03 — registres Netlify", () => {
  it("copie page par page tout le registre, scellé, et le recrée à l'identique sans rien écraser", async () => {
    const source = register("heritage-premium-journal-v1"), total = PAGE + 7;
    await Promise.all(Array.from({ length: total }, (_, n) => source.create(`grant/${String(n).padStart(4, "0")}`, `{"n":${n},"é":"\\n"}`)));
    const read = endpointSource("https://x.test/", token, (input, init) => serveRegisterPage(new Request(input as URL, init), env, access, register));
    const entries: { k: string; v: string }[] = [];
    for (let after: string | null = ""; after !== null;) {
      const page: Awaited<ReturnType<typeof read>> = await read("heritage-premium-journal-v1", after);
      expect(page.sealed.subarray(0, 21).toString()).toBe("age-encryption.org/v1");
      entries.push(...parsePage(open(page.sealed, identities)));
      after = page.next;
    }
    expect(entries).toHaveLength(total);
    const target = register("copie");
    await target.create("grant/0003", "{\"n\":3,\"autre\":true}");
    expect(await restoreRegister(target, entries)).toEqual({ created: total - 1, present: 0, conflicts: ["grant/0003"] });
    expect(await target.get("grant/0003")).toContain("autre");
    expect((await restoreRegister(target, entries)).present).toBe(total - 1);
  });

  it("reste muette tant qu'elle n'est pas ouverte, et sans le bon jeton", async () => {
    expect((await ask(env)).status).toBe(200);
    for (const response of [ask({}), ask({ ...env, HERITAGE_BACKUP_REGISTERS: undefined }), ask(env, { bearer: `${token}x` }), ask({ ...env, HERITAGE_BACKUP_REGISTERS_TOKEN_SHA256: undefined }),
      ask(env, { store: "autre" }), ask(env, { method: "POST" }), ask(env, { who: null as never })]) expect((await response).status).toBe(404);
  });

  it("ne rend jamais une page en clair : sans clé publique lisible, elle se déclare indisponible", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const HERITAGE_BACKUP_RECIPIENTS of ["", "age1illisible"]) expect((await ask({ ...env, HERITAGE_BACKUP_RECIPIENTS })).status).toBe(503);
    await expect(registerPage(register("vide"), "", [])).rejects.toThrow();
    quiet.mockRestore();
  });

  it("refuse de tenir pour sain un registre vidé, tronqué ou réécrit", () => {
    const copied = [{ k: "grant/a", v: "1" }, { k: "key/b", v: "2" }];
    expect(compareRegister(new Map([["grant/a", "1"], ["key/b", "réclamée"], ["grant/c", "3"]]), copied)).toEqual({ missing: [], changed: [], later: 1 });
    expect(compareRegister(new Map(), copied).missing).toHaveLength(2);
    expect(compareRegister(new Map([["grant/a", "9"], ["key/b", "2"]]), copied).changed).toEqual(["grant/a"]);
  });

  it("complète les reçus de suppression de la nuit par ceux du relevé, sans trou ni contradiction", async () => {
    const statement = (rank: number, envelopes: { rank: number; envelope: string }[]) => ({ deletions: { epoch: "e", rank, digest: "", envelopes } }) as unknown as Statement;
    const both = offlineDeletionRegister([{ k: "e/1", v: "un" }], statement(2, [{ rank: 1, envelope: "un" }, { rank: 2, envelope: "deux" }]));
    expect(both.head).toEqual({ epoch: "e", rank: 2, digest: deletionDigest("deux") });
    expect(both.entries).toHaveLength(2);
    expect(await both.register.read("e", 2)).toBe("deux");
    expect(() => offlineDeletionRegister([{ k: "e/1", v: "un" }], statement(2, []))).toThrow(/manque des reçus/);
    expect(() => offlineDeletionRegister([{ k: "e/1", v: "un" }], statement(1, [{ rank: 1, envelope: "autre" }]))).toThrow(/se contredisent/);
  });
});
