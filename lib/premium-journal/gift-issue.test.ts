import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import { changeGift, issueGift } from "./gift-issue";
import { consumeKeyWithJournal, type KeyConsumptionDeps } from "./key-consumption";
import {
  claimKeyPath, decodeClaim, decodeGift, decodeGiftIntent, giftIntentPath, giftPath, giftRightId, readStrong, type JournalStore,
} from "./premium-journal";
import { recentDays, recoverJournal } from "./recovery";
import { FakePremiumEngine } from "./testing/fake-engine";
import { giftJournal } from "./wiring";

// Cadeaux Premium et journal, contre le vrai client @netlify/blobs (banc
// local) et le double du moteur. Le moteur SQL réel : sql-integration.test.ts.
let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

const now = () => new Date("2026-12-25T10:00:00.000Z");
const hash = () => createHash("sha256").update(randomUUID()).digest("hex");
function setup(options: Parameters<BlobsEmulator["store"]>[1] = {}) {
  const store = emulator.store(`gift-${randomUUID()}`, options) as unknown as JournalStore;
  const engine = new FakePremiumEngine(now);
  const deps: KeyConsumptionDeps = { store, engine, now };
  const request = { operationId: randomUUID(), adminUserId: randomUUID(), offerId: "intemporel", keyHash: hash() };
  const giftId = giftRightId(request.operationId);
  return { store, engine, deps, request, giftId, routine: () => recoverJournal(deps, recentDays(now(), 35)),
    change: (nextKeyHash: string | null) => changeGift(deps, { giftId, adminOp: randomUUID(), adminUserId: randomUUID(), nextKeyHash }) };
}

describe("cadeau Premium et journal indépendant", () => {
  it("écrit l'intention avant le moteur, la preuve après, et jamais autre chose qu'une empreinte", async () => {
    const t = setup();
    const original = t.engine.issueGift.bind(t.engine);
    let before: string | null = null;
    t.engine.issueGift = async (...args) => {
      before = (await readStrong(t.store, giftIntentPath(t.request.operationId)))?.data ?? null;
      expect(await readStrong(t.store, giftPath(t.giftId))).toBeNull();
      return original(...args);
    };
    expect(await issueGift(t.deps, t.request)).toEqual({ status: "issued", giftId: t.giftId, keyHash: t.request.keyHash,
      expiresAt: "2027-12-25T10:00:00.000000Z" });
    expect(decodeGiftIntent(before!)).toMatchObject({ ...t.request, giftId: t.giftId });
    expect(decodeGift((await readStrong(t.store, giftPath(t.giftId)))!.data)).toEqual({ version: 1, kind: "gift", giftId: t.giftId,
      policyVersion: 1, at: "2026-12-25T10:00:00.000000Z", expiresAt: "2027-12-25T10:00:00.000000Z" });
  });

  it("n'écrit rien si la base ne répond pas, et ne confirme rien si le journal ne répond pas", async () => {
    const down = setup();
    down.engine.readGift = async () => { throw new Error("down"); };
    expect(await issueGift(down.deps, down.request)).toEqual({ status: "verifying" });
    expect(await readStrong(down.store, giftIntentPath(down.request.operationId))).toBeNull();

    const silent = setup({ faults: [{ kind: "502", method: "GET" }], loseEveryWriteResponse: true });
    const status = await issueGift(silent.deps, silent.request);
    // Une écriture relue est une preuve, même si sa réponse s'est perdue.
    expect(["issued", "verifying"]).toContain(status.status);
    if (status.status === "verifying") expect(silent.engine.state.gifts.size).toBeLessThanOrEqual(1);
  });

  it.each(["before-commit", "after-commit"] as const)("panne %s : la demande renvoyée ou la reprise termine le même cadeau", async (fault) => {
    for (const finish of ["retry", "routine"] as const) {
      const t = setup();
      t.engine.faults.push(fault);
      expect(await issueGift(t.deps, t.request)).toEqual({ status: "verifying" });
      if (finish === "routine") expect((await t.routine()).resumed).toEqual([{ path: giftIntentPath(t.request.operationId), status: "issued" }]);
      // La clé d'une nouvelle tentative n'est jamais celle du cadeau.
      const again = await issueGift(t.deps, { ...t.request, keyHash: hash() });
      expect(again).toMatchObject({ status: "issued", keyHash: t.request.keyHash });
      expect(t.engine.state.gifts.size).toBe(1);
      expect(await t.routine()).toMatchObject({ resumed: [], anomalies: [], unresolved: [] });
    }
  });

  it("refuse la même demande au nom d'une autre personne", async () => {
    const t = setup();
    await issueGift(t.deps, t.request);
    expect((await issueGift(t.deps, { ...t.request, adminUserId: randomUUID() })).status).toBe("anomaly");
  });

  it("signale un cadeau absent en routine, le recrée à sa date pendant un incident, avant sa clé", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    await issueGift(t.deps, t.request);
    const next = hash();
    expect(await t.change(next)).toEqual({ status: "applied" });
    t.engine.restore(before);
    expect((await t.routine()).anomalies.map((a) => a.path)).toContain(giftIntentPath(t.request.operationId));
    const report = await recoverJournal(t.deps, recentDays(now(), 35), { kind: "incident", incident: randomUUID(), deletedMemorials: new Set() });
    expect(report).toMatchObject({ anomalies: [], restored: [giftIntentPath(t.request.operationId), claimKeyPath(t.giftId)] });
    expect(t.engine.state.keys.get(t.giftId)).toMatchObject({ hash: next, status: "available" });
  });

  it("remplacement et révocation : ancienne clé refusée, action interrompue terminée, cadeau inconnu refusé", async () => {
    const t = setup();
    await issueGift(t.deps, t.request);
    t.engine.faults.push("after-commit");
    expect(await t.change(hash())).toEqual({ status: "verifying" });
    const next = hash();
    expect(await t.change(next)).toEqual({ status: "applied" });
    const use = (keyHash: string) => consumeKeyWithJournal(t.deps, { entitlementId: t.giftId, keyHash, ownerId: randomUUID(),
      target: { type: "activate", memorialType: "person", skinId: "intemporel", skinVariant: "light" } });
    expect(await use(t.request.keyHash)).toEqual({ status: "refused", reason: "activation_key_superseded" });
    expect(await t.change(null)).toEqual({ status: "applied" });
    expect(decodeClaim((await readStrong(t.store, claimKeyPath(t.giftId)))!.data).state).toBe("revoked");
    expect(await use(next)).toEqual({ status: "refused", reason: "entitlement_not_available:revoked" });
    expect(await changeGift(t.deps, { giftId: randomUUID(), adminOp: randomUUID(), adminUserId: randomUUID(), nextKeyHash: null }))
      .toEqual({ status: "refused", reason: "not_found" });
  });

  it("aucune action sans journal en service, activé, hors restauration", async () => {
    const { deps } = setup();
    const gate = { deps, trafficAllowed: () => true, activated: async () => true };
    expect(await giftJournal(gate)).toBe(deps);
    for (const closed of [null, { ...gate, deps: null }, { ...gate, trafficAllowed: () => false }, { ...gate, activated: async () => false }]) {
      expect(await giftJournal(closed)).toBeNull();
    }
  });
});
