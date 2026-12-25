// S2 — Raccordement des chemins famille et admin au journal Premium
// (contrat S2-A §3, §6, lot 5). SERVEUR SEULEMENT.
//
// Chaque chemin garde ses contrôles existants (session, propriétaire, forme
// de la clé, plafond de tentatives, prévisualisation) ; seule l'opération
// finale passe par le journal : preuve durable préalable, moteur commun
// (`consume_activation_key_v2`, fonctions admin existantes), solde relu,
// puis confirmation. Une issue incertaine n'est jamais présentée comme un
// succès ni comme un refus définitif.
//
// Portail de restauration : tant que `heritageTrafficAllowed` est faux,
// rien n'est réclamé ni consommé. Isolation : sans store de production
// accessible EN ÉCRITURE (déploiement publié du projet `hommages`), aucune
// clé n'est consommée.
import { createHash } from "node:crypto";
import type { EntitlementRepository, RedeemEntitlementOutcome } from "@/lib/adapters/entitlement-repository";
import type {
  AdminActivationKeyMutationOutcome, AdminEntitlementRepository, AdminRevokeEntitlementOutcome,
} from "@/lib/adapters/admin-entitlement-repository";
import type { PremiumKeyConversionPort } from "@/lib/entitlement/premium-key-conversion";
import { adminKeyAction, journalAppliedGrant, type AdminActionStatus } from "./admin-actions";
import { consumeKeyWithJournal, journalTerm, load, type KeyConsumptionDeps, type KeyConsumptionStatus } from "./key-consumption";
import { keyOperationId, type AdminKeyAction, type KeyRequest } from "./premium-journal";
import type { PremiumReadModel } from "./journal-export";

/**
 * Dépendances du journal pour un chemin ; `deps` null : journal indisponible
 * en écriture, rien n'est consommé. `activated` : export initial attesté
 * (mise en service) ; faux, rien n'est consommé ni attribué.
 */
export type JournalGate = { deps: KeyConsumptionDeps | null; trafficAllowed: () => boolean; activated: () => Promise<boolean> };

export class PremiumJournalUnavailableError extends Error {
  constructor(reason: string) {
    super(`premium journal: ${reason}`);
    this.name = "PremiumJournalUnavailableError";
  }
}

async function usable(gate: JournalGate): Promise<KeyConsumptionDeps | null> {
  if (!gate.trafficAllowed() || gate.deps === null) return null;
  return (await gate.activated()) ? gate.deps : null;
}

/** Identifiant d'action admin stable pour les nouvelles tentatives d'une même action. */
export function derivedAdminOp(...parts: string[]): string {
  const hex = createHash("sha256").update(`heritage-premium-journal-v1:admin-op:${parts.join(":")}`, "utf8").digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ---------------------------------------------------------------------------
// Activation par clé (`/activate`)

export function activationOutcome(status: KeyConsumptionStatus): RedeemEntitlementOutcome {
  switch (status.status) {
    case "confirmed": return { status: "redeemed", memorialId: status.memorialId };
    case "verifying": return { status: "pendingConfirmation" };
    case "blocked": return { status: "notAvailable" };
    case "held":
    case "anomaly": return { status: "integrityAnomaly" };
    case "refused":
      if (status.reason === "activation_key_superseded") return { status: "activationKeySuperseded" };
      if (status.reason === "entitlement_not_found") return { status: "notFound" };
      return { status: "notAvailable" };
  }
}

/** Le dépôt existant, dont SEULE la consommation par clé passe par le journal. */
export function journaledEntitlementRepository(base: EntitlementRepository, gate: JournalGate): EntitlementRepository {
  const wrapped = Object.create(base) as EntitlementRepository;
  wrapped.redeemWithActivationKey = async (input) => {
    const deps = await usable(gate);
    if (!deps) return { status: "pendingConfirmation" };
    return activationOutcome(await consumeKeyWithJournal(deps, {
      entitlementId: input.entitlementId, keyHash: input.expectedActivationKeyHash, ownerId: input.ownerId,
      target: { type: "activate", memorialType: input.memorialType, skinId: input.skinId, skinVariant: input.skinVariant },
    }));
  };
  return wrapped;
}

// ---------------------------------------------------------------------------
// Conversion par clé (« J'ai une clé »)

const CONVERSION_REFUSALS: Readonly<Record<string, string>> = {
  activation_key_superseded: "key_invalid",
  entitlement_not_found: "key_invalid",
  "entitlement_not_available:revoked": "key_invalid",
  activation_key_expired: "key_expired",
  target_not_eligible: "refused",
  target_already_complete: "already_premium",
  entitlement_in_maintenance: "key_pending",
};

/**
 * La prévisualisation existante reste le contrôle préalable (§3.0.1) ; la
 * conversion passe par le journal. Lève si l'issue est incertaine : la
 * famille voit « indisponible, réessayez », et la même demande reprend la
 * même opération (identifiant dérivé de la demande).
 */
export function journaledKeyConversionPort(base: PremiumKeyConversionPort,
  findEntitlementId: (keyHash: string) => Promise<string | null>, gate: JournalGate): PremiumKeyConversionPort {
  return {
    preview: (input) => base.preview(input),
    async convert(input) {
      const deps = await usable(gate);
      if (!deps) throw new PremiumJournalUnavailableError("unavailable");
      const entitlementId = await findEntitlementId(input.keyHash);
      if (entitlementId === null) return { outcome: "key_invalid" };
      const request: KeyRequest = { entitlementId, keyHash: input.keyHash, ownerId: input.ownerId,
        target: { type: "convert", memorialId: input.memorialId } };
      // Réponse perdue d'une conversion déjà soldée : confirmée sans nouvelle prévisualisation de la clé.
      const current = await load(deps.store, entitlementId);
      if (current === "unresolved") throw new PremiumJournalUnavailableError("unresolved");
      const done = current !== null && "operationId" in current.claim && current.claim.operationId === keyOperationId(request);
      if (!done) {
        const preview = await base.preview(input) as { outcome?: unknown } | null;
        // `authority_required` : clé HH1 gérée, consommée en V1 par le moteur commun (autorité HH1 retirée).
        if (preview?.outcome !== "eligible" && preview?.outcome !== "authority_required") return preview;
      }
      const status = await consumeKeyWithJournal(deps, request);
      if (status.status === "confirmed") {
        const after = await base.preview(input) as { state?: unknown } | null;
        return { outcome: "converted", state: after?.state };
      }
      if (status.status === "verifying") throw new PremiumJournalUnavailableError("verifying");
      if (status.status === "held" || status.status === "anomaly") return { outcome: "key_held" };
      if (status.status === "blocked") return { outcome: "key_invalid" };
      return { outcome: CONVERSION_REFUSALS[status.reason] ?? "refused" };
    },
  };
}

// ---------------------------------------------------------------------------
// Administration des clés (remplacement, invalidation, révocation)

function adminRefusal(reason: string): AdminActivationKeyMutationOutcome {
  switch (reason) {
    case "not_found": return { status: "notFound" };
    case "key_mismatch": return { status: "concurrentModification" };
    case "same_activation_key": return { status: "sameActivationKey" };
    case "no_activation_key": return { status: "noActivationKey" };
    default: return { status: "notAvailable" };
  }
}

function settledAdmin(result: AdminActionStatus): AdminActionStatus & { status: "applied" | "refused" } {
  if (result.status === "verifying") throw new PremiumJournalUnavailableError("admin action unresolved");
  if (result.status === "anomaly") throw new PremiumJournalUnavailableError(`admin action anomaly (${result.reason})`);
  return result;
}

export function journaledAdminEntitlementRepository(base: AdminEntitlementRepository, gate: JournalGate): AdminEntitlementRepository {
  void base; // les écritures passent par le moteur du journal (mêmes fonctions SQL auditées)
  const ready = async () => {
    const deps = await usable(gate);
    if (!deps) throw new PremiumJournalUnavailableError("unavailable");
    return deps;
  };
  return {
    async mutateActivationKey({ entitlementId, nextActivationKeyHash, adminAuthUserId }) {
      const deps = await ready();
      const settle = (result: AdminActionStatus): AdminActivationKeyMutationOutcome => {
        const done = settledAdmin(result);
        if (done.status === "applied") return { status: nextActivationKeyHash === null ? "invalidated" : "replaced" };
        return adminRefusal(done.reason);
      };
      // Réponse perdue d'une même action : la maintenance journalisée est reprise
      // (la base a peut-être déjà changé de clé : la relire seule dirait « même clé »).
      const journaled = await load(deps.store, entitlementId);
      if (journaled === "unresolved") throw new PremiumJournalUnavailableError("unresolved");
      const claim = journaled?.claim;
      const sameChange = (change: AdminKeyAction) => nextActivationKeyHash === null
        ? change.action === "invalidate" : change.action === "replace" && change.nextKeyHash === nextActivationKeyHash;
      if (claim?.state === "maintenance" && sameChange(claim.change)) {
        return settle(await adminKeyAction(deps, { entitlementId, adminUserId: claim.adminUserId,
          expectedKeyHash: claim.expectedKeyHash, adminOp: claim.adminOp, change: claim.change }));
      }
      const state = await deps.engine.readEntitlement(entitlementId);
      if (state === null) return { status: "notFound" };
      if (claim?.state === "rekeyed" && claim.keyHash === nextActivationKeyHash && state.activationKeyHash === nextActivationKeyHash) {
        return { status: nextActivationKeyHash === null ? "invalidated" : "replaced" };
      }
      if (state.status !== "available") return { status: "notAvailable" };
      // R-1 : un droit sans clé (jamais posée, ou invalidée) reçoit sa clé par le même remplacement, comme le
      // permet `admin_mutate_activation_key` ; seule une invalidation sans clé n'a rien à faire.
      if (state.activationKeyHash === null && nextActivationKeyHash === null) return { status: "noActivationKey" };
      if (state.activationKeyHash === nextActivationKeyHash) return { status: "sameActivationKey" };
      return settle(await adminKeyAction(deps, {
        entitlementId, adminUserId: adminAuthUserId, expectedKeyHash: state.activationKeyHash,
        adminOp: derivedAdminOp("key", entitlementId, state.activationKeyHash ?? "keyless", nextActivationKeyHash ?? "invalidate"),
        change: nextActivationKeyHash === null ? { action: "invalidate" } : { action: "replace", nextKeyHash: nextActivationKeyHash },
      }));
    },
    async revokeEntitlement({ entitlementId, adminAuthUserId }): Promise<AdminRevokeEntitlementOutcome> {
      const deps = await ready();
      const result = settledAdmin(await adminKeyAction(deps, { entitlementId, adminUserId: adminAuthUserId,
        expectedKeyHash: null, adminOp: derivedAdminOp("revoke", entitlementId), change: { action: "revoke" } }));
      if (result.status === "applied") return { status: "revoked" };
      if (result.reason === "not_found") return { status: "notFound" };
      const state = await deps.engine.readEntitlement(entitlementId);
      return { status: "notAvailable", blockingStatus: state?.status === "revoked" ? "revoked" : "redeemed" };
    },
  };
}

// ---------------------------------------------------------------------------
// Cadeaux Premium

/** Sans journal en service, aucun cadeau n'est créé, remplacé ni révoqué. */
export const giftJournal = async (gate: JournalGate | null): Promise<KeyConsumptionDeps | null> => (gate ? usable(gate) : null);
export { changeGift, issueGift } from "./gift-issue";

// ---------------------------------------------------------------------------
// Stripe et première publication

/**
 * Après une session Stripe décidée `granted` : entrée du journal relue avant
 * de considérer l'événement traité. false : l'événement sera repris.
 */
export function stripeGrantJournal(gate: JournalGate, reportAnomaly: (path: string, reason: string) => Promise<void>) {
  return async (sessionId: string): Promise<boolean> => {
    const deps = await usable(gate);
    if (!deps) return false;
    const status = await journalAppliedGrant(deps, "direct_payment", `stripe:${sessionId}`);
    if (status.status === "anomaly") await reportAnomaly(`grant/direct_payment/stripe:${sessionId}`, status.reason).catch(() => undefined);
    return status.status !== "verifying";
  };
}

/** Échéance d'origine dès la première publication d'un hommage complet ; le balayage de routine la reprend si besoin. */
export async function journalPublicationTerm(gate: JournalGate, model: PremiumReadModel, memorialId: string): Promise<void> {
  const deps = await usable(gate);
  if (!deps) return;
  try {
    const term = (await model.memorials([memorialId])).get(memorialId)?.term ?? null;
    if (term !== null) await journalTerm(deps.store, memorialId, term, deps.now());
  } catch {
    // La publication est faite ; l'échéance sera journalisée par le balayage de routine.
  }
}
