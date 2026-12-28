// S2 — Actions d'administration protégées par le journal (contrat S2-A §3.2, §6).
//
// Remplacement, invalidation, révocation d'une clé : l'action est d'abord
// écrite (`maintenance`, bloque toute consommation), puis appliquée par la
// fonction admin EXISTANTE, puis soldée (`rekeyed` / `revoked`). Un
// remplacement ou une révocation effacé par une restauration reste ainsi
// écrit dans l'enregistrement de la clé.
//
// Attribution administrative : intention immuable écrite AVANT l'appel au
// moteur (`grant-intent/admin/<adminOp>`), référence externe `admin:<adminOp>`,
// puis entrée `grant/admin/…` avec la date et l'échéance relues en base.
//
// L'administrateur est authentifié par la garde admin existante et le portail
// `heritageTrafficAllowed` est consulté par l'appelant. `adminOp` est stable
// pour les nouvelles tentatives d'une même action.
import {
  load, neutralization, settle, type EntitlementState, type KeyConsumptionDeps, type Loaded,
} from "./key-consumption";
import {
  adminGrantReference, claimKeyPath, createOnce, dayIndexPath, decodeClaim, decodeGrant, decodeIntent, encodeEntry, grantIntentPath,
  grantPath, isJournalUuid, JournalArgumentError, neutralizedPath, readStrong, replaceIfMatch, sameInstant, utcDay,
  type AdminKeyAction, type GrantEntry, type GrantIntent, type JournalStore, type KeyClaim,
} from "./premium-journal";

export type AdminActionStatus =
  | { status: "applied" }
  | { status: "refused"; reason: string }
  | { status: "verifying" }
  | { status: "anomaly"; reason: string };

export type AdminKeyRequest = {
  entitlementId: string;
  adminOp: string;
  adminUserId: string;
  /** Empreinte de la clé actuelle ; null pour une révocation, ou pour poser une clé sur un droit qui n'en a pas (R-1). */
  expectedKeyHash: string | null;
  change: AdminKeyAction;
};

const hex64 = /^[0-9a-f]{64}$/;

function assertAdminKeyRequest(r: AdminKeyRequest) {
  if (!isJournalUuid(r?.entitlementId) || !isJournalUuid(r.adminOp) || !isJournalUuid(r.adminUserId)) {
    throw new JournalArgumentError("admin identifier");
  }
  const { expectedKeyHash } = r;
  const action = r.change?.action;
  const readable = expectedKeyHash === null ? action !== "invalidate"
    : action !== "revoke" && typeof expectedKeyHash === "string" && hex64.test(expectedKeyHash);
  if (!readable) {
    throw new JournalArgumentError("expected key hash");
  }
  if (r.change?.action === "replace" ? !hex64.test(r.change.nextKeyHash) : !["invalidate", "revoke"].includes(r.change?.action)) {
    throw new JournalArgumentError("admin action");
  }
}

/** L'état en base reflète-t-il déjà l'action ? (reconnaissance d'une réponse perdue, §3.2.5) */
function alreadyApplied(change: AdminKeyAction, state: EntitlementState | null): boolean {
  if (state === null) return false;
  if (change.action === "revoke") return state.status === "revoked";
  if (state.status !== "available") return false;
  return state.activationKeyHash === (change.action === "replace" ? change.nextKeyHash : null);
}

/** Applique (ou reprend) une action `maintenance` jusqu'à son solde. */
export async function advanceMaintenance(deps: KeyConsumptionDeps, loaded: Loaded): Promise<AdminActionStatus> {
  const m = loaded.claim;
  if (m.state !== "maintenance") return { status: "refused", reason: "not_in_maintenance" };
  const { engine } = deps;
  let outcome: string;
  try {
    outcome = m.change.action === "revoke"
      ? await engine.revokeEntitlement(m.entitlementId, m.adminUserId)
      : await engine.mutateKey(m.entitlementId, m.adminUserId, m.expectedKeyHash,
        m.change.action === "replace" ? m.change.nextKeyHash : null);
  } catch {
    return { status: "verifying" };
  }
  const at = deps.now().toISOString();
  const head = { version: 1 as const, kind: "key" as const, entitlementId: m.entitlementId, requestedAt: at,
    adminOp: m.adminOp, adminUserId: m.adminUserId };
  const success = (): KeyClaim => m.change.action === "revoke"
    ? { ...head, state: "revoked", at }
    : { ...head, state: "rekeyed", keyHash: m.change.action === "replace" ? m.change.nextKeyHash : null, at };
  let next: KeyClaim;
  let refusal: string | null = null;
  if (["replaced", "invalidated", "revoked"].includes(outcome)) {
    next = success();
  } else {
    let state: EntitlementState | null;
    try {
      state = await engine.readEntitlement(m.entitlementId);
    } catch {
      return { status: "verifying" };
    }
    if (alreadyApplied(m.change, state)) {
      next = success();
    } else if (state?.status === "redeemed") {
      next = { ...head, state: "anomaly", reason: "admin action on an entitlement consumed in the engine" };
    } else {
      // Refus définitif : retour à l'état antérieur, ou, sans état antérieur, à un état qui reflète la base.
      refusal = outcome;
      next = m.previous !== null ? decodeClaim(m.previous)
        : state?.status === "revoked" ? { ...head, state: "revoked", at }
          : { ...head, state: "rekeyed", keyHash: state?.activationKeyHash ?? null, at };
    }
  }
  const settled = await settle(deps.store, loaded, next).catch(() => "unresolved" as const);
  if (settled === "unresolved") return { status: "verifying" };
  if (settled === "conflict") return { status: "anomaly", reason: "key record changed during admin action" };
  if (next.state === "anomaly") return { status: "anomaly", reason: next.reason };
  return refusal === null ? { status: "applied" } : { status: "refused", reason: refusal };
}

/** Remplacement, invalidation ou révocation d'une clé par l'administration (§3.2). */
export async function adminKeyAction(deps: KeyConsumptionDeps, request: AdminKeyRequest): Promise<AdminActionStatus> {
  assertAdminKeyRequest(request);
  const path = claimKeyPath(request.entitlementId);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await load(deps.store, request.entitlementId);
    if (current === "unresolved") return { status: "verifying" };
    const state = current?.claim ?? null;
    if (state?.state === "maintenance") {
      if (state.adminOp !== request.adminOp) return { status: "refused", reason: "admin_action_in_progress" };
      return advanceMaintenance(deps, current!);
    }
    if ((state?.state === "rekeyed" || state?.state === "revoked") && state.adminOp === request.adminOp) {
      return { status: "applied" };
    }
    if (state !== null && state.state !== "released" && state.state !== "rekeyed") {
      return { status: "refused", reason: state.state === "pending" ? "key_in_use" : state.state === "consumed"
        ? "key_consumed" : state.state === "revoked" ? "entitlement_revoked" : "key_anomaly" };
    }
    const guard = state?.state === "rekeyed" ? state.keyHash : state?.state === "released" ? state.guard?.keyHash : undefined;
    if (guard !== undefined && request.change.action !== "revoke" && guard !== request.expectedKeyHash) {
      return { status: "refused", reason: "key_mismatch" };
    }
    const requestedAt = deps.now().toISOString();
    const index = await createOnce(deps.store, dayIndexPath(utcDay(requestedAt), "key", request.entitlementId), request.adminOp)
      .catch(() => "unresolved" as const);
    if (index === "unresolved") return { status: "verifying" };
    const maintenance: KeyClaim = { version: 1, kind: "key", entitlementId: request.entitlementId, requestedAt,
      state: "maintenance", adminOp: request.adminOp, adminUserId: request.adminUserId,
      expectedKeyHash: request.expectedKeyHash, change: request.change, previous: state === null ? null : encodeEntry(state) };
    const written = current === null
      ? await createOnce(deps.store, path, encodeEntry(maintenance))
      : await replaceIfMatch(deps.store, path, encodeEntry(maintenance), current.etag);
    if (written === "unresolved") return { status: "verifying" };
  }
  return { status: "verifying" };
}

export type AdminGrantRequest = Omit<GrantIntent, "version" | "kind" | "requestedAt">;

export type GrantJournalStatus =
  | { status: "confirmed" }
  | { status: "refused"; reason: string }
  | { status: "verifying" }
  | { status: "anomaly"; reason: string };

/** Même attribution : l'échéance peut avoir commencé après l'écriture de l'entrée, elle ne compte pas. */
export const sameGrant = (a: Pick<GrantEntry, "memorialId" | "ownerId" | "at">, b: Pick<GrantEntry, "memorialId" | "ownerId" | "at">) =>
  a.memorialId === b.memorialId && a.ownerId === b.ownerId && sameInstant(a.at, b.at);

/** Entrée immuable d'une attribution APPLIQUÉE, écrite avant toute confirmation à la famille. */
export async function journalGrant(store: JournalStore, grant: GrantEntry): Promise<GrantJournalStatus> {
  const path = grantPath(grant.source, grant.externalReference);
  try {
    const index = await createOnce(store, dayIndexPath(utcDay(grant.at), "grant", path.split("/").pop()!), path);
    if (index === "unresolved") return { status: "verifying" };
    const written = await createOnce(store, path, encodeEntry(grant));
    if (written === "written") return { status: "confirmed" };
    if (written === "unresolved") return { status: "verifying" };
    // Un paiement relu après la première publication (remboursement, événement répété) porte une échéance que
    // l'entrée n'avait pas : c'est la même attribution. Seules ses propres valeurs peuvent la contredire.
    const stored = await readStrong(store, path);
    if (stored !== null && sameGrant(decodeGrant(stored.data), grant)) return { status: "confirmed" };
    return { status: "anomaly", reason: "external reference journaled with other values" };
  } catch {
    return { status: "verifying" };
  }
}

/**
 * Après une attribution décidée par le moteur (Stripe : `commerce_decide_grant_v1` ;
 * admin : `upgrade_memorial_access_v1`) : lecture §5.3, puis entrée du journal.
 */
export async function journalAppliedGrant(deps: KeyConsumptionDeps, source: GrantEntry["source"], externalReference: string):
  Promise<GrantJournalStatus> {
  let event;
  try {
    event = await deps.engine.readAccessEvent(source, externalReference);
  } catch {
    return { status: "verifying" };
  }
  if (event === null) return { status: "verifying" };
  return journalGrant(deps.store, { version: 1, kind: "grant", source, externalReference, memorialId: event.memorialId,
    ownerId: event.ownerId, at: event.at, term: event.term });
}

/** Attribution administrative (§6) : intention, moteur, lecture, entrée. Reprenable avec le même `adminOp`. */
export async function adminGrant(deps: KeyConsumptionDeps, request: AdminGrantRequest): Promise<GrantJournalStatus> {
  const intent: GrantIntent = { version: 1, kind: "grant-intent", ...request, requestedAt: deps.now().toISOString() };
  decodeIntent(encodeEntry(intent));
  const path = grantIntentPath(request.adminOp);
  try {
    const refused = await neutralization(deps.store, request.adminOp);
    if (refused !== null) return { status: "refused", reason: refused };
    const stored = await readStrong(deps.store, path);
    if (stored === null) {
      const index = await createOnce(deps.store, dayIndexPath(utcDay(intent.requestedAt), "intent", request.adminOp), path);
      if (index === "unresolved") return { status: "verifying" };
      const written = await createOnce(deps.store, path, encodeEntry(intent));
      if (written !== "written") return written === "unresolved" ? { status: "verifying" } : adminGrant(deps, request);
    } else {
      const existing = decodeIntent(stored.data);
      if (existing.memorialId !== request.memorialId || existing.ownerId !== request.ownerId ||
          existing.adminUserId !== request.adminUserId || existing.reason !== request.reason) {
        return { status: "anomaly", reason: "admin operation journaled with other values" };
      }
    }
  } catch {
    return { status: "verifying" };
  }
  const ref = adminGrantReference(request.adminOp);
  let outcome: "upgraded" | "already_complete" | "refused";
  try {
    outcome = await deps.engine.upgradeAdmin(request.memorialId, request.ownerId, ref);
  } catch {
    return { status: "verifying" };
  }
  if (outcome !== "upgraded") {
    // Une attribution sous cette référence peut déjà exister (réponse perdue d'un premier appel) : la lecture tranche.
    let event;
    try {
      event = await deps.engine.readAccessEvent("admin", ref);
    } catch {
      return { status: "verifying" };
    }
    if (event !== null) return journalAppliedGrant(deps, "admin", ref);
    const reason = outcome === "refused" ? "target_not_eligible" : "target_already_complete";
    const marked = await createOnce(deps.store, neutralizedPath(request.adminOp), reason).catch(() => "unresolved" as const);
    return marked === "unresolved" ? { status: "verifying" } : { status: "refused", reason };
  }
  return journalAppliedGrant(deps, "admin", ref);
}
