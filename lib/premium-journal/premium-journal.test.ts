import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import { consumeKeyWithJournal, type KeyConsumptionDeps } from "./key-consumption";
import {
  activationMemorialId, claimKeyPath, decodeClaim, keyOperationId, readStrong, type JournalStore, type KeyRequest,
} from "./premium-journal";
import { journalGrant, recentDays, recoverJournal } from "./recovery";
import { FakePremiumEngine } from "./testing/fake-engine";

// S1 — tests ciblés de la réserve contractuelle (restauration de Supabase
// avant l'enregistrement indépendant) et des nouveaux comportements. Vrai
// client @netlify/blobs contre le banc local qualifié (atomicité, pertes de
// réponse) ; moteur commun simulé selon le contrat proposé au Chef 10.

let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
let clockMs = Date.parse("2026-12-20T10:00:00.000Z");
const now = () => new Date(clockMs);
const advance = (ms: number) => { clockMs += ms; };

function setup(options: Parameters<BlobsEmulator["store"]>[1] = {}) {
  const storeName = `journal-${randomUUID()}`;
  const store = emulator.store(storeName, options) as unknown as JournalStore;
  const engine = new FakePremiumEngine(now);
  const deps: KeyConsumptionDeps = { store, engine, now };
  const entitlementId = randomUUID();
  const ownerId = randomUUID();
  const memorialId = randomUUID();
  engine.addKey(entitlementId, hash(entitlementId));
  engine.addMemorial(memorialId, ownerId);
  const request: KeyRequest = { entitlementId, keyHash: hash(entitlementId), ownerId, target: { type: "convert", memorialId } };
  const other = (owner = randomUUID()): KeyRequest => {
    const m = randomUUID();
    engine.addMemorial(m, owner);
    return { entitlementId, keyHash: hash(entitlementId), ownerId: owner, target: { type: "convert", memorialId: m } };
  };
  const claimOf = async () => decodeClaim((await readStrong(store, claimKeyPath(entitlementId)))!.data);
  const recover = () => recoverJournal(deps, recentDays(now(), 35));
  return { store, storeName, engine, deps, request, other, claimOf, recover, memorialId, ownerId, entitlementId };
}

describe("S1 — consommation nominale et identifiant stable", () => {
  it("réclamation, consommation, solde relu : confirmée avec la date du moteur ; rejeu identique, aucune seconde consommation", async () => {
    const t = setup();
    const first = await consumeKeyWithJournal(t.deps, t.request);
    expect(first).toEqual({ status: "confirmed", memorialId: t.memorialId, at: now().toISOString() });
    advance(5_000);
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual(first);
    expect(t.engine.consumptions).toBe(1);
    const claim = await t.claimOf();
    expect(claim).toMatchObject({ state: "consumed", operationId: keyOperationId(t.request), outcome: { at: first.status === "confirmed" ? first.at : "" } });
  });

  it("l'identifiant d'opération ne dépend que de la demande ; l'hommage d'une activation est dérivé de l'opération", () => {
    const t = setup();
    expect(keyOperationId(t.request)).toBe(keyOperationId({ ...t.request }));
    expect(keyOperationId(t.request)).not.toBe(keyOperationId(t.other(t.ownerId)));
    const op = keyOperationId(t.request);
    expect(activationMemorialId(op)).toBe(activationMemorialId(op));
    expect(activationMemorialId(op)).not.toBe(op);
  });

  it("pertes de réponse Blobs à chaque écriture : la relecture forte tranche, issue correcte", async () => {
    const t = setup({ loseEveryWriteResponse: true });
    expect(await consumeKeyWithJournal(t.deps, t.request)).toMatchObject({ status: "confirmed" });
    expect((await t.claimOf()).state).toBe("consumed");
  });

  it("10 demandes concurrentes différentes sur la même clé : une seule réclamation, une seule consommation", async () => {
    const t = setup();
    const requests = Array.from({ length: 10 }, () => t.other());
    const results = await Promise.all(requests.map((r) => consumeKeyWithJournal(
      { ...t.deps, store: emulator.store(t.storeName) as unknown as JournalStore }, r)));
    expect(results.filter((r) => r.status === "confirmed")).toHaveLength(1);
    expect(results.filter((r) => r.status === "blocked")).toHaveLength(9);
    expect(t.engine.consumptions).toBe(1);
  });

  it("refus définitif du moteur : rien n'est consommé, la clé est libérée pour une autre demande", async () => {
    const t = setup();
    const wrong = { ...t.request, target: { type: "convert" as const, memorialId: randomUUID() } };
    expect(await consumeKeyWithJournal(t.deps, wrong)).toEqual({ status: "refused", reason: "memorial_not_eligible" });
    expect((await t.claimOf()).state).toBe("released");
    expect(await consumeKeyWithJournal(t.deps, t.request)).toMatchObject({ status: "confirmed" });
  });
});

describe("S1 — réserve : restauration de Supabase avant l'enregistrement indépendant", () => {
  it("consommation validée en base, interruption avant le solde, puis restauration : la clé n'est JAMAIS disponible ; la reprise réapplique", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    t.engine.faults.push("after-commit");
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "verifying" });
    const requestedAt = (await t.claimOf()).requestedAt;
    t.engine.restore(before); // la consommation est perdue en base : la clé y paraît « disponible »
    advance(120_000);
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
    expect(t.engine.state.keys.get(t.entitlementId)!.status).toBe("available");
    const report = await t.recover();
    expect(report.resumed).toEqual([{ entitlementId: t.entitlementId, status: "confirmed" }]);
    // Date d'origine la mieux connue : celle de la demande, jamais l'heure de la reprise.
    expect(t.engine.state.keys.get(t.entitlementId)).toMatchObject({ status: "redeemed", at: requestedAt });
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "confirmed", memorialId: t.memorialId, at: requestedAt });
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
  });

  it("interruption avant toute écriture en base, sans restauration : la reprise termine l'opération, une seule consommation", async () => {
    const t = setup();
    t.engine.faults.push("before-commit");
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "verifying" });
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
    advance(60_000);
    const report = await t.recover();
    expect(report.resumed[0].status).toBe("confirmed");
    expect(t.engine.consumptions).toBe(1);
  });

  it("restauration APRÈS le solde : la reprise réapplique avec la date d'origine EXACTE ; seconde reprise sans effet", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    const confirmed = await consumeKeyWithJournal(t.deps, t.request);
    expect(confirmed.status).toBe("confirmed");
    t.engine.restore(before);
    advance(3 * 86_400_000);
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
    const report = await t.recover();
    expect(report.anomalies).toEqual([]);
    expect(t.engine.state.keys.get(t.entitlementId)!.at).toBe(confirmed.status === "confirmed" ? confirmed.at : "");
    expect(t.engine.state.memorials.get(t.memorialId)!.level).toBe("complet");
    const again = await t.recover();
    expect(again).toMatchObject({ resumed: [], restored: [], anomalies: [] });
    expect(t.engine.consumptions).toBe(2); // une application initiale, une réapplication après restauration
  });

  it("activation restaurée : le même hommage est recréé (identifiant dérivé), jamais un second", async () => {
    const t = setup();
    const request: KeyRequest = { ...t.request, target: { type: "activate", memorialType: "remembrance", skinId: "classic" } };
    const before = t.engine.snapshot();
    const first = await consumeKeyWithJournal(t.deps, request);
    expect(first).toMatchObject({ status: "confirmed", memorialId: activationMemorialId(keyOperationId(request)) });
    t.engine.restore(before);
    advance(86_400_000);
    expect((await t.recover()).anomalies).toEqual([]);
    expect(t.engine.state.memorials.has(activationMemorialId(keyOperationId(request)))).toBe(true);
  });

  it("hommage cible perdu par la restauration : anomalie remontée, la clé reste indisponible (jamais libérée automatiquement)", async () => {
    const t = setup();
    const confirmed = await consumeKeyWithJournal(t.deps, t.request);
    expect(confirmed.status).toBe("confirmed");
    t.engine.state.keys.get(t.entitlementId)!.status = "available";
    t.engine.state.keys.get(t.entitlementId)!.consumedBy = undefined;
    t.engine.state.memorials.delete(t.memorialId);
    const report = await t.recover();
    expect(report.anomalies).toEqual([{ path: claimKeyPath(t.entitlementId), reason: "journaled consumption refused by the engine (memorial_not_eligible)" }]);
    expect((await t.claimOf()).state).toBe("consumed");
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
  });

  it("clé consommée en base par une autre opération pendant la réclamation : anomalie, jamais une confirmation", async () => {
    const t = setup();
    t.engine.faults.push("before-commit");
    await consumeKeyWithJournal(t.deps, t.request);
    Object.assign(t.engine.state.keys.get(t.entitlementId)!, { status: "redeemed", consumedBy: randomUUID(), result: "converted",
      memorialId: t.memorialId, at: now().toISOString() });
    const report = await t.recover();
    expect(report.resumed).toEqual([{ entitlementId: t.entitlementId, status: "anomaly" }]);
    expect((await t.claimOf()).state).toBe("anomaly");
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
  });

  it("journal injoignable : jamais de consommation sans réclamation préalable, issue « nous vérifions »", async () => {
    const t = setup();
    const down: JournalStore = {
      set: async () => { throw new Error("journal down"); },
      getWithMetadata: async () => { throw new Error("journal down"); },
      list: async () => { throw new Error("journal down"); },
    };
    expect(await consumeKeyWithJournal({ ...t.deps, store: down }, t.request)).toEqual({ status: "verifying" });
    expect(t.engine.consumptions).toBe(0);
    expect((await recoverJournal({ ...t.deps, store: down }, ["2026-12-20"])).unresolved).toEqual(["day/2026-12-20/"]);
  });
});

describe("S1 — attributions Stripe et administratives", () => {
  it("journalisée après le moteur ; restaurée à sa date d'origine ; jamais attribuée deux fois", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    const ref = `stripe:cs_test_${randomUUID()}`;
    expect(await t.engine.grant("direct_payment", ref, t.memorialId)).toBe("applied");
    const at = t.engine.grantAt("direct_payment", ref)!;
    const entry = { version: 1 as const, kind: "grant" as const, source: "direct_payment" as const, externalReference: ref,
      memorialId: t.memorialId, ownerId: t.ownerId, at };
    expect(await journalGrant(t.store, entry)).toEqual({ status: "confirmed" });
    expect(await journalGrant(t.store, entry)).toEqual({ status: "confirmed" });
    expect(await journalGrant(t.store, { ...entry, at: new Date(clockMs + 1).toISOString() }))
      .toEqual({ status: "anomaly", reason: "external reference journaled with other values" });
    t.engine.restore(before);
    advance(2 * 86_400_000);
    const report = await t.recover();
    expect(report.restored).toHaveLength(1);
    expect(t.engine.grantAt("direct_payment", ref)).toBe(at);
    expect((await t.recover()).restored).toEqual([]);
    expect(t.engine.state.grants.size).toBe(1);
  });
});
