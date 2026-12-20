// T5-B2 — préparation vague 4. Gestion des époques et drainage avant gel
// (réserves R5 et R7). Spécification : docs/hh1-v4-preparation.md §4.
//
// Une époque = une clé de signature (docs/hh1-cles.md §1). On en change sur
// ÉVÉNEMENT seulement : rotation de clé, compromission, chaîne proche du
// plafond de parcours (CHAIN_RANKS_PER_EPOCH). Jamais au calendrier.
//
// Cycle d'une époque :
//   active   → reçoit les nouvelles opérations ;
//   draining → les NOUVELLES opérations sont liées à l'époque suivante ; les
//              opérations déjà liées ici s'y achèvent (réconciliateur) ;
//   sealing  → plus AUCUNE écriture ici, par personne ; on attend que toute
//              invocation démarrée avant l'annonce soit terminée (durée de vie
//              bornée d'une fonction + marge) ;
//   frozen   → tête gelée (I4) : l'époque ne peut plus jamais décider. Une
//              opération restée sans décision est RELIÉE à l'époque active.
//
// R5 (gel en vol) : le gel n'intervient qu'après `sealing`, quand plus aucun
// écrivain légitime ne vit. Si un écrivain viole quand même la règle, la
// chaîne dépasse la tête gelée : c'est une ANOMALIE détectée (mode sûr),
// jamais une raison de redécider ailleurs (test sur émulateur).
//
// R7 (témoin de projection et époques) : le lien opération → époque est
// porté par la projection (réservation), modifiable une seule fois et
// seulement d'une époque gelée sans décision vers l'époque active. Cela
// suppose une colonne d'époque dans la projection : nouvelle migration à
// préparer en mission dédiée (docs/hh1-v4-preparation.md §4), non écrite ici.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import { randomUUID } from "node:crypto";
import { CHAIN_RANKS_PER_EPOCH } from "./hh1-capacity";
import type { Decision, Head, Signed } from "./hh1-proof";

export type EpochPhase = "active" | "draining" | "sealing" | "frozen";

export const EPOCH_TIMING = {
  /** Durée de vie maximale d'une invocation synchrone Netlify (docs/hh1-couts.md §1). */
  maxInvocationMs: 60_000,
  /** Marge au-delà de la durée de vie avant de geler. */
  sealMarginMs: 60_000,
  /** Durée maximale de drainage : au-delà, les restes sont repris dans l'époque suivante. */
  drainMaxMs: 15 * 60_000,
  /** Part du plafond de parcours qui déclenche la préparation, puis la rotation. */
  prepareRatio: 0.5,
  rotateRatio: 0.8,
} as const;

export type EpochPlanFacts = {
  phase: EpochPhase;
  /** Longueur de la chaîne de l'époque. */
  chainRanks: number;
  /** Événement de rotation (nouvelle clé certifiée par la cérémonie automatisée). */
  rotationRequested: boolean;
  /** Révocation pour compromission : plus aucune signature de cette clé. */
  compromise: boolean;
  /** Époque suivante prête : certificat publié, store et secrets en place. */
  nextEpochReady: boolean;
  /** Entrée dans la phase courante (draining ou sealing), en ms. */
  phaseSince: number | null;
  /** Opérations liées à l'époque, encore sans décision. */
  inFlight: number;
  now: number;
};

export type EpochStep =
  | { step: "keep" }
  | { step: "prepare-next"; reason: string }
  | { step: "start-drain"; reason: string }
  | { step: "wait"; remainingMs: number }
  | { step: "seal" }
  | { step: "freeze"; leftovers: number };

/** Plan d'exploitation d'une époque, rejoué à chaque contrôle planifié. Pur. */
export function planEpoch(f: EpochPlanFacts, timing = EPOCH_TIMING): EpochStep {
  const since = f.phaseSince ?? f.now;
  const sealedFor = timing.maxInvocationMs + timing.sealMarginMs;
  switch (f.phase) {
    case "frozen":
      return { step: "keep" };
    case "sealing": {
      const remaining = sealedFor - (f.now - since);
      return remaining > 0 ? { step: "wait", remainingMs: remaining } : { step: "freeze", leftovers: f.inFlight };
    }
    case "draining": {
      // Compromission en cours de drainage : plus aucune signature, on scelle aussitôt.
      if (f.compromise) return { step: "seal" };
      if (f.inFlight === 0 || f.now - since >= timing.drainMaxMs) return { step: "seal" };
      return { step: "wait", remainingMs: timing.drainMaxMs - (f.now - since) };
    }
    case "active": {
      if (f.compromise) return { step: "seal" };
      const ratio = f.chainRanks / CHAIN_RANKS_PER_EPOCH;
      const rotate = f.rotationRequested || ratio >= timing.rotateRatio;
      if (rotate) return f.nextEpochReady ? { step: "start-drain", reason: f.rotationRequested ? "rotation" : "chain length" }
        : { step: "prepare-next", reason: f.rotationRequested ? "rotation" : "chain length" };
      if (ratio >= timing.prepareRatio && !f.nextEpochReady) return { step: "prepare-next", reason: "chain length" };
      return { step: "keep" };
    }
  }
}

/** Ce que l'époque liée sait de l'opération (epochStatus). */
export type EpochOperationStatus = "decided" | "undecided" | "anomaly" | "unknown";

export type EpochBinding = {
  /** Époque à laquelle la projection a lié l'opération ; null : pas encore liée. */
  boundEpoch: string | null;
  boundPhase: EpochPhase | null;
  status: EpochOperationStatus;
};

export type EpochRoute =
  | { route: "bind"; epoch: string }
  | { route: "bound"; epoch: string }
  | { route: "rebind"; from: string; to: string }
  | { route: "wait"; reason: string }
  | { route: "hold"; reason: string };

/**
 * Où traiter une opération. Une opération n'est jamais décidée dans deux
 * époques : elle ne quitte son époque que si celle-ci est GELÉE (définitif,
 * I4) et n'y détient aucune décision, et la projection n'accepte ce
 * changement qu'une fois (mise à jour conditionnelle, à la migration).
 */
export function routeOperation(binding: EpochBinding, activeEpoch: string): EpochRoute {
  if (binding.boundEpoch === null) return { route: "bind", epoch: activeEpoch };
  const bound = binding.boundEpoch;
  if (binding.status === "decided") return { route: "bound", epoch: bound };
  if (binding.status === "anomaly") return { route: "hold", reason: "chain beyond a frozen head" };
  if (binding.status === "unknown") return { route: "wait", reason: "bound epoch unreachable" };
  switch (binding.boundPhase) {
    case "active":
    case "draining":
      return { route: "bound", epoch: bound };
    case "sealing":
      return { route: "wait", reason: "bound epoch sealing" };
    case "frozen":
      return bound === activeEpoch ? { route: "hold", reason: "active epoch frozen" } : { route: "rebind", from: bound, to: activeEpoch };
    default:
      return { route: "wait", reason: "bound epoch phase unknown" };
  }
}

/** Lecture minimale de l'autorité d'une époque (Hh1BlobsAuthority la fournit). */
export interface EpochAuthorityReader {
  decision(operationId: string): Promise<Signed<Decision> | null>;
  head(challenge: string): Promise<Signed<Head>>;
}

const message = (error: unknown) => (error instanceof Error ? error.message : "");

/**
 * Statut d'une opération dans une époque. Dans une époque gelée, une
 * intention fixée mais jamais chaînée ne le sera jamais (I4) : c'est une
 * absence de décision. Une chaîne au-delà de la tête gelée est une anomalie.
 */
export async function epochStatus(authority: EpochAuthorityReader, operationId: string): Promise<EpochOperationStatus> {
  let head: Head;
  try {
    head = (await authority.head(randomUUID())).value;
  } catch (error) {
    return /^HH1 chain extends beyond a frozen head/.test(message(error)) ? "anomaly" : "unknown";
  }
  try {
    const entry = await authority.decision(operationId);
    if (entry === null) return "undecided";
    return head.frozen && entry.value.rank > head.rank ? "anomaly" : "decided";
  } catch (error) {
    if (/^HH1 chain extends beyond a frozen head/.test(message(error))) return "anomaly";
    if (head.frozen && /^HH1 authority frozen$/.test(message(error))) return "undecided";
    return "unknown";
  }
}
