import { unstable_rethrow } from "next/navigation";
import { verifyAdminCapability, type Blocked } from "@/lib/admin/commerce-access";
import type { PriceManager, ManagerResult } from "@/lib/commerce/pricing/price-manager";
import type { PriceChangeRead, PriceNextStep, PriceVersion, PriceVersionState } from "@/lib/commerce/pricing/price-registry";
import { commercePricingRuntime } from "@/lib/commerce/pricing/runtime";

/**
 * SERVER ONLY. Chef 10, 10-C.2 — contrats serveur de gestion du tarif de
 * l'hommage complet, pour le Chef 12. AUCUNE interface ici.
 *
 * Refus par défaut. Chaque contrat établit LUI-MÊME, côté serveur :
 *   - identité vérifiée (JWT vérifié + session relue en ligne), admin HERITAGE
 *     avec facteur vérifié, AAL2 (lib/admin/commerce-access.ts) ;
 *   - capacité métier « commerce.price.manage », DISTINCTE de « commerce.read » ;
 *   - barrière de restauration du Chef 11 (`recovery_locked`) ;
 *   - mutations : second facteur vérifié depuis moins de
 *     PRICE_REAUTH_MAX_AGE_SECONDS (claim signé `amr`), sinon
 *     `reauthentication_required` ;
 *   - mutations : nouvelle autorisation complète avant CHAQUE écriture ou
 *     appel Stripe (rappel `reauthorize`), même identité exigée : une
 *     révocation en cours d'opération l'arrête au pas suivant.
 * Une identité ou une capacité fournie par le navigateur n'est jamais lue ;
 * service_role n'est pas une autorisation métier.
 *
 * CSRF : ces fonctions ne sont appelables que depuis des Server Actions
 * (POST, contrôle d'origine intégré de Next.js) ; jamais depuis une route
 * GET. L'activation exige en plus l'empreinte de confirmation rendue par la
 * lecture du changement (§7) : un formulaire forgé sans relecture échoue.
 *
 * Aucun identifiant Stripe, clé de recherche ou clé d'idempotence n'est
 * rendu : seulement la version (`pv:<uuid>`), le montant et les états.
 */

export const COMMERCE_PRICE_MANAGE_CAPABILITY = "commerce.price.manage";
/** Politique de réauthentification récente : second facteur vérifié depuis au plus 10 minutes. */
export const PRICE_REAUTH_MAX_AGE_SECONDS = 600;
/** Tolérance d'horloge sur un horodatage `amr` futur. */
const CLOCK_SKEW_SECONDS = 60;
const SECOND_FACTOR_METHODS = new Set(["totp", "mfa/totp", "mfa/phone", "mfa/webauthn"]);

export type PriceBlocked = Blocked | { status: "reauthentication_required" } | { status: "not_configured" };

/**
 * Le claim `amr` signé atteste-t-il un second facteur vérifié récemment ?
 * Seul le format horodaté compte : la forme RFC 8176 (chaînes) ne prouve
 * aucun instant et est refusée.
 */
export function recentSecondFactor(amr: unknown, nowSeconds: number, maxAge = PRICE_REAUTH_MAX_AGE_SECONDS): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (entry === null || typeof entry !== "object") return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    return typeof method === "string" && SECOND_FACTOR_METHODS.has(method)
      && typeof timestamp === "number" && Number.isSafeInteger(timestamp)
      && timestamp <= nowSeconds + CLOCK_SKEW_SECONDS && nowSeconds - timestamp <= maxAge;
  });
}

type PriceGate = PriceBlocked | { status: "granted"; userId: string; manager: PriceManager };

async function gate(mutation: boolean): Promise<PriceGate> {
  const verified = await verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
  if (verified.status !== "granted") return verified;
  if (mutation && !recentSecondFactor(verified.admin.amr, Math.floor(Date.now() / 1000))) return { status: "reauthentication_required" };
  const manager = commercePricingRuntime();
  if (!manager) return { status: "not_configured" };
  return { status: "granted", userId: verified.admin.userId, manager };
}

/** Rappelée avant chaque écriture et chaque appel Stripe : même personne, toujours autorisée. */
function reauthorizer(userId: string): () => Promise<boolean> {
  return async () => {
    const again = await verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
    return again.status === "granted" && again.admin.userId === userId
      && recentSecondFactor(again.admin.amr, Math.floor(Date.now() / 1000));
  };
}

// ---------------------------------------------------------------- vues

export interface AdminPriceVersionView {
  versionId: string;
  /** Référence portée par les commandes (`pv:<uuid>`). */
  version: string;
  amountMinor: number;
  currency: "EUR";
  taxIncluded: true;
  payment: "one_time";
  state: PriceVersionState;
  /** create : nouveau prix ; reuse : retour à un montant historique ; adopt : prix déjà désigné. */
  source: "create" | "reuse" | "adopt";
  reusesVersionId: string | null;
  previousVersionId: string | null;
  previousAmountMinor: number | null;
  createdAt: string;
  createdBy: string;
  verifiedAt: string | null;
  activatedAt: string | null;
  activatedBy: string | null;
  retiredAt: string | null;
  closedAt: string | null;
  failureCode: string | null;
  /** À renvoyer telle quelle pour confirmer l'activation ; null hors état « verified ». */
  confirmation: string | null;
}

export function adminPriceVersionView(v: PriceVersion): AdminPriceVersionView {
  return {
    versionId: v.versionId, version: v.versionKey, amountMinor: v.amountCents, currency: "EUR", taxIncluded: true, payment: "one_time",
    state: v.state, source: v.source, reusesVersionId: v.reusesVersionId, previousVersionId: v.previousActiveId,
    previousAmountMinor: v.previousAmountCents, createdAt: v.createdAt, createdBy: v.createdBy, verifiedAt: v.verifiedAt,
    activatedAt: v.activatedAt, activatedBy: v.activatedBy, retiredAt: v.retiredAt, closedAt: v.closedAt,
    failureCode: v.failureCode, confirmation: v.state === "verified" ? v.confirmation : null,
  };
}

export interface AdminPriceChangeView {
  change: AdminPriceVersionView;
  nextStep: PriceNextStep;
  history: { fromState: string | null; toState: string; actorKind: "admin" | "system"; actorId: string | null; reason: string; at: string }[];
  historyTotal: number;
}

function changeView(read: PriceChangeRead): AdminPriceChangeView {
  return {
    change: adminPriceVersionView(read.change),
    nextStep: read.nextStep,
    // Les faits techniques (identifiants Stripe) restent en base, dans l'audit.
    history: read.history.map(({ fromState, toState, actorKind, actorId, reason, at }) => ({ fromState, toState, actorKind, actorId, reason, at })),
    historyTotal: read.historyTotal,
  };
}

// ---------------------------------------------------------------- erreurs métier

/** Libellés métier (FR) des codes stables, pour l'interface du Chef 12. Aucun détail technique. */
export const PRICE_ERROR_MESSAGES: Readonly<Record<string, string>> = {
  denied: "Vous n'avez pas l'autorisation de gérer les tarifs.",
  reauthentication_required: "Confirmez à nouveau votre identité (second facteur) pour modifier un tarif.",
  recovery_locked: "Une restauration est en cours : aucun tarif ne peut être modifié pour le moment.",
  not_configured: "La gestion des tarifs n'est pas activée dans cet environnement.",
  unavailable: "Le service est momentanément indisponible. Rien n'a été modifié ; réessayez.",
  not_found: "Ce changement de tarif n'existe pas.",
  invalid_request: "La demande est incomplète ou invalide.",
  invalid_amount: "Le montant doit être un nombre entier de centimes, entre 1,00 € et 10 000,00 €.",
  same_as_active: "Ce montant est déjà le tarif en vigueur.",
  change_in_progress: "Un autre changement de tarif est déjà en cours. Terminez-le ou abandonnez-le d'abord.",
  reuse_not_eligible: "Cette version ne peut pas être reprise (elle n'a jamais été en vigueur ou son prix Stripe n'est plus utilisable).",
  reuse_mismatch: "Le montant ne correspond pas à la version reprise.",
  pointer_empty: "Aucun prix n'est actuellement désigné chez Stripe pour cette offre.",
  provider_unreachable: "Stripe n'a pas pu être joint. Rien n'a été décidé ; relancez la vérification.",
  verification_failed: "Le prix Stripe ne correspond plus au tarif préparé. Le tarif en vigueur est inchangé.",
  confirmation_mismatch: "La confirmation ne correspond pas au tarif affiché. Relisez le changement puis confirmez.",
  verification_stale: "La vérification est trop ancienne. Relancez la vérification puis confirmez.",
  not_verified: "Ce tarif n'est pas encore vérifié chez Stripe.",
  not_activating: "Aucune activation n'est en cours pour ce changement.",
  closed: "Ce changement est déjà terminé.",
  replay_window_open: "La création chez Stripe est encore en cours de confirmation. Relancez la vérification.",
  active_changed: "Le tarif en vigueur a changé entre-temps. Relisez avant de confirmer.",
  pointer_refused: "Stripe a refusé la désignation du nouveau prix. Le tarif en vigueur est inchangé.",
  pointer_unknown: "Le résultat chez Stripe n'est pas encore connu. Reprenez l'activation : rien ne sera facturé à un montant non vérifié.",
  pointer_mismatch: "Stripe ne désigne pas encore le nouveau prix. Reprenez l'activation.",
  pointer_not_restored: "Stripe désigne encore le nouveau prix : l'annulation n'est pas confirmée. Reprenez l'annulation.",
  activation_in_progress: "Une activation est en cours : reprenez-la ou annulez-la avant d'abandonner.",
};

export function priceErrorMessage(code: string): string {
  if (Object.hasOwn(PRICE_ERROR_MESSAGES, code)) return PRICE_ERROR_MESSAGES[code];
  if (code.startsWith("state_")) return "Cette action n'est pas possible à cette étape du changement.";
  return PRICE_ERROR_MESSAGES.unavailable;
}

// ---------------------------------------------------------------- résultats

export type PriceAdminResult<T> =
  | { status: "ok"; data: T }
  | { status: "pending"; reason: string; message: string; data: AdminPriceVersionView | null }
  | { status: "refused"; reason: string; message: string }
  | { status: "not_found"; message: string }
  | { status: PriceBlocked["status"] | "denied" | "unavailable"; message: string };

function blocked(status: PriceBlocked["status"]): PriceAdminResult<never> {
  return { status, message: priceErrorMessage(status) };
}

type MutationResult = PriceAdminResult<{ outcome: string; change: AdminPriceVersionView; issues: string[] }>;

function fromManager(result: ManagerResult): MutationResult {
  switch (result.status) {
    case "ok":
      return { status: "ok", data: { outcome: result.outcome, change: adminPriceVersionView(result.change), issues: result.issues ?? [] } };
    case "pending":
      return { status: "pending", reason: result.reason, message: priceErrorMessage(result.reason), data: result.change && adminPriceVersionView(result.change) };
    case "refused":
      return { status: "refused", reason: result.reason, message: priceErrorMessage(result.reason) };
    case "not_found":
      return { status: "not_found", message: priceErrorMessage("not_found") };
    case "denied":
      return blocked("denied");
    default:
      return { status: "unavailable", message: priceErrorMessage(result.reason) };
  }
}

async function guarded<T>(mutation: boolean, run: (g: { userId: string; manager: PriceManager }) => Promise<PriceAdminResult<T>>): Promise<PriceAdminResult<T>> {
  const g = await gate(mutation);
  if (g.status !== "granted") return blocked(g.status);
  try {
    return await run(g);
  } catch (error) {
    unstable_rethrow(error);
    console.warn("[admin:pricing] operation_indisponible");
    return blocked("unavailable");
  }
}

// ---------------------------------------------------------------- contrats

/** Tarif en vigueur (registre seul, aucun appel Stripe). `data: null` : aucun tarif actif. */
export function readActivePrice(): Promise<PriceAdminResult<{ version: string; versionId: string; amountMinor: number; currency: "EUR"; activatedAt: string } | null>> {
  return guarded(false, async ({ manager }) => {
    const active = await manager.current();
    return {
      status: "ok",
      data: active && { version: active.versionKey, versionId: active.versionId, amountMinor: active.amountCents, currency: "EUR", activatedAt: active.activatedAt },
    };
  });
}

/** Un changement : état, prochaine étape, empreinte de confirmation, historique. */
export function readPriceChange(versionId: string): Promise<PriceAdminResult<AdminPriceChangeView>> {
  return guarded(false, async ({ manager }) => {
    const read = await manager.status(versionId);
    return read === null ? { status: "not_found", message: priceErrorMessage("not_found") } : { status: "ok", data: changeView(read) };
  });
}

/** Historique paginé (1–50), le plus récent d'abord. */
export function listPriceVersions(limit = 20, cursor: { afterCreatedAt: string; afterId: string } | null = null): Promise<PriceAdminResult<{ items: AdminPriceVersionView[]; nextCursor: { afterCreatedAt: string; afterId: string } | null }>> {
  return guarded(false, async ({ manager }) => {
    const page = await manager.history(limit, cursor);
    return { status: "ok", data: { items: page.items.map(adminPriceVersionView), nextCursor: page.nextCursor } };
  });
}

/** Cohérence registre ↔ Stripe (un appel Stripe ; à ne pas appeler pour une liste). */
export function inspectPricePointer(): Promise<PriceAdminResult<{ status: "coherent" | "divergent" | "no_active_price"; amountMinor: number | null; pointerAmountMinor: number | null; issues: string[] }>> {
  return guarded(false, async ({ manager }) => {
    const r = await manager.inspect();
    if (r.status === "unavailable") return { status: "unavailable", message: priceErrorMessage(r.reason) };
    return {
      status: "ok",
      data: {
        status: r.status,
        amountMinor: r.status === "no_active_price" ? null : r.active?.amountCents ?? null,
        pointerAmountMinor: r.pointer?.amountCents ?? null,
        issues: r.status === "divergent" ? r.issues : [],
      },
    };
  });
}

/**
 * Préparer un nouveau tarif (montant TTC entier en centimes), puis le
 * vérifier chez Stripe. `requestId` : uuid généré par le serveur au rendu du
 * formulaire ; le rejouer rend le même changement (idempotence).
 */
export function preparePriceChange(input: { requestId: string; amountMinor: number }): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) =>
    manager.prepare(userId, { requestId: input.requestId, source: "create", amountCents: input.amountMinor }, reauthorizer(userId)).then(fromManager));
}

/** Revenir à un montant historique : NOUVELLE décision, qui reprend le prix Stripe d'une version passée après revérification. */
export function prepareReturnToVersion(input: { requestId: string; versionId: string; amountMinor: number }): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) =>
    manager.prepare(userId, { requestId: input.requestId, source: "reuse", amountCents: input.amountMinor, reuseVersionId: input.versionId }, reauthorizer(userId)).then(fromManager));
}

/** Amorçage / rapprochement : inscrire le prix que Stripe désigne aujourd'hui. */
export function prepareAdoptCurrent(input: { requestId: string }): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) =>
    manager.prepare(userId, { requestId: input.requestId, source: "adopt" }, reauthorizer(userId)).then(fromManager));
}

/** (Re)vérifier chez Stripe un changement préparé, en attente ou incertain. Idempotent. */
export function verifyPriceChange(versionId: string): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) => manager.synchronize(userId, versionId, reauthorizer(userId)).then(fromManager));
}

/** Confirmation explicite puis activation. `confirmation` : l'empreinte lue par readPriceChange. */
export function confirmPriceActivation(input: { versionId: string; confirmation: string }): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) =>
    manager.activate(userId, input.versionId, input.confirmation, reauthorizer(userId)).then(fromManager));
}

/** Reprendre une activation interrompue (réponse perdue, coupure). Idempotent. */
export function resumePriceActivation(versionId: string): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) => manager.resumeActivation(userId, versionId, reauthorizer(userId)).then(fromManager));
}

/** Annuler une activation interrompue : le pointeur revient à l'ancien prix, relu, puis la version repasse « verified ». */
export function cancelPriceActivation(versionId: string): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) => manager.cancelActivation(userId, versionId, reauthorizer(userId)).then(fromManager));
}

/** Abandonner un changement non activé. `reason` : code court [a-z0-9_]. */
export function abandonPriceChange(input: { versionId: string; reason: string }): Promise<MutationResult> {
  return guarded(true, ({ userId, manager }) => manager.abandon(userId, input.versionId, input.reason, reauthorizer(userId)).then(fromManager));
}
