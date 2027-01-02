import {
  CHECKOUT_CREATE_PARAM_KEYS,
  PaymentProviderError,
  type PaymentProvider,
  type PriceCreateRequest,
  type PriceReference,
  type PromotionProvider,
  type ProviderCheckoutSession,
  type ProviderCoupon,
  type ProviderDispute,
  type ProviderPaymentIntent,
  type ProviderPrice,
  type ProviderPromotionCode,
  type ProviderRefund,
  type ProviderRefundCreateRequest,
  type ProviderSessionSummary,
} from "./provider";

/**
 * 10-C.1-B (B1) — adaptateur SIMULÉ : un Stripe en mémoire, sans aucune
 * connexion, pour la recette exhaustive. Il reproduit les comportements
 * documentés dont dépend l'orchestration :
 *  - idempotence : même clé + mêmes paramètres → MÊME session ; même clé +
 *    autres paramètres → erreur ambiguë `idempotency_mismatch` ;
 *  - expiration : seulement d'une session `open`, sinon erreur définitive ;
 *  - inventaire : sessions par date de création décroissante, curseur
 *    `startingAfter`, `hasMore` ;
 *  - pannes injectables par opération : avant exécution (rien n'est créé)
 *    ou APRÈS exécution (la session existe, la réponse est perdue).
 * Les identifiants sont de pure forme (aucun identifiant Stripe réel).
 */

type Method = keyof (PaymentProvider & PromotionProvider);

interface Injected {
  error: PaymentProviderError;
  /** Vrai : l'opération s'exécute, puis la réponse est perdue. */
  afterExecution: boolean;
}

interface StoredSession {
  session: ProviderCheckoutSession;
  url: string;
}

export interface FakePaymentOptions {
  amount?: number;
  currency?: string;
  paymentMethodType?: string;
  /** Secondes Unix de la charge ; défaut : l'horloge simulée. */
  chargeCreated?: number;
  /** PaymentIntent pas encore réglé (paiement différé). */
  deferred?: boolean;
  promotion?: { promotionCodeId: string; promotionCodeText: string; couponId: string; amountDiscount: number };
}

export class FakeStripe implements PaymentProvider, PromotionProvider {
  readonly calls: Record<string, number> = {};
  readonly livemode: boolean;
  private nowSeconds: number;
  private sequence = 0;
  private readonly idNamespace: string;
  private readonly prices = new Map<string, ProviderPrice>();
  private readonly lookup = new Map<string, string>();
  private readonly sessions = new Map<string, StoredSession>();
  private readonly idempotency = new Map<string, { params: string; sessionId: string }>();
  private readonly priceIdempotency = new Map<string, { params: string; priceId: string }>();
  private readonly refundIdempotency = new Map<string, { params: string; refundId: string }>();
  private readonly coupons = new Map<string, ProviderCoupon>();
  private readonly promotions = new Map<string, ProviderPromotionCode>();
  private readonly inactiveProducts = new Set<string>();
  private readonly refunds = new Map<string, ProviderRefund>();
  private readonly disputes = new Map<string, ProviderDispute>();
  private readonly injected = new Map<Method, Injected[]>();
  private readonly hooks = new Map<Method, Array<() => Promise<void> | void>>();
  private readonly pageAlterations: Array<(page: { sessions: ProviderSessionSummary[]; hasMore: boolean }) => { sessions: ProviderSessionSummary[]; hasMore: boolean }> = [];

  /**
   * 10-C.2 — `idNamespace` (alphanumérique) : identifiants distincts quand deux
   * simulateurs successifs écrivent dans la MÊME base (recettes C1B puis C2).
   */
  constructor(options: { livemode?: boolean; nowSeconds?: number; idNamespace?: string } = {}) {
    this.livemode = options.livemode ?? false;
    this.nowSeconds = options.nowSeconds ?? 1_796_000_000;
    if (options.idNamespace !== undefined && !/^[A-Za-z0-9]{1,16}$/.test(options.idNamespace)) throw new Error("invalid fake id namespace");
    this.idNamespace = options.idNamespace ?? "";
  }

  // --- pilotage de la simulation ----------------------------------------
  setNow(seconds: number): void {
    this.nowSeconds = seconds;
  }
  now(): number {
    return this.nowSeconds;
  }
  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}${this.livemode && prefix === "cs_" ? "live_" : prefix === "cs_" ? "test_" : ""}Sim${this.idNamespace}${String(this.sequence).padStart(6, "0")}`;
  }
  inject(method: Method, error: PaymentProviderError, afterExecution = false): void {
    const queue = this.injected.get(method) ?? [];
    queue.push({ error, afterExecution });
    this.injected.set(method, queue);
  }
  /**
   * Action exécutée pendant le PROCHAIN appel de `method`, après son
   * exécution chez « Stripe » et avant sa réponse : ce qui se passe « en vol »
   * (fermeture de l'hommage, paiement concurrent…).
   */
  during(method: Method, action: () => Promise<void> | void): void {
    const queue = this.hooks.get(method) ?? [];
    queue.push(action);
    this.hooks.set(method, queue);
  }
  private async inFlight(method: Method): Promise<void> {
    const queue = this.hooks.get(method);
    const action = queue && queue.length > 0 ? queue.shift()! : null;
    if (action) await action();
  }
  private take(method: Method): Injected | null {
    this.calls[method] = (this.calls[method] ?? 0) + 1;
    const queue = this.injected.get(method);
    return queue && queue.length > 0 ? queue.shift()! : null;
  }
  totalCalls(): number {
    return Object.values(this.calls).reduce((sum, count) => sum + count, 0);
  }
  addPrice(price: Partial<ProviderPrice> & { id: string; productId: string }, lookupKey?: string): void {
    this.prices.set(price.id, {
      productActive: true,
      active: true,
      type: "one_time",
      billingScheme: "per_unit",
      currency: "eur",
      unitAmount: 11_900,
      taxBehavior: "inclusive",
      livemode: this.livemode,
      created: 1_790_000_000,
      lookupKey: null,
      metadataVersion: null,
      ...price,
    });
    if (lookupKey) this.assignLookup(price.id, lookupKey);
  }
  /** 10-C.2 — la clé de recherche passe d'un prix à l'autre (transfer_lookup_key). */
  private assignLookup(priceId: string, lookupKey: string): void {
    const holder = this.lookup.get(lookupKey);
    if (holder && holder !== priceId) {
      const previous = this.prices.get(holder);
      if (previous) this.prices.set(holder, { ...previous, lookupKey: null });
    }
    const price = this.prices.get(priceId);
    if (price?.lookupKey && price.lookupKey !== lookupKey) this.lookup.delete(price.lookupKey);
    this.lookup.set(lookupKey, priceId);
    if (price) this.prices.set(priceId, { ...price, lookupKey });
  }
  /** 10-C.2 — archivage (ou réactivation) d'un prix dans la simulation. */
  setPriceActive(priceId: string, active: boolean): void {
    const price = this.prices.get(priceId);
    if (!price) throw new Error(`no simulated price ${priceId}`);
    this.prices.set(priceId, { ...price, active });
  }
  /** 10-C.2 — archivage d'un produit dans la simulation. */
  setProductActive(productId: string, active: boolean): void {
    if (active) this.inactiveProducts.delete(productId);
    else this.inactiveProducts.add(productId);
  }
  price(priceId: string): ProviderPrice | null {
    const price = this.prices.get(priceId);
    return price ? { ...price, productActive: price.productActive && !this.inactiveProducts.has(price.productId) } : null;
  }
  /** Le prix que la clé désigne aujourd'hui, ou `null`. */
  designated(lookupKey: string): string | null {
    return this.lookup.get(lookupKey) ?? null;
  }
  session(id: string): ProviderCheckoutSession {
    const stored = this.sessions.get(id);
    if (!stored) throw new Error(`no simulated session ${id}`);
    return stored.session;
  }
  sessionIds(): string[] {
    return [...this.sessions.keys()];
  }
  /** Session créée hors de HERITAGE (orpheline, autre référence…). */
  seedSession(overrides: Partial<ProviderCheckoutSession>): string {
    const id = overrides.id ?? this.nextId("cs_");
    this.sessions.set(id, { url: `https://checkout.stripe.com/c/pay/${id}`, session: { ...this.blankSession(id), ...overrides, id } });
    return id;
  }
  private blankSession(id: string): ProviderCheckoutSession {
    return {
      id,
      livemode: this.livemode,
      mode: "payment",
      status: "open",
      paymentStatus: "unpaid",
      clientReferenceId: null,
      metadata: {},
      currency: "eur",
      amountSubtotal: 11_900,
      amountTotal: 11_900,
      amountDiscount: 0,
      amountTax: 0,
      created: this.nowSeconds,
      expiresAt: this.nowSeconds + 7200,
      lineItems: { complete: true, items: [] },
      discounts: [],
      paymentIntentId: null,
      paymentIntent: null,
    };
  }
  private update(id: string, change: (session: ProviderCheckoutSession) => ProviderCheckoutSession): void {
    const stored = this.sessions.get(id);
    if (!stored) throw new Error(`no simulated session ${id}`);
    stored.session = change(stored.session);
  }
  /** Le client paie (carte par défaut ; `deferred` : paiement différé en attente). */
  pay(sessionId: string, options: FakePaymentOptions = {}): string {
    const pi = this.nextId("pi_");
    const charge = this.nextId("ch_");
    this.update(sessionId, (session) => {
      // Sans code saisi sur la page Stripe : la remise appliquée à la création (INFLUENCE-01) demeure.
      const discount = options.promotion?.amountDiscount ?? session.amountDiscount ?? 0;
      const total = (session.amountSubtotal ?? 0) - discount;
      return {
        ...session,
        status: "complete",
        paymentStatus: options.deferred ? "unpaid" : "paid",
        amountDiscount: discount,
        amountTotal: total,
        discounts: options.promotion ? [{ promotionCodeId: options.promotion.promotionCodeId, promotionCodeText: options.promotion.promotionCodeText, couponId: options.promotion.couponId }] : session.discounts,
        paymentIntentId: pi,
        paymentIntent: {
          id: pi,
          status: options.deferred ? "processing" : "succeeded",
          amountReceived: options.deferred ? 0 : (options.amount ?? total),
          currency: options.currency ?? "eur",
          livemode: this.livemode,
          latestCharge: {
            id: charge,
            status: options.deferred ? "pending" : "succeeded",
            paid: !options.deferred,
            captured: !options.deferred,
            created: options.chargeCreated ?? this.nowSeconds,
            amountCaptured: options.deferred ? 0 : (options.amount ?? total),
            currency: options.currency ?? "eur",
            paymentMethodType: options.paymentMethodType ?? "card",
          },
        },
      };
    });
    return pi;
  }
  /** Issue d'un paiement différé. */
  settleDeferred(sessionId: string, succeeded: boolean): void {
    this.update(sessionId, (session) => {
      const intent = session.paymentIntent!;
      return {
        ...session,
        paymentStatus: succeeded ? "paid" : "unpaid",
        paymentIntent: {
          ...intent,
          status: succeeded ? "succeeded" : "requires_payment_method",
          amountReceived: succeeded ? (session.amountTotal ?? 0) : 0,
          latestCharge: intent.latestCharge && { ...intent.latestCharge, status: succeeded ? "succeeded" : "failed", paid: succeeded, captured: succeeded },
        },
      };
    });
  }
  /** Recule la date de création d'une session (cohérence avec une horloge de commande reculée). */
  backdate(sessionId: string, seconds: number): void {
    this.update(sessionId, (session) => ({ ...session, created: session.created - seconds }));
  }
  /** Altère la PROCHAINE page d'inventaire renvoyée (curseur répété, objet en double…). */
  alterNextPage(change: (page: { sessions: ProviderSessionSummary[]; hasMore: boolean }) => { sessions: ProviderSessionSummary[]; hasMore: boolean }): void {
    this.pageAlterations.push(change);
  }
  expireNow(sessionId: string): void {
    this.update(sessionId, (session) => ({ ...session, status: "expired" }));
  }
  addRefund(refund: Omit<ProviderRefund, "id" | "created" | "heritageRefundRequestId"> & {
    id?: string;
    created?: number;
    heritageRefundRequestId?: string | null;
  }): string {
    const id = refund.id ?? this.nextId("re_");
    this.refunds.set(id, {
      ...refund,
      id,
      created: refund.created ?? this.nowSeconds,
      heritageRefundRequestId: refund.heritageRefundRequestId ?? null,
    });
    return id;
  }
  setRefundStatus(id: string, status: string): void {
    this.refunds.set(id, { ...this.refunds.get(id)!, status });
  }
  addDispute(dispute: Omit<ProviderDispute, "id"> & { id?: string }): string {
    const id = dispute.id ?? this.nextId("du_");
    this.disputes.set(id, { ...dispute, id });
    return id;
  }
  setDispute(id: string, change: Partial<ProviderDispute>): void {
    this.disputes.set(id, { ...this.disputes.get(id)!, ...change });
  }

  // --- interface fournisseur ---------------------------------------------
  async retrievePrice(reference: PriceReference): Promise<ProviderPrice> {
    const injected = this.take("retrievePrice");
    if (injected) throw injected.error;
    const id = "priceId" in reference ? reference.priceId : this.lookup.get(reference.lookupKey);
    const price = id ? this.price(id) : null;
    if (!price) throw new PaymentProviderError("definitive", "resource_missing", 404);
    // Comme l'adaptateur réel : une clé de recherche ne désigne qu'un prix ACTIF.
    if ("lookupKey" in reference && !price.active) throw new PaymentProviderError("definitive", "price_not_found");
    return price;
  }

  async createPrice(request: PriceCreateRequest, idempotencyKey: string): Promise<ProviderPrice> {
    const injected = this.take("createPrice");
    if (injected && !injected.afterExecution) throw injected.error;
    const fingerprint = JSON.stringify(request, Object.keys(request).sort()) + JSON.stringify(request.metadata);
    const known = this.priceIdempotency.get(idempotencyKey);
    let priceId: string;
    if (known) {
      if (known.params !== fingerprint) throw new PaymentProviderError("ambiguous", "idempotency_mismatch", 400);
      priceId = known.priceId;
    } else {
      if (this.lookup.has(request.lookupKey)) throw new PaymentProviderError("definitive", "lookup_key_exists", 400);
      priceId = this.nextId("price_");
      this.prices.set(priceId, {
        id: priceId,
        productId: request.product,
        productActive: true,
        active: true,
        type: "one_time",
        billingScheme: "per_unit",
        currency: request.currency,
        unitAmount: request.unitAmount,
        taxBehavior: request.taxBehavior,
        livemode: this.livemode,
        created: this.nowSeconds,
        lookupKey: null,
        metadataVersion: request.metadata.heritage_price_version ?? null,
      });
      this.assignLookup(priceId, request.lookupKey);
      this.priceIdempotency.set(idempotencyKey, { params: fingerprint, priceId });
    }
    await this.inFlight("createPrice");
    if (injected) throw injected.error;
    return this.price(priceId)!;
  }

  async findPricesByLookupKey(lookupKey: string): Promise<readonly ProviderPrice[]> {
    const injected = this.take("findPricesByLookupKey");
    if (injected) throw injected.error;
    const id = this.lookup.get(lookupKey);
    const price = id ? this.price(id) : null;
    return price ? [price] : [];
  }

  async designatePrice(priceId: string, lookupKey: string): Promise<ProviderPrice> {
    const injected = this.take("designatePrice");
    if (injected && !injected.afterExecution) throw injected.error;
    if (!this.prices.has(priceId)) throw new PaymentProviderError("definitive", "resource_missing", 404);
    this.assignLookup(priceId, lookupKey);
    await this.inFlight("designatePrice");
    if (injected) throw injected.error;
    return this.price(priceId)!;
  }

  // --- INFLUENCE-01 : coupons et codes promotionnels -----------------------
  async createCoupon(request: { id: string; percentOff: number }): Promise<ProviderCoupon> {
    const injected = this.take("createCoupon");
    if (injected && !injected.afterExecution) throw injected.error;
    if (this.coupons.has(request.id)) throw new PaymentProviderError("definitive", "resource_already_exists", 400);
    const coupon = { id: request.id, percentOff: request.percentOff, duration: "once", valid: true, livemode: this.livemode };
    this.coupons.set(request.id, coupon);
    await this.inFlight("createCoupon");
    if (injected) throw injected.error;
    return { ...coupon };
  }

  async retrieveCoupon(couponId: string): Promise<ProviderCoupon> {
    const injected = this.take("retrieveCoupon");
    if (injected) throw injected.error;
    const coupon = this.coupons.get(couponId);
    if (!coupon) throw new PaymentProviderError("definitive", "resource_missing", 404);
    return { ...coupon };
  }

  async createPromotionCode(request: { couponId: string; code: string }): Promise<ProviderPromotionCode> {
    const injected = this.take("createPromotionCode");
    if (injected && !injected.afterExecution) throw injected.error;
    if (!this.coupons.has(request.couponId)) throw new PaymentProviderError("definitive", "resource_missing", 400);
    this.assertCodeFree(request.code, null);
    const promotion = { id: this.nextId("promo_"), code: request.code, active: true, couponId: request.couponId, livemode: this.livemode };
    this.promotions.set(promotion.id, promotion);
    await this.inFlight("createPromotionCode");
    if (injected) throw injected.error;
    return { ...promotion };
  }

  async findPromotionCodes(couponId: string): Promise<readonly ProviderPromotionCode[]> {
    const injected = this.take("findPromotionCodes");
    if (injected) throw injected.error;
    return [...this.promotions.values()].filter((promotion) => promotion.couponId === couponId).map((promotion) => ({ ...promotion }));
  }

  async setPromotionCodeActive(promotionCodeId: string, active: boolean): Promise<ProviderPromotionCode> {
    const injected = this.take("setPromotionCodeActive");
    if (injected && !injected.afterExecution) throw injected.error;
    const promotion = this.promotions.get(promotionCodeId);
    if (!promotion) throw new PaymentProviderError("definitive", "resource_missing", 404);
    if (active) this.assertCodeFree(promotion.code, promotion.id);
    promotion.active = active;
    await this.inFlight("setPromotionCodeActive");
    if (injected) throw injected.error;
    return { ...promotion };
  }

  /** Stripe refuse deux codes ACTIFS identiques (sans distinction de casse). */
  private assertCodeFree(code: string, except: string | null): void {
    for (const other of this.promotions.values()) {
      if (other.active && other.id !== except && other.code.toUpperCase() === code.toUpperCase()) throw new PaymentProviderError("definitive", "resource_already_exists", 400);
    }
  }
  /** Pilotage : un code créé hors HERITAGE. */
  addForeignPromotion(code: string): string {
    const id = this.nextId("promo_");
    this.promotions.set(id, { id, code, active: true, couponId: "foreign", livemode: this.livemode });
    return id;
  }
  promotion(id: string): ProviderPromotionCode | null {
    return this.promotions.get(id) ?? null;
  }

  async createCheckoutSession(params: Readonly<Record<string, unknown>>, idempotencyKey: string) {
    const injected = this.take("createCheckoutSession");
    if (injected && !injected.afterExecution) throw injected.error;
    for (const key of Object.keys(params)) if (!CHECKOUT_CREATE_PARAM_KEYS.has(key)) throw new PaymentProviderError("definitive", "unexpected_create_param", 400);
    const fingerprint = JSON.stringify(params, Object.keys(params).sort());
    const known = this.idempotency.get(idempotencyKey);
    let id: string;
    if (known) {
      if (known.params !== fingerprint) throw new PaymentProviderError("ambiguous", "idempotency_mismatch", 400);
      id = known.sessionId;
    } else {
      const expiresAt = Number(params.expires_at);
      if (!Number.isInteger(expiresAt) || expiresAt < this.nowSeconds + 30 * 60 || expiresAt > this.nowSeconds + 24 * 3600) {
        throw new PaymentProviderError("definitive", "parameter_invalid_integer", 400);
      }
      const lines = (params.line_items as Array<{ price: string; quantity: number }>) ?? [];
      const price = this.prices.get(lines[0]?.price ?? "");
      if (!price) throw new PaymentProviderError("definitive", "resource_missing", 400);
      id = this.nextId("cs_");
      const metadata = (params.metadata ?? {}) as Record<string, string>;
      // Stripe : une remise imposée OU la saisie libre, jamais les deux ; un code inactif est refusé.
      const wanted = params.discounts as Array<{ promotion_code: string }> | undefined;
      if (wanted && params.allow_promotion_codes !== undefined) throw new PaymentProviderError("definitive", "parameter_invalid", 400);
      const promotion = wanted ? this.promotions.get(wanted[0]?.promotion_code ?? "") : undefined;
      if (wanted && (wanted.length !== 1 || !promotion?.active)) throw new PaymentProviderError("definitive", "promotion_code_inactive", 400);
      const coupon = promotion ? this.coupons.get(promotion.couponId ?? "") : undefined;
      const cut = coupon ? Math.round((price.unitAmount ?? 0) * (coupon.percentOff ?? 0) / 100) : 0;
      this.sessions.set(id, {
        url: `https://checkout.stripe.com/c/pay/${id}`,
        session: {
          ...this.blankSession(id),
          clientReferenceId: (params.client_reference_id as string) ?? null,
          metadata: { ...metadata },
          currency: price.currency,
          amountSubtotal: price.unitAmount,
          amountTotal: price.unitAmount === null ? null : price.unitAmount - cut,
          ...(promotion ? { amountDiscount: cut, discounts: [{ promotionCodeId: promotion.id, promotionCodeText: promotion.code, couponId: promotion.couponId }] } : {}),
          expiresAt,
          lineItems: { complete: true, items: [{ priceId: price.id, productId: price.productId, quantity: lines[0]?.quantity ?? null }] },
        },
      });
      this.idempotency.set(idempotencyKey, { params: fingerprint, sessionId: id });
    }
    await this.inFlight("createCheckoutSession");
    if (injected) throw injected.error;
    const stored = this.sessions.get(id)!;
    return {
      id,
      url: stored.session.status === "open" ? stored.url : null,
      expiresAt: stored.session.expiresAt,
      clientReferenceId: stored.session.clientReferenceId,
      livemode: stored.session.livemode,
    };
  }

  async retrieveCheckoutSession(sessionId: string): Promise<ProviderCheckoutSession> {
    const injected = this.take("retrieveCheckoutSession");
    if (injected) throw injected.error;
    await this.inFlight("retrieveCheckoutSession");
    const stored = this.sessions.get(sessionId);
    if (!stored) throw new PaymentProviderError("definitive", "resource_missing", 404);
    if (stored.session.status === "open" && stored.session.expiresAt <= this.nowSeconds) stored.session = { ...stored.session, status: "expired" };
    return structuredClone(stored.session);
  }

  async expireCheckoutSession(sessionId: string): Promise<void> {
    const injected = this.take("expireCheckoutSession");
    if (injected && !injected.afterExecution) throw injected.error;
    const stored = this.sessions.get(sessionId);
    if (!stored) throw new PaymentProviderError("definitive", "resource_missing", 404);
    if (stored.session.status !== "open") throw new PaymentProviderError("definitive", "checkout_session_not_open", 400);
    await this.inFlight("expireCheckoutSession");
    if (stored.session.status !== "open") throw new PaymentProviderError("definitive", "checkout_session_not_open", 400);
    stored.session = { ...stored.session, status: "expired" };
    if (injected) throw injected.error;
  }

  async listCheckoutSessions(query: { createdGte: number; createdLte: number; startingAfter?: string; limit: number }) {
    const injected = this.take("listCheckoutSessions");
    if (injected) throw injected.error;
    await this.inFlight("listCheckoutSessions");
    const all = [...this.sessions.values()]
      .map((stored) => stored.session)
      .filter((session) => session.created >= query.createdGte && session.created <= query.createdLte)
      .sort((a, b) => b.created - a.created || (a.id < b.id ? 1 : -1));
    let start = 0;
    if (query.startingAfter) start = all.findIndex((session) => session.id === query.startingAfter) + 1;
    const page = all.slice(start, start + Math.max(1, Math.min(100, query.limit)));
    const sessions: ProviderSessionSummary[] = page.map((session) => ({
      id: session.id,
      created: session.created,
      livemode: session.livemode,
      status: session.status,
      paymentStatus: session.paymentStatus,
      clientReferenceId: session.clientReferenceId,
      metadataOrderId: session.metadata.heritage_order_id ?? null,
    }));
    const result = { sessions, hasMore: start + page.length < all.length };
    const alteration = this.pageAlterations.shift();
    return alteration ? alteration(result) : result;
  }

  async retrievePaymentIntent(paymentIntentId: string) {
    const injected = this.take("retrievePaymentIntent");
    if (injected) throw injected.error;
    for (const { session } of this.sessions.values()) if (session.paymentIntent?.id === paymentIntentId) return structuredClone(session.paymentIntent);
    throw new PaymentProviderError("definitive", "resource_missing", 404);
  }

  async createRefund(request: ProviderRefundCreateRequest, idempotencyKey: string): Promise<ProviderRefund> {
    const injected = this.take("createRefund");
    if (injected && !injected.afterExecution) throw injected.error;
    if (!/^heritage-refund:[0-9a-f-]{36}$/i.test(idempotencyKey)
        || !/^pi_[A-Za-z0-9]+$/.test(request.paymentIntentId)
        || !Number.isSafeInteger(request.amount) || request.amount <= 0
        || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(request.heritageRefundRequestId)) {
      throw new PaymentProviderError("definitive", "invalid_refund_request", 400);
    }
    const fingerprint = JSON.stringify(request);
    const known = this.refundIdempotency.get(idempotencyKey);
    let refund: ProviderRefund;
    if (known) {
      if (known.params !== fingerprint) throw new PaymentProviderError("ambiguous", "idempotency_mismatch", 400);
      refund = this.refunds.get(known.refundId)!;
    } else {
      let intent: ProviderPaymentIntent | null = null;
      for (const { session } of this.sessions.values()) {
        if (session.paymentIntent?.id === request.paymentIntentId) intent = session.paymentIntent;
      }
      if (!intent || intent.status !== "succeeded" || !intent.latestCharge) {
        throw new PaymentProviderError("definitive", "payment_not_refundable", 400);
      }
      const already = [...this.refunds.values()]
        .filter((item) => item.paymentIntentId === request.paymentIntentId
          && item.status !== "failed" && item.status !== "canceled")
        .reduce((sum, item) => sum + item.amount, 0);
      if (already + request.amount > intent.amountReceived) {
        throw new PaymentProviderError("definitive", "amount_too_large", 400);
      }
      const id = this.nextId("re_");
      refund = {
        id,
        status: "succeeded",
        amount: request.amount,
        currency: intent.currency,
        paymentIntentId: intent.id,
        chargeId: intent.latestCharge.id,
        created: this.nowSeconds,
        heritageRefundRequestId: request.heritageRefundRequestId,
      };
      this.refunds.set(id, refund);
      this.refundIdempotency.set(idempotencyKey, { params: fingerprint, refundId: id });
    }
    await this.inFlight("createRefund");
    if (injected) throw injected.error;
    return { ...refund };
  }

  async retrieveRefund(refundId: string) {
    const injected = this.take("retrieveRefund");
    if (injected) throw injected.error;
    const refund = this.refunds.get(refundId);
    if (!refund) throw new PaymentProviderError("definitive", "resource_missing", 404);
    // État lu MAINTENANT ; la réponse peut arriver plus tard (action « en vol »).
    const snapshot = { ...refund };
    await this.inFlight("retrieveRefund");
    return snapshot;
  }

  async listRefundsForCharge(chargeId: string, startingAfter?: string) {
    const injected = this.take("listRefundsForCharge");
    if (injected) throw injected.error;
    const all = [...this.refunds.values()].filter((refund) => refund.chargeId === chargeId);
    const start = startingAfter ? all.findIndex((refund) => refund.id === startingAfter) + 1 : 0;
    const page = all.slice(start, start + 100);
    return { refunds: page, hasMore: start + page.length < all.length };
  }

  async retrieveDispute(disputeId: string) {
    const injected = this.take("retrieveDispute");
    if (injected) throw injected.error;
    const dispute = this.disputes.get(disputeId);
    if (!dispute) throw new PaymentProviderError("definitive", "resource_missing", 404);
    const snapshot = { ...dispute, fundsMovements: [...dispute.fundsMovements] };
    await this.inFlight("retrieveDispute");
    return snapshot;
  }
}
