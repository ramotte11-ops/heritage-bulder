// S1 — Consommation d'une clé protégée par la preuve préalable du journal.
// Contrat : docs/s1-journal-independant.md §3 et §5 (contrat transactionnel
// commun proposé au Chef 10).
//
// Ordre, toujours le même, pour une demande initiale comme pour une reprise :
//   1. index du jour (création seule) — sert à retrouver l'opération ;
//   2. RÉCLAMATION de la clé (création seule, ou remplacement d'une
//      réclamation libérée) : preuve durable AVANT toute consommation ;
//   3. consommation par le moteur commun, idempotente par opération ;
//   4. solde de la réclamation avec l'issue et la DATE du moteur ;
//   5. confirmation à la famille seulement si le solde est relu.
// Une interruption à n'importe quel point laisse une réclamation en attente :
// la clé reste indisponible et la reprise (recovery.ts) termine l'opération.
import {
  assertKeyRequest, claimKeyPath, createOnce, dayIndexPath, decodeClaim, encodeClaim, keyOperationId, readStrong,
  replaceIfMatch, utcDay, type JournalStore, type KeyClaim, type KeyOutcome, type KeyRequest,
} from "./premium-journal";

/** Réponse du moteur commun à une consommation (contrat Chef 10). Lève si l'issue est inconnue. */
export type EngineKeyResult =
  /** Consommée par CETTE opération (première fois ou rejeu idempotent), avec sa date d'origine. */
  | ({ kind: "consumed" } & KeyOutcome)
  /** Refus définitif, clé NON consommée (clé remplacée, révoquée, expirée, cible inéligible). */
  | { kind: "refused"; reason: string }
  /** Clé déjà consommée par une AUTRE opération. */
  | { kind: "consumed_by_other" };

export type EngineGrantResult = "applied" | "already_applied" | "refused";

/**
 * Port du moteur commercial commun (Supabase). Toutes les opérations sont
 * idempotentes par leur identifiant. `at` : date originale imposée (reprise
 * après restauration), ramenée à l'horloge de la base si elle la dépasse ;
 * null : horloge de la base, prise sous verrou. Une consommation déjà
 * présente rend toujours sa date d'origine, jamais `at`.
 * Aucune de ces fonctions ne publie ni ne republie un hommage.
 */
export interface PremiumEngine {
  consumeKey(operationId: string, request: KeyRequest, at: string | null): Promise<EngineKeyResult>;
  replayGrant(grant: { source: "direct_payment" | "admin"; externalReference: string; memorialId: string;
    ownerId: string; at: string }): Promise<EngineGrantResult>;
}

export type KeyConsumptionStatus =
  /** Droit appliqué ET preuve indépendante relue : la famille peut être informée. */
  | { status: "confirmed"; memorialId: string; at: string }
  /** Clé consommée mais hommage non convertible : incident existant, clé jamais réutilisable. */
  | { status: "held"; memorialId: string; at: string }
  /** Refus définitif du moteur : rien n'a été consommé. */
  | { status: "refused"; reason: string }
  /** La clé est réclamée ou consommée par une autre demande : jamais disponible pour celle-ci. */
  | { status: "blocked" }
  /** Issue incertaine : la reprise automatique terminera ; message « nous vérifions ». */
  | { status: "verifying" }
  /** Incohérence détectée : clé indisponible, alerte P1, décision humaine. */
  | { status: "anomaly"; reason: string };

export type KeyConsumptionDeps = { store: JournalStore; engine: PremiumEngine; now: () => Date };

export type Loaded = { claim: KeyClaim; etag: string | null };

export async function load(store: JournalStore, entitlementId: string): Promise<Loaded | null | "unresolved"> {
  try {
    const stored = await readStrong(store, claimKeyPath(entitlementId));
    return stored === null ? null : { claim: decodeClaim(stored.data), etag: stored.etag };
  } catch {
    return "unresolved";
  }
}

/** Réclame la clé pour l'opération, ou reprend sa réclamation existante. */
async function claim(deps: KeyConsumptionDeps, operationId: string, request: KeyRequest):
  Promise<{ loaded: Loaded; fresh: boolean } | "blocked" | "unresolved"> {
  let wrote = false;
  const path = claimKeyPath(request.entitlementId);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await load(deps.store, request.entitlementId);
    if (current === "unresolved") return "unresolved";
    if (current !== null && current.claim.operationId === operationId) {
      // « fresh » : réclamation écrite par cet appel même, donc jamais encore présentée au moteur.
      return { loaded: current, fresh: wrote && current.claim.state === "pending" };
    }
    if (current !== null && current.claim.state !== "released") return "blocked";

    const requestedAt = deps.now().toISOString();
    const index = await createOnce(deps.store, dayIndexPath(utcDay(requestedAt), "key", request.entitlementId), operationId)
      .catch(() => "unresolved" as const);
    // Un index occupé désigne une autre opération du même jour sur cette clé : il suffit à la retrouver.
    if (index === "unresolved") return "unresolved";
    const pending: KeyClaim = { version: 1, kind: "key", operationId, request, requestedAt, state: "pending" };
    const written = current === null
      ? await createOnce(deps.store, path, encodeClaim(pending))
      : await replaceIfMatch(deps.store, path, encodeClaim(pending), current.etag);
    if (written === "unresolved") return "unresolved";
    wrote = written === "written";
    // "written" ou "occupied" : une relecture tranche (une autre opération a pu gagner).
  }
  return "unresolved";
}

/** Solde la réclamation en attente ; "written" seulement si l'état stocké est exactement le nôtre. */
async function settle(store: JournalStore, loaded: Loaded, next: KeyClaim): Promise<"written" | "unresolved" | "conflict"> {
  const written = await replaceIfMatch(store, claimKeyPath(next.request.entitlementId), encodeClaim(next), loaded.etag);
  if (written === "written") return "written";
  if (written === "unresolved") return "unresolved";
  // Etag périmé : un solde concurrent de la MÊME opération écrit les mêmes octets (issue idempotente du moteur).
  const current = await load(store, next.request.entitlementId);
  if (current === "unresolved" || current === null) return "unresolved";
  return encodeClaim(current.claim) === encodeClaim(next) ? "written" : "conflict";
}

/** Traduit une réclamation soldée en statut famille. */
export function statusOf(claim: KeyClaim, operationId: string): KeyConsumptionStatus {
  if (claim.operationId !== operationId) return { status: "blocked" };
  switch (claim.state) {
    case "consumed":
      return claim.outcome.result === "converted"
        ? { status: "confirmed", memorialId: claim.outcome.memorialId, at: claim.outcome.at }
        : { status: "held", memorialId: claim.outcome.memorialId, at: claim.outcome.at };
    case "released": return { status: "refused", reason: claim.reason };
    case "anomaly": return { status: "anomaly", reason: claim.reason };
    default: return { status: "verifying" };
  }
}

/**
 * Exécute (ou reprend) l'opération jusqu'à son solde. `fresh` : la
 * réclamation vient d'être écrite, le moteur date la consommation avec son
 * horloge. Sinon (nouvelle tentative, reprise après interruption ou
 * restauration), la date de la demande est imposée : c'est la meilleure
 * estimation de la date originale, bornée par l'horloge de la base (contrat).
 * Si la consommation existe encore en base, le moteur rend SA date d'origine.
 */
export async function advanceClaim(deps: KeyConsumptionDeps, loaded: Loaded, fresh = false): Promise<KeyConsumptionStatus> {
  const { claim: current } = loaded;
  if (current.state !== "pending") return statusOf(current, current.operationId);
  let result: EngineKeyResult;
  try {
    result = await deps.engine.consumeKey(current.operationId, current.request, fresh ? null : current.requestedAt);
  } catch {
    return { status: "verifying" };
  }
  const base = { version: 1 as const, kind: "key" as const, operationId: current.operationId, request: current.request,
    requestedAt: current.requestedAt };
  const next: KeyClaim = result.kind === "consumed"
    ? { ...base, state: "consumed", outcome: { result: result.result, memorialId: result.memorialId, at: result.at } }
    : result.kind === "refused"
      ? { ...base, state: "released", reason: result.reason }
      : { ...base, state: "anomaly", reason: "key consumed by another operation while claimed" };
  const settled = await settle(deps.store, loaded, next).catch(() => "unresolved" as const);
  if (settled === "conflict") return { status: "anomaly", reason: "claim changed while settling" };
  // Un refus du moteur n'a rien consommé : il est rendu même si son solde reste à écrire
  // (la clé reste réclamée, donc indisponible, jusqu'au solde par la reprise).
  if (settled === "unresolved") return result.kind === "refused" ? { status: "refused", reason: result.reason } : { status: "verifying" };
  return statusOf(next, current.operationId);
}

/** Point d'entrée de la famille : consommer la clé présentée pour la cible demandée. */
export async function consumeKeyWithJournal(deps: KeyConsumptionDeps, request: KeyRequest): Promise<KeyConsumptionStatus> {
  assertKeyRequest(request);
  const operationId = keyOperationId(request);
  const claimed = await claim(deps, operationId, request);
  if (claimed === "blocked") return { status: "blocked" };
  if (claimed === "unresolved") return { status: "verifying" };
  return advanceClaim(deps, claimed.loaded, claimed.fresh);
}
