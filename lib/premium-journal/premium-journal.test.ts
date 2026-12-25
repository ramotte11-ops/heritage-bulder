import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import { adminGrant, adminKeyAction, journalAppliedGrant } from "./admin-actions";
import { consumeKeyWithJournal, type KeyConsumptionDeps } from "./key-consumption";
import { journalTerm } from "./key-consumption";
import {
  activationMemorialId, adminGrantReference, canonicalTimestamp, sameInstant, sameTerm, timestampMicros, claimKeyPath, decodeClaim, decodeTerm, encodeEntry, grantPath, keyOperationId,
  legacyOperationId, neutralizedPath, readStrong, termPath, type JournalStore, type KeyClaim, type KeyRequest,
} from "./premium-journal";
import { journalGrant, recentDays, recoverJournal, recoverJournalFull, recoveryReportPath, type RecoveryMode } from "./recovery";
import { FakePremiumEngine } from "./testing/fake-engine";

// S1/S2 — tests ciblés du journal Premium (contrat S2-A). Vrai client
// @netlify/blobs contre le banc local qualifié (atomicité, pertes de
// réponse) ; moteur commun simulé selon le contrat §5 (migration Codex).

let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
let clockMs = Date.parse("2026-12-20T10:00:00.000Z");
const now = () => new Date(clockMs);
const advance = (ms: number) => { clockMs += ms; };
const DAY = 86_400_000;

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
  const other = (owner = randomUUID(), keyHash = hash(entitlementId)): KeyRequest => {
    const m = randomUUID();
    engine.addMemorial(m, owner);
    return { entitlementId, keyHash, ownerId: owner, target: { type: "convert", memorialId: m } };
  };
  const claimOf = async () => decodeClaim((await readStrong(store, claimKeyPath(entitlementId)))!.data);
  const recover = () => recoverJournal(deps, recentDays(now(), 35));
  const incident = (deleted: string[] = []): RecoveryMode => ({ kind: "incident", incident: randomUUID(), deletedMemorials: new Set(deleted) });
  const recoverIncident = (mode = incident()) => recoverJournal(deps, recentDays(now(), 35), mode);
  return { store, storeName, engine, deps, request, other, claimOf, recover, incident, recoverIncident, memorialId, ownerId, entitlementId };
}

describe("S1 — consommation nominale et identifiant stable", () => {
  it("réclamation, consommation, solde relu : confirmée avec la date du moteur ; rejeu identique, aucune seconde consommation", async () => {
    const t = setup();
    const first = await consumeKeyWithJournal(t.deps, t.request);
    expect(first).toEqual({ status: "confirmed", memorialId: t.memorialId, at: canonicalTimestamp(now().toISOString()) });
    advance(5_000);
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual(first);
    expect(t.engine.consumptions).toBe(1);
    expect(await t.claimOf()).toMatchObject({ state: "consumed", operationId: keyOperationId(t.request),
      outcome: { at: first.status === "confirmed" ? first.at : "", term: null } });
  });

  it("identifiant d'opération stable ; hommage d'activation dérivé ; opérations legacy acceptées seulement si dérivées du droit", () => {
    const t = setup();
    expect(keyOperationId(t.request)).toBe(keyOperationId({ ...t.request }));
    expect(keyOperationId(t.request)).not.toBe(keyOperationId(t.other(t.ownerId)));
    const op = keyOperationId(t.request);
    expect(activationMemorialId(op)).toBe(activationMemorialId(op));
    const legacy: KeyClaim = { version: 1, kind: "key", entitlementId: t.entitlementId, requestedAt: now().toISOString(),
      state: "consumed", legacy: true, operationId: legacyOperationId(t.entitlementId), request: t.request,
      outcome: { result: "converted", memorialId: t.memorialId, at: now().toISOString(), term: null } };
    expect(decodeClaim(encodeEntry(legacy))).toEqual(legacy);
    expect(() => decodeClaim(encodeEntry({ ...legacy, operationId: op }))).toThrow(/operation mismatch/);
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
});

describe("S2 — protections des clés (§3.0, §4)", () => {
  it("refus fermé : neutralisation PUIS libération ; la même demande n'atteint plus jamais le moteur ; une autre demande passe", async () => {
    const t = setup();
    const wrong = { ...t.request, target: { type: "convert" as const, memorialId: randomUUID() } };
    expect(await consumeKeyWithJournal(t.deps, wrong)).toEqual({ status: "refused", reason: "target_not_eligible" });
    expect((await t.claimOf()).state).toBe("released");
    expect((await readStrong(t.store, neutralizedPath(keyOperationId(wrong))))?.data).toBe("target_not_eligible");
    // Une autre opération remplace ensuite l'enregistrement de la clé ; puis la cible devient éligible (restauration) :
    // la demande neutralisée reste refusée sans appel au moteur.
    const second = { ...t.request, target: { type: "convert" as const, memorialId: randomUUID() } };
    expect(await consumeKeyWithJournal(t.deps, second)).toEqual({ status: "refused", reason: "target_not_eligible" });
    expect((await t.claimOf())).toMatchObject({ state: "released", operationId: keyOperationId(second) });
    t.engine.addMemorial(wrong.target.memorialId, t.ownerId);
    const spy = vi.spyOn(t.engine, "consumeKey");
    expect(await consumeKeyWithJournal(t.deps, wrong)).toEqual({ status: "refused", reason: "target_not_eligible" });
    expect(spy).not.toHaveBeenCalled();
    expect(await consumeKeyWithJournal(t.deps, t.request)).toMatchObject({ status: "confirmed" });
  });

  it("code de refus inconnu, identité divergente, opération différente : anomalie, jamais de libération", async () => {
    for (const reply of [
      { kind: "refused" as const, reason: "something_new" },
      { kind: "operation_mismatch" as const },
    ]) {
      const t = setup();
      vi.spyOn(t.engine, "consumeKey").mockResolvedValueOnce(reply);
      expect(await consumeKeyWithJournal(t.deps, t.request)).toMatchObject({ status: "anomaly" });
      expect((await t.claimOf()).state).toBe("anomaly");
      expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
    }
    const t = setup();
    vi.spyOn(t.engine, "consumeKey").mockResolvedValueOnce({ kind: "consumed", result: "converted", memorialId: randomUUID(),
      at: now().toISOString(), term: null, operation: { operationId: keyOperationId(t.request), request: t.request } });
    expect(await consumeKeyWithJournal(t.deps, t.request))
      .toEqual({ status: "anomaly", reason: "engine consumption identity differs from the claim" });
  });

  it("remplacement admin : maintenance puis rekeyed ; l'ancienne clé reste refusée sans moteur, même remise en base et après une libération", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    const adminOp = randomUUID();
    const adminUserId = randomUUID();
    const next = hash(`next-${t.entitlementId}`);
    expect(await adminKeyAction(t.deps, { entitlementId: t.entitlementId, adminOp, adminUserId, expectedKeyHash: hash(t.entitlementId),
      change: { action: "replace", nextKeyHash: next } })).toEqual({ status: "applied" });
    expect(await t.claimOf()).toMatchObject({ state: "rekeyed", keyHash: next, adminOp });
    t.engine.restore(before); // l'ancienne clé redevient valable en base
    const spy = vi.spyOn(t.engine, "consumeKey");
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "refused", reason: "activation_key_superseded" });
    expect(spy).not.toHaveBeenCalled();
    // La nouvelle clé est réclamée ; un refus fermé la libère sans effacer la garde.
    const fresh = t.other(randomUUID(), next);
    expect(await consumeKeyWithJournal(t.deps, fresh)).toEqual({ status: "refused", reason: "activation_key_superseded" });
    expect(await t.claimOf()).toMatchObject({ state: "released", guard: { adminOp, adminUserId, keyHash: next } });
    expect(await consumeKeyWithJournal(t.deps, t.other(t.ownerId))).toEqual({ status: "refused", reason: "activation_key_superseded" });
    // Reprise en incident : le remplacement effacé est réappliqué, puis la nouvelle clé est consommable.
    expect((await t.recover()).anomalies.map((a) => a.reason)).toEqual(["journaled key replacement absent in the engine"]);
    const report = await t.recoverIncident();
    expect(report).toMatchObject({ restored: [`${claimKeyPath(t.entitlementId)}#guard`], anomalies: [] });
    expect(t.engine.state.keys.get(t.entitlementId)!.hash).toBe(next);
    expect(await consumeKeyWithJournal(t.deps, t.other(randomUUID(), next))).toMatchObject({ status: "confirmed" });
  });

  it("action admin : réponse perdue reconnue par la lecture ; maintenance bloque la consommation ; refus moteur → état antérieur", async () => {
    const t = setup();
    const req = { entitlementId: t.entitlementId, adminOp: randomUUID(), adminUserId: randomUUID(), expectedKeyHash: null,
      change: { action: "revoke" as const } };
    t.engine.faults.push("after-commit");
    expect(await adminKeyAction(t.deps, req)).toEqual({ status: "verifying" });
    expect((await t.claimOf()).state).toBe("maintenance");
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "refused", reason: "entitlement_in_maintenance" });
    expect(await adminKeyAction(t.deps, { ...req, adminOp: randomUUID() })).toEqual({ status: "refused", reason: "admin_action_in_progress" });
    expect(await adminKeyAction(t.deps, req)).toEqual({ status: "applied" });
    expect(await t.claimOf()).toMatchObject({ state: "revoked" });
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "refused", reason: "entitlement_not_available:revoked" });

    const u = setup();
    expect(await adminKeyAction(u.deps, { entitlementId: u.entitlementId, adminOp: randomUUID(), adminUserId: randomUUID(),
      expectedKeyHash: hash("wrong"), change: { action: "invalidate" } })).toEqual({ status: "refused", reason: "key_mismatch" });
    expect(await u.claimOf()).toMatchObject({ state: "rekeyed", keyHash: hash(u.entitlementId) });
    expect(await consumeKeyWithJournal(u.deps, u.request)).toMatchObject({ status: "confirmed" });
    expect(await adminKeyAction(u.deps, { ...req, entitlementId: u.entitlementId, adminOp: randomUUID() }))
      .toEqual({ status: "refused", reason: "key_consumed" });
  });
});

describe("S2 — règle des dates et restauration de Supabase (§5.0, §7)", () => {
  it("interruption après validation, restauration, reprise planifiée : la clé n'est jamais disponible ; réappliquée à l'horloge du moteur", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    t.engine.faults.push("after-commit");
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "verifying" });
    t.engine.restore(before);
    advance(120_000);
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
    const report = await t.recover();
    expect(report.resumed).toEqual([{ path: claimKeyPath(t.entitlementId), status: "confirmed" }]);
    // Réclamation jamais soldée : aucune date prouvée, jamais de date imposée.
    expect(t.engine.state.keys.get(t.entitlementId)).toMatchObject({ status: "redeemed", at: canonicalTimestamp(now().toISOString()) });
    expect(t.engine.datedCalls).toEqual([]);
  });

  it("interruption avant toute écriture en base : la reprise termine l'opération, une seule consommation", async () => {
    const t = setup();
    t.engine.faults.push("before-commit");
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "verifying" });
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
    expect((await t.recover()).resumed[0].status).toBe("confirmed");
    expect(t.engine.consumptions).toBe(1);
  });

  it("restauration APRÈS le solde : routine = anomalie sans réapplication ; incident = date d'origine EXACTE ; seconde passe sans effet", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    const confirmed = await consumeKeyWithJournal(t.deps, t.request);
    const at = confirmed.status === "confirmed" ? confirmed.at : "";
    t.engine.restore(before);
    advance(3 * DAY);
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
    expect((await t.recover()).anomalies).toEqual([{ path: claimKeyPath(t.entitlementId),
      reason: "journaled consumption absent or different in the engine" }]);
    expect(t.engine.state.keys.get(t.entitlementId)!.status).toBe("available");
    const mode = t.incident();
    const report = await t.recoverIncident(mode);
    expect(report).toMatchObject({ restored: [claimKeyPath(t.entitlementId)], anomalies: [] });
    expect(t.engine.state.keys.get(t.entitlementId)!.at).toBe(at);
    expect(t.engine.datedCalls).toEqual([{ at, incident: mode.kind === "incident" ? mode.incident : "" }]);
    expect(await t.recoverIncident(mode)).toMatchObject({ restored: [], anomalies: [] });
    expect(await t.recover()).toMatchObject({ anomalies: [] });
  });

  it("activation restaurée : même hommage (identifiant dérivé) ; hommage des reçus de suppression jamais recréé", async () => {
    const t = setup();
    const request: KeyRequest = { ...t.request, target: { type: "activate", memorialType: "remembrance", skinId: "classic", skinVariant: "light" } };
    const memorial = activationMemorialId(keyOperationId(request));
    const before = t.engine.snapshot();
    expect(await consumeKeyWithJournal(t.deps, request)).toMatchObject({ status: "confirmed", memorialId: memorial });
    t.engine.restore(before);
    advance(DAY);
    const spy = vi.spyOn(t.engine, "consumeKey");
    expect(await t.recoverIncident(t.incident([memorial]))).toMatchObject({ deleted: [claimKeyPath(t.entitlementId)], anomalies: [] });
    expect(spy).not.toHaveBeenCalled();
    expect(t.engine.state.memorials.has(memorial)).toBe(false);
    expect((await t.claimOf()).state).toBe("consumed");
    expect((await t.recoverIncident()).anomalies).toEqual([]);
    expect(t.engine.state.memorials.has(memorial)).toBe(true);
  });

  it("clé consommée en base par une autre opération pendant la réclamation : anomalie, jamais une confirmation", async () => {
    const t = setup();
    t.engine.faults.push("before-commit");
    await consumeKeyWithJournal(t.deps, t.request);
    Object.assign(t.engine.state.keys.get(t.entitlementId)!, { status: "redeemed", operationId: randomUUID() });
    expect((await t.recover()).resumed).toEqual([{ path: claimKeyPath(t.entitlementId), status: "anomaly" }]);
    expect(await consumeKeyWithJournal(t.deps, t.other())).toEqual({ status: "blocked" });
  });

  it("échéance d'origine : journalisée à la conversion d'un hommage publié, restituée sans republication ; divergence = anomalie", async () => {
    const t = setup();
    t.engine.publish(t.memorialId);
    const before = t.engine.snapshot();
    advance(DAY);
    const tenYearsLater = new Date(now());
    tenYearsLater.setUTCFullYear(tenYearsLater.getUTCFullYear() + 10);
    expect(await consumeKeyWithJournal(t.deps, t.request)).toMatchObject({ status: "confirmed" });
    const term = (await t.claimOf()).state === "consumed" ? t.engine.state.memorials.get(t.memorialId)!.term! : null;
    expect(term?.completeUntil).toBe(canonicalTimestamp(tenYearsLater.toISOString()));
    expect(decodeTerm((await readStrong(t.store, termPath(t.memorialId)))!.data).term).toEqual(term);
    t.engine.restore(before);
    advance(DAY);
    const report = await t.recoverIncident();
    expect(report.anomalies).toEqual([]);
    expect(t.engine.state.memorials.get(t.memorialId)!.term).toEqual(term);
    t.engine.state.memorials.get(t.memorialId)!.term = { ...term!, completeUntil: "2040-01-01T00:00:00.000Z" };
    expect((await t.recoverIncident()).anomalies.map((a) => a.reason)).toContain("journaled term divergent by the engine");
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

describe("S2 — attributions Stripe et administratives (§6)", () => {
  it("Stripe : entrée après lecture du moteur ; routine = anomalie après restauration ; incident = restituée à sa date ; jamais deux fois", async () => {
    const t = setup();
    const before = t.engine.snapshot();
    const ref = `cs_test_${randomUUID()}`;
    expect(await t.engine.grant("direct_payment", ref, t.memorialId)).toBe("applied");
    expect(await journalAppliedGrant(t.deps, "direct_payment", ref)).toEqual({ status: "confirmed" });
    const at = t.engine.state.grants.get(`direct_payment:${ref}`)!.at;
    expect(await journalGrant(t.store, { version: 1, kind: "grant", source: "direct_payment", externalReference: ref,
      memorialId: t.memorialId, ownerId: t.ownerId, at: new Date(clockMs + 1).toISOString(), term: null }))
      .toEqual({ status: "anomaly", reason: "external reference journaled with other values" });
    t.engine.restore(before);
    advance(2 * DAY);
    expect((await t.recover()).anomalies).toHaveLength(1);
    expect((await t.recoverIncident()).restored).toEqual([grantPath("direct_payment", ref)]);
    expect(t.engine.state.grants.get(`direct_payment:${ref}`)!.at).toBe(at);
    expect((await t.recoverIncident()).restored).toEqual([]);
  });

  it("admin : intention avant moteur ; réponse perdue terminée par la reprise sans second droit ; refus neutralisé, jamais rejoué", async () => {
    const t = setup();
    const request = { adminOp: randomUUID(), adminUserId: randomUUID(), memorialId: t.memorialId, ownerId: t.ownerId, reason: "support_goodwill" };
    t.engine.faults.push("after-commit");
    expect(await adminGrant(t.deps, request)).toEqual({ status: "verifying" });
    expect((await t.recover()).resumed).toEqual([{ path: `grant-intent/admin/${request.adminOp}`, status: "confirmed" }]);
    expect(await readStrong(t.store, grantPath("admin", adminGrantReference(request.adminOp)))).not.toBeNull();
    expect(t.engine.state.grants.size).toBe(1);
    expect(await t.recover()).toMatchObject({ resumed: [], anomalies: [] });

    const refused = { ...request, adminOp: randomUUID(), memorialId: randomUUID() };
    expect(await adminGrant(t.deps, refused)).toEqual({ status: "refused", reason: "target_not_eligible" });
    const spy = vi.spyOn(t.engine, "upgradeAdmin");
    expect((await t.recover()).resumed).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("S2 — récupération exhaustive paginée et reprenable (§7.2)", () => {
  it("au-delà des 35 jours, toutes les entrées ; page incertaine non marquée ; reprise à la page suivante ; rapport archivé", async () => {
    const t = setup();
    const owners: KeyRequest[] = Array.from({ length: 4 }, () => {
      const entitlementId = randomUUID();
      const ownerId = randomUUID();
      const memorialId = randomUUID();
      t.engine.addKey(entitlementId, hash(entitlementId));
      t.engine.addMemorial(memorialId, ownerId);
      return { entitlementId, keyHash: hash(entitlementId), ownerId, target: { type: "convert", memorialId } };
    });
    const before = t.engine.snapshot();
    for (const r of owners) expect(await consumeKeyWithJournal(t.deps, r)).toMatchObject({ status: "confirmed" });
    t.engine.restore(before);
    advance(60 * DAY);
    expect(await t.recover()).toMatchObject({ anomalies: [], restored: [] }); // hors fenêtre de routine
    const mode = t.incident() as RecoveryMode & { kind: "incident" };
    vi.spyOn(t.engine, "readEntitlement").mockImplementation(async function (this: FakePremiumEngine, id: string) {
      if (id === [...owners].map((r) => r.entitlementId).sort()[2]) throw new Error("engine timeout");
      return FakePremiumEngine.prototype.readEntitlement.call(t.engine, id);
    });
    const first = await recoverJournalFull(t.deps, mode, { pageSize: 2 });
    expect(first).toMatchObject({ complete: false, pagesDone: 1 });
    expect(first.report.restored).toHaveLength(3); // page 0 entière, page 1 partielle (non marquée)
    expect(first.report.unresolved).toHaveLength(1);
    vi.mocked(t.engine.readEntitlement).mockRestore();
    const second = await recoverJournalFull(t.deps, mode, { pageSize: 2 });
    // 4 clés, relues aux deux passages tardifs (interrompues, retenues) : 12 étapes, 6 pages.
    expect(second).toMatchObject({ complete: true, pagesDone: 6 });
    expect(second.report.restored).toHaveLength(1); // seule l'entrée incertaine restait à restituer
    for (const r of owners) expect(t.engine.state.keys.get(r.entitlementId)!.status).toBe("redeemed");
    expect(await readStrong(t.store, recoveryReportPath(mode.incident))).not.toBeNull();
  });
});

describe("Chef 10 — dates à la microseconde (précision timestamptz, contrat §5.5)", () => {
  const exact = "2026-12-20T10:00:00.123456Z";
  const published = "2026-11-02T08:15:30.654321Z";
  const term = { firstPublishedAt: published, completeStartedAt: published, completeUntil: "2036-11-02T08:15:30.654321Z" };
  // Même échéance, sortie PostgreSQL (fuseau, espace, décimales sans zéros) : aucune différence d'instant.
  const pgTerm = { firstPublishedAt: "2026-11-02 09:15:30.654321+01", completeStartedAt: "2026-11-02T08:15:30.654321+00:00",
    completeUntil: "2036-11-02T08:15:30.654321Z" };
  const plusOne = (iso: string) => iso.replace(/(\d{6})Z$/, (_m, d: string) => `${String(Number(d) + 1).padStart(6, "0")}Z`);

  it("conservation exacte de .123456Z : forme canonique sans perte, lecture moteur et journal intactes", async () => {
    expect(canonicalTimestamp(exact)).toBe(exact);
    expect(canonicalTimestamp("2026-12-20 11:00:00.123456+01")).toBe(exact);
    expect(canonicalTimestamp("2026-12-20T10:00:00.1Z")).toBe("2026-12-20T10:00:00.100000Z");
    expect(timestampMicros("2026-12-20T10:00:00.1234567Z")).toBeNull();
    expect(timestampMicros("2026-02-30T10:00:00Z")).toBeNull();
    const t = setup();
    t.engine.clockText = () => exact;
    t.engine.publish(t.memorialId);
    expect(await consumeKeyWithJournal(t.deps, t.request)).toEqual({ status: "confirmed", memorialId: t.memorialId, at: exact });
    const claim = await t.claimOf();
    expect(claim).toMatchObject({ state: "consumed", outcome: { at: exact, term: { completeStartedAt: exact,
      completeUntil: "2036-12-20T10:00:00.123456Z" } } });
    expect(decodeTerm((await readStrong(t.store, termPath(t.memorialId)))!.data).term.completeUntil).toBe("2036-12-20T10:00:00.123456Z");
  });

  it("échéance historique intacte reconnue malgré une autre représentation : aucun faux divergent", async () => {
    expect(sameTerm(term, pgTerm)).toBe(true);
    const t = setup();
    t.engine.addMemorial(t.memorialId, t.ownerId, "complet", published);
    t.engine.state.memorials.get(t.memorialId)!.term = { ...pgTerm };
    expect(await journalTerm(t.store, t.memorialId, term, now())).toBe("written");
    expect(await journalTerm(t.store, t.memorialId, pgTerm, now())).toBe("written");
    expect(await t.recoverIncident()).toMatchObject({ anomalies: [], restored: [] });
  });

  it("divergence réelle d'une microseconde détectée (journal, échéance en base, attribution)", async () => {
    expect(plusOne(exact)).toBe("2026-12-20T10:00:00.123457Z");
    expect(sameInstant(exact, plusOne(exact))).toBe(false);
    const t = setup();
    t.engine.addMemorial(t.memorialId, t.ownerId, "complet", published);
    t.engine.state.memorials.get(t.memorialId)!.term = { ...term, completeUntil: plusOne(term.completeUntil) };
    expect(await journalTerm(t.store, t.memorialId, term, now())).toBe("written");
    expect(await journalTerm(t.store, t.memorialId, { ...term, completeUntil: plusOne(term.completeUntil) }, now())).toBe("divergent");
    expect((await t.recoverIncident()).anomalies.map((a) => a.reason)).toEqual(["journaled term divergent by the engine"]);
    const g = setup();
    g.engine.clockText = () => exact;
    const ref = `cs_test_${randomUUID()}`;
    await g.engine.grant("direct_payment", ref, g.memorialId);
    g.engine.state.grants.get(`direct_payment:${ref}`)!.at = plusOne(exact);
    expect(await journalGrant(g.store, { version: 1, kind: "grant", source: "direct_payment", externalReference: ref,
      memorialId: g.memorialId, ownerId: g.ownerId, at: exact, term: null })).toEqual({ status: "confirmed" });
    expect((await recoverJournal(g.deps, ["2026-12-20"])).anomalies.map((a) => a.reason)).toEqual(["journaled grant absent or different in the engine"]);
  });

  it("restitution exacte après perte de ligne : date de consommation et échéance à la microseconde", async () => {
    const t = setup();
    t.engine.addMemorial(t.memorialId, t.ownerId, "avis", published);
    const before = t.engine.snapshot();
    t.engine.clockText = () => exact;
    expect(await consumeKeyWithJournal(t.deps, t.request)).toMatchObject({ status: "confirmed", at: exact });
    const original = { ...t.engine.state.memorials.get(t.memorialId)!.term! };
    t.engine.restore(before); // la ligne de consommation et l'échéance sont perdues
    t.engine.clockText = () => "2026-12-23T07:00:00.000001Z";
    const report = await t.recoverIncident();
    expect(report).toMatchObject({ restored: [claimKeyPath(t.entitlementId)], anomalies: [] });
    expect(t.engine.state.keys.get(t.entitlementId)!.at).toBe(exact);
    expect(t.engine.state.memorials.get(t.memorialId)!.term).toEqual(original);
    expect(original).toEqual({ firstPublishedAt: published, completeStartedAt: exact, completeUntil: "2036-12-20T10:00:00.123456Z" });
  });
});
