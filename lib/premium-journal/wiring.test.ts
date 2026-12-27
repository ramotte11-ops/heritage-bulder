import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import type { EntitlementRepository } from "@/lib/adapters/entitlement-repository";
import type { AdminEntitlementRepository } from "@/lib/adapters/admin-entitlement-repository";
import { replaceEntitlementActivationKeyAsAdmin } from "@/lib/admin/admin-mutations";
import type { PremiumKeyConversionPort } from "@/lib/entitlement/premium-key-conversion";
import { consumeKeyWithJournal, type KeyConsumptionDeps } from "./key-consumption";
import {
  activationMemorialId, canonicalTimestamp, claimKeyPath, decodeClaim, decodeGrant, grantPath,
  readStrong, termPath, type JournalStore,
} from "./premium-journal";
import { exportInitialJournal, sweepRecentJournal, type PremiumReadModel } from "./journal-export";
import { anomalySubject } from "./runtime";
import { FakePremiumEngine } from "./testing/fake-engine";
import { memoryJournalStore } from "./testing/memory-store";
import {
  derivedAdminOp, journaledAdminEntitlementRepository, journaledEntitlementRepository, journaledKeyConversionPort,
  journalPublicationTerm, PremiumJournalUnavailableError, stripeGrantJournal, type JournalGate,
} from "./wiring";

// S2 raccordement — les décorateurs posés sur les chemins existants
// (activation, conversion, administration, Stripe, publication) et l'export
// initial, contre le vrai client @netlify/blobs (banc local) et le double du
// moteur conforme au contrat S2-A §5. Le vrai moteur SQL est qualifié par
// scripts/db/premium-journal-integration.sh.

let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const now = () => new Date("2026-12-21T10:00:00.000Z");

function setup(options: Parameters<BlobsEmulator["store"]>[1] = {}) {
  const store = emulator.store(`wiring-${randomUUID()}`, options) as unknown as JournalStore;
  const engine = new FakePremiumEngine(now);
  const deps: KeyConsumptionDeps = { store, engine, now };
  let open = true;
  let activated = true;
  const gate: JournalGate = { deps, trafficAllowed: () => open, activated: async () => activated };
  const entitlementId = randomUUID();
  const ownerId = randomUUID();
  const keyHash = hash(entitlementId);
  engine.addKey(entitlementId, keyHash);
  const claimOf = async () => {
    const stored = await readStrong(store, claimKeyPath(entitlementId));
    return stored === null ? null : decodeClaim(stored.data);
  };
  return { store, engine, deps, gate, lock: () => { open = false; }, deactivate: () => { activated = false; }, entitlementId, ownerId, keyHash, claimOf };
}

const neverCalled = new Proxy({}, { get: (_t, name) => () => { throw new Error(`base.${String(name)} must not be called`); } });

describe("S2 — activation (`/activate`)", () => {
  const input = (t: ReturnType<typeof setup>) => ({ entitlementId: t.entitlementId, expectedActivationKeyHash: t.keyHash,
    ownerId: t.ownerId, memorialType: "person", skinId: "intemporel", skinVariant: "light" }) as Parameters<
    EntitlementRepository["redeemWithActivationKey"]>[0];

  it("consommation par le journal, hommage d'activation dérivé ; les autres lectures restent celles du dépôt existant", async () => {
    const t = setup();
    const base = { findById: async (id: string) => ({ id }) } as unknown as EntitlementRepository;
    const repo = journaledEntitlementRepository(base, t.gate);
    const outcome = await repo.redeemWithActivationKey(input(t));
    expect(outcome.status).toBe("redeemed");
    const claim = await t.claimOf();
    expect(claim).toMatchObject({ state: "consumed" });
    expect(outcome).toEqual({ status: "redeemed", memorialId: activationMemorialId((claim as { operationId: string }).operationId) });
    expect(await repo.findById("x")).toEqual({ id: "x" });
    expect(await repo.redeemWithActivationKey(input(t))).toEqual(outcome);
    expect(t.engine.consumptions).toBe(1);
  });

  it("portail de restauration fermé ou journal non inscriptible : « nous vérifions », rien n'est réclamé ni consommé", async () => {
    const t = setup();
    t.lock();
    expect(await journaledEntitlementRepository(neverCalled as EntitlementRepository, t.gate)
      .redeemWithActivationKey(input(t))).toEqual({ status: "pendingConfirmation" });
    expect(await journaledEntitlementRepository(neverCalled as EntitlementRepository, { deps: null, trafficAllowed: () => true, activated: async () => true })
      .redeemWithActivationKey(input(t))).toEqual({ status: "pendingConfirmation" });
    expect(await t.claimOf()).toBeNull();
    expect(t.engine.consumptions).toBe(0);
  });

  it("mise en service non attestée (export absent, invalide ou révoqué) : rien n'est réclamé, consommé ni attribué", async () => {
    const t = setup();
    t.deactivate();
    expect(await journaledEntitlementRepository(neverCalled as EntitlementRepository, t.gate)
      .redeemWithActivationKey(input(t))).toEqual({ status: "pendingConfirmation" });
    await expect(journaledAdminEntitlementRepository(neverCalled as AdminEntitlementRepository, t.gate)
      .revokeEntitlement({ entitlementId: t.entitlementId, adminAuthUserId: randomUUID() })).rejects.toThrow(PremiumJournalUnavailableError);
    expect(await stripeGrantJournal(t.gate, async () => {})("cs_test_inactive")).toBe(false);
    expect(await t.claimOf()).toBeNull();
    expect(t.engine.consumptions).toBe(0);
    expect(t.engine.state.keys.get(t.entitlementId)!.status).toBe("available");
  });

  it("réponse perdue du moteur : jamais un échec définitif ; la même demande confirme sans seconde consommation", async () => {
    const t = setup();
    const repo = journaledEntitlementRepository(neverCalled as EntitlementRepository, t.gate);
    t.engine.faults.push("after-commit");
    const first = await repo.redeemWithActivationKey(input(t));
    expect(["redeemed", "pendingConfirmation"]).toContain(first.status);
    expect((await repo.redeemWithActivationKey(input(t))).status).toBe("redeemed");
    expect(t.engine.consumptions).toBe(1);
  });

  it("clé remplacée : refus fermé traduit, la clé est libérée", async () => {
    const t = setup();
    const outcome = await journaledEntitlementRepository(neverCalled as EntitlementRepository, t.gate)
      .redeemWithActivationKey({ ...input(t), expectedActivationKeyHash: hash("other") });
    expect(outcome).toEqual({ status: "activationKeySuperseded" });
    expect(await t.claimOf()).toMatchObject({ state: "released", reason: "activation_key_superseded" });
  });
});

describe("S2 — conversion par clé (« J'ai une clé »)", () => {
  function port(t: ReturnType<typeof setup>, memorialId: string) {
    const previews: string[] = [];
    const base: PremiumKeyConversionPort = {
      async preview() {
        const m = t.engine.state.memorials.get(memorialId)!;
        previews.push(m.level);
        return m.level === "complet" ? { outcome: "already_premium", state: { level: "complet" } }
          : { outcome: "eligible", state: { level: "avis" } };
      },
      convert: () => { throw new Error("the legacy conversion must not run"); },
    };
    return { base, previews, wrapped: journaledKeyConversionPort(base, async (h) => (h === t.keyHash ? t.entitlementId : null), t.gate) };
  }
  const req = (t: ReturnType<typeof setup>, memorialId: string) =>
    ({ ownerId: t.ownerId, authUserId: t.ownerId, memorialId, keyHash: t.keyHash, attemptId: randomUUID() });

  it("éligible : convertie par le moteur commun, état relu ; clé inconnue : key_invalid sans rien réclamer", async () => {
    const t = setup();
    const memorialId = randomUUID();
    t.engine.addMemorial(memorialId, t.ownerId);
    const p = port(t, memorialId);
    expect(await p.wrapped.convert(req(t, memorialId))).toEqual({ outcome: "converted", state: { level: "complet" } });
    expect(await p.wrapped.convert({ ...req(t, memorialId), keyHash: hash("unknown") })).toEqual({ outcome: "key_invalid" });
    expect(t.engine.consumptions).toBe(1);
  });

  it("réponse perdue : la reprise confirme la conversion déjà soldée sans repasser par la prévisualisation", async () => {
    const t = setup();
    const memorialId = randomUUID();
    t.engine.addMemorial(memorialId, t.ownerId);
    const p = port(t, memorialId);
    t.engine.faults.push("after-commit");
    await p.wrapped.convert(req(t, memorialId)).catch((error: unknown) => {
      expect(error).toBeInstanceOf(PremiumJournalUnavailableError);
    });
    expect(await p.wrapped.convert(req(t, memorialId))).toEqual({ outcome: "converted", state: { level: "complet" } });
    expect(t.engine.consumptions).toBe(1);
  });

  it("prévisualisation non éligible : sa réponse est rendue telle quelle, rien n'est réclamé ; portail fermé : indisponible", async () => {
    const t = setup();
    const memorialId = randomUUID();
    t.engine.addMemorial(memorialId, t.ownerId, "complet");
    const p = port(t, memorialId);
    expect(await p.wrapped.convert(req(t, memorialId))).toEqual({ outcome: "already_premium", state: { level: "complet" } });
    expect(await t.claimOf()).toBeNull();
    t.lock();
    await expect(p.wrapped.convert(req(t, memorialId))).rejects.toThrow(PremiumJournalUnavailableError);
  });

  it("hommage d'un autre propriétaire : refus fermé target_not_eligible → refused, clé libérée", async () => {
    const t = setup();
    const memorialId = randomUUID();
    t.engine.addMemorial(memorialId, randomUUID());
    expect(await port(t, memorialId).wrapped.convert(req(t, memorialId))).toEqual({ outcome: "refused" });
    expect(await t.claimOf()).toMatchObject({ state: "released", reason: "target_not_eligible" });
  });
});

describe("S2 — administration des clés", () => {
  const admin = randomUUID();

  it("remplacement : opération admin dérivée stable, réponse perdue reprise sans faux « même clé »", async () => {
    const t = setup();
    const repo = journaledAdminEntitlementRepository(neverCalled as AdminEntitlementRepository, t.gate);
    const next = hash("next");
    t.engine.faults.push("after-commit");
    await repo.mutateActivationKey({ entitlementId: t.entitlementId, nextActivationKeyHash: next, adminAuthUserId: admin })
      .catch((error: unknown) => expect(error).toBeInstanceOf(PremiumJournalUnavailableError));
    expect(t.engine.state.keys.get(t.entitlementId)!.hash).toBe(next);
    expect(await repo.mutateActivationKey({ entitlementId: t.entitlementId, nextActivationKeyHash: next, adminAuthUserId: admin }))
      .toEqual({ status: "replaced" });
    expect(await t.claimOf()).toMatchObject({ state: "rekeyed", keyHash: next,
      adminOp: derivedAdminOp("key", t.entitlementId, t.keyHash, next) });
    expect(await repo.mutateActivationKey({ entitlementId: t.entitlementId, nextActivationKeyHash: next, adminAuthUserId: admin }))
      .toEqual({ status: "replaced" });
  });

  it("R-1 — droit sans clé : clé posée par le chemin admin complet, consommable une fois ; invalidation sans objet", async () => {
    const t = setup();
    t.engine.addKey(t.entitlementId, null);
    const repo = journaledAdminEntitlementRepository(neverCalled as AdminEntitlementRepository, t.gate);
    expect(await repo.mutateActivationKey({ entitlementId: t.entitlementId, nextActivationKeyHash: null, adminAuthUserId: admin }))
      .toEqual({ status: "noActivationKey" });
    expect(await t.claimOf()).toBeNull();

    const replaced = await replaceEntitlementActivationKeyAsAdmin({ adminEntitlementRepository: repo },
      { entitlementId: t.entitlementId, adminAuthUserId: admin });
    expect(replaced).toMatchObject({ status: "replaced", rawActivationKey: expect.any(String) });
    const current = t.engine.state.keys.get(t.entitlementId)!.hash!;
    expect(await t.claimOf()).toMatchObject({ state: "rekeyed", keyHash: current });
    const redeem = (ownerId: string) => journaledEntitlementRepository(neverCalled as EntitlementRepository, t.gate)
      .redeemWithActivationKey({ entitlementId: t.entitlementId, expectedActivationKeyHash: current, ownerId,
        memorialType: "person", skinId: "intemporel", skinVariant: "light" } as Parameters<EntitlementRepository["redeemWithActivationKey"]>[0]);
    expect((await redeem(t.ownerId)).status).toBe("redeemed");
    expect((await redeem(randomUUID())).status).not.toBe("redeemed");
    expect(t.engine.consumptions).toBe(1);
  });

  it("R-1 — droit sans clé : réponse perdue reprise ; clé invalidée puis reposée, l'ancienne reste refusée", async () => {
    const t = setup();
    t.engine.addKey(t.entitlementId, null);
    const repo = journaledAdminEntitlementRepository(neverCalled as AdminEntitlementRepository, t.gate);
    const [first, second] = [hash("first"), hash("second")];
    const change = (nextActivationKeyHash: string | null) =>
      repo.mutateActivationKey({ entitlementId: t.entitlementId, nextActivationKeyHash, adminAuthUserId: admin });
    t.engine.faults.push("after-commit");
    await expect(change(first)).rejects.toThrow(PremiumJournalUnavailableError);
    expect(await change(first)).toEqual({ status: "replaced" });
    expect(await change(null)).toEqual({ status: "invalidated" });
    expect(await change(second)).toEqual({ status: "replaced" });
    expect(await t.claimOf()).toMatchObject({ state: "rekeyed", keyHash: second });
    // Une ancienne clé remise en base (restauration) reste refusée par la garde du journal.
    t.engine.addKey(t.entitlementId, first);
    expect(await consumeKeyWithJournal(t.deps, { entitlementId: t.entitlementId, keyHash: first, ownerId: t.ownerId,
      target: { type: "activate", memorialType: "person", skinId: "intemporel", skinVariant: "light" } }))
      .toEqual({ status: "refused", reason: "activation_key_superseded" });
  });

  it("révocation puis rejeu idempotent ; droit inconnu ; portail fermé : rien n'est modifié", async () => {
    const t = setup();
    const repo = journaledAdminEntitlementRepository(neverCalled as AdminEntitlementRepository, t.gate);
    expect(await repo.revokeEntitlement({ entitlementId: t.entitlementId, adminAuthUserId: admin })).toEqual({ status: "revoked" });
    expect(await repo.revokeEntitlement({ entitlementId: t.entitlementId, adminAuthUserId: admin })).toEqual({ status: "revoked" });
    expect(t.engine.state.keys.get(t.entitlementId)!.status).toBe("revoked");
    expect(await repo.mutateActivationKey({ entitlementId: randomUUID(), nextActivationKeyHash: null, adminAuthUserId: admin }))
      .toEqual({ status: "notFound" });

    const u = setup();
    u.lock();
    await expect(journaledAdminEntitlementRepository(neverCalled as AdminEntitlementRepository, u.gate)
      .revokeEntitlement({ entitlementId: u.entitlementId, adminAuthUserId: admin })).rejects.toThrow(PremiumJournalUnavailableError);
    expect(u.engine.state.keys.get(u.entitlementId)!.status).toBe("available");
  });
});

describe("S2 — attribution Stripe et première publication", () => {
  it("attribution relue puis journalisée ; absente en base ou journal indisponible : l'événement sera repris", async () => {
    const t = setup();
    const memorialId = randomUUID();
    t.engine.addMemorial(memorialId, t.ownerId, "avis", canonicalTimestamp(now().toISOString()));
    const anomalies: string[] = [];
    const after = stripeGrantJournal(t.gate, async (path) => { anomalies.push(path); });
    expect(await after("cs_test_missing")).toBe(false);
    await t.engine.grant("direct_payment", "stripe:cs_test_1", memorialId);
    expect(await after("cs_test_1")).toBe(true);
    expect(await after("cs_test_1")).toBe(true);
    const grant = decodeGrant((await readStrong(t.store, grantPath("direct_payment", "stripe:cs_test_1")))!.data);
    expect(grant).toMatchObject({ memorialId, ownerId: t.ownerId, term: { completeStartedAt: canonicalTimestamp(now().toISOString()) } });
    expect(await stripeGrantJournal({ deps: null, trafficAllowed: () => true, activated: async () => true }, async () => {})("cs_test_1")).toBe(false);
    expect(anomalies).toEqual([]);
  });

  it("QG-QUAL-01 — événement relu après la première publication : même attribution, aucune fausse anomalie", async () => {
    const t = setup();
    const memorialId = randomUUID();
    t.engine.addMemorial(memorialId, t.ownerId);
    const anomalies: string[] = [];
    const after = stripeGrantJournal(t.gate, async (path) => { anomalies.push(path); });
    await t.engine.grant("direct_payment", "stripe:cs_test_1", memorialId);
    expect(await after("cs_test_1")).toBe(true);
    const path = grantPath("direct_payment", "stripe:cs_test_1");
    const written = (await readStrong(t.store, path))!.data;
    expect(decodeGrant(written).term).toBeNull();
    t.engine.publish(memorialId);
    expect(t.engine.state.memorials.get(memorialId)!.term).not.toBeNull();
    // Un remboursement partiel ou un événement répété par Stripe relit la session.
    expect(await after("cs_test_1")).toBe(true);
    expect(anomalies).toEqual([]);
    expect((await readStrong(t.store, path))!.data).toBe(written);
  });

  it("échéance de la première publication journalisée ; lecture en échec : sans effet sur la publication", async () => {
    const t = setup();
    const term = { firstPublishedAt: "2026-12-21T09:00:00.123456Z", completeStartedAt: "2026-12-21T09:00:00.123456Z",
      completeUntil: "2036-12-21T09:00:00.123456Z" };
    const m1 = randomUUID();
    const model = { memorials: async () => new Map([[m1, { id: m1, entitlementId: null, memorialType: "remembrance",
      skinId: "classic", skinVariant: "light", term }]]) } as unknown as PremiumReadModel;
    await journalPublicationTerm(t.gate, model, m1);
    expect((await readStrong(t.store, termPath(m1)))).not.toBeNull();
    await journalPublicationTerm(t.gate, { memorials: async () => { throw new Error("down"); } } as unknown as PremiumReadModel, "m2");
    expect(await readStrong(t.store, termPath("m2"))).toBeNull();
  });
});

describe("S2 — export initial et balayage", () => {
  type Event = { id: string; source: "direct_payment"; externalReference: string; memorialId: string; ownerId: string; at: string };
  function model(rows: { legacy: { id: string; ownerId: string; keyHash: string }[]; memorials: Map<string, unknown>;
    events: Event[]; keyless?: string[] }): PremiumReadModel {
    const page = <T extends { id: string }>(list: T[], after: string | null, limit: number) =>
      [...list].sort((a, b) => (a.id < b.id ? -1 : 1)).filter((r) => after === null || r.id > after).slice(0, limit);
    const ordered = [...rows.events].sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1));
    return {
      redeemedKeyEntitlements: async (after, limit) => page(rows.legacy, after, limit),
      keylessRedeemedEntitlements: async (after, limit) => page((rows.keyless ?? []).map((id) => ({ id })), after, limit),
      accessEvents: async (_since, after, limit) => ordered
        .filter((e) => after === null || e.at > after.at || (e.at === after.at && e.id > after.id)).slice(0, limit),
      completeMemorials: async () => [],
      memorials: async (ids) => new Map(ids.flatMap((id) => (rows.memorials.has(id) ? [[id, rows.memorials.get(id)]] : []))) as never,
    };
  }

  it("consommation antérieure : enregistrement legacy créé une fois, jamais par-dessus un enregistrement S2", async () => {
    const t = setup();
    const memorialId = randomUUID();
    t.engine.addMemorial(memorialId, t.ownerId);
    await t.engine.consumeKey("00000000-0000-4000-8000-000000000001",
      { entitlementId: t.entitlementId, keyHash: t.keyHash, ownerId: t.ownerId, target: { type: "convert", memorialId } },
      { at: null, incident: null });
    const m = model({ legacy: [{ id: t.entitlementId, ownerId: t.ownerId, keyHash: t.keyHash }],
      memorials: new Map([[memorialId, { id: memorialId, entitlementId: null, memorialType: "remembrance", skinId: "classic",
        skinVariant: "light", term: null }]]), events: [] });
    // Conversion antérieure sans événement d'accès : résultat non prouvable, rien n'est journalisé.
    const unproven = await exportInitialJournal(t.deps, m);
    expect(unproven).toMatchObject({ written: [], unrecoverable: [{ ref: `entitlement:${t.entitlementId}` }], succeeded: true });
    expect(await t.claimOf()).toBeNull();
    t.engine.state.grants.set(`activation_key:key:${t.entitlementId}`, { memorialId, ownerId: t.ownerId, at: now().toISOString() });
    const first = await exportInitialJournal(t.deps, m);
    expect(first).toMatchObject({ written: [claimKeyPath(t.entitlementId)], anomalies: [], unresolved: [], unrecoverable: [],
      succeeded: true, enumerations: { keys: "complete", keyless: "complete", grants: "complete", terms: "complete" } });
    expect(await t.claimOf()).toMatchObject({ state: "consumed", legacy: true, request: { target: { type: "convert", memorialId } } });
    expect(await exportInitialJournal(t.deps, m)).toMatchObject({ written: [], existing: 1 });

    const u = setup();
    // Enregistrement S2 réel (libéré : clé remplacée), puis consommation par un chemin antérieur.
    await consumeKeyWithJournal(u.deps, { entitlementId: u.entitlementId, keyHash: hash("stale"), ownerId: u.ownerId,
      target: { type: "convert", memorialId } });
    expect(await u.claimOf()).toMatchObject({ state: "released" });
    u.engine.state.keys.set(u.entitlementId, { hash: u.keyHash, status: "redeemed", memorialId, at: now().toISOString() });
    const before = (await readStrong(u.store, claimKeyPath(u.entitlementId)))!.data;
    const again = await exportInitialJournal(u.deps, model({ legacy: [{ id: u.entitlementId, ownerId: u.ownerId, keyHash: u.keyHash }],
      memorials: new Map([[memorialId, { id: memorialId, entitlementId: null, memorialType: "remembrance", skinId: "classic",
        skinVariant: "light", term: null }]]), events: [] }));
    expect(again.written).toEqual([]);
    // Réclamation libérée mais droit consommé hors journal : exception à décider, enregistrement intact.
    expect(again).toMatchObject({ existing: 0, unrecoverable: [{ ref: `entitlement:${u.entitlementId}` }], succeeded: true });
    expect((await readStrong(u.store, claimKeyPath(u.entitlementId)))!.data).toEqual(before);
  });

  it("attribution déjà journalisée avant le début de l'échéance : reconnue (échéance ignorée), une valeur différente est une anomalie", async () => {
    const t = setup();
    const at = "2026-12-01T08:00:00.654321Z";
    const event = { id: "e1", source: "direct_payment" as const, externalReference: "stripe:cs_1", memorialId: randomUUID(),
      ownerId: t.ownerId, at };
    const m = model({ legacy: [], memorials: new Map(), events: [event] });
    expect(await sweepRecentJournal(t.deps, m, "2026-11-16T00:00:00Z")).toMatchObject({ written: [grantPath("direct_payment", "stripe:cs_1")] });
    expect(await sweepRecentJournal(t.deps, m, "2026-11-16T00:00:00Z")).toMatchObject({ written: [], existing: 1, anomalies: [] });
    const shifted = model({ legacy: [], memorials: new Map(), events: [{ ...event, at: "2026-12-01T08:00:00.654322Z" }] });
    expect((await sweepRecentJournal(t.deps, shifted, "2026-11-16T00:00:00Z")).anomalies).toHaveLength(1);
  });
});

describe("S2-R1 — énumération des attributions : exhaustive, stable, jamais réussie si incomplète", () => {
  const base = (events: () => Promise<unknown[]>): PremiumReadModel => ({
    redeemedKeyEntitlements: async () => [], keylessRedeemedEntitlements: async () => [], completeMemorials: async () => [],
    memorials: async () => new Map(), accessEvents: events as PremiumReadModel["accessEvents"],
  });

  it("plus d'une page, instants identiques : chaque attribution journalisée une fois, date exacte conservée", async () => {
    // L'énumération est éprouvée ici, pas le client HTTP : 2 700 requêtes au banc dépendaient de la charge de la machine.
    const t = setup();
    t.deps.store = memoryJournalStore().store;
    const at = "2026-12-01T08:00:00.000001Z";
    const events = Array.from({ length: 450 }, (_, i) => ({ id: randomUUID(), source: "direct_payment" as const,
      externalReference: `stripe:cs_test_${i}`, memorialId: randomUUID(), ownerId: t.ownerId, at: i < 300 ? at : "2026-12-02T00:00:00.5Z" }));
    const ordered = [...events].sort((a, b) => (a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1));
    const pages: number[] = [];
    const report = await exportInitialJournal(t.deps, { ...base(async () => []), accessEvents: async (_s, after, limit) => {
        const rows = ordered.filter((e) => after === null || e.at > after.at || (e.at === after.at && e.id > after.id)).slice(0, limit);
        pages.push(rows.length);
        return rows;
      } });
    expect(pages).toEqual([200, 200, 50]);
    expect(report.written).toHaveLength(450);
    expect(report).toMatchObject({ succeeded: true, enumerations: { grants: "complete" } });
    const grant = decodeGrant((await readStrong(t.deps.store, grantPath("direct_payment", "stripe:cs_test_7")))!.data);
    expect(grant.at).toBe(events[7].at === at ? at : "2026-12-02T00:00:00.500000Z");
  });

  it("lecture en échec, page trop longue ou curseur non croissant : énumération incomplète, export NON réussi", async () => {
    const t = setup();
    const row = (id: string, at: string) => ({ id, source: "direct_payment" as const, externalReference: `stripe:cs_test_${id.slice(0, 8)}`,
      memorialId: randomUUID(), ownerId: t.ownerId, at });
    const failing = await exportInitialJournal(t.deps, base(async () => { throw new Error("rpc down"); }));
    expect(failing).toMatchObject({ succeeded: false, enumerations: { grants: "incomplete" } });
    const tooLong = await exportInitialJournal(t.deps, base(async () =>
      Array.from({ length: 201 }, (_, i) => row(randomUUID(), `2026-12-01T08:00:${String(i % 60).padStart(2, "0")}Z`))));
    expect(tooLong.succeeded).toBe(false);
    const backwards = await sweepRecentJournal(t.deps, base(async () =>
      [row("b0000000-0000-4000-8000-000000000000", "2026-12-02T00:00:00Z"), row("a0000000-0000-4000-8000-000000000000", "2026-12-01T00:00:00Z")]),
    "2026-11-16T00:00:00Z");
    expect(backwards).toMatchObject({ succeeded: false, enumerations: { grants: "incomplete" } });
    let calls = 0;
    const stuck = await sweepRecentJournal(t.deps, base(async () => (calls++ < 3
      ? Array.from({ length: 200 }, () => row("c0000000-0000-4000-8000-000000000000", "2026-12-01T00:00:00Z")) : [])), "2026-11-16T00:00:00Z");
    expect(stuck.succeeded).toBe(false);
  });

  it("parcours sans clé (Etsy historique) : droits signalés non restituables, aucune opération inventée", async () => {
    const t = setup();
    const keyless = [randomUUID(), randomUUID()];
    const report = await exportInitialJournal(t.deps, model({ keyless }));
    expect(report.unrecoverable.map((u) => u.ref).sort()).toEqual(keyless.map((id) => `entitlement:${id}`).sort());
    expect(report).toMatchObject({ written: [], succeeded: true, enumerations: { keyless: "complete" } });
  });

  function model(rows: { keyless: string[] }): PremiumReadModel {
    return { redeemedKeyEntitlements: async () => [], accessEvents: async () => [], completeMemorials: async () => [],
      memorials: async () => new Map(), keylessRedeemedEntitlements: async (after, limit) =>
        rows.keyless.map((id) => ({ id })).sort((a, b) => (a.id < b.id ? -1 : 1)).filter((r) => after === null || r.id > after).slice(0, limit) };
  }
});

describe("S2 — sujet d'incident open_premium_journal_anomaly_v1", () => {
  it("chemin du journal ramené à ^[A-Za-z0-9_:-]{1,255}$", () => {
    const subject = anomalySubject(`grant/direct_payment/${"a".repeat(300)}`);
    expect(subject).toMatch(/^[A-Za-z0-9_:-]{1,255}$/);
    expect(anomalySubject("key/0a-b")).toBe("journal:key:0a-b");
  });
});
