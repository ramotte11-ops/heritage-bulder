import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const getStore = vi.hoisted(() => vi.fn());
vi.mock("@netlify/blobs", async (original) => {
  const real = await original<typeof import("@netlify/blobs")>();
  getStore.mockImplementation(real.getStore); // le banc local garde le vrai client
  return { ...real, getStore };
});

import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import { JournalReadOnlyError, PREMIUM_JOURNAL_STORE, premiumJournalStore } from "./blobs-store";
import { consumeKeyWithJournal } from "./key-consumption";
import { activationMemorialId, claimKeyPath, decodeClaim, readStrong, type JournalStore, type KeyRequest } from "./premium-journal";
import { consumeArgs, EngineContractError, supabasePremiumEngine, type RpcClient } from "./supabase-engine";

// S2 — adaptateurs de production, sans réseau : correspondance exacte avec
// les signatures du contrat S2-A §5 (fonctions Codex) et des fonctions
// admin existantes ; store `hommages` selon le modèle d'accès Chef 15.

const hex = "a".repeat(64);
const rpc = (responses: Record<string, { data: unknown; error: unknown }>) => {
  const calls: [string, Record<string, unknown>][] = [];
  const client: RpcClient = {
    rpc: async (name, args) => {
      calls.push([name, args]);
      return responses[name] ?? { data: null, error: { code: "PGRST202", message: "function not found" } };
    },
  };
  return { client, calls };
};

describe("S2 — adaptateur moteur Supabase (contrat §5)", () => {
  const op = randomUUID();
  const request: KeyRequest = { entitlementId: randomUUID(), keyHash: hex, ownerId: randomUUID(),
    target: { type: "activate", memorialType: "remembrance", skinId: "classic", skinVariant: "dawn" } };

  it("paramètres de consume_activation_key_v2 : hommage d'activation imposé, règle des dates transmise telle quelle", () => {
    expect(consumeArgs(op, request, { at: null, incident: null })).toEqual({ p_operation_id: op,
      p_entitlement_id: request.entitlementId, p_key_hash: hex, p_owner_id: request.ownerId, p_target: "activate",
      p_memorial_id: activationMemorialId(op), p_memorial_type: "remembrance", p_skin_id: "classic", p_skin_variant: "dawn",
      p_at: null, p_recovery_incident: null });
  });

  it("réponses du contrat traduites ; toute forme hors contrat lève (jamais lue comme un refus ou un succès)", async () => {
    const memorialId = activationMemorialId(op);
    const consumed = { kind: "consumed", result: "converted", memorial_id: memorialId, at: "2026-12-20T10:00:00.123456+00:00",
      first_published_at: null, complete_started_at: null, complete_until: null,
      operation: { operation_id: op, entitlement_id: request.entitlementId, key_hash: hex, owner_id: request.ownerId,
        target: "activate", memorial_id: memorialId, memorial_type: "remembrance", skin_id: "classic", skin_variant: "dawn" } };
    const { client } = rpc({ consume_activation_key_v2: { data: consumed, error: null } });
    expect(await supabasePremiumEngine(client).consumeKey(op, request, { at: null, incident: null })).toEqual({ kind: "consumed",
      result: "converted", memorialId, at: "2026-12-20T10:00:00.123456Z", term: null, operation: { operationId: op, request } });
    for (const data of [{ kind: "refused" }, { kind: "maybe" }, [consumed], { ...consumed, at: "never" }]) {
      const bad = rpc({ consume_activation_key_v2: { data, error: null } });
      await expect(supabasePremiumEngine(bad.client).consumeKey(op, request, { at: null, incident: null })).rejects.toThrow(EngineContractError);
    }
    const admin = rpc({ admin_premium_key_change_v1: { data: "not_available", error: null },
      upgrade_memorial_access_v1: { data: [{ outcome: "already_complete" }], error: null },
      read_entitlement_journal_state_v1: { data: [], error: null } });
    const engine = supabasePremiumEngine(admin.client);
    expect(await engine.mutateKey(request.entitlementId, request.ownerId, hex, null)).toBe("not_available");
    expect(await engine.revokeEntitlement(request.entitlementId, request.ownerId)).toBe("not_available");
    expect(await engine.upgradeAdmin(memorialId, request.ownerId, `admin:${op}`)).toBe("already_complete");
    expect(await engine.readEntitlement(request.entitlementId)).toBeNull();
    expect(admin.calls[0]).toEqual(["admin_premium_key_change_v1", { p_entitlement_id: request.entitlementId, p_admin_auth_user_id: request.ownerId,
      p_revoke: false, p_expected_key_hash: hex, p_next_key_hash: null, p_recovery_incident: null }]);
    expect(admin.calls[2][1]).toMatchObject({ p_source: "admin", p_external_reference: `admin:${op}` });
  });

  it("base sans la migration des cadeaux : les fonctions d'administration existantes sont appelées ; toute autre erreur lève", async () => {
    const missing = { data: null, error: { code: "PGRST202" } };
    const old = rpc({ admin_premium_key_change_v1: missing, admin_mutate_activation_key: { data: [{ outcome: "replaced" }], error: null },
      admin_revoke_entitlement: { data: [{ outcome: "revoked", blocking_status: null }], error: null } });
    const engine = supabasePremiumEngine(old.client);
    expect(await engine.mutateKey(request.entitlementId, request.ownerId, hex, null)).toBe("replaced");
    expect(old.calls[1]).toEqual(["admin_mutate_activation_key", { p_entitlement_id: request.entitlementId,
      p_admin_auth_user_id: request.ownerId, p_expected_activation_key_hash: hex, p_next_activation_key_hash: null }]);
    expect(await engine.revokeEntitlement(request.entitlementId, request.ownerId)).toBe("revoked");
    const broken = rpc({ admin_premium_key_change_v1: { data: null, error: { code: "08006" } } });
    await expect(supabasePremiumEngine(broken.client).revokeEntitlement(request.entitlementId, request.ownerId)).rejects.toThrow();
    expect(broken.calls).toHaveLength(1);
  });

  describe("fonctions Codex encore absentes en base", () => {
    let emulator: BlobsEmulator;
    beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
    afterAll(async () => { await emulator.stop(); });

    it("la clé reste réclamée (« nous vérifions »), jamais libérée ni consommée", async () => {
      const store = emulator.store(`journal-${randomUUID()}`) as unknown as JournalStore;
      const { client, calls } = rpc({});
      const deps = { store, engine: supabasePremiumEngine(client), now: () => new Date() };
      expect(await consumeKeyWithJournal(deps, request)).toEqual({ status: "verifying" });
      expect(decodeClaim((await readStrong(store, claimKeyPath(request.entitlementId)))!.data).state).toBe("pending");
      expect(calls.map(([name]) => name)).toEqual(["consume_activation_key_v2"]);
    });
  });
});

describe("S2 — store de production dans `hommages` (modèle Chef 15)", () => {
  const blobs = { set: vi.fn(async () => ({ modified: true, etag: "e1" })), getWithMetadata: vi.fn(async () => null),
    list: vi.fn(async () => ({ blobs: [{ key: "key/x", etag: "e" }], directories: [] })) };

  it("aucun accès vérifié : aucun store ; sinon store nommé, région eu-central-1, cohérence forte, site vérifié", async () => {
    getStore.mockReturnValueOnce(blobs);
    expect(premiumJournalStore(null)).toBeNull();
    const store = premiumJournalStore({ mode: "runtime", siteID: "site-hommages", token: "t", edgeURL: "https://edge.example",
      uncachedEdgeURL: "https://uncached.example", writable: true })!;
    expect(getStore).toHaveBeenCalledWith(expect.objectContaining({ name: PREMIUM_JOURNAL_STORE, siteID: "site-hommages",
      region: "eu-central-1", consistency: "strong", edgeURL: "https://edge.example" }));
    expect(await store.set("k", "v", { onlyIfNew: true })).toEqual({ modified: true, etag: "e1" });
    expect(await store.list({ prefix: "key/" })).toEqual({ blobs: [{ key: "key/x" }] });
  });

  it("déploiement non publié : lecture seule, aucune écriture n'atteint Blobs", async () => {
    getStore.mockReturnValueOnce(blobs);
    blobs.set.mockClear();
    const store = premiumJournalStore({ mode: "runtime", siteID: "s", token: "t", edgeURL: "https://e.example",
      uncachedEdgeURL: "https://u.example", writable: false })!;
    await expect(store.set("k", "v", { onlyIfNew: true })).rejects.toThrow(JournalReadOnlyError);
    expect(blobs.set).not.toHaveBeenCalled();
  });
});
