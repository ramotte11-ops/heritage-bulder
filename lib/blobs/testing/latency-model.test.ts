import { describe, expect, it } from "vitest";
import { ASSUMED_SUPABASE, DEFAULT_COST, HH1_DECISION_CALLS, HH1_DECISION_CALLS_TRUST_ACK, HH1_DECISION_CALLS_V2, hh1CallsPerDecision, hh1DecisionMs, hh1UserPathMs, LIMITS, MEASURED, PATHS, fitsLimit, monthlyComputeCredits, pathWorstCaseMs, reconcilerGuaranteedBatch,
  RECONCILER, sdkCallWorstCaseMs, tailAfterDeadlineMs, writeDecisionTypicalMs, writeDecisionWorstCaseMs } from "./latency-model";

const call = { attemptTimeoutMs: 3_000 };

describe("CR-7.1 — budgets d'exécution Netlify (modèle)", () => {
  it("C7 : un appel SDK avec 3 s par tentative coûte au pire 43 s", () => {
    expect(sdkCallWorstCaseMs(call)).toBe(43_000);
  });

  it("constat : sans échéance, writeDecision peut atteindre 86 s et dépasser une fonction synchrone", () => {
    expect(writeDecisionWorstCaseMs(call)).toBe(86_000);
    expect(writeDecisionWorstCaseMs(call)).toBeGreaterThan(LIMITS.synchronous);
  });

  it("aucun délai par tentative raisonnable ne fait tenir un appel nu dans un chemin planifié", () => {
    // Il faudrait moins de 0,84 s par tentative, alors que le maximum mesuré est 1,31 s.
    const largest = (LIMITS.scheduled - 5 * 5_000) / 6;
    expect(largest).toBeLessThan(MEASURED.write.max);
    expect(sdkCallWorstCaseMs({ attemptTimeoutMs: MEASURED.write.max })).toBeGreaterThan(LIMITS.scheduled);
  });

  it("donc chaque chemin passe une échéance ; avec elle, chacun tient dans sa limite", () => {
    for (const path of PATHS) {
      expect(fitsLimit(path), `${path.name} : ${pathWorstCaseMs(path)} ms > ${path.limitMs} ms`).toBe(true);
    }
    expect(PATHS.map((p) => [p.name, pathWorstCaseMs(p)])).toEqual([
      ["utilisateur (synchrone)", 40_000],
      ["contrôle planifié", 25_000],
      ["réconciliateur (arrière-plan)", 13 * 60_000 + 25_000 + 30_000],
    ]);
  });

  it("le contrôle planifié ne doit jamais attendre sa traîne : il dépasserait 30 s", () => {
    const scheduled = PATHS.find((p) => p.name === "contrôle planifié")!;
    expect(scheduled.waitsForTail).toBe(false);
    expect(fitsLimit({ ...scheduled, waitsForTail: true })).toBe(false);
  });

  it("une décision tient dans l'échéance du réconciliateur, et un lot de 13 est garanti au pire cas", () => {
    expect(tailAfterDeadlineMs()).toBe(25_000);
    expect(RECONCILER.perDecisionDeadlineMs).toBeLessThanOrEqual(LIMITS.synchronous);
    expect(reconcilerGuaranteedBatch()).toBe(13);
  });

  it("C9 : une décision typique prend 0,5 à 0,7 s, très en deçà de l'échéance utilisateur de 10 s", () => {
    expect(writeDecisionTypicalMs("p50")).toBe(499);
    expect(writeDecisionTypicalMs("p99")).toBe(677);
    expect(writeDecisionTypicalMs("p99") * 10).toBeLessThan(PATHS[0].deadlineMs);
  });
});

describe("B2.7 — modèle de coût mensuel", () => {
  it("≈ 5 crédits par mois pour 1 000 décisions, conforme au dossier d'arbitrage", () => {
    const cost = monthlyComputeCredits();
    expect(cost.decisions).toBeCloseTo(2.76, 1);
    expect(cost.dailyCheck).toBeCloseTo(0.83, 1);
    expect(cost.reconciliations).toBeCloseTo(1.66, 1);
    expect(cost.total).toBeCloseTo(5.24, 1);
  });

  it("le coût croît linéairement avec le nombre de décisions", () => {
    const base = monthlyComputeCredits();
    const tenfold = monthlyComputeCredits({ ...DEFAULT_COST, decisionsPerMonth: 10_000 });
    expect(tenfold.decisions).toBeCloseTo(base.decisions * 10, 6);
  });
});

describe("Vague 2 — budget réel d'une décision HH1 (réserve chiffrée, historique)", () => {
  it("7 écritures et 23 lectures fortes : ≈ 8,5 s en p50 et ≈ 10,2 s en p99 aux latences T5-B1 inter-régions", () => {
    expect(HH1_DECISION_CALLS_V2).toEqual({ writes: 7, strongReads: 23 });
    const ms = (p: "p50" | "p99") => 7 * MEASURED.write[p] + 23 * MEASURED.strongRead[p];
    expect(ms("p50")).toBe(8_469);
    expect(ms("p99")).toBe(10_163);
    expect(ms("p99")).toBeGreaterThan(PATHS[0].deadlineMs);
  });
});

describe("Vague 3 — R2 traitée : nouveau modèle (estimation, pas une mesure)", () => {
  it("décision seule : 7 écritures et 16 lectures fortes, ≈ 6,3 s en p50 et ≈ 7,8 s en p99", () => {
    expect(HH1_DECISION_CALLS).toEqual({ writes: 7, strongReads: 16 });
    expect(hh1DecisionMs("p50")).toBe(6_292);
    expect(hh1DecisionMs("p99")).toBe(7_790);
  });

  it("décision seule avec trustAck : 9 lectures fortes, ≈ 4,1 s en p50 et ≈ 5,4 s en p99", () => {
    expect(HH1_DECISION_CALLS_TRUST_ACK).toEqual({ writes: 7, strongReads: 9 });
    expect(hh1DecisionMs("p50", { trustAck: true })).toBe(4_115);
    expect(hh1DecisionMs("p99", { trustAck: true })).toBe(5_417);
  });

  it("chemin utilisateur complet (réservation, décision, copies S2 ∥ S3, application) : p99 sous 10 s", () => {
    expect(hh1UserPathMs("p50")).toBe(120 + 6_292 + 200 + 120);
    expect(hh1UserPathMs("p99")).toBe(450 + 7_790 + 700 + 450);
    expect(hh1UserPathMs("p99")).toBe(9_390);
    expect(hh1UserPathMs("p99")).toBeLessThan(PATHS[0].deadlineMs);
    expect(hh1UserPathMs("p99", { trustAck: true })).toBe(7_017);
  });

  it("sensibilité : avec des latences Supabase doublées, seul trustAck garde le p99 sous 10 s", () => {
    const doubled = { rpc: { p50: 240, p99: 900 }, storageUpload: { p50: 400, p99: 1_400 } };
    expect(ASSUMED_SUPABASE.rpc.p99 * 2).toBe(doubled.rpc.p99);
    expect(hh1UserPathMs("p99", { supabase: doubled })).toBeGreaterThan(PATHS[0].deadlineMs);
    expect(hh1UserPathMs("p99", { supabase: doubled, trustAck: true })).toBeLessThan(PATHS[0].deadlineMs);
  });

  it("crédits Netlify au modèle pour 1 000 décisions par mois (durée p50 du chemin utilisateur) : ≈ 21, ≈ 15 avec trustAck", () => {
    const credits = (trustAck: boolean) => monthlyComputeCredits({ ...DEFAULT_COST, secondsPerDecision: hh1UserPathMs("p50", { trustAck }) / 1_000 });
    expect(Math.round(credits(false).total)).toBe(21);
    expect(Math.round(credits(true).total)).toBe(15);
    // Linéaire : dix fois plus de décisions, environ dix fois le poste « décisions ».
    const tenfold = monthlyComputeCredits({ ...DEFAULT_COST, decisionsPerMonth: 10_000, secondsPerDecision: hh1UserPathMs("p50") / 1_000 });
    expect(tenfold.decisions / credits(false).decisions).toBeCloseTo(10, 6);
  });

  it("coût par décision proportionnel à l'activité", () => {
    expect(hh1CallsPerDecision()).toEqual({ blobsWrites: 7, blobsStrongReads: 16, sqlCalls: 3, storageUploads: 1 });
    expect(hh1CallsPerDecision({ trustAck: true }).blobsStrongReads).toBe(9);
  });
});
