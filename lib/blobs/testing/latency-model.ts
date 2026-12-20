// T5-B2 — vague 1, lot B2.7 (modèle seulement, aucun raccordement runtime).
// Modèle de durée et de coût des chemins qui appelleront writeDecision, bâti
// sur les mesures réelles T5-B1 (2026-12-19, 500 manches) et sur le
// comportement documenté du SDK @netlify/blobs 11.1.12. Détail et
// justification : docs/hh1-couts.md.

/** Mesures réelles T5-B1 (ms), fonctions us-east-2 → Blobs eu-central-1, HTTP/2. */
export const MEASURED = {
  write: { p50: 188, p95: 327, p99: 338, max: 1310 },
  strongRead: { p50: 311, p99: 339 },
  /** Ratio observé sur la facture du banc : 6,34 GB-h ≈ 63 crédits. */
  creditsPerGbHour: 63 / 6.34,
} as const;

/** Comportement du SDK 11.1.12 (src/retry.ts) : non configurable. */
export const SDK = { retries: 5, retryDelayMs: 5_000 } as const;

/** Limites documentées des fonctions Netlify (ms). */
export const LIMITS = { synchronous: 60_000, scheduled: 30_000, background: 15 * 60_000 } as const;

export interface CallParameters {
  /** Délai par tentative imposé par le `fetch` du store (AbortSignal.timeout). */
  attemptTimeoutMs: number;
}

/** Pire cas d'UN appel SDK : 6 tentatives expirées, 5 attentes de 5 s. */
export function sdkCallWorstCaseMs({ attemptTimeoutMs }: CallParameters): number {
  return (SDK.retries + 1) * attemptTimeoutMs + SDK.retries * SDK.retryDelayMs;
}

/** Pire cas de writeDecision SANS échéance : une écriture puis une relecture forte. */
export function writeDecisionWorstCaseMs(parameters: CallParameters): number {
  return 2 * sdkCallWorstCaseMs(parameters);
}

/**
 * Traîne après l'échéance, si le `fetch` du store est lié au signal
 * d'échéance (AbortSignal.any) : chaque tentative restante avorte
 * immédiatement, seules subsistent les attentes du SDK. writeDecision
 * n'émet plus aucune requête nouvelle une fois l'échéance passée.
 */
export function tailAfterDeadlineMs(): number {
  return SDK.retries * SDK.retryDelayMs;
}

/** Durée typique d'une décision (écriture + relecture), percentiles mesurés. */
export function writeDecisionTypicalMs(percentile: "p50" | "p99"): number {
  return MEASURED.write[percentile] + MEASURED.strongRead[percentile];
}

export interface PathModel {
  name: string;
  limitMs: number;
  /** Échéance passée à writeDecision (ou au lot de décisions) par ce chemin. */
  deadlineMs: number;
  /** Le chemin garde-t-il la fonction vivante après sa réponse (context.waitUntil) ? */
  waitsForTail: boolean;
  /** Marge pour démarrage à froid, sérialisation, réponse. */
  overheadMs: number;
}

/** Durée maximale du chemin : échéance + traîne éventuelle + marge. */
export function pathWorstCaseMs(path: PathModel): number {
  return path.deadlineMs + (path.waitsForTail ? tailAfterDeadlineMs() : 0) + path.overheadMs;
}

export function fitsLimit(path: PathModel): boolean {
  return pathWorstCaseMs(path) <= path.limitMs;
}

/** Les trois chemins retenus (docs/hh1-couts.md §3). */
export const PATHS: readonly PathModel[] = [
  // Chemin utilisateur : 10 s puis « confirmation en cours » ; la fin de
  // l'écriture en vol peut être attendue par waitUntil, bornée par la traîne.
  { name: "utilisateur (synchrone)", limitMs: LIMITS.synchronous, deadlineMs: 10_000, waitsForTail: true,
    overheadMs: 5_000 },
  // Contrôle planifié : détection en lecture seule ; il rend la main à
  // l'échéance sans attendre les lectures abandonnées (aucune n'écrit).
  { name: "contrôle planifié", limitMs: LIMITS.scheduled, deadlineMs: 20_000, waitsForTail: false,
    overheadMs: 5_000 },
  // Réconciliateur : lot borné de décisions, chacune sous échéance propre.
  { name: "réconciliateur (arrière-plan)", limitMs: LIMITS.background, deadlineMs: 13 * 60_000, waitsForTail: true,
    overheadMs: 30_000 },
];

/** Échéance par décision dans le réconciliateur, et taille de lot garantie au pire cas. */
export const RECONCILER = { perDecisionDeadlineMs: 60_000 } as const;
export function reconcilerGuaranteedBatch(): number {
  const background = PATHS.find((path) => path.name.startsWith("réconciliateur"))!;
  return Math.floor(background.deadlineMs / RECONCILER.perDecisionDeadlineMs);
}

export interface CostParameters {
  decisionsPerMonth: number;
  /** Durée facturée par décision (s), mémoire 1 Go. */
  secondsPerDecision: number;
  memoryGb: number;
  dailyCheckSeconds: number;
  reconciliationsPerMonth: number;
  secondsPerReconciliation: number;
}

export const DEFAULT_COST: CostParameters = { decisionsPerMonth: 1_000, secondsPerDecision: 1, memoryGb: 1,
  dailyCheckSeconds: 10, reconciliationsPerMonth: 20, secondsPerReconciliation: 30 };

/** Crédits de calcul Netlify par mois (Blobs : aucun poste de crédit dans la grille actuelle). */
export function monthlyComputeCredits(p: CostParameters = DEFAULT_COST): {
  decisions: number; dailyCheck: number; reconciliations: number; total: number } {
  const credits = (seconds: number) => (seconds * p.memoryGb / 3_600) * MEASURED.creditsPerGbHour;
  const decisions = credits(p.decisionsPerMonth * p.secondsPerDecision);
  const dailyCheck = credits(30 * p.dailyCheckSeconds);
  const reconciliations = credits(p.reconciliationsPerMonth * p.secondsPerReconciliation);
  return { decisions, dailyCheck, reconciliations, total: decisions + dailyCheck + reconciliations };
}

/** Vague 2 (historique, réserve R2) : 7 écritures, 23 lectures fortes, avant les optimisations de vague 3. */
export const HH1_DECISION_CALLS_V2 = { writes: 7, strongReads: 23 } as const;

/**
 * Vague 3 — appels Blobs mesurés d'une décision HH1 complète par l'adaptateur
 * (admission, reçu, confirmation, chaînage, index, tête, relecture du reçu par
 * Hh1Durability), après cache des clés immuables et réemploi de la tête :
 * verrouillé par lib/entitlement/hh1-budget.test.ts, dans les deux modes.
 */
export const HH1_DECISION_CALLS = { writes: 7, strongReads: 16 } as const;
/** Même parcours avec `trustAck` : les 7 accusés `modified:true` dispensent de leur relecture. */
export const HH1_DECISION_CALLS_TRUST_ACK = { writes: 7, strongReads: 9 } as const;

/**
 * Durée d'une décision, appels séquentiels, aux latences T5-B1 (fonctions
 * us-east-2 → Blobs eu-central-1). `trustAck` : C2, prouvé en réel (960
 * accusés, 0 contredit) ; une issue ambiguë reste toujours relue.
 */
export function hh1DecisionMs(percentile: "p50" | "p99", options: { trustAck?: boolean } = {}): number {
  const calls = options.trustAck ? HH1_DECISION_CALLS_TRUST_ACK : HH1_DECISION_CALLS;
  return calls.writes * MEASURED.write[percentile] + calls.strongReads * MEASURED.strongRead[percentile];
}

/**
 * HYPOTHÈSES, NON MESURÉES (H-SUPA) : latences Supabase depuis une fonction
 * Netlify, région non colocalisée, du même ordre que les mesures Blobs
 * inter-régions. À qualifier en B2.6, jamais présentées comme une mesure.
 */
export const ASSUMED_SUPABASE = {
  rpc: { p50: 120, p99: 450 },
  storageUpload: { p50: 200, p99: 700 },
} as const;

export type SupabaseLatency = { rpc: { p50: number; p99: number }; storageUpload: { p50: number; p99: number } };

/**
 * Chemin utilisateur complet, vague 3 (docs/hh1-t5b2-vague3.md §4) :
 * réservation SQL → décision HH1 → copies S2 et S3 EN PARALLÈLE (la décision
 * et le reçu sont déjà en cache : aucun appel Blobs de plus) → application
 * SQL. Somme de percentiles : borne pessimiste, pas une distribution.
 */
export function hh1UserPathMs(percentile: "p50" | "p99",
  options: { trustAck?: boolean; supabase?: SupabaseLatency } = {}): number {
  const supabase = options.supabase ?? ASSUMED_SUPABASE;
  const reserve = supabase.rpc[percentile];
  const copies = Math.max(supabase.storageUpload[percentile], supabase.rpc[percentile]);
  const apply = supabase.rpc[percentile];
  return reserve + hh1DecisionMs(percentile, options) + copies + apply;
}

/** Appels facturables d'une décision (coût proportionnel à l'activité, arbitrage 5). */
export function hh1CallsPerDecision(options: { trustAck?: boolean } = {}) {
  const blobs = options.trustAck ? HH1_DECISION_CALLS_TRUST_ACK : HH1_DECISION_CALLS;
  return { blobsWrites: blobs.writes, blobsStrongReads: blobs.strongReads, sqlCalls: 3, storageUploads: 1 };
}
