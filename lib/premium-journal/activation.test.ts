import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startBlobsEmulator, type BlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";
import { activationState, exportReportPath, exportRevocationPath, probeSuspension } from "./activation";
import type { PremiumReadModel } from "./journal-export";
import {
  exportStatus, inspectJournal, parseInspectTarget, PortalOpenError, revokeInitialExport, runInitialExport, settleJournal, SETTLE_WINDOW_DAYS, type OperatorContext,
} from "./operator";
import { canonicalJson, claimKeyPath, createOnce, grantPath, readStrong, type JournalStore } from "./premium-journal";
import { journalActivated, resetJournalActivationCache, ROUTINE_WINDOW_DAYS } from "./runtime";
import { FakePremiumEngine } from "./testing/fake-engine";

// Finalisation S2 — export initial exécutable et attesté, mise en service
// conditionnée, retour arrière par révocation. Vrai client @netlify/blobs
// (banc local), double du moteur, portail simulé par une réponse HTTP.

let emulator: BlobsEmulator;
beforeAll(async () => { emulator = await startBlobsEmulator("atomic"); });
afterAll(async () => { await emulator.stop(); });
beforeEach(() => resetJournalActivationCache());

const now = () => new Date("2026-12-21T10:00:00.000Z");
const CLOSED = () => new Response("Service temporairement indisponible.", { status: 503 });
const OPEN = () => new Response("<html>HERITAGE</html>", { status: 200 });

function model(options: { keyless?: string[]; failGrants?: boolean } = {}): PremiumReadModel {
  return {
    redeemedKeyEntitlements: async () => [],
    keylessRedeemedEntitlements: async (after) => (after === null ? (options.keyless ?? []).map((id) => ({ id })) : []),
    accessEvents: async () => { if (options.failGrants) throw new Error("down"); return []; },
    completeMemorials: async () => [],
    memorials: async () => new Map(),
  };
}

function setup(portal: Array<() => Response>, readModel: PremiumReadModel = model()) {
  const store = emulator.store(`activation-${randomUUID()}`, {}) as unknown as JournalStore;
  const answers = [...portal];
  const fetchImpl = (async () => (answers.length > 1 ? answers.shift()! : answers[0])()) as unknown as typeof fetch;
  const ctx: OperatorContext = { deps: { store, engine: new FakePremiumEngine(now), now }, model: readModel,
    productionUrl: "https://hommages.example", fetchImpl };
  return { store, ctx };
}

describe("finalisation S2 — export initial attesté", () => {
  it("portail fermé avant et après, export complet, aucune exception : rapport conservé, journal activable", async () => {
    const { store, ctx } = setup([CLOSED]);
    const run = await runInitialExport(ctx, null);
    expect(run).toMatchObject({ persisted: "written", decisionsRejected: null,
      attestation: { activatable: true, exceptions: [], report: { succeeded: true } } });
    const stored = await readStrong(store, exportReportPath(run.attestation.exportId));
    expect(stored?.data).toBe(canonicalJson(run.attestation));
    expect(await activationState(store, run.attestation.exportId)).toMatchObject({ status: "active" });
    expect(await journalActivated(store, run.attestation.exportId)).toBe(true);
    // Rapport en création seule : un second passage identique est reconnu, un passage différent
    // sous le même identifiant ne le remplace jamais.
    expect((await runInitialExport(ctx, null, run.attestation.exportId)).persisted).toBe("written");
    const replay = await runInitialExport({ ...ctx, model: model({ keyless: [randomUUID()] }) }, null, run.attestation.exportId);
    expect(replay.persisted).toBe("unresolved");
    expect((await readStrong(store, exportReportPath(run.attestation.exportId)))?.data).toBe(stored?.data);
  });

  it("portail ouvert : rien n'est exporté ni attesté", async () => {
    const { store, ctx } = setup([OPEN]);
    const exportId = randomUUID();
    await expect(runInitialExport(ctx, null, exportId)).rejects.toBeInstanceOf(PortalOpenError);
    expect(await readStrong(store, exportReportPath(exportId))).toBeNull();
  });

  it("portail rouvert pendant l'export : rapport conservé mais jamais activable", async () => {
    const { store, ctx } = setup([CLOSED, OPEN]);
    const run = await runInitialExport(ctx, null);
    expect(run.attestation).toMatchObject({ activatable: false, suspension: { before: { suspended: true }, after: { suspended: false } } });
    expect(await activationState(store, run.attestation.exportId)).toEqual({ status: "inactive", reason: "export_not_activatable" });
  });

  it("énumération incomplète : jamais activable, quelles que soient les décisions", async () => {
    const { store, ctx } = setup([CLOSED], model({ failGrants: true }));
    const run = await runInitialExport(ctx, null);
    expect(run.attestation).toMatchObject({ activatable: false, report: { succeeded: false, enumerations: { grants: "incomplete" } } });
    expect(await journalActivated(store, run.attestation.exportId)).toBe(false);
  });

  it("exceptions : chacune doit être décidée explicitement ; une décision inconnue est refusée et rien n'est retenu", async () => {
    const keyless = randomUUID();
    const ref = `entitlement:${keyless}`;
    const undecided = setup([CLOSED], model({ keyless: [keyless] }));
    const first = await runInitialExport(undecided.ctx, null);
    expect(first.attestation).toMatchObject({ activatable: false, exceptions: [{ ref, decision: null }] });
    expect(await activationState(undecided.store, first.attestation.exportId)).toMatchObject({ reason: "export_not_activatable" });

    const decisions = JSON.stringify({ [ref]: "donnée de test, aucun droit commercial" });
    const decided = await runInitialExport(undecided.ctx, decisions);
    expect(decided.attestation).toMatchObject({ activatable: true, exceptions: [{ ref, decision: "donnée de test, aucun droit commercial" }] });
    expect(decided.attestation.decisionsSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(await activationState(undecided.store, decided.attestation.exportId)).toMatchObject({ status: "active" });

    const stale = await runInitialExport(undecided.ctx, JSON.stringify({ [ref]: "donnée de test", "entitlement:inconnu": "test" }));
    expect(stale).toMatchObject({ persisted: "written", decisionsRejected: expect.stringContaining("unknown exception"),
      attestation: { activatable: false, decisionsSha256: null, exceptions: [{ ref, decision: null }] } });
    await expect(runInitialExport(undecided.ctx, "[]")).rejects.toThrow("JSON object");
  });
});

describe("finalisation S2 — porte de mise en service et retour arrière", () => {
  it("identifiant absent, invalide ou inconnu ; attestation altérée : journal jamais en service", async () => {
    const { store, ctx } = setup([CLOSED]);
    expect(await activationState(store, undefined)).toEqual({ status: "inactive", reason: "invalid_export_id" });
    expect(await activationState(store, "../x")).toEqual({ status: "inactive", reason: "invalid_export_id" });
    expect(await activationState(store, randomUUID())).toEqual({ status: "inactive", reason: "export_missing" });
    const run = await runInitialExport(ctx, null, randomUUID());
    const forged = randomUUID();
    await createOnce(store, exportReportPath(forged), canonicalJson({ ...run.attestation, exportId: forged,
      report: { ...run.attestation.report, succeeded: false } }));
    expect(await activationState(store, forged)).toEqual({ status: "inactive", reason: "export_not_activatable" });
    const other = randomUUID();
    await createOnce(store, exportReportPath(other), canonicalJson(run.attestation));
    expect(await activationState(store, other)).toEqual({ status: "inactive", reason: "export_invalid" });
  });

  it("révocation : définitive, idempotente, portail fermé exigé ; un nouvel export est nécessaire pour réactiver", async () => {
    const { store, ctx } = setup([CLOSED]);
    const run = await runInitialExport(ctx, null);
    const id = run.attestation.exportId;
    expect(await exportStatus(ctx, id)).toMatchObject({ status: "active" });
    expect(await revokeInitialExport(ctx, id, "retour arrière décidé par le QG")).toBe("written");
    expect(await revokeInitialExport(ctx, id, "second passage")).toBe("written");
    expect(JSON.parse((await readStrong(store, exportRevocationPath(id)))!.data)).toMatchObject({ reason: "retour arrière décidé par le QG" });
    expect(await exportStatus(ctx, id)).toEqual({ status: "inactive", reason: "export_revoked" });
    expect((await readStrong(store, exportReportPath(id)))?.data).toBe(canonicalJson(run.attestation));
    const open = setup([OPEN]);
    await expect(revokeInitialExport({ ...open.ctx, deps: ctx.deps }, randomUUID(), "motif valable")).rejects.toBeInstanceOf(PortalOpenError);
    const again = await runInitialExport(ctx, null);
    expect(await exportStatus(ctx, again.attestation.exportId)).toMatchObject({ status: "active" });
  });

  it("solde avant retour arrière : portail fermé exigé, même fenêtre que le contrôle planifié", async () => {
    expect(SETTLE_WINDOW_DAYS).toBe(ROUTINE_WINDOW_DAYS);
    await expect(settleJournal(setup([OPEN]).ctx)).rejects.toBeInstanceOf(PortalOpenError);
    expect(await settleJournal(setup([CLOSED]).ctx)).toEqual({ resumed: [], restored: [], deleted: [], anomalies: [], unresolved: [] });
  });

  it("cache d'activation : seul un résultat positif est conservé", async () => {
    const { store, ctx } = setup([CLOSED]);
    const id = randomUUID();
    expect(await journalActivated(store, id, 0)).toBe(false);
    await runInitialExport(ctx, null, id);
    expect(await journalActivated(store, id, 1)).toBe(true);
    await createOnce(store, exportRevocationPath(id), "{}");
    expect(await journalActivated(store, id, 2)).toBe(true);
    expect(await journalActivated(store, id, 5 * 60_000 + 2)).toBe(false);
  });
});

describe("finalisation S2 — sonde du portail", () => {
  it("fermé seulement sur 503 avec le texte exact du portail ; https exigé ; erreur réseau = ouvert", async () => {
    const answer = (r: Response) => (async () => r) as unknown as typeof fetch;
    expect(await probeSuspension("https://h.example", answer(CLOSED()), now)).toEqual({ at: now().toISOString(), status: 503, suspended: true });
    expect((await probeSuspension("https://h.example", answer(new Response("maintenance", { status: 503 })), now)).suspended).toBe(false);
    expect((await probeSuspension("https://h.example", answer(OPEN()), now)).suspended).toBe(false);
    expect(await probeSuspension("https://h.example", (async () => { throw new Error("x"); }) as unknown as typeof fetch, now))
      .toMatchObject({ status: 0, suspended: false });
    await expect(probeSuspension("http://h.example", answer(CLOSED()), now)).rejects.toThrow("https");
  });
});

describe("finalisation S2 — outil opérateur exécutable", () => {
  it("se charge hors Next.js avec le seul crochet du dépôt et refuse sans configuration, sans rien imprimer de sensible", () => {
    const root = join(import.meta.dirname, "..", "..");
    const cli = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", "--import",
      "./scripts/premium-journal/register.mjs", "scripts/premium-journal/journal-operator.mjs", "export"],
    { cwd: root, encoding: "utf8", env: { PATH: process.env.PATH ?? "", NODE_ENV: "test" }, timeout: 30_000 });
    expect(cli.stderr.trim()).toBe("premium journal operator: HERITAGE_PREMIUM_JOURNAL_PRODUCTION_URL (https) is required");
    expect(cli.stdout).toBe("");
    expect(cli.status).toBe(2);
  });
});

describe("intégration S2 — lecture d'une entrée du journal (qualification)", () => {
  it("lit en cohérence forte, masque les empreintes de clé, refuse une cible mal formée", async () => {
    const { store, ctx } = setup([CLOSED]);
    const entitlementId = randomUUID();
    await createOnce(store, claimKeyPath(entitlementId), canonicalJson({ version: 1, kind: "key", state: "consumed",
      request: { entitlementId, keyHash: "a".repeat(64) }, outcome: { at: "2026-12-21T10:00:00.123456Z" } }));
    const read = await inspectJournal(ctx, parseInspectTarget(["key", entitlementId]));
    expect(read).toEqual({ path: claimKeyPath(entitlementId), present: true, entry: { version: 1, kind: "key", state: "consumed",
      request: { entitlementId, keyHash: "[masquée]" }, outcome: { at: "2026-12-21T10:00:00.123456Z" } } });
    expect(JSON.stringify(read)).not.toContain("a".repeat(64));
    expect(await inspectJournal(ctx, parseInspectTarget(["grant", "direct_payment", "stripe:cs_test_x"])))
      .toEqual({ path: grantPath("direct_payment", "stripe:cs_test_x"), present: false, entry: null });
    for (const bad of [["key", "x"], ["grant", "etsy", "r"], ["term"], ["key", entitlementId, "extra"]]) {
      expect(() => parseInspectTarget(bad)).toThrow("usage");
    }
  });
});
