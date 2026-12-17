import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import { deletionDigest, emptyDeletionDigest, sealDeletionReceipt } from "../owner/deletion-ledger";
import { deletionRegisterConfiguration } from "../owner/deletion-register-configuration";
import { historicalRegisterDigest } from "../owner/deletion-register-requalification";

// Chef 15, B3. Real @netlify/blobs against its official emulator through the
// native (injected) access; PostgreSQL replaced by the status function contract.
const gate = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
vi.mock("./admin-session", () => ({ requireAdminForRequest: gate }));
vi.mock("../supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc }) }));
import { readAdminRegisterRequalification } from "./register-requalification";

const site = "1a37a8ff-e8ca-4bf5-bb42-573319239635";
const epoch = "9dc4284c-262b-4980-a56e-6634af22b31c";
const keyHex = "c".repeat(64);
const personalToken = "nfp_historical-personal-token";
const credential = "emulator-credential";
const edge = "https://edge.blobs.invalid";
const uncached = "https://uncached.blobs.invalid";
const deployId = "6b22bec70f9fda4d0bde5682";
const realFetch = globalThis.fetch;
const historical = historicalRegisterDigest(epoch, site, keyHex, personalToken);
let server: BlobsServer;
let directory: string;
let local: string;
let stored: { configuration: string; rank: number; digest: string; frozen: boolean; pending: number };

function runtime(deploy: { context: string; published: boolean }) {
  vi.stubEnv("NETLIFY_BLOBS_CONTEXT", Buffer.from(JSON.stringify(
    { siteID: site, token: credential, edgeURL: edge, uncachedEdgeURL: uncached })).toString("base64"));
  vi.stubGlobal("Netlify", { env: { get: (name: string) => process.env[name] },
    context: { site: { id: site }, deploy: { id: deployId, ...deploy } } });
}

function nativeStore() {
  return getStore({ name: "heritage-deletion-register-v1", siteID: site, token: credential, edgeURL: edge,
    uncachedEdgeURL: uncached, region: "eu-central-1", consistency: "strong" });
}

function receipt(rank: number) {
  return sealDeletionReceipt(Buffer.from(keyHex, "hex"), epoch, { id: crypto.randomUUID(), memorialId: crypto.randomUUID(),
    slug: null, deletedAt: "2026-12-18T09:00:00.000Z", rank, previousDigest: emptyDeletionDigest, videoRefs: [] });
}

const native = () => deletionRegisterConfiguration()!.digest;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "heritage-requalify-"));
  server = new BlobsServer({ directory, token: credential });
  ({ address: local } = await server.start());
});
afterAll(async () => {
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});
beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input).replace(uncached, local).replace(edge, local);
    if (url.startsWith("https://")) throw new Error("Unexpected network call");
    return realFetch(url, init);
  });
  vi.stubEnv("HERITAGE_DELETION_REGISTER_EPOCH", epoch);
  vi.stubEnv("HERITAGE_DELETION_RECEIPT_KEY", keyHex);
  vi.stubEnv("HERITAGE_DELETION_BLOBS_SITE", site);
  vi.stubEnv("HERITAGE_DELETION_BLOBS_TOKEN", personalToken);
  runtime({ context: "production", published: false });
  gate.mockReset().mockResolvedValue({ status: "granted" });
  stored = { configuration: historical, rank: 0, digest: emptyDeletionDigest, frozen: false, pending: 0 };
  rpc.mockReset().mockImplementation((name: string, args: { p_epoch: string; p_configuration: string }) => ({
    abortSignal: async () => name !== "read_memorial_deletion_register_status_v1" ? { data: null, error: { message: "?" } } : {
      data: { qualified: args.p_epoch === epoch && args.p_configuration === stored.configuration, rank: stored.rank,
        digest: stored.digest, frozen: stored.frozen, pending: stored.pending, purging: 0, purged: 0, anomalies: 0 },
      error: null },
  }));
  for (const rank of [1, 2, 3]) await nativeStore().delete(`${epoch}/${rank}`);
});

describe("requalification native établie par le déploiement — Chef 15 B3", () => {
  it("refuse tout non-administrateur sans rien lire", async () => {
    gate.mockResolvedValue({ status: "denied" });
    expect(await readAdminRegisterRequalification()).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rang 0 : prouve la correspondance historique, relit le registre et produit le bloc officiel gardé", async () => {
    const script = (await readAdminRegisterRequalification())!;
    expect(script).toContain(`-- Généré le `);
    expect(script).toContain(`déploiement ${deployId}, contexte production, publié : non`);
    expect(script).toContain("--   correspondance avec la configuration historique : OK");
    expect(script).toContain("--   rang 1 : absent (lecture forte, accès natif)");
    expect(script).toContain(`public.qualify_memorial_deletion_register_v1(r.epoch, '${native()}')`);
    expect(script).toContain(`r.configuration_digest is distinct from '${historical}'`);
    expect(script).toContain(`r.last_rank <> 0 or r.last_digest <> '${emptyDeletionDigest}'`);
    // The key and the personal token never appear; only their digests do.
    expect(script).not.toContain(keyHex);
    expect(script).not.toContain(personalToken);
    expect(rpc).toHaveBeenCalledWith("read_memorial_deletion_register_status_v1", { p_epoch: epoch, p_configuration: native() });
    expect(rpc).toHaveBeenCalledWith("read_memorial_deletion_register_status_v1", { p_epoch: epoch, p_configuration: historical });
  });

  it("rang confirmé : authentifie le reçu de tête avec la clé et vérifie son empreinte", async () => {
    const envelope = receipt(1);
    await nativeStore().set(`${epoch}/1`, envelope);
    stored = { ...stored, rank: 1, digest: deletionDigest(envelope) };
    const script = (await readAdminRegisterRequalification())!;
    expect(script).toContain("tête : vérifiée (lecture forte, accès natif, clé authentifiée)");
    expect(script).toContain("--   rang 2 : absent (lecture forte, accès natif)");
    expect(script).toContain(`r.last_rank <> 1 or r.last_digest <> '${deletionDigest(envelope)}'`);
  });

  it.each([
    ["configuration historique non reproduite", () => { stored.configuration = "d".repeat(64); },
      "la configuration historique n’est pas reproduite"],
    ["variable de l'ancien jeton déjà supprimée", () => { vi.stubEnv("HERITAGE_DELETION_BLOBS_TOKEN", ""); },
      "indisponible (variable de l’ancien jeton absente)"],
    ["fermeture en attente", () => { stored.pending = 1; }, "une fermeture est en attente"],
    ["registre gelé", () => { stored.frozen = true; }, "registre gelé"],
    ["tête absente", () => { stored.rank = 1; stored.digest = "e".repeat(64); }, "reçu du rang 1 absent"],
    ["preview sans accès natif", () => { runtime({ context: "deploy-preview", published: false }); },
      "lecture native du registre impossible"],
  ])("%s : refuse sans aucune écriture possible", async (_case, arrange, reason) => {
    arrange();
    const script = (await readAdminRegisterRequalification())!;
    expect(script).toContain(reason);
    expect(script).not.toContain("qualify_memorial_deletion_register_v1");
    expect(script).not.toMatch(/^\s*(?:do|update|insert|delete)\b/im);
    expect(script.trim().split("\n").at(-1)).toMatch(/^select 'STOP — .* Prévenir le Chef 15\.' as resultat;$/);
  });

  it("refuse quand un reçu existe déjà au rang suivant", async () => {
    await nativeStore().set(`${epoch}/1`, receipt(1));
    const script = (await readAdminRegisterRequalification())!;
    expect(script).toContain("un reçu existe déjà au rang 1");
    expect(script).not.toContain("qualify_memorial_deletion_register_v1");
  });

  it("une reprise verrouillée ne lit rien", async () => {
    vi.stubEnv("CONTEXT", "production");
    const script = (await readAdminRegisterRequalification())!;
    expect(script).toContain("reprise verrouillée");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("déjà qualifié en accès natif : contrôle en lecture seule, sans jeton requis", async () => {
    stored.configuration = native();
    vi.stubEnv("HERITAGE_DELETION_BLOBS_TOKEN", "");
    const script = (await readAdminRegisterRequalification())!;
    expect(script).toContain("qualification native : déjà en place");
    expect(script).not.toContain("qualify_memorial_deletion_register_v1");
    expect(script).toContain("'OK — B3 : déjà qualifié en accès natif'");
  });
});
