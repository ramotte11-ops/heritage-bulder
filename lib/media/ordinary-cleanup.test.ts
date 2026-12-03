import { generateKeyPairSync } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { createMuxApi } from "@/lib/memorial/video/hosting/mux-api";
import { signDeletionEvidence } from "@/lib/owner/deletion-ledger";
import { OrdinaryCleanupRefused, runOrdinaryCleanup, withStorageDeleteAcknowledgement } from "./ordinary-cleanup";
import { cleanupScopeSha256, ordinaryCleanupProof, verifyOrdinaryCleanupProof } from "./ordinary-cleanup-proof.mjs";

const id = "40fd09c8-1c3e-4461-ba29-30278ca28909";
const target = { videoId: id, operation: "mux-delete-asset" as const, resources: ["fixture-mux"] as [string] };
const { privateKey, publicKey } = generateKeyPairSync("ed25519", {
  privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" },
});

function database() {
  const rpc = vi.fn(async (name: string) => ({
    data: name === "begin_ordinary_memorial_cleanup_v2" ? id : name === "finish_ordinary_memorial_cleanup_v2",
    error: null,
  }));
  return { rpc, client: { rpc } as unknown as SupabaseClient };
}

it.each(["terminal", "refused"] as const)("releases the admission for a %s response", async (outcome) => {
  const { client, rpc } = database();
  const request = runOrdinaryCleanup(client, target, async () => {
    if (outcome === "refused") throw new OrdinaryCleanupRefused("provider refused");
  });
  if (outcome === "refused") await expect(request).rejects.toBeInstanceOf(OrdinaryCleanupRefused);
  else await expect(request).resolves.toBe(true);
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([
    "begin_ordinary_memorial_cleanup_v2", "finish_ordinary_memorial_cleanup_v2",
  ]);
});

it.each(["AbortError", "TypeError"])("keeps Mux admission after %s without acknowledging remote cessation", async (name) => {
  const { client, rpc } = database();
  const fetcher = vi.fn(async () => { throw Object.assign(new Error("response lost"), { name }); });
  const mux = createMuxApi({ tokenId: "fixture", tokenSecret: "fixture", fetch: fetcher, confirmOrdinaryCleanup: true });
  await expect(runOrdinaryCleanup(client, target, () => mux.deleteAsset(target.resources[0]))).rejects.toMatchObject({ httpStatus: null });
  expect(fetcher).toHaveBeenCalledOnce();
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([
    "begin_ordinary_memorial_cleanup_v2", "mark_ordinary_memorial_cleanup_uncertain_v1",
  ]);
});

it("keeps the in-flight admission until acknowledgement, including when a worker disappears before recording uncertainty", async () => {
  const { client, rpc } = database();
  let resolve!: () => void;
  const remote = new Promise<void>((complete) => { resolve = complete; });
  const dispatched = vi.fn(() => remote);
  const request = runOrdinaryCleanup(client, target, dispatched);
  await Promise.resolve();
  expect(dispatched).toHaveBeenCalledOnce();
  expect(rpc.mock.calls).toEqual([["begin_ordinary_memorial_cleanup_v2", expect.any(Object)]]);
  resolve();
  await expect(request).resolves.toBe(true);
});

it("retains an admission when writing the uncertain marker also fails", async () => {
  const { client, rpc } = database();
  rpc.mockImplementationOnce(async () => ({ data: id, error: null }));
  rpc.mockRejectedValueOnce(new Error("database response lost"));
  await expect(runOrdinaryCleanup(client, target, async () => { throw new Error("provider timed out"); })).rejects.toThrow("provider timed out");
  expect(rpc.mock.calls.map(([name]) => name)).toEqual([
    "begin_ordinary_memorial_cleanup_v2", "mark_ordinary_memorial_cleanup_uncertain_v1",
  ]);
});

it("does not let Storage's SDK erase a nonterminal successful HTTP status", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([], { status: 202 }))
    .mockResolvedValueOnce(Response.json([], { status: 200 }));
  const guarded = withStorageDeleteAcknowledgement(fetcher, "memorial-media");
  const address = "https://fixture.example/storage/v1/object/memorial-media";
  await expect(guarded(address, { method: "DELETE" })).rejects.toThrow("completion unconfirmed");
  await expect(guarded(address, { method: "DELETE" })).resolves.toMatchObject({ status: 200 });
});

it("classifies Mux acceptance, documented refusal, and terminal cancellation distinctly", async () => {
  const { client, rpc } = database();
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({}, { status: 202 }))
    .mockResolvedValueOnce(Response.json({}, { status: 429, headers: { "x-ratelimit-remaining": "0" } }))
    .mockResolvedValueOnce(Response.json({ data: { id: "fixture-upload", status: "cancelled" } }));
  const mux = createMuxApi({ tokenId: "fixture", tokenSecret: "fixture", fetch: fetcher, confirmOrdinaryCleanup: true });
  await expect(runOrdinaryCleanup(client, target, () => mux.deleteAsset("fixture-mux"))).rejects.toMatchObject({ httpStatus: 202 });
  expect(rpc.mock.lastCall?.[0]).toBe("mark_ordinary_memorial_cleanup_uncertain_v1");
  await expect(runOrdinaryCleanup(client, target, () => mux.deleteAsset("fixture-mux"))).rejects.toBeInstanceOf(OrdinaryCleanupRefused);
  expect(rpc.mock.lastCall?.[0]).toBe("finish_ordinary_memorial_cleanup_v2");
  await expect(runOrdinaryCleanup(client, { ...target, operation: "mux-cancel-upload", resources: ["fixture-upload"] },
    () => mux.cancelUpload("fixture-upload"))).resolves.toBe(true);
  expect(rpc.mock.lastCall?.[0]).toBe("finish_ordinary_memorial_cleanup_v2");
});

it.each(["storage-remove", "mux-delete-asset"])("requires an Ed25519 attestation bound to the exact %s evidence and admission", (operation) => {
  const admission = { id, operation, resources: ["fixture-resource"] };
  const project = "https://fixture.supabase.co";
  const evidence = { target: project, execution: id, scopeSha256: cleanupScopeSha256(admission),
    executionQuiesced: true, result: "terminal", providerEvidence: "fixture confirms the exact request finished" };
  const bytes = Buffer.from(JSON.stringify(evidence));
  const proof = ordinaryCleanupProof(project, admission, bytes);
  const token = signDeletionEvidence(privateKey, "ordinary-cleanup", proof);
  expect(verifyOrdinaryCleanupProof(publicKey, token, project, admission, bytes)).toEqual(proof);
  expect(() => verifyOrdinaryCleanupProof(publicKey, token, project, { ...admission, resources: ["other"] }, bytes)).toThrow();
  expect(() => verifyOrdinaryCleanupProof(publicKey, token, "https://other.supabase.co", admission, bytes)).toThrow();
  expect(() => verifyOrdinaryCleanupProof(publicKey, token, project, admission, Buffer.from(JSON.stringify({
    ...evidence, providerEvidence: "evidence altered after signing",
  })))).toThrow();
  expect(() => ordinaryCleanupProof(project, admission, Buffer.from(JSON.stringify({ ...evidence, executionQuiesced: false })))).toThrow();
  expect(() => verifyOrdinaryCleanupProof(publicKey, signDeletionEvidence(privateKey, "release", proof), project, admission, bytes)).toThrow();
});

it.each([
  { memorialId: id, operation: "storage-remove" as const, resources: ["fixture-photo"] },
  target,
])("blocks closure until delayed effect is attested and resolved for $operation", async (cleanupTarget) => {
  const project = "https://fixture.supabase.co";
  const admission = { id, ...cleanupTarget };
  let retained = false;
  let uncertain = false;
  let settledRemotely = false;
  const database = {
    async rpc(name: string) {
      if (name === "begin_ordinary_memorial_cleanup_v2") {
        retained = true;
        return { data: id, error: null };
      }
      if (name === "mark_ordinary_memorial_cleanup_uncertain_v1") uncertain = true;
      if (name === "finish_ordinary_memorial_cleanup_v2") retained = false;
      return { data: true, error: null };
    },
  };
  let finishRemotely!: () => void;
  const remoteProcessing = new Promise<void>((complete) => { finishRemotely = complete; })
    .then(() => { settledRemotely = true; });
  const providerRequest = vi.fn(async () => { throw new DOMException("response lost after dispatch", "AbortError"); });
  await expect(runOrdinaryCleanup(database as unknown as SupabaseClient, cleanupTarget, providerRequest)).rejects.toMatchObject({ name: "AbortError" });
  expect(providerRequest).toHaveBeenCalledOnce();
  const prepare = () => retained ? "unavailable" : "pending";
  expect(uncertain).toBe(true);
  expect(prepare()).toBe("unavailable");
  expect(settledRemotely).toBe(false);
  finishRemotely();
  await remoteProcessing;
  expect(prepare()).toBe("unavailable");
  const evidence = Buffer.from(JSON.stringify({ target: project, execution: id, scopeSha256: cleanupScopeSha256(admission),
    executionQuiesced: true, result: "terminal", providerEvidence: settledRemotely ? "provider confirmed completion" : "" }));
  const token = signDeletionEvidence(privateKey, "ordinary-cleanup", ordinaryCleanupProof(project, admission, evidence));
  expect(verifyOrdinaryCleanupProof(publicKey, token, project, admission, evidence).result).toBe("terminal");
  retained = false;
  expect(prepare()).toBe("pending");
});
