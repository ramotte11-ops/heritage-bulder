import type { CheckoutService } from "@/lib/commerce/stripe/checkout-service";
import type { CommerceRepository, OwnerCommerceStatus } from "@/lib/commerce/stripe/commerce-repository";
import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";
import type { PaymentSync } from "@/lib/commerce/stripe/payment-sync";
import type { FamilyCommerceStatus, FamilyCommerceView, FamilyReturnResult, FamilyStartResult, PresentedQuote } from "./family-commerce-types";

/**
 * SERVER ONLY. Chef 10, 10-C.1-C — le parcours familial de paiement, relié
 * au moteur commercial réceptionné (10-C.1-A/B/I). AUCUN second moteur :
 *  - le départ passe par `CheckoutService.startCheckout` (B2) : le serveur y
 *    vérifie propriétaire, hommage, éligibilité, tarif relu chez Stripe,
 *    fermeture, incidents, tentative déjà engagée ; le navigateur ne fournit
 *    QUE l'identifiant d'hommage, déjà autorisé pour la session, et le tarif
 *    qu'il a affiché (10-C.2), simple affirmation comparée au tarif applicable ;
 *  - le retour passe par `PaymentSync.syncSession` (B4), le même chemin
 *    unifié que le webhook et le rapprochement : relecture chez Stripe,
 *    application par `apply_checkout_session_v1`, seule juge des droits.
 *    Le navigateur ne déclenche jamais l'attribution ; le retour et le
 *    webhook convergent sur la même commande, sans double attribution
 *    (idempotence SQL, index I4) ;
 *  - l'état montré à la famille est relu en base
 *    (`read_commerce_status_for_owner_v1`) et traduit ici en un état
 *    d'écran. Aucun identifiant Stripe, code d'incident ou état SQL brut
 *    ne sort de ce module.
 *
 * Fermé par défaut : sans configuration Checkout complète et activée, ce
 * module n'est pas construit (runtime.ts). Pendant une restauration non
 * libérée (Chef 11), il ne fait rien (`trafficAllowed`), en plus de la
 * barrière `proxy.ts`.
 */

export type { FamilyCommerceStatus, FamilyCommerceView, FamilyReturnResult, FamilyStartResult, PresentedQuote } from "./family-commerce-types";

export interface FamilyCommerce {
  start(ownerId: string, memorialId: string, presented: PresentedQuote | null): Promise<FamilyStartResult>;
  /**
   * 10-C.2 — le tarif à AFFICHER pour cette famille et cet hommage : celui de
   * sa session engagée, sinon la version active du registre. Lecture SQL
   * seule. `last` : le tarif de sa dernière tentative (reprise d'un retour).
   */
  quote(ownerId: string, memorialId: string): Promise<{ applicable: PresentedQuote | null; last: PresentedQuote | null } | null>;
  /** `return` : après un retour ou une annulation (une tentative close est « non finalisée »). */
  status(ownerId: string, memorialId: string, context?: "space" | "return"): Promise<FamilyCommerceStatus | null>;
  returnFromCheckout(ownerId: string, sessionId: unknown): Promise<FamilyReturnResult>;
}

export interface FamilyCommerceDeps {
  environment: CommerceEnvironment;
  checkout: CheckoutService;
  repository: CommerceRepository;
  sync: PaymentSync;
  /** Barrière de restauration du Chef 11 (`heritageTrafficAllowed`). */
  trafficAllowed: () => boolean;
  /** INFLUENCE-01 — programme de partenariats ouvert. Fermé : aucun code n'est transmis, départ inchangé. */
  partners?: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Seule destination de paiement remise au navigateur : Stripe Checkout hébergé. */
export const CHECKOUT_URL = /^https:\/\/checkout\.stripe\.com\/[A-Za-z0-9/_#%.=&?-]{1,2000}$/;

const SETTLING: ReadonlySet<FamilyCommerceView> = new Set(["verifying", "deferred"]);
const REVIEW_GRANTS: ReadonlySet<string> = new Set(["held", "refused_mismatch", "refused_duplicate"]);

function viewOf(status: OwnerCommerceStatus, context: "space" | "return"): FamilyCommerceView {
  if (status.closed) return "closed";
  const latest = status.latest;
  const paid = latest !== null && (latest.paymentState === "paid" || latest.paymentState === "no_charge");
  if (latest?.grantState === "refused_deleted") return "closed";
  if (status.block === "incident_open") return "review";
  if (paid && REVIEW_GRANTS.has(latest.grantState)) return "review";
  if (status.accessLevel !== "avis") return latest?.grantState === "granted" ? "confirmed" : "already_complete";
  if (status.deletionPending) return "closed";
  if (latest === null) return "free";
  switch (latest.paymentState) {
    case "creating":
    case "unknown":
    case "paid":
    case "no_charge":
      return "verifying";
    case "processing":
      return "deferred";
    case "open":
      return "not_finalized";
    case "failed":
      return context === "return" ? "failed" : "free";
    default:
      // expired, create_failed : plus aucune tentative engagée.
      return context === "return" ? "not_finalized" : "free";
  }
}

export function familyStatus(status: OwnerCommerceStatus, context: "space" | "return"): FamilyCommerceStatus {
  const view = viewOf(status, context);
  const startable = view === "free" || view === "not_finalized" || view === "failed";
  const canStart =
    startable &&
    status.accessLevel === "avis" &&
    !status.closed &&
    !status.deletionPending &&
    (status.block === null || status.block === "session_open");
  const language = status.language === "fr" || status.language === "en" || status.language === "es" ? status.language : null;
  // Only refine the display of the two historical states. Reviews, including
  // incompatible payments, retain their generic copy and closed actions.
  const presentation =
    view === "free" && status.latest?.paymentState === "failed" ? "failed" :
    view === "verifying" && status.latest?.paymentState === "paid" ? "activation_pending" :
    undefined;
  return {
    view,
    ...(presentation === undefined ? {} : { presentation }),
    canStart,
    settling: SETTLING.has(view),
    language,
    ambiance: status.skinVariant === "dark" ? "dark" : "light",
    neverPublished: status.memorialStatus === "draft" || status.memorialStatus === "ready",
  };
}

type SimpleStart = Exclude<FamilyStartResult, { kind: "redirect" }>;
const START_REFUSALS: Readonly<Record<string, SimpleStart["kind"]>> = {
  already_complete: "already_complete",
  email_not_verified: "email_unverified",
  incident_open: "review",
  memorial_closed: "closed",
  deletion_pending: "closed",
  partner_code_unavailable: "code_unavailable",
  partner_offer_changed: "code_unavailable",
};

export function createFamilyCommerce({ environment, checkout, repository, sync, trafficAllowed, partners = false }: FamilyCommerceDeps): FamilyCommerce {
  const sessionPattern = new RegExp(`^cs_${environment}_[A-Za-z0-9]{1,255}$`);

  async function start(ownerId: string, memorialId: string, presented: PresentedQuote | null): Promise<FamilyStartResult> {
    if (!trafficAllowed()) return { kind: "unavailable" };
    if (!UUID.test(ownerId) || !UUID.test(memorialId)) return { kind: "refused" };
    let result;
    try {
      result = await checkout.startCheckout({
        ownerId,
        memorialId,
        presented: presented === null ? null : { version: presented.version, amountCents: presented.amountMinor },
        ...(partners ? { partner: presented?.partner ? { code: presented.partner.code, totalCents: presented.partner.totalMinor } : null } : {}),
      });
    } catch {
      return { kind: "unavailable" };
    }
    switch (result.status) {
      case "redirect":
        // Défense en profondeur : le SQL et le service exigent déjà cette forme.
        return CHECKOUT_URL.test(result.checkoutUrl) ? { kind: "redirect", url: result.checkoutUrl } : { kind: "unavailable" };
      case "price_changed":
        return { kind: "price_changed", price: { version: result.quote.version, amountMinor: result.quote.amountCents } };
      case "in_progress":
        return result.reason === "payment_under_review" ? { kind: "verifying" } : { kind: "pending" };
      case "refused":
        return { kind: START_REFUSALS[result.reason] ?? "refused" } as SimpleStart;
      default:
        return { kind: "unavailable" };
    }
  }

  async function status(ownerId: string, memorialId: string, context: "space" | "return" = "space"): Promise<FamilyCommerceStatus | null> {
    if (!UUID.test(ownerId) || !UUID.test(memorialId)) return null;
    const read = await repository.readOwnerStatus(ownerId, memorialId);
    return read === null ? null : familyStatus(read, context);
  }

  async function returnFromCheckout(ownerId: string, sessionId: unknown): Promise<FamilyReturnResult> {
    if (!trafficAllowed()) return { kind: "unavailable" };
    if (!UUID.test(ownerId) || typeof sessionId !== "string" || !sessionPattern.test(sessionId)) return { kind: "unknown" };
    let owned;
    try {
      // Avant tout appel au fournisseur : la session est-elle à CETTE famille ?
      owned = await repository.readOwnerReturn(ownerId, sessionId);
    } catch {
      return { kind: "unavailable" };
    }
    if (owned === null) return { kind: "unknown" };
    try {
      // Le chemin unifié (B4). Son issue ne décide rien ici : l'état est relu.
      await sync.syncSession(sessionId, "browser_return");
    } catch {
      // Base ou fournisseur indisponible : le webhook et le rapprochement
      // convergeront ; l'écran dit l'état actuellement connu.
    }
    try {
      const read = await repository.readOwnerStatus(ownerId, owned.memorialId);
      if (read === null) return { kind: "unknown" };
      return { kind: "state", memorialId: owned.memorialId, status: familyStatus(read, "return") };
    } catch {
      return { kind: "unavailable" };
    }
  }

  async function quote(ownerId: string, memorialId: string) {
    // Restauration non libérée : le registre peut être antérieur au tarif réel ; rien n'est affiché.
    if (!trafficAllowed() || !UUID.test(ownerId) || !UUID.test(memorialId)) return null;
    const read = await repository.readFamilyQuote(ownerId, memorialId);
    if (read === null) return null;
    const applicable = read.applicable !== null && read.applicable.currency === "eur"
      ? { version: read.applicable.version, amountMinor: read.applicable.amountCents }
      : null;
    const last = read.lastAttempt !== null && read.lastAttempt.currency === "eur"
      ? { version: read.lastAttempt.version, amountMinor: read.lastAttempt.amountCents }
      : null;
    return { applicable, last };
  }

  return { start, quote, status, returnFromCheckout };
}
