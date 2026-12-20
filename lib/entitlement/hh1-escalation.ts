// T5-B2 — préparation vague 4. Arbitrage D-V3-2 : délais d'escalade, alertes
// dédupliquées et regroupées, notification des familles à la résolution.
//
//   10 s     confirmation différée et message rassurant (si la demande est
//            enregistrée durablement et le suivi disponible : hh1-family-status) ;
//   15 min   alerte interne automatique ;
//   1 h      incident prioritaire dans l'administration centrale ;
//   aussitôt anomalie grave de sécurité (divergence de copies, chaîne au-delà
//            d'un gel, paramètres changés) ;
//   résolution : notification automatique à la famille, une seule fois.
//
// Aucune surveillance manuelle : le réconciliateur appelle `foldAlerts` à
// chaque passage. Une opération ne crée jamais deux alertes, et toutes les
// opérations d'une même situation partagent une alerte : la PO lit une ligne
// par situation, pas une ligne par opération. Une notification n'est émise
// qu'à l'ouverture d'une alerte, quand sa priorité monte, et à sa fermeture.
//
// Priorités alignées sur l'administration commerce du Chef 10 (P1, P2) ;
// l'intégration administrative relève du Chef 12 (contrat :
// docs/hh1-v4-preparation.md §3). Aucun runtime n'importe ce module.
import type { FamilyStatusKey } from "./hh1-family-status";
import type { UnresolvedAction } from "./hh1-unresolved";

export const ESCALATION = {
  deferAfterMs: 10_000,
  alertAfterMs: 15 * 60_000,
  incidentAfterMs: 3_600_000,
} as const;

export type EscalationLevel = "none" | "deferred" | "alert" | "incident" | "security";

/** Motifs de mode sûr qui sont des anomalies graves de sécurité (classifyFailure → "conflict"). */
const SECURITY_HOLDS = new Set(["divergence detected"]);

export function escalationLevel(ageMs: number, action: UnresolvedAction): EscalationLevel {
  if (action.action === "hold" && SECURITY_HOLDS.has(action.reason)) return "security";
  if (ageMs >= ESCALATION.incidentAfterMs) return "incident";
  // Un mode sûr n'aboutira pas seul : l'alerte est immédiate, l'incident vient à 1 h.
  if (action.action === "hold" || ageMs >= ESCALATION.alertAfterMs) return "alert";
  return ageMs >= ESCALATION.deferAfterMs ? "deferred" : "none";
}

export type AlertKind = "activation_delayed" | "manual_review" | "security_anomaly";
export type AlertPriority = "P1" | "P2";

export type OperationSignal = { operationId: string; ageMs: number; action: UnresolvedAction };

export type Hh1Alert = {
  kind: AlertKind;
  priority: AlertPriority;
  /** Opérations concernées, sans doublon, triées. */
  operations: string[];
  openedAt: number;
  updatedAt: number;
};

export type AlertNotice = { event: "opened" | "raised" | "resolved"; kind: AlertKind; priority: AlertPriority; summary: string };

function classify(signal: OperationSignal): { kind: AlertKind; priority: AlertPriority } | null {
  const level = escalationLevel(signal.ageMs, signal.action);
  if (level === "security") return { kind: "security_anomaly", priority: "P1" };
  if (level === "none" || level === "deferred") return null;
  const priority: AlertPriority = level === "incident" ? "P1" : "P2";
  return { kind: signal.action.action === "hold" ? "manual_review" : "activation_delayed", priority };
}

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

/** Résumé lisible par la PO, sans jargon. */
export function alertSummary(kind: AlertKind, priority: AlertPriority, count: number): string {
  const activations = `${count} ${plural(count, "activation Premium", "activations Premium")}`;
  switch (kind) {
    case "security_anomaly":
      return `${activations} ${plural(count, "est suspendue", "sont suspendues")} par précaution : une incohérence entre les sauvegardes a été détectée. Une vérification immédiate est nécessaire.`;
    case "manual_review":
      return priority === "P1"
        ? `${activations} ${plural(count, "attend", "attendent")} une décision humaine depuis plus d'une heure (paiement remboursé en partie, contesté ou incohérent). Rien n'est attribué ni refusé automatiquement.`
        : `${activations} ${plural(count, "demande", "demandent")} une décision humaine (paiement remboursé en partie, contesté ou incohérent). Rien n'est attribué ni refusé automatiquement.`;
    case "activation_delayed":
      return priority === "P1"
        ? `${activations} ${plural(count, "n'aboutit pas", "n'aboutissent pas")} depuis plus d'une heure. Les familles sont informées et n'ont rien à refaire ; une vérification par l'équipe est nécessaire.`
        : `${activations} ${plural(count, "attend", "attendent")} depuis plus de 15 minutes. Le système réessaie automatiquement ; aucune action n'est demandée pour l'instant.`;
  }
}

const RESOLVED: Record<AlertKind, string> = {
  security_anomaly: "Résolu : plus aucune activation Premium n'est suspendue pour incohérence.",
  manual_review: "Résolu : plus aucune activation Premium n'attend de décision humaine.",
  activation_delayed: "Résolu : les activations Premium en attente ont toutes abouti ou ont été traitées.",
};

export const resolvedSummary = (kind: AlertKind) => RESOLVED[kind];

/**
 * Intègre les signaux d'un passage du réconciliateur. `signals` décrit TOUTES
 * les opérations encore non résolues : une opération absente est résolue et
 * quitte son alerte ; une alerte vide se ferme. Pure et idempotente : rejouer
 * le même passage ne produit aucune notification.
 */
export function foldAlerts(open: readonly Hh1Alert[], signals: readonly OperationSignal[], now: number):
  { alerts: Hh1Alert[]; notices: AlertNotice[] } {
  const wanted = new Map<AlertKind, { priority: AlertPriority; operations: Set<string> }>();
  for (const signal of signals) {
    const target = classify(signal);
    if (target === null) continue;
    const group = wanted.get(target.kind) ?? { priority: "P2" as AlertPriority, operations: new Set<string>() };
    if (target.priority === "P1") group.priority = "P1";
    group.operations.add(signal.operationId);
    wanted.set(target.kind, group);
  }
  const alerts: Hh1Alert[] = [];
  const notices: AlertNotice[] = [];
  const kinds: AlertKind[] = ["security_anomaly", "activation_delayed", "manual_review"];
  for (const kind of kinds) {
    const before = open.find((a) => a.kind === kind);
    const group = wanted.get(kind);
    if (!group) {
      if (before) notices.push({ event: "resolved", kind, priority: before.priority,
        summary: resolvedSummary(kind) });
      continue;
    }
    const operations = [...group.operations].sort();
    // Une priorité ne redescend pas tant que l'alerte reste ouverte : la PO n'est pas réveillée deux fois.
    const priority: AlertPriority = before?.priority === "P1" ? "P1" : group.priority;
    const changed = !before || before.priority !== priority || before.operations.join() !== operations.join();
    alerts.push({ kind, priority, operations, openedAt: before?.openedAt ?? now, updatedAt: changed ? now : before.updatedAt });
    if (!before) notices.push({ event: "opened", kind, priority, summary: alertSummary(kind, priority, operations.length) });
    else if (before.priority !== priority) notices.push({ event: "raised", kind, priority, summary: alertSummary(kind, priority, operations.length) });
  }
  return { alerts, notices };
}

/**
 * Notification à la famille quand l'opération est résolue après une
 * confirmation différée (la famille a pu quitter la page). Une seule par
 * opération : `id` sert de clé d'idempotence à l'envoi.
 *
 * Arbitrage PO vague 4 n° 1 : une famille à qui `payment.authorization` a
 * promis « Nous vous informerons dès que la situation sera clarifiée »
 * (`promised`) est notifiée sur TOUT état clarifié — activation, échec
 * vérifié, remboursement confirmé, paiement confirmé en cours d'activation —
 * jamais sur un état encore incertain.
 */
export function resolutionNotice(operationId: string, familyWasDeferred: boolean, status: FamilyStatusKey,
  promised = false): { id: string; status: FamilyStatusKey } | null {
  const final: readonly FamilyStatusKey[] = [
    "activated", "not_completed", "payment.failed", "refund.confirmed", "refund.confirmed.premium_kept",
  ];
  const clarified: readonly FamilyStatusKey[] = [...final, "paid.pending.durable", "paid.pending.recording"];
  if (!(promised ? clarified : familyWasDeferred ? final : []).includes(status)) return null;
  return { id: `hh1-resolution/${operationId}`, status };
}
