// S1/S2 — Consommation d'une clé protégée par la preuve préalable du journal.
// Contrat : docs/s2a-contrat-interface.md §3, §4, §5.0, §5.1.
//
// Ordre, toujours le même, pour une demande initiale comme pour une reprise :
//   0. (appelant) session, forme, plafond de tentatives, prévisualisation :
//      une demande refusée à ce stade n'écrit RIEN (§3.0.1) ;
//   1. lecture forte de la clé et du marqueur de neutralisation ; refus sans
//      appel au moteur d'une opération neutralisée, d'une empreinte remplacée,
//      d'une clé en maintenance ou révoquée (§3.0.2, §3.0.3) ;
//   2. index du jour puis RÉCLAMATION (preuve durable préalable) ;
//   3. consommation par le moteur commun, idempotente par opération, à
//      l'horloge du moteur (jamais de date imposée hors incident, §5.0) ;
//   4. contrôle de l'identité rendue, puis solde : consumed (avec échéance),
//      neutralized + released (refus fermé §4 seulement), ou anomaly ;
//   5. confirmation à la famille seulement si le solde est relu.
// Une interruption laisse une réclamation en attente : la clé reste
// indisponible et la reprise (recovery.ts) termine l'opération.
import {
  activationMemorialId, assertKeyRequest, canonicalJson, claimKeyPath, createOnce, dayIndexPath, decodeClaim, encodeEntry,
  keyOperationId, neutralizedPath, readStrong, replaceIfMatch, sameTerm, termPath, utcDay, decodeTerm,
  type GiftEntry, type GiftIntent, type GrantSource, type JournalStore, type KeyClaim, type KeyGuard, type KeyOutcome, type KeyRequest, type PremiumTerm,
} from "./premium-journal";

/** Codes de refus FERMÉS : ils garantissent que la clé n'est pas consommée (§4). Seuls à libérer une réclamation. */
export const releasingRefusals: ReadonlySet<string> = new Set([
  "entitlement_not_found", "activation_key_superseded", "entitlement_not_available:revoked", "activation_key_expired",
  "target_not_eligible", "target_already_complete",
]);

/** Date d'une réapplication : null (horloge du moteur) hors incident de restauration ouvert (§5.0). */
export type EngineDate = { at: null; incident: null } | { at: string; incident: string };
export const engineClock: EngineDate = { at: null, incident: null };

/** Identité complète d'une consommation, telle que le moteur l'a enregistrée. */
export type ConsumedOperation = { operationId: string; request: KeyRequest };

/** Réponse de `consume_activation_key_v2` (contrat §5.1). Lève si l'issue est inconnue. */
export type EngineKeyResult =
  /** Consommée par CETTE opération (première fois ou rejeu idempotent), avec sa date et son échéance d'origine. */
  | ({ kind: "consumed"; operation: ConsumedOperation } & KeyOutcome)
  /** Refus du moteur ; seul un code de `releasingRefusals` garantit l'absence de consommation. */
  | { kind: "refused"; reason: string }
  /** Clé déjà consommée par une AUTRE opération. */
  | { kind: "consumed_by_other" }
  /** Même opération, paramètres différents. */
  | { kind: "operation_mismatch" };

/** Lecture seule §5.2. null : droit introuvable. */
export type EntitlementState = {
  status: string;
  activationKeyHash: string | null;
  consumptionOperationId: string | null;
  memorialId: string | null;
  consumedAt: string | null;
  memorialPermanentlyDeletedAt: string | null;
};

/** Lecture seule §5.3. null : aucune attribution sous cette référence. */
export type AccessEvent = { memorialId: string; ownerId: string; at: string; term: PremiumTerm | null };

/** Cadeau tel que le moteur l'a émis : identité de la demande, dates et politique. */
export type IssuedGift = Pick<GiftIntent, "operationId" | "giftId" | "adminUserId" | "offerId" | "keyHash"> &
  Pick<GiftEntry, "policyVersion" | "at" | "expiresAt">;

export type GrantReplay = { source: GrantSource; externalReference: string; memorialId: string; ownerId: string };

/**
 * Port du moteur commercial commun (Supabase), seule autorité. Toutes les
 * écritures sont idempotentes par opération ou par référence externe.
 * Aucune ne publie ni ne republie un hommage.
 */
export interface PremiumEngine {
  consumeKey(operationId: string, request: KeyRequest, date: EngineDate): Promise<EngineKeyResult>;
  readEntitlement(entitlementId: string): Promise<EntitlementState | null>;
  readAccessEvent(source: GrantSource | "activation_key", externalReference: string): Promise<AccessEvent | null>;
  replayGrant(grant: GrantReplay, date: EngineDate): Promise<"applied" | "already_applied" | "refused" | "operation_mismatch">;
  restoreTerm(memorialId: string, term: PremiumTerm, incident: string): Promise<"restored" | "already_equal" | "refused" | "divergent">;
  /**
   * Remplacement ou invalidation audités ; expectedKeyHash null : droit sans clé ; nextKeyHash null : invalidation.
   * `incident` : restitution d'un remplacement journalisé, recevable même si la clé a expiré depuis.
   */
  mutateKey(entitlementId: string, adminUserId: string, expectedKeyHash: string | null, nextKeyHash: string | null,
    incident?: string): Promise<string>;
  /** Révocation auditée. */
  revokeEntitlement(entitlementId: string, adminUserId: string): Promise<string>;
  /** Émission d'un cadeau, idempotente par demande ; `policyVersion` null : politique en vigueur. */
  issueGift(gift: GiftIntent, policyVersion: number | null, date: EngineDate): Promise<IssuedGift | "conflict">;
  /** Lecture seule. null : ce droit n'est pas un cadeau émis. */
  readGift(giftId: string): Promise<IssuedGift | null>;
  /** `upgrade_memorial_access_v1` existante, source admin, idempotente par référence. */
  upgradeAdmin(memorialId: string, ownerId: string, externalReference: string): Promise<"upgraded" | "already_complete" | "refused">;
}

export type KeyConsumptionStatus =
  /** Droit appliqué ET preuve indépendante relue : la famille peut être informée. */
  | { status: "confirmed"; memorialId: string; at: string }
  /** Clé consommée mais hommage non convertible : incident existant, clé jamais réutilisable. */
  | { status: "held"; memorialId: string; at: string }
  /** Refus définitif : rien n'a été consommé. */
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

/** Motif d'origine d'une opération neutralisée, null si elle ne l'est pas. Lève si le store ne répond pas. */
export async function neutralization(store: JournalStore, operationId: string): Promise<string | null> {
  const stored = await readStrong(store, neutralizedPath(operationId));
  return stored === null ? null : stored.data || "neutralized";
}

/** Garde héritée de l'état courant : une réclamation nouvelle ne l'efface jamais. */
function guardOf(claim: KeyClaim | null): KeyGuard | undefined {
  if (claim === null) return undefined;
  if (claim.state === "rekeyed") return { adminOp: claim.adminOp, adminUserId: claim.adminUserId, keyHash: claim.keyHash };
  return "guard" in claim ? claim.guard : undefined;
}

function operationOf(claim: KeyClaim): string | undefined {
  return "operationId" in claim ? claim.operationId : undefined;
}

type Claimed = { loaded: Loaded } | { refused: string } | "blocked" | "unresolved";

/** Contrôles §3.0 puis réclamation de la clé pour l'opération, ou reprise de sa réclamation existante. */
async function claim(deps: KeyConsumptionDeps, operationId: string, request: KeyRequest): Promise<Claimed> {
  const path = claimKeyPath(request.entitlementId);
  try {
    const neutralized = await neutralization(deps.store, operationId);
    if (neutralized !== null) return { refused: neutralized };
  } catch {
    return "unresolved";
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await load(deps.store, request.entitlementId);
    if (current === "unresolved") return "unresolved";
    const state = current?.claim ?? null;
    if (state !== null && operationOf(state) === operationId) return { loaded: current! };
    if (state?.state === "revoked") return { refused: "entitlement_not_available:revoked" };
    if (state?.state === "maintenance") return { refused: "entitlement_in_maintenance" };
    if (state !== null && state.state !== "released" && state.state !== "rekeyed") return "blocked";
    const guard = guardOf(state);
    if (guard !== undefined && guard.keyHash !== request.keyHash) return { refused: "activation_key_superseded" };

    const requestedAt = deps.now().toISOString();
    const index = await createOnce(deps.store, dayIndexPath(utcDay(requestedAt), "key", request.entitlementId), operationId)
      .catch(() => "unresolved" as const);
    // Un index occupé désigne une autre opération du même jour sur cette clé : il suffit à la retrouver.
    if (index === "unresolved") return "unresolved";
    const pending: KeyClaim = { version: 1, kind: "key", entitlementId: request.entitlementId, operationId, request,
      requestedAt, state: "pending", ...(guard ? { guard } : {}) };
    const written = current === null
      ? await createOnce(deps.store, path, encodeEntry(pending))
      : await replaceIfMatch(deps.store, path, encodeEntry(pending), current.etag);
    if (written === "unresolved") return "unresolved";
    // "written" ou "occupied" : une relecture tranche (une autre opération a pu gagner).
  }
  return "unresolved";
}

/** Remplace l'état lu ; "written" seulement si l'état stocké est exactement le nôtre. */
export async function settle(store: JournalStore, loaded: Loaded, next: KeyClaim): Promise<"written" | "unresolved" | "conflict"> {
  const written = await replaceIfMatch(store, claimKeyPath(next.entitlementId), encodeEntry(next), loaded.etag);
  if (written === "written") return "written";
  if (written === "unresolved") return "unresolved";
  // Etag périmé : un solde concurrent de la MÊME opération écrit les mêmes octets (issue idempotente du moteur).
  const current = await load(store, next.entitlementId);
  if (current === "unresolved" || current === null) return "unresolved";
  return encodeEntry(current.claim) === encodeEntry(next) ? "written" : "conflict";
}

/** Traduit l'état d'une clé en statut famille pour l'opération. */
export function statusOf(claim: KeyClaim, operationId: string): KeyConsumptionStatus {
  if (operationOf(claim) !== operationId) return { status: "blocked" };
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

/** Hommage que la consommation de cette opération doit toucher. */
export function expectedMemorial(operationId: string, request: KeyRequest): string {
  return request.target.type === "convert" ? request.target.memorialId : activationMemorialId(operationId);
}

/** L'identité rendue par le moteur doit être exactement celle de la réclamation (§5.1). */
export function identityMatches(operationId: string, request: KeyRequest, result: EngineKeyResult & { kind: "consumed" }): boolean {
  return result.operation.operationId === operationId && canonicalJson(result.operation.request) === canonicalJson(request) &&
    result.memorialId === expectedMemorial(operationId, request);
}

export type TermJournalStatus = "written" | "unresolved" | "divergent";

/** Échéance d'origine d'un hommage complet (création seule, identique au rejeu). */
export async function journalTerm(store: JournalStore, memorialId: string, term: PremiumTerm, now: Date): Promise<TermJournalStatus> {
  try {
    const index = await createOnce(store, dayIndexPath(utcDay(now.toISOString()), "term", memorialId), termPath(memorialId));
    if (index === "unresolved") return "unresolved";
    const written = await createOnce(store, termPath(memorialId), encodeEntry({ version: 1, kind: "term", memorialId, term }));
    if (written !== "occupied") return written;
    const stored = await readStrong(store, termPath(memorialId));
    return stored !== null && sameTerm(decodeTerm(stored.data).term, term) ? "written" : "divergent";
  } catch {
    return "unresolved";
  }
}

/**
 * Exécute (ou reprend) une réclamation en attente jusqu'à son solde, à
 * l'horloge du moteur : une réclamation jamais soldée n'a pas de date prouvée
 * (§5.0), même pendant une récupération. Si la consommation existe encore en
 * base, le moteur rend SA date d'origine.
 */
export async function advanceClaim(deps: KeyConsumptionDeps, loaded: Loaded): Promise<KeyConsumptionStatus> {
  const { claim: current } = loaded;
  if (current.state !== "pending") return statusOf(current, operationOf(current) ?? "");
  const { operationId, request } = current;
  let result: EngineKeyResult;
  try {
    result = await deps.engine.consumeKey(operationId, request, engineClock);
  } catch {
    return { status: "verifying" };
  }
  const { state: _pending, ...base } = current;
  void _pending;
  const anomaly = (reason: string): KeyClaim => ({ ...base, state: "anomaly", reason });
  let next: KeyClaim;
  if (result.kind === "consumed") {
    next = identityMatches(operationId, request, result)
      ? { ...base, state: "consumed", outcome: { result: result.result, memorialId: result.memorialId, at: result.at, term: result.term } }
      : anomaly("engine consumption identity differs from the claim");
  } else if (result.kind === "refused" && releasingRefusals.has(result.reason)) {
    // Neutralisation définitive AVANT le solde : la même demande ne sera plus jamais présentée au moteur.
    const marked = await createOnce(deps.store, neutralizedPath(operationId), result.reason).catch(() => "unresolved" as const);
    if (marked === "unresolved") return { status: "refused", reason: result.reason };
    next = { ...base, state: "released", reason: result.reason };
  } else {
    next = anomaly(result.kind === "refused" ? `unexpected engine refusal (${result.reason})`
      : result.kind === "consumed_by_other" ? "key consumed by another operation while claimed" : "engine operation mismatch");
  }
  const settled = await settle(deps.store, loaded, next).catch(() => "unresolved" as const);
  if (settled === "conflict") return { status: "anomaly", reason: "claim changed while settling" };
  // Un refus fermé n'a rien consommé : il est rendu même si son solde reste à écrire
  // (la clé reste réclamée, donc indisponible, jusqu'au solde par la reprise).
  if (settled === "unresolved") return next.state === "released" ? { status: "refused", reason: next.reason } : { status: "verifying" };
  if (next.state === "consumed" && next.outcome.term !== null) {
    const term = await journalTerm(deps.store, next.outcome.memorialId, next.outcome.term, deps.now());
    if (term === "divergent") return { status: "anomaly", reason: "term differs from the journal" };
  }
  return statusOf(next, operationId);
}

/**
 * Point d'entrée de la famille, APRÈS les contrôles §3.0.1 de l'appelant
 * (session, propriétaire, forme, plafond de tentatives, prévisualisation) et
 * le portail `heritageTrafficAllowed`.
 */
export async function consumeKeyWithJournal(deps: KeyConsumptionDeps, request: KeyRequest): Promise<KeyConsumptionStatus> {
  assertKeyRequest(request);
  const operationId = keyOperationId(request);
  const claimed = await claim(deps, operationId, request);
  if (claimed === "blocked") return { status: "blocked" };
  if (claimed === "unresolved") return { status: "verifying" };
  if ("refused" in claimed) return { status: "refused", reason: claimed.refused };
  return advanceClaim(deps, claimed.loaded);
}
