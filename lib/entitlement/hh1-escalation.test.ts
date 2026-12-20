import { describe, expect, it } from "vitest";
import {
  alertSummary, ESCALATION, escalationLevel, foldAlerts, resolutionNotice, type Hh1Alert, type OperationSignal,
} from "./hh1-escalation";
import type { UnresolvedAction } from "./hh1-unresolved";

// Préparation vague 4 — arbitrage D-V3-2 : délais d'escalade, alertes
// dédupliquées et regroupées, notification des familles à la résolution.

const wait: UnresolvedAction = { action: "wait", escalate: false, reason: "authority unreachable" };
const review: UnresolvedAction = { action: "hold", reason: "partially refunded before attribution" };
const divergence: UnresolvedAction = { action: "hold", reason: "divergence detected" };
const MIN = 60_000;

describe("D-V3-2 — paliers", () => {
  it("10 s : confirmation différée ; 15 min : alerte ; 1 h : incident ; anomalie de sécurité : aussitôt", () => {
    expect(ESCALATION).toEqual({ deferAfterMs: 10_000, alertAfterMs: 15 * MIN, incidentAfterMs: 60 * MIN });
    expect(escalationLevel(9_999, wait)).toBe("none");
    expect(escalationLevel(10_000, wait)).toBe("deferred");
    expect(escalationLevel(15 * MIN - 1, wait)).toBe("deferred");
    expect(escalationLevel(15 * MIN, wait)).toBe("alert");
    expect(escalationLevel(60 * MIN, wait)).toBe("incident");
    expect(escalationLevel(0, divergence)).toBe("security");
    // Un mode sûr n'aboutit pas seul : alerte immédiate, incident à 1 h.
    expect(escalationLevel(0, review)).toBe("alert");
    expect(escalationLevel(60 * MIN, review)).toBe("incident");
  });
});

describe("D-V3-2 — alertes dédupliquées, regroupées, lisibles par la PO", () => {
  const signals = (ops: [string, number, UnresolvedAction][]): OperationSignal[] =>
    ops.map(([operationId, ageMs, action]) => ({ operationId, ageMs, action }));

  it("une alerte par situation, quel que soit le nombre d'opérations ; rejouer un passage ne notifie rien", () => {
    const pass = signals([["a", 20 * MIN, wait], ["b", 16 * MIN, wait], ["c", 5_000, wait], ["a", 20 * MIN, wait]]);
    const first = foldAlerts([], pass, 1);
    expect(first.alerts).toEqual([{ kind: "activation_delayed", priority: "P2", operations: ["a", "b"], openedAt: 1, updatedAt: 1 }]);
    expect(first.notices).toEqual([{ event: "opened", kind: "activation_delayed", priority: "P2",
      summary: "2 activations Premium attendent depuis plus de 15 minutes. Le système réessaie automatiquement ; aucune action n'est demandée pour l'instant." }]);
    const replay = foldAlerts(first.alerts, pass, 2);
    expect(replay.notices).toEqual([]);
    expect(replay.alerts).toEqual(first.alerts);
  });

  it("une nouvelle opération rejoint l'alerte sans nouvelle notification ; le passage à 1 h la fait monter en P1 une fois", () => {
    const open = foldAlerts([], signals([["a", 20 * MIN, wait]]), 1).alerts;
    const joined = foldAlerts(open, signals([["a", 30 * MIN, wait], ["b", 15 * MIN, wait]]), 2);
    expect(joined.notices).toEqual([]);
    expect(joined.alerts[0]).toMatchObject({ operations: ["a", "b"], priority: "P2", openedAt: 1, updatedAt: 2 });
    const raised = foldAlerts(joined.alerts, signals([["a", 61 * MIN, wait], ["b", 46 * MIN, wait]]), 3);
    expect(raised.notices).toEqual([{ event: "raised", kind: "activation_delayed", priority: "P1",
      summary: alertSummary("activation_delayed", "P1", 2) }]);
    // La priorité ne redescend pas tant que l'alerte reste ouverte.
    const after = foldAlerts(raised.alerts, signals([["b", 50 * MIN, wait]]), 4);
    expect(after.alerts[0]).toMatchObject({ priority: "P1", operations: ["b"] });
    expect(after.notices).toEqual([]);
  });

  it("anomalie de sécurité : alerte P1 immédiate, distincte ; résolution : alerte fermée et notifiée une fois", () => {
    const opened = foldAlerts([], signals([["x", 0, divergence], ["y", 0, review]]), 1);
    expect(opened.alerts.map((a) => [a.kind, a.priority])).toEqual([["security_anomaly", "P1"], ["manual_review", "P2"]]);
    expect(opened.notices.map((n) => n.event)).toEqual(["opened", "opened"]);
    const resolved = foldAlerts(opened.alerts, signals([["y", 2 * MIN, review]]), 2);
    expect(resolved.alerts.map((a) => a.kind)).toEqual(["manual_review"]);
    expect(resolved.notices).toEqual([{ event: "resolved", kind: "security_anomaly", priority: "P1",
      summary: "Résolu : plus aucune activation Premium n'est suspendue pour incohérence." }]);
    expect(foldAlerts(resolved.alerts, signals([["y", 3 * MIN, review]]), 3).notices).toEqual([]);
  });

  it("les résumés sont compréhensibles par la PO : aucun jargon technique ni identifiant", () => {
    const jargon = /HH1|rang|rank|blob|base de données|CAS|digest|époque|epoch|opération|operation|réconcil|Supabase|Netlify|Stripe|[0-9a-f]{8}-/i;
    const all: Hh1Alert["kind"][] = ["activation_delayed", "manual_review", "security_anomaly"];
    for (const kind of all) for (const priority of ["P1", "P2"] as const) for (const n of [1, 3]) {
      const text = alertSummary(kind, priority, n);
      expect(text).not.toMatch(jargon);
      expect(text).toContain(String(n));
    }
    expect(alertSummary("activation_delayed", "P2", 1)).toBe(
      "1 activation Premium attend depuis plus de 15 minutes. Le système réessaie automatiquement ; aucune action n'est demandée pour l'instant.");
  });
});

describe("D-V3-2 — notification de la famille à la résolution", () => {
  it("seulement si la famille a reçu une confirmation différée, une fois par opération, sur une issue réelle", () => {
    expect(resolutionNotice("op", false, "activated")).toBeNull();
    expect(resolutionNotice("op", true, "activated")).toEqual({ id: "hh1-resolution/op", status: "activated" });
    expect(resolutionNotice("op", true, "payment.failed")).toEqual({ id: "hh1-resolution/op", status: "payment.failed" });
    for (const pending of ["pending.durable", "payment.verifying", "checking", "delayed", "paid.pending.durable"] as const) {
      expect(resolutionNotice("op", true, pending)).toBeNull();
    }
    expect(resolutionNotice("op", true, "refund.confirmed")).toEqual({ id: "hh1-resolution/op", status: "refund.confirmed" });
  });

  it("arbitrage PO vague 4 n° 1 : la promesse « Nous vous informerons » est tenue sur tout état clarifié, jamais sur une incertitude", () => {
    for (const clarified of ["activated", "not_completed", "payment.failed", "refund.confirmed", "refund.confirmed.premium_kept",
      "paid.pending.durable", "paid.pending.recording"] as const) {
      expect(resolutionNotice("op", false, clarified, true)).toEqual({ id: "hh1-resolution/op", status: clarified });
    }
    for (const uncertain of ["payment.verifying", "payment.authorization", "checking", "delayed", "pending.durable", "pending.recording"] as const) {
      expect(resolutionNotice("op", true, uncertain, true)).toBeNull();
    }
  });
});
