/**
 * SERVER ONLY. 10-C.1-B (B1) — interface fournisseur de paiement.
 *
 * Le reste de HERITAGE ne connaît QUE ce contrat : l'adaptateur Stripe réel
 * (stripe-provider.ts) et l'adaptateur simulé (fake-provider.ts) le
 * remplissent à l'identique. Les objets rendus sont déjà réduits aux seuls
 * champs utiles : aucune donnée personnelle (adresse e-mail, nom, adresse,
 * moyen de paiement détaillé) n'en sort.
 *
 * Opérations : LECTURE des tarifs, produits, sessions, paiements,
 * remboursements et contestations ; CRÉATION et EXPIRATION des sessions
 * Checkout ; inventaire paginé des sessions. 10-C.2 : CRÉATION d'un prix
 * (jamais de modification de montant : Stripe ne le permet pas), recherche
 * par clé de recherche, et DÉSIGNATION du prix courant par transfert de la
 * clé de recherche configurée. Aucune écriture de produit. Les codes des
 * partenaires (INFLUENCE-01) ont leur propre contrat, `PromotionProvider`.
 * 10-C.4-B ajoute l'unique écriture de remboursement, isolée
 * derrière une demande durable, une garde fermée par défaut et une clé
 * d'idempotence immuable.
 */

/**
 * Nature d'une erreur fournisseur, décidée UNE fois ici :
 *  - definitive : la demande n'a pas été exécutée et ne le sera pas
 *    (paramètre invalide, objet absent, clé refusée) ;
 *  - temporary  : non exécutée, à réessayer plus tard (limite de débit,
 *    conflit d'idempotence en cours) ;
 *  - ambiguous  : issue INCONNUE (réseau, délai, 5xx, clé d'idempotence déjà
 *    utilisée avec d'autres paramètres) — rien ne peut en être conclu.
 */
export type ProviderErrorKind = "definitive" | "temporary" | "ambiguous";

export class PaymentProviderError extends Error {
  readonly kind: ProviderErrorKind;
  /** Code court, sans donnée : `resource_missing`, `rate_limited`, `network`… */
  readonly code: string;
  readonly httpStatus: number | null;

  constructor(kind: ProviderErrorKind, code: string, httpStatus: number | null = null) {
    super(`payment provider error: ${kind}/${code}`);
    this.name = "PaymentProviderError";
    this.kind = kind;
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export function isProviderError(error: unknown): error is PaymentProviderError {
  return error instanceof PaymentProviderError;
}

/** Référence du tarif configurée hors du code : identifiant OU clé de recherche. */
export type PriceReference = { priceId: string } | { lookupKey: string };

export interface ProviderPrice {
  id: string;
  productId: string;
  productActive: boolean;
  active: boolean;
  type: string;
  billingScheme: string;
  currency: string;
  unitAmount: number | null;
  taxBehavior: string | null;
  livemode: boolean;
  created: number;
  /** 10-C.2 — clé de recherche portée par le prix (`null` : aucune). */
  lookupKey: string | null;
  /** 10-C.2 — `metadata.heritage_price_version` : la version HERITAGE qui l'a créé. */
  metadataVersion: string | null;
}

/**
 * 10-C.2 — paramètres EXACTS de création d'un prix, déduits des faits
 * immuables d'une version du registre : un rejeu avec la même clé
 * d'idempotence envoie toujours les mêmes.
 */
export interface PriceCreateRequest {
  product: string;
  currency: "eur";
  unitAmount: number;
  taxBehavior: "inclusive";
  lookupKey: string;
  metadata: Readonly<Record<string, string>>;
}

export interface ProviderCreatedSession {
  id: string;
  url: string | null;
  expiresAt: number;
  clientReferenceId: string | null;
  livemode: boolean;
}

/** Même contrôle avant enregistrement d'une session créée ou rejouée. */
export function isCoherentCreatedCheckoutSession(
  session: ProviderCreatedSession,
  orderId: string,
  expectedExpiresAt: unknown,
  environment: "test" | "live",
): session is ProviderCreatedSession & { url: string } {
  return session.clientReferenceId === orderId
    && session.livemode === (environment === "live")
    && session.expiresAt === expectedExpiresAt
    && Number.isSafeInteger(session.expiresAt)
    && typeof session.url === "string"
    && session.url.startsWith("https://checkout.stripe.com/")
    && /^cs_(test|live)_[A-Za-z0-9]+$/.test(session.id)
    && session.id.startsWith(`cs_${environment}_`);
}

export interface ProviderCharge {
  id: string;
  status: string;
  paid: boolean;
  captured: boolean;
  /** Secondes Unix : création de la charge chez Stripe. */
  created: number;
  amountCaptured: number;
  currency: string;
  /** Type du moyen de paiement (`card`, `sepa_debit`…), jamais ses détails. */
  paymentMethodType: string | null;
}

export interface ProviderPaymentIntent {
  id: string;
  status: string;
  amountReceived: number;
  currency: string;
  livemode: boolean;
  latestCharge: ProviderCharge | null;
}

export interface ProviderLineItem {
  priceId: string | null;
  productId: string | null;
  quantity: number | null;
}

export interface ProviderDiscount {
  promotionCodeId: string | null;
  promotionCodeText: string | null;
  couponId: string | null;
}

export interface ProviderCheckoutSession {
  id: string;
  livemode: boolean;
  mode: string;
  status: string | null;
  paymentStatus: string;
  clientReferenceId: string | null;
  metadata: Readonly<Record<string, string>>;
  currency: string | null;
  amountSubtotal: number | null;
  amountTotal: number | null;
  amountDiscount: number | null;
  amountTax: number | null;
  created: number;
  expiresAt: number;
  /** Lignes lues ; `complete` faux si la liste est tronquée. */
  lineItems: { complete: boolean; items: readonly ProviderLineItem[] };
  discounts: readonly ProviderDiscount[];
  paymentIntentId: string | null;
  /** Paiement relu (étendu), quand il existe. */
  paymentIntent: ProviderPaymentIntent | null;
}

/** Résumé d'inventaire : de quoi rapprocher une session d'une commande. */
export interface ProviderSessionSummary {
  id: string;
  created: number;
  livemode: boolean;
  status: string | null;
  paymentStatus: string;
  clientReferenceId: string | null;
  metadataOrderId: string | null;
}

export interface ProviderSessionPage {
  sessions: readonly ProviderSessionSummary[];
  hasMore: boolean;
}

export interface ProviderRefund {
  id: string;
  status: string | null;
  amount: number;
  currency: string;
  paymentIntentId: string | null;
  chargeId: string | null;
  /** Secondes Unix de création chez le fournisseur. */
  created: number;
  /** Corrélation HERITAGE, absente pour un remboursement externe. */
  heritageRefundRequestId: string | null;
}

export interface ProviderRefundCreateRequest {
  paymentIntentId: string;
  amount: number;
  reason: "duplicate" | "fraudulent" | "requested_by_customer" | null;
  /** Une seule clé, contrôlée par l'adaptateur : aucune donnée libre. */
  heritageRefundRequestId: string;
}

export interface ProviderDispute {
  id: string;
  status: string;
  amount: number;
  currency: string;
  paymentIntentId: string | null;
  chargeId: string | null;
  /** Mouvements de fonds (montant signé) : retrait < 0, restitution > 0. */
  fundsMovements: readonly number[];
}

export interface PaymentProvider {
  retrievePrice(reference: PriceReference): Promise<ProviderPrice>;
  createCheckoutSession(params: Readonly<Record<string, unknown>>, idempotencyKey: string): Promise<ProviderCreatedSession>;
  retrieveCheckoutSession(sessionId: string): Promise<ProviderCheckoutSession>;
  expireCheckoutSession(sessionId: string): Promise<void>;
  /** Une page de l'inventaire des sessions créées dans [createdGte, createdLte] (secondes). */
  listCheckoutSessions(query: { createdGte: number; createdLte: number; startingAfter?: string; limit: number }): Promise<ProviderSessionPage>;
  retrievePaymentIntent(paymentIntentId: string): Promise<ProviderPaymentIntent>;
  /** 10-C.4-B — émission idempotente d'un remboursement préparé durablement. */
  createRefund(request: ProviderRefundCreateRequest, idempotencyKey: string): Promise<ProviderRefund>;
  retrieveRefund(refundId: string): Promise<ProviderRefund>;
  listRefundsForCharge(chargeId: string, startingAfter?: string): Promise<{ refunds: readonly ProviderRefund[]; hasMore: boolean }>;
  retrieveDispute(disputeId: string): Promise<ProviderDispute>;
  /** 10-C.2 — crée un prix ; même clé + mêmes paramètres : le MÊME prix. */
  createPrice(request: PriceCreateRequest, idempotencyKey: string): Promise<ProviderPrice>;
  /** 10-C.2 — les prix portant cette clé, ACTIFS ET ARCHIVÉS (liste, jamais la recherche approximative). */
  findPricesByLookupKey(lookupKey: string): Promise<readonly ProviderPrice[]>;
  /** 10-C.2 — désigne ce prix comme courant : lui transfère la clé `lookupKey` (transfer_lookup_key). */
  designatePrice(priceId: string, lookupKey: string): Promise<ProviderPrice>;
}

/** INFLUENCE-01 — un code promotionnel, réduit aux faits comparés à la version préparée. */
export interface ProviderPromotionCode {
  id: string;
  code: string;
  active: boolean;
  couponId: string | null;
  livemode: boolean;
}

export interface ProviderCoupon {
  id: string;
  percentOff: number | null;
  duration: string;
  valid: boolean;
  livemode: boolean;
}

/**
 * INFLUENCE-01 — les codes des partenaires chez Stripe. Séparé de
 * `PaymentProvider` : le parcours familial, le webhook et le rapprochement
 * n'ont aucun accès à ces écritures. Seule la gestion des partenaires
 * (administration, second facteur récent) les appelle.
 */
export interface PromotionProvider {
  /** Coupon d'identifiant imposé : `resource_already_exists` si une exécution précédente a abouti. */
  createCoupon(request: { id: string; percentOff: number; metadata: Readonly<Record<string, string>> }, idempotencyKey: string): Promise<ProviderCoupon>;
  retrieveCoupon(couponId: string): Promise<ProviderCoupon>;
  createPromotionCode(request: { couponId: string; code: string; metadata: Readonly<Record<string, string>> }, idempotencyKey: string): Promise<ProviderPromotionCode>;
  /** Tous les codes d'un coupon, actifs ou non ; liste incomplète : erreur, jamais une preuve d'absence. */
  findPromotionCodes(couponId: string): Promise<readonly ProviderPromotionCode[]>;
  setPromotionCodeActive(promotionCodeId: string, active: boolean): Promise<ProviderPromotionCode>;
}

/** Les seules clés admises dans les paramètres de création conservés en base. */
export const CHECKOUT_CREATE_PARAM_KEYS: ReadonlySet<string> = new Set([
  "mode",
  "line_items",
  "client_reference_id",
  "metadata",
  "payment_intent_data",
  "allow_promotion_codes",
  // INFLUENCE-01 — la remise d'un partenaire, à la place de la saisie libre (jamais les deux).
  "discounts",
  "adaptive_pricing",
  "allowed_payment_method_types",
  "expires_at",
  "success_url",
  "cancel_url",
]);
