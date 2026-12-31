import { isProviderError, type PromotionProvider, type ProviderPromotionCode } from "@/lib/commerce/stripe/provider";
import type { PartnerRepository, PreparedTerms } from "./partner-repository";

/**
 * SERVER ONLY. INFLUENCE-01 — accorde les codes chez Stripe avec les versions
 * de conditions en base.
 *
 * Ordre d'une activation : version PRÉPARÉE en base (identifiant de coupon
 * imposé) → coupon → ancien code désactivé s'il porte le même texte → nouveau
 * code → version ACTIVE en base. Une interruption n'importe où laisse un état
 * repris au clic suivant : le coupon et le code sont retrouvés, jamais
 * dupliqués, et aucune remise n'est acceptée par HERITAGE avant l'activation
 * en base (registre `commerce_authorized_promotions`).
 *
 * Ordre d'une fermeture : la base D'ABORD (plus aucune nouvelle remise), puis
 * Stripe. Un échec de Stripe laisse le code « à fermer », visible et repris.
 */
export type ActivationResult =
  | { status: "active" | "unchanged" }
  | { status: "refused"; reason: string }
  /** Stripe n'a pas répondu ou a refusé : rien n'est actif, la reprise continue la même préparation. */
  | { status: "pending"; reason: "provider_unreachable" | "code_taken_at_provider" | "provider_refused" | "provider_mismatch" };

export function createPartnerManager(deps: { repository: PartnerRepository; provider: PromotionProvider; now?: () => number }) {
  const { repository, provider } = deps;
  const now = deps.now ?? Date.now;
  const live = repository.environment === "live";

  async function ensureCoupon(terms: PreparedTerms): Promise<boolean> {
    const percentOff = terms.discount_basis_points / 100;
    let coupon;
    try {
      coupon = await provider.createCoupon({ id: terms.coupon_id, percentOff, metadata: metadataOf(terms) }, `heritage-partner-coupon:${terms.terms_id}`);
    } catch (error) {
      if (!isProviderError(error) || error.code !== "resource_already_exists") throw error;
      coupon = await provider.retrieveCoupon(terms.coupon_id);
    }
    return coupon.id === terms.coupon_id && coupon.percentOff === percentOff && coupon.duration === "once" && coupon.valid && coupon.livemode === live;
  }

  const metadataOf = (terms: PreparedTerms) => ({
    heritage_partner_terms: terms.terms_id,
    heritage_partner_id: terms.partner_id,
    heritage_commission_basis_points: String(terms.commission_basis_points),
  });

  const matches = (promotion: ProviderPromotionCode, terms: PreparedTerms) =>
    promotion.active && promotion.couponId === terms.coupon_id && promotion.code.toUpperCase() === terms.code && promotion.livemode === live;

  async function activate(actor: string, partnerId: string): Promise<ActivationResult> {
    const terms = await repository.prepareTerms(actor, partnerId);
    if (terms.outcome === "refused") return { status: "refused", reason: terms.reason };
    try {
      if (terms.outcome === "unchanged") {
        // Une tentative interrompue a pu désactiver ce code chez Stripe : on le remet en service.
        await provider.setPromotionCodeActive(terms.promotion_code_id, true);
        return { status: "unchanged" };
      }
      if (!(await ensureCoupon(terms))) return { status: "pending", reason: "provider_mismatch" };
      let promotion = (await provider.findPromotionCodes(terms.coupon_id)).find((candidate) => matches(candidate, terms));
      if (!promotion) {
        if (terms.replaces) await provider.setPromotionCodeActive(terms.replaces.promotion_code_id, false);
        try {
          // Fenêtre de dix minutes : un refus ancien n'est pas rejoué ; l'unicité du code chez Stripe exclut tout doublon.
          promotion = await provider.createPromotionCode({ couponId: terms.coupon_id, code: terms.code, metadata: metadataOf(terms) },
            `heritage-partner-promo:${terms.terms_id}:${Math.floor(now() / 600_000)}`);
        } catch (error) {
          if (isProviderError(error) && error.kind === "definitive") {
            // L'ancien code, toujours actif pour HERITAGE, redevient utilisable.
            if (terms.replaces) await provider.setPromotionCodeActive(terms.replaces.promotion_code_id, true);
            return { status: "pending", reason: error.code === "resource_already_exists" ? "code_taken_at_provider" : "provider_refused" };
          }
          throw error;
        }
      }
      if (!matches(promotion, terms)) return { status: "pending", reason: "provider_mismatch" };
      const activated = await repository.activateTerms(actor, terms.terms_id, promotion.id);
      if (activated.outcome === "refused") return { status: "refused", reason: activated.reason };
    } catch (error) {
      if (!isProviderError(error)) throw error;
      return { status: "pending", reason: error.kind === "definitive" ? "provider_refused" : "provider_unreachable" };
    }
    await closePromotions();
    return { status: "active" };
  }

  /** Désactive chez Stripe les codes déjà fermés en base. Rend le nombre restant. */
  async function closePromotions(): Promise<{ closed: number; remaining: number }> {
    const list = await repository.promotionsToClose();
    let closed = 0;
    for (const item of list) {
      try {
        const ids = item.promotion_code_id !== null
          ? [item.promotion_code_id]
          // Préparation abandonnée : le code a pu être créé sans que la réponse revienne.
          : (await provider.findPromotionCodes(item.coupon_id)).filter(({ active }) => active).map(({ id }) => id);
        for (const id of ids) if ((await provider.setPromotionCodeActive(id, false)).active) throw new Error("still active");
        await repository.confirmPromotionClosed(item.terms_id);
        closed += 1;
      } catch (error) {
        console.error("Partner promotion not closed:", isProviderError(error) ? error.code : "unexpected");
      }
    }
    return { closed, remaining: list.length - closed };
  }

  async function stop(actor: string, partnerId: string, status: "suspended" | "closed", reason: string) {
    const result = await repository.stop(actor, partnerId, status, reason);
    if (result.outcome === "refused") return { status: "refused" as const, reason: result.reason ?? "status" };
    return { status: "stopped" as const, remaining: (await closePromotions()).remaining };
  }

  return { activate, stop, closePromotions };
}

export type PartnerManager = ReturnType<typeof createPartnerManager>;
