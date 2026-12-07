import { CommerceRepositoryError, type CommerceRepository, type PriceSnapshot } from "./commerce-repository";
import type { CommerceCheckoutConfig } from "./config";
import type { PaymentSync } from "./payment-sync";
import { isProviderError, type PaymentProvider, type ProviderPrice } from "./provider";

/**
 * SERVER ONLY. 10-C.1-B (B2) — création et réutilisation sécurisées des
 * sessions Checkout.
 *
 * L'appelant fournit l'`ownerId` RÉSOLU CÔTÉ SERVEUR (session HERITAGE,
 * lib/auth/heritage-session.ts), jamais une valeur transmise par le
 * navigateur. Toutes les autres vérifications appartiennent au contrat SQL
 * (`begin_checkout_order_v1`) : propriété de l'hommage, environnement,
 * éligibilité, adresse vérifiée, intention de suppression, tentative déjà
 * engagée, incident financier bloquant. Le service ajoute la conformité du
 * tarif relu chez Stripe AVANT toute écriture.
 *
 * Création : EXACTEMENT les paramètres et la clé d'idempotence conservés en
 * base (`create_params`, `idempotency_key`, échéance absolue comprise).
 * Erreur définitive au premier appel : échec prouvé. Toute autre issue
 * (réseau, délai, 5xx, 409, 429, réponse incohérente, base indisponible
 * après création) : commande « incertaine », toujours bloquante ; la reprise
 * rejoue la MÊME requête dans sa fenêtre de sécurité, ou établit l'absence.
 *
 * CI-11-01 : une session revenue après une fermeture de l'hommage n'est
 * jamais remise au navigateur (`commerce_checkout_offerable_v1`) ; elle est
 * expirée chez Stripe.
 */

export type StartCheckoutResult =
  | { status: "redirect"; checkoutUrl: string }
  | { status: "in_progress"; reason: string }
  | { status: "refused"; reason: string }
  | { status: "unavailable"; reason: string };

export interface StartCheckoutInput {
  ownerId: string;
  memorialId: string;
  /** Renonciation au droit de rétractation, si le parcours l'a recueillie. */
  waiver?: { acceptedAt: string; textVersion: string } | null;
}

export interface CheckoutService {
  startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult>;
}

export interface CheckoutServiceDeps {
  config: CommerceCheckoutConfig;
  provider: PaymentProvider;
  repository: CommerceRepository;
  sync: PaymentSync;
}

/** Raisons de non-conformité d'un tarif relu (codes stables, sans valeur). */
export function priceNonConformities(price: ProviderPrice, config: CommerceCheckoutConfig): string[] {
  const issues: string[] = [];
  if ("priceId" in config.price && price.id !== config.price.priceId) issues.push("price_id");
  if (!price.active) issues.push("price_inactive");
  if (!price.productActive) issues.push("product_inactive");
  if (price.productId !== config.productId) issues.push("product");
  if (price.type !== "one_time") issues.push("not_one_time");
  if (price.billingScheme !== "per_unit") issues.push("billing_scheme");
  if (price.currency !== "eur") issues.push("currency");
  if (price.unitAmount !== config.expectedAmountCents) issues.push("amount");
  if (price.taxBehavior !== "inclusive") issues.push("tax_behavior");
  if (price.livemode !== (config.environment === "live")) issues.push("livemode");
  return issues;
}

export function priceSnapshot(price: ProviderPrice): PriceSnapshot {
  return {
    price_id: price.id,
    product_id: price.productId,
    unit_amount: price.unitAmount ?? 0,
    currency: price.currency,
    tax_behavior: price.taxBehavior ?? "",
    // Version déterministe du tarif relu : change si Stripe sert un autre objet.
    version: `${price.unitAmount}-${price.currency}-${price.created}`,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createCheckoutService({ config, provider, repository, sync }: CheckoutServiceDeps): CheckoutService {
  const successUrl = `${config.siteOrigin}/owner/commerce/retour?session_id={CHECKOUT_SESSION_ID}`;
  const cancelUrl = (memorialId: string) => `${config.siteOrigin}/owner/commerce/annule?memorial=${memorialId}`;

  /**
   * R1 — DERNIER contrôle avant toute remise d'URL, sur TOUS les chemins
   * (création, réutilisation) : entre la décision SQL initiale et la remise,
   * l'hommage peut avoir été fermé, converti, ou un incident bloquant
   * ouvert. Non proposable : aucune URL n'est remise ; la session est
   * expirée chez Stripe puis RELUE, de sorte qu'un paiement qui aurait gagné
   * la course est appliqué selon le contrat (refused_deleted, held…). Un échec
   * d'expiration n'efface rien : la commande reste ouverte et la reprise la
   * traitera. La fenêtre entre ce contrôle et le paiement chez Stripe ne peut
   * pas être supprimée : les paiements tardifs restent traités par B4/B6.
   */
  async function offer(orderId: string, knownSessionId: string | null): Promise<StartCheckoutResult> {
    const offerable = await repository.checkoutOfferable(orderId);
    if (offerable.offerable && offerable.checkoutUrl) return { status: "redirect", checkoutUrl: offerable.checkoutUrl };
    const refused: StartCheckoutResult = { status: "refused", reason: offerable.reason ?? "not_offerable" };
    const sessionId = knownSessionId ?? (await repository.readOrderTimeline(orderId))?.checkoutSessionId ?? null;
    if (sessionId === null) return refused;
    try {
      await provider.expireCheckoutSession(sessionId);
    } catch {
      // Déjà terminée (payée, expirée) ou injoignable : la relecture tranche ;
      // sinon la reprise s'en charge. Rien n'est effacé.
    }
    await sync.syncSession(sessionId, "offer_withdrawn");
    return refused;
  }

  async function create(orderId: string, idempotencyKey: string, params: Record<string, unknown>, firstCall: boolean): Promise<StartCheckoutResult> {
    let created;
    try {
      created = await provider.createCheckoutSession(params, idempotencyKey);
    } catch (error) {
      if (firstCall && isProviderError(error) && error.kind === "definitive") {
        const failed = await repository.markCreateFailed(orderId, error.code);
        return failed.outcome === "create_failed" ? { status: "unavailable", reason: "provider_refused" } : { status: "in_progress", reason: "creation_pending" };
      }
      if (firstCall) await repository.markUnknown(orderId, isProviderError(error) ? `provider_${error.kind}` : "provider_unexpected");
      return { status: "in_progress", reason: "creation_pending" };
    }
    const coherent =
      created.clientReferenceId === orderId &&
      created.livemode === (config.environment === "live") &&
      created.expiresAt === params.expires_at &&
      typeof created.url === "string" &&
      created.url.startsWith("https://") &&
      /^cs_(test|live)_[A-Za-z0-9]+$/.test(created.id);
    if (!coherent || created.url === null) {
      // Une session existe peut-être, mais rien n'en est conclu : incertaine.
      if (firstCall) await repository.markUnknown(orderId, "response_inconsistent");
      return { status: "in_progress", reason: "creation_pending" };
    }
    const recorded = await repository.recordSession(orderId, created.id, created.url, new Date(created.expiresAt * 1000).toISOString());
    if (recorded.outcome === "conflict") return { status: "in_progress", reason: "session_conflict" };
    return offer(orderId, created.id);
  }

  async function startCheckout(input: StartCheckoutInput): Promise<StartCheckoutResult> {
    if (!UUID.test(input.ownerId) || !UUID.test(input.memorialId)) return { status: "refused", reason: "invalid_request" };
    let price: ProviderPrice;
    try {
      price = await provider.retrievePrice(config.price);
    } catch {
      return { status: "unavailable", reason: "price_unavailable" };
    }
    if (priceNonConformities(price, config).length > 0) return { status: "unavailable", reason: "price_mismatch" };
    const snapshot = priceSnapshot(price);

    try {
      // Au plus deux tours : une session ouverte périmée est d'abord expirée.
      for (let round = 0; round < 2; round += 1) {
        const begun = await repository.beginCheckout({
          ownerId: input.ownerId,
          memorialId: input.memorialId,
          price: snapshot,
          successUrl,
          cancelUrl: cancelUrl(input.memorialId),
          waiverAcceptedAt: input.waiver?.acceptedAt ?? null,
          waiverTextVersion: input.waiver?.textVersion ?? null,
        });
        switch (begun.outcome) {
          case "create":
            return await create(begun.orderId, begun.idempotencyKey, begun.createParams, true);
          case "reuse":
            // Jamais l'URL de la décision initiale : celle confirmée au dernier contrôle.
            return await offer(begun.orderId, null);
          case "in_progress":
            return { status: "in_progress", reason: begun.reason };
          case "refused":
            return { status: "refused", reason: begun.reason };
          case "expire_first": {
            if (begun.sessionId === null) return { status: "in_progress", reason: "session_pending" };
            try {
              await provider.expireCheckoutSession(begun.sessionId);
            } catch (error) {
              // Déjà payée ou expirée : la relecture ci-dessous le dira.
              if (!isProviderError(error) || error.kind !== "definitive") return { status: "in_progress", reason: "session_pending" };
            }
            const synced = await sync.syncSession(begun.sessionId, "expire_first");
            if (synced.result === "retry") return { status: "in_progress", reason: "session_pending" };
            continue;
          }
        }
      }
      return { status: "in_progress", reason: "session_pending" };
    } catch (error) {
      if (error instanceof CommerceRepositoryError) return { status: "unavailable", reason: error.code === "environment" ? "environment_mismatch" : "database" };
      throw error;
    }
  }

  return { startCheckout };
}
