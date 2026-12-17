import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import { deletionDigest, emptyDeletionDigest, openDeletionReceipt } from "./deletion-ledger";
import { deletionRegisterConfiguration } from "./deletion-register-configuration";

// The family action (Next.js server handler) and the hourly media-sweep both
// resume through this function. Real @netlify/blobs against its official
// emulator; only PostgreSQL is replaced by a contract double.
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc }) }));
import { resumeNextMemorialDeletion } from "./server-deletion-register";

const site = "1a37a8ff-e8ca-4bf5-bb42-573319239635";
const epoch = "9dc4284c-262b-4980-a56e-6634af22b31c";
const operation = "a02536c2-9fb5-4db8-a50d-bc259abc1a37";
const memorial = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";
const token = "emulator-credential";
const edge = "https://edge.blobs.invalid";
const uncached = "https://uncached.blobs.invalid";
const realFetch = globalThis.fetch;
let server: BlobsServer;
let directory: string;
let local: string;
let sealed: string | null;

function runtime(deploy: { context: string; published: boolean }) {
  vi.stubEnv("NETLIFY_BLOBS_CONTEXT", Buffer.from(JSON.stringify(
    { siteID: site, token, edgeURL: edge, uncachedEdgeURL: uncached, deployID: "candidate" })).toString("base64"));
  vi.stubGlobal("Netlify", { env: { get: (name: string) => process.env[name] }, context: { site: { id: site }, deploy } });
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "heritage-register-"));
  server = new BlobsServer({ directory, token });
  ({ address: local } = await server.start());
});
afterAll(async () => {
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});
beforeEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    realFetch(String(input).replace(uncached, local).replace(edge, local), init));
  vi.stubEnv("HERITAGE_DELETION_REGISTER_EPOCH", epoch);
  vi.stubEnv("HERITAGE_DELETION_RECEIPT_KEY", "c".repeat(64));
  vi.stubEnv("HERITAGE_DELETION_BLOBS_SITE", site);
  sealed = null;
  rpc.mockReset();
  rpc.mockImplementation((name: string, args: Record<string, unknown>) => {
    const answer = (data: unknown) => ({ abortSignal: async () => ({ data, error: null }) });
    if (name === "claim_memorial_deletion_receipt_v2") {
      return answer({ id: operation, memorialId: memorial, slug: "a-la-memoire", deletedAt: "2026-12-17T10:00:00.000Z",
        rank: 1, previousDigest: emptyDeletionDigest, videoRefs: [], envelope: sealed });
    }
    if (name === "seal_memorial_deletion_receipt_v1") return answer(sealed ??= args.p_envelope as string);
    if (name === "finish_memorial_deletion_receipt_v2") return answer(true);
    return answer(null);
  });
});

describe("reprise d'une fermeture par l'accès natif", () => {
  it("le déploiement de production publié écrit, relit et finalise avec l'empreinte sans jeton", async () => {
    runtime({ context: "production", published: true });
    expect(await resumeNextMemorialDeletion()).toBe(operation);

    const stored = await getStore({ name: "heritage-deletion-register-v1", siteID: site, token, apiURL: local,
      region: "eu-central-1" }).get(`${epoch}/1`, { type: "text" });
    expect(stored).toBe(sealed);
    const configuration = deletionRegisterConfiguration()!;
    expect(openDeletionReceipt(configuration.key, epoch, 1, stored!).memorialId).toBe(memorial);
    expect(rpc).toHaveBeenCalledWith("claim_memorial_deletion_receipt_v2",
      { p_epoch: epoch, p_configuration: configuration.digest });
    expect(rpc).toHaveBeenCalledWith("finish_memorial_deletion_receipt_v2",
      { p_epoch: epoch, p_configuration: configuration.digest, p_id: operation, p_digest: deletionDigest(stored!) });
    expect(rpc).not.toHaveBeenCalledWith("record_memorial_deletion_receipt_failure_v1", expect.anything());
  });

  it("un autre contexte ne réclame rien : la demande reste intacte pour le déploiement publié", async () => {
    const contexts = [{ context: "production", published: false }, { context: "deploy-preview", published: false },
      { context: "branch-deploy", published: false }];
    for (const deploy of contexts) {
      runtime(deploy);
      await expect(resumeNextMemorialDeletion()).rejects.toThrow("unavailable for this deploy");
    }
    // Local or non-Netlify execution, even with a leftover stored token.
    vi.unstubAllGlobals();
    vi.stubEnv("NETLIFY_BLOBS_CONTEXT", "");
    vi.stubEnv("HERITAGE_DELETION_BLOBS_TOKEN", "stored-token");
    await expect(resumeNextMemorialDeletion()).rejects.toThrow("unavailable for this deploy");
    expect(rpc).not.toHaveBeenCalled();
  });
});
