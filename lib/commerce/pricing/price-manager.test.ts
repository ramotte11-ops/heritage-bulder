import { describe, expect, it, vi } from "vitest";
import { PaymentProviderError, type PaymentProvider, type ProviderPrice } from "@/lib/commerce/stripe/provider";
import { createPriceManager, pointerNonConformities, priceCreateRequest } from "./price-manager";
import type { ActivePrice, ChangeResult, PriceChangeRead, PriceRegistry, PriceVersion } from "./price-registry";

/**
 * Chef 10, 10-C.2 — règles de l'orchestrateur tarifaire, sans base ni réseau.
 * Le registre et le fournisseur sont des doublures : ces tests prouvent ce que
 * le module DÉCIDE (ordre des étapes, refus avant toute écriture, une issue
 * réseau inconnue n'est jamais un échec). La machine à états elle-même est
 * prouvée sur PostgreSQL réel (scripts/db/commerce-c2-contract.sh, run-c2.ts).
 * Références et montants FICTIFS.
 */

const ACTOR = "00000000-0000-4000-8000-0000000000aa";
const V_NEW = "11111111-1111-4111-8111-111111111111";
const V_OLD = "22222222-2222-4222-8222-222222222222";
const REQ = "33333333-3333-4333-8333-333333333333";
const CONF = "a".repeat(64);
const POINTER = "sim_pointer";
const PRODUCT = "prod_SimProduct";

function version(over: Partial<PriceVersion> = {}): PriceVersion {
  return {
    versionId: V_NEW, versionKey: `pv:${V_NEW}`, amountCents: 12_900, currency: "eur", taxBehavior: "inclusive",
    state: "prepared", source: "create", reusesVersionId: null, stripeProductRef: PRODUCT, stripePriceRef: null,
    stripeLookupKey: "heritage_pv_11111111111141118111111111111111", previousActiveId: V_OLD, previousAmountCents: 11_900,
    createdAt: "2026-12-08T10:00:00Z", createdBy: ACTOR, providerAttempts: 0, providerReplayDeadline: null, verifiedAt: null,
    failureCode: null, activationRequestedAt: null, activatedAt: null, activatedBy: null, retiredAt: null, supersededBy: null,
    closedAt: null, closedBy: null, confirmation: null, ...over,
  };
}

function price(over: Partial<ProviderPrice> = {}): ProviderPrice {
  return {
    id: "price_SimNew", productId: PRODUCT, productActive: true, active: true, type: "one_time", billingScheme: "per_unit",
    currency: "eur", unitAmount: 12_900, taxBehavior: "inclusive", livemode: false, created: 1, lookupKey: null,
    metadataVersion: `pv:${V_NEW}`, ...over,
  };
}

const ACTIVE: ActivePrice = {
  versionId: V_OLD, versionKey: `pv:${V_OLD}`, amountCents: 11_900, currency: "eur", taxBehavior: "inclusive",
  stripePriceRef: "price_SimOld", stripeProductRef: PRODUCT, activatedAt: "2026-12-01T10:00:00Z",
};

const read = (change: PriceVersion): PriceChangeRead => ({ change, nextStep: "none", history: [], historyTotal: 0 });
const changed = (outcome: "verified" | "failed" | "unknown" | "activated" | "cancelled", over: Partial<PriceVersion> = {}): ChangeResult =>
  ({ outcome, change: version(over) }) as ChangeResult;

function setup() {
  // État durable simulé de la nouvelle version : la confirmation la fait passer en « activating ».
  let newState: PriceVersion["state"] = "verified";
  const registry = {
    readActive: vi.fn(async () => ACTIVE),
    readFamilyQuote: vi.fn(),
    prepare: vi.fn(async () => ({ outcome: "prepared" as const, change: version() })),
    beginProviderRequest: vi.fn(async () => ({ outcome: "request" as const, idempotencyKey: `heritage-price:${V_NEW}`, change: version({ state: "provider_pending" }) })),
    recordProviderFailure: vi.fn(async (_v: string, _a: string, kind: string) => changed(kind === "unknown" ? "unknown" : "failed")),
    recordObservation: vi.fn(async () => changed("verified", { state: "verified", stripePriceRef: "price_SimNew" })),
    beginActivation: vi.fn(async (): Promise<ChangeResult> => {
      newState = "activating";
      return { outcome: "activating", change: version({ state: "activating" }), stripePriceRef: "price_SimNew", previousStripePriceRef: "price_SimOld" };
    }),
    completeActivation: vi.fn(async () => changed("activated", { state: "active", stripePriceRef: "price_SimNew" })),
    cancelActivation: vi.fn(async () => changed("cancelled", { state: "verified", stripePriceRef: "price_SimNew" })),
    abandon: vi.fn(),
    readChange: vi.fn(async (id: string) => (id === V_OLD ? read(version({ versionId: V_OLD, state: "active", stripePriceRef: "price_SimOld", amountCents: 11_900 })) : read(version({ state: newState, stripePriceRef: "price_SimNew" })))),
    listVersions: vi.fn(),
  } satisfies PriceRegistry;
  const provider = {
    retrievePrice: vi.fn<(query: { priceId?: string; lookupKey?: string }) => Promise<ProviderPrice>>(async () => price()),
    createPrice: vi.fn(async () => price()),
    findPricesByLookupKey: vi.fn(async () => [price()] as readonly ProviderPrice[]),
    designatePrice: vi.fn(async () => undefined),
  };
  const manager = createPriceManager({
    registry, provider: provider as unknown as PaymentProvider, environment: "test", productId: PRODUCT, pointerLookupKey: POINTER,
  });
  const allow = vi.fn(async () => true);
  return { registry, provider, manager, allow };
}

describe("10-C.2 — paramètres de création d'un prix", () => {
  it("sont déduits des seuls faits immuables de la version : EUR, TTC, clé propre, métadonnée de version", () => {
    expect(priceCreateRequest(version(), "test")).toEqual({
      product: PRODUCT, currency: "eur", unitAmount: 12_900, taxBehavior: "inclusive",
      lookupKey: "heritage_pv_11111111111141118111111111111111",
      metadata: { heritage_price_version: `pv:${V_NEW}`, heritage_environment: "test", heritage_offer: "complete" },
    });
  });
});

describe("10-C.2 — conformité du prix désigné par le pointeur", () => {
  const expected = { stripePriceRef: "price_SimNew", amountCents: 12_900, stripeProductRef: PRODUCT };
  it("un prix exactement conforme ne lève aucun code", () => {
    expect(pointerNonConformities(price(), expected, PRODUCT, "test")).toEqual([]);
  });
  it("chaque écart a son code stable, sans valeur", () => {
    const bad = price({ id: "price_Other", active: false, productActive: false, productId: "prod_Other", type: "recurring", billingScheme: "tiered", currency: "usd", unitAmount: 13_900, taxBehavior: "exclusive", livemode: true });
    expect(pointerNonConformities(bad, expected, PRODUCT, "test")).toEqual([
      "price_id", "price_inactive", "product_inactive", "product", "not_one_time", "billing_scheme", "currency", "amount", "tax_behavior", "livemode",
    ]);
  });
});

describe("10-C.2 — préparation", () => {
  it.each([
    ["identifiant de requête invalide", { requestId: "x", source: "create" as const, amountCents: 12_900 }, "invalid_request"],
    ["montant fractionnaire", { requestId: REQ, source: "create" as const, amountCents: 119.5 }, "invalid_amount"],
    ["montant nul", { requestId: REQ, source: "create" as const, amountCents: 0 }, "invalid_amount"],
    ["montant démesuré", { requestId: REQ, source: "create" as const, amountCents: 1_000_001 }, "invalid_amount"],
    ["réutilisation sans version", { requestId: REQ, source: "reuse" as const, amountCents: 11_900 }, "invalid_request"],
  ])("%s : refusé avant toute autorisation, écriture ou appel Stripe", async (_label, input, reason) => {
    const { manager, registry, provider, allow } = setup();
    await expect(manager.prepare(ACTOR, input, allow)).resolves.toEqual({ status: "refused", reason });
    expect(allow).not.toHaveBeenCalled();
    expect(registry.prepare).not.toHaveBeenCalled();
    expect(provider.createPrice).not.toHaveBeenCalled();
  });

  it("une réautorisation refusée n'écrit rien", async () => {
    const { manager, registry, provider } = setup();
    await expect(manager.prepare(ACTOR, { requestId: REQ, source: "create", amountCents: 12_900 }, async () => false)).resolves.toEqual({ status: "denied" });
    expect(registry.prepare).not.toHaveBeenCalled();
    expect(provider.createPrice).not.toHaveBeenCalled();
  });

  it("la requête Stripe est inscrite AVANT l'appel, avec la clé d'idempotence de la version", async () => {
    const { manager, registry, provider, allow } = setup();
    const result = await manager.prepare(ACTOR, { requestId: REQ, source: "create", amountCents: 12_900 }, allow);
    expect(result).toMatchObject({ status: "ok", outcome: "verified" });
    expect(registry.beginProviderRequest.mock.invocationCallOrder[0]).toBeLessThan(provider.createPrice.mock.invocationCallOrder[0]);
    expect(provider.createPrice).toHaveBeenCalledWith(expect.objectContaining({ unitAmount: 12_900, currency: "eur" }), `heritage-price:${V_NEW}`);
  });

  it("l'adoption lit le montant chez Stripe (pointeur), jamais dans la requête", async () => {
    const { manager, registry, provider, allow } = setup();
    provider.retrievePrice.mockResolvedValueOnce(price({ id: "price_SimOld", unitAmount: 11_900 }));
    registry.prepare.mockResolvedValueOnce({ outcome: "prepared", change: version({ source: "adopt", stripePriceRef: "price_SimOld", amountCents: 11_900 }) });
    await manager.prepare(ACTOR, { requestId: REQ, source: "adopt", amountCents: 99_999 }, allow);
    expect(provider.retrievePrice).toHaveBeenNthCalledWith(1, { lookupKey: POINTER });
    expect(registry.prepare).toHaveBeenCalledWith(expect.objectContaining({ source: "adopt", amountCents: 11_900, stripePriceRef: "price_SimOld" }));
  });
});

describe("10-C.2 — issue inconnue chez Stripe", () => {
  it.each([
    ["ambiguë (réponse perdue)", new PaymentProviderError("ambiguous", "network"), "unknown"],
    ["temporaire", new PaymentProviderError("temporary", "rate_limited", 429), "unknown"],
    ["inattendue", new Error("boom"), "unknown"],
    ["définitive", new PaymentProviderError("definitive", "invalid_request", 400), "definitive"],
  ])("une erreur %s est inscrite comme « %s » (jamais un échec sans preuve)", async (_label, error, kind) => {
    const { manager, registry, provider, allow } = setup();
    provider.createPrice.mockRejectedValueOnce(error);
    await manager.prepare(ACTOR, { requestId: REQ, source: "create", amountCents: 12_900 }, allow);
    expect(registry.recordProviderFailure).toHaveBeenCalledWith(V_NEW, ACTOR, kind, expect.stringMatching(/^[a-z0-9_]{1,64}$/));
    expect(registry.recordObservation).not.toHaveBeenCalled();
  });

  it("fenêtre de rejeu close : la clé propre à la version tranche, sans nouvelle création", async () => {
    for (const [found, expected] of [[[], ["absent", "lookup_empty"]], [[price(), price({ id: "price_SimTwin" })], ["unknown", "lookup_ambiguous"]]] as const) {
      const { manager, registry, provider, allow } = setup();
      registry.beginProviderRequest.mockResolvedValueOnce({ outcome: "replay_closed", change: version({ state: "provider_unknown" }) } as never);
      provider.findPricesByLookupKey.mockResolvedValueOnce(found);
      await manager.prepare(ACTOR, { requestId: REQ, source: "create", amountCents: 12_900 }, allow);
      expect(provider.findPricesByLookupKey).toHaveBeenCalledWith("heritage_pv_11111111111141118111111111111111");
      expect(provider.createPrice).not.toHaveBeenCalled();
      expect(registry.recordProviderFailure).toHaveBeenCalledWith(V_NEW, ACTOR, ...expected);
    }
  });

  it("Stripe injoignable pendant une relecture : rien n'est inscrit, le changement reste en attente", async () => {
    const { manager, registry, provider, allow } = setup();
    provider.retrievePrice.mockRejectedValueOnce(new PaymentProviderError("ambiguous", "network"));
    await expect(manager.synchronize(ACTOR, V_NEW, allow)).resolves.toEqual({ status: "pending", reason: "provider_unreachable", change: null });
    expect(registry.recordObservation).not.toHaveBeenCalled();
  });
});

describe("10-C.2 — confirmation et activation", () => {
  it("une empreinte mal formée est refusée sans aucune lecture ni appel", async () => {
    const { manager, registry, provider, allow } = setup();
    await expect(manager.activate(ACTOR, V_NEW, "nope", allow)).resolves.toEqual({ status: "refused", reason: "invalid_request" });
    expect(registry.readChange).not.toHaveBeenCalled();
    expect(provider.designatePrice).not.toHaveBeenCalled();
  });

  it("ordre complet : relecture, confirmation inscrite, pointeur transféré, relu, puis activation", async () => {
    const { manager, registry, provider, allow } = setup();
    provider.retrievePrice.mockImplementation(async () => price());
    await expect(manager.activate(ACTOR, V_NEW, CONF, allow)).resolves.toMatchObject({ status: "ok", outcome: "activated" });
    const order = [
      registry.recordObservation.mock.invocationCallOrder[0],
      registry.beginActivation.mock.invocationCallOrder[0],
      provider.designatePrice.mock.invocationCallOrder[0],
      provider.retrievePrice.mock.invocationCallOrder.at(-1)!,
      registry.completeActivation.mock.invocationCallOrder[0],
    ];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(provider.designatePrice).toHaveBeenCalledWith("price_SimNew", POINTER);
    expect(registry.completeActivation).toHaveBeenCalledWith(V_NEW, ACTOR, "price_SimNew");
  });

  it("une réautorisation perdue avant la confirmation n'inscrit rien et ne touche pas Stripe", async () => {
    const { manager, registry, provider } = setup();
    let calls = 0;
    await expect(manager.activate(ACTOR, V_NEW, CONF, async () => ++calls < 2)).resolves.toEqual({ status: "denied" });
    expect(registry.beginActivation).not.toHaveBeenCalled();
    expect(provider.designatePrice).not.toHaveBeenCalled();
  });

  it("transfert du pointeur à l'issue inconnue : en attente de reprise, jamais activé ni annulé", async () => {
    const { manager, registry, provider, allow } = setup();
    provider.designatePrice.mockRejectedValueOnce(new PaymentProviderError("ambiguous", "network"));
    await expect(manager.activate(ACTOR, V_NEW, CONF, allow)).resolves.toMatchObject({ status: "pending", reason: "pointer_unknown" });
    expect(registry.completeActivation).not.toHaveBeenCalled();
    expect(registry.cancelActivation).not.toHaveBeenCalled();
  });

  it("transfert refusé par Stripe : pointeur relu, retour à « verified », l'ancien tarif reste en vigueur", async () => {
    const { manager, registry, provider, allow } = setup();
    provider.designatePrice.mockRejectedValueOnce(new PaymentProviderError("definitive", "invalid_request", 400));
    provider.retrievePrice.mockImplementation(async (q) => (q.lookupKey ? price({ id: "price_SimOld", unitAmount: 11_900 }) : price()));
    await expect(manager.activate(ACTOR, V_NEW, CONF, allow)).resolves.toEqual({ status: "refused", reason: "pointer_refused" });
    expect(registry.cancelActivation).toHaveBeenCalledWith(V_NEW, ACTOR, "price_SimOld", "pointer_refused");
    expect(registry.completeActivation).not.toHaveBeenCalled();
  });

  it("pointeur relu qui ne désigne pas le nouveau prix : en attente, jamais présenté comme actif", async () => {
    const { manager, registry, allow } = setup();
    registry.completeActivation.mockResolvedValueOnce({ outcome: "refused", reason: "pointer_mismatch" });
    await expect(manager.activate(ACTOR, V_NEW, CONF, allow)).resolves.toMatchObject({ status: "pending", reason: "pointer_mismatch" });
  });

  it("l'annulation remet d'abord le pointeur sur l'ancien prix, puis le relit", async () => {
    const { manager, registry, provider, allow } = setup();
    registry.readChange.mockImplementation(async (id: string) =>
      id === V_OLD ? read(version({ versionId: V_OLD, state: "retired", stripePriceRef: "price_SimOld" })) : read(version({ state: "activating", stripePriceRef: "price_SimNew" })));
    provider.retrievePrice.mockResolvedValue(price({ id: "price_SimOld", unitAmount: 11_900 }));
    await manager.cancelActivation(ACTOR, V_NEW, allow);
    expect(provider.designatePrice).toHaveBeenCalledWith("price_SimOld", POINTER);
    expect(registry.cancelActivation).toHaveBeenCalledWith(V_NEW, ACTOR, "price_SimOld", "cancelled_by_admin");
  });
});

describe("10-C.2 — inspection du pointeur (lecture seule)", () => {
  it("cohérent, divergent ou injoignable ; jamais d'écriture chez Stripe", async () => {
    const { manager, provider } = setup();
    provider.retrievePrice.mockResolvedValueOnce(price({ id: "price_SimOld", unitAmount: 11_900 }));
    await expect(manager.inspect()).resolves.toMatchObject({ status: "coherent" });
    provider.retrievePrice.mockResolvedValueOnce(price());
    await expect(manager.inspect()).resolves.toMatchObject({ status: "divergent", issues: ["price_id", "amount"] });
    provider.retrievePrice.mockRejectedValueOnce(new PaymentProviderError("temporary", "network"));
    await expect(manager.inspect()).resolves.toEqual({ status: "unavailable", reason: "provider_unreachable" });
    expect(provider.designatePrice).not.toHaveBeenCalled();
    expect(provider.createPrice).not.toHaveBeenCalled();
  });
});
