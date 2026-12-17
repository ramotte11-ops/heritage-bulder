import { mkdtemp, rm } from "node:fs/promises";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";
import { deletionDigest, emptyDeletionDigest, sealDeletionReceipt, signDeletionEvidence, verifyDeletionRestore,
  type DeletionReceipt } from "./deletion-ledger";
import { deletionRegisterConfiguration } from "./deletion-register-configuration";
import { netlifyDeletionRegister, operatorDeletionRegisterAccess, runtimeDeletionRegisterAccess,
  type NetlifyRuntime } from "./netlify-deletion-register";

// Real @netlify/blobs client against its official local emulator: no mock of
// the library. The emulator ignores regions, so it proves the client-side
// addressing (site, store, key, credentials, conditions), not the platform.
const site = "3f2b8a52-6c1e-4d7a-9e0b-1a2b3c4d5e6f";
const epoch = "9dc4284c-262b-4980-a56e-6634af22b31c";
const token = "emulator-credential";
const edge = "https://edge.blobs.invalid";
const uncached = "https://uncached.blobs.invalid";
let server: BlobsServer;
let directory: string;
let local: string;
const realFetch = globalThis.fetch;
const calls: string[] = [];

function context(blobs: Record<string, unknown> | null, deploy = { context: "production", published: true },
  siteId: string = site): NetlifyRuntime {
  const encoded = blobs === null ? undefined : Buffer.from(JSON.stringify(blobs)).toString("base64");
  return { env: { get: (name) => name === "NETLIFY_BLOBS_CONTEXT" ? encoded : undefined },
    context: { site: { id: siteId }, deploy } };
}
const injected = { siteID: site, token, edgeURL: edge, uncachedEdgeURL: uncached };
const env = { HERITAGE_DELETION_BLOBS_SITE: site };

function receipt(rank: number, previousDigest: string): DeletionReceipt {
  return { id: crypto.randomUUID(), memorialId: crypto.randomUUID(), slug: null,
    deletedAt: "2026-12-01T10:00:00.000Z", rank, previousDigest, videoRefs: [] };
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "heritage-blobs-"));
  server = new BlobsServer({ directory, token });
  ({ address: local } = await server.start());
  // Production endpoints are HTTPS; route them to the local emulator.
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push(String(input));
    const url = String(input).replace(uncached, local).replace(edge, local);
    if (url.startsWith("https://")) throw new Error(`Unexpected network call to ${url}`);
    return realFetch(url, init);
  });
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe("registre des suppressions — accès natif Netlify", () => {
  it("relit par l'accès runtime injecté, sans jeton stocké, la chaîne écrite par l'accès API historique", async () => {
    // Exactly the historical production call, aimed at the emulator's API.
    const legacy = getStore({ name: "heritage-deletion-register-v1", siteID: site, token, region: "eu-central-1",
      consistency: "strong", apiURL: local });
    const key = randomBytes(32);
    const first = sealDeletionReceipt(key, epoch, receipt(1, emptyDeletionDigest));
    const second = sealDeletionReceipt(key, epoch, receipt(2, deletionDigest(first)));
    await legacy.set(`${epoch}/1`, first, { onlyIfNew: true });
    await legacy.set(`${epoch}/2`, second, { onlyIfNew: true });

    expect(calls.filter((url) => url.includes("/api/v1/blobs/"))).toContain(
      `${local}/api/v1/blobs/${site}/site:heritage-deletion-register-v1/${epoch}/1?region=eu-central-1`);
    calls.length = 0;
    const access = runtimeDeletionRegisterAccess(env, context(injected));
    expect(access).toMatchObject({ mode: "runtime", siteID: site, writable: true });
    const runtime = netlifyDeletionRegister(env, undefined, access);
    expect(await runtime.read(epoch, 1)).toBe(first);
    expect(await runtime.read(epoch, 3)).toBeNull();
    // Strong reads use the uncached edge endpoint, pinned to the same region.
    expect(calls).toEqual([
      `${uncached}/region:eu-central-1/${site}/site:heritage-deletion-register-v1/${epoch}/1`,
      `${uncached}/region:eu-central-1/${site}/site:heritage-deletion-register-v1/${epoch}/3`,
    ]);

    // Recovery verification is unchanged over the runtime path.
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const incident = crypto.randomUUID();
    const cut = signDeletionEvidence(privateKey.export({ type: "pkcs8", format: "pem" }).toString(), "cut",
      { incident, epoch, rank: 2, digest: deletionDigest(second) });
    const verified = await verifyDeletionRestore(runtime, key, publicKey.export({ type: "spki", format: "pem" }).toString(),
      cut, incident);
    expect(verified.receipts.map((r) => r.envelope)).toEqual([first, second]);
  });

  it("conserve la création conditionnelle : un rang déjà écrit n'est jamais remplacé", async () => {
    const runtime = netlifyDeletionRegister(env, undefined, runtimeDeletionRegisterAccess(env, context(injected)));
    await runtime.add(epoch, 10, "original");
    await runtime.add(epoch, 10, "different");
    expect(await runtime.read(epoch, 10)).toBe("original");
  });

  it("n'autorise l'ajout qu'au déploiement de production publié", async () => {
    const locked = netlifyDeletionRegister(env, undefined,
      runtimeDeletionRegisterAccess(env, context(injected, { context: "production", published: false })));
    expect(await locked.read(epoch, 10)).toBe("original");
    await expect(locked.add(epoch, 11, "fixture")).rejects.toThrow("read-only");
    expect(await locked.read(epoch, 11)).toBeNull();
    for (const deploy of [{ context: "deploy-preview", published: false }, { context: "branch-deploy", published: false }]) {
      expect(runtimeDeletionRegisterAccess(env, context(injected, deploy))).toBeNull();
    }
  });

  it("refuse avant toute requête un autre site, un contexte incomplet ou un jeton stocké", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      expect(runtimeDeletionRegisterAccess(env, context(injected, undefined, crypto.randomUUID()))).toBeNull();
      expect(runtimeDeletionRegisterAccess(env, context({ ...injected, siteID: crypto.randomUUID() }))).toBeNull();
      expect(runtimeDeletionRegisterAccess(env, context({ ...injected, uncachedEdgeURL: undefined }))).toBeNull();
      expect(runtimeDeletionRegisterAccess(env, context({ ...injected, edgeURL: "http://edge.invalid" }))).toBeNull();
      expect(runtimeDeletionRegisterAccess(env, context(null))).toBeNull();
      expect(runtimeDeletionRegisterAccess({}, context(injected))).toBeNull();
      // A leftover stored token is never used by the hosted runtime.
      const leftover = { ...env, HERITAGE_DELETION_BLOBS_TOKEN: "stored-token" };
      expect(runtimeDeletionRegisterAccess(leftover, undefined, undefined)).toBeNull();
      expect(() => netlifyDeletionRegister(leftover, undefined, null)).toThrow("unavailable");
      expect(() => operatorDeletionRegisterAccess(leftover)).toThrow("Operator register access unavailable");
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
        realFetch(String(input).replace(uncached, local).replace(edge, local), init));
    }
  });

  it("garde l'accès opérateur explicite, limité au script de reprise", () => {
    expect(operatorDeletionRegisterAccess({ ...env, HERITAGE_RECOVERY_BLOBS_TOKEN: "incident-credential" }))
      .toEqual({ mode: "operator", siteID: site, token: "incident-credential", writable: true });
  });
});

describe("empreinte de configuration qualifiée", () => {
  const base = { HERITAGE_DELETION_REGISTER_EPOCH: epoch, HERITAGE_DELETION_RECEIPT_KEY: "a".repeat(64),
    HERITAGE_DELETION_BLOBS_SITE: site };

  it("ne dépend d'aucun jeton et lie époque, site et clé", () => {
    const digest = deletionRegisterConfiguration(base)?.digest;
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(deletionRegisterConfiguration({ ...base, HERITAGE_DELETION_BLOBS_TOKEN: "rotated" })?.digest).toBe(digest);
    for (const change of [{ HERITAGE_DELETION_REGISTER_EPOCH: crypto.randomUUID() },
      { HERITAGE_DELETION_BLOBS_SITE: crypto.randomUUID() }, { HERITAGE_DELETION_RECEIPT_KEY: "b".repeat(64) }]) {
      expect(deletionRegisterConfiguration({ ...base, ...change })?.digest).not.toBe(digest);
    }
    expect(deletionRegisterConfiguration({ ...base, HERITAGE_DELETION_BLOBS_SITE: "" })).toBeNull();
  });
});
