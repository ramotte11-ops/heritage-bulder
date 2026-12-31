import { describe, expect, it, vi } from "vitest";
import type { CheckoutService, StartCheckoutResult } from "@/lib/commerce/stripe/checkout-service";
import type { OwnerCommerceStatus } from "@/lib/commerce/stripe/commerce-repository";
import type { PaymentSync } from "@/lib/commerce/stripe/payment-sync";
import { stubRepository } from "@/lib/commerce/stripe/test-repository";
import type { FamilyQuote } from "@/lib/commerce/pricing/price-registry";
import { CHECKOUT_URL, createFamilyCommerce, familyStatus } from "./family-commerce";

/**
 * Chef 10, 10-C.1-C — le parcours familial relié au moteur réceptionné :
 * aucun second moteur, aucune décision prise sur la foi du navigateur.
 */

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMORIAL = "22222222-2222-4222-8222-222222222222";
const SESSION = "cs_test_FamilySession123";
const STRIPE_URL = "https://checkout.stripe.com/c/pay/cs_test_FamilySession123";
const VERSION = "pv:44444444-4444-4444-8444-444444444444";
/** 10-C.2 — ce que la famille a vu (fictif). */
const SEEN = { version: VERSION, amountMinor: 11_900 };

function status(overrides: Partial<OwnerCommerceStatus> = {}): OwnerCommerceStatus {
  return {
    accessLevel: "avis",
    closed: false,
    deletionPending: false,
    memorialStatus: "draft",
    language: "fr",
    skinVariant: "light",
    block: null,
    latest: null,
    ...overrides,
  };
}
const latest = (paymentState: string, grantState = "pending", sessionOpen = false) => ({ paymentState, grantState, sessionOpen });

function harness(options: {
  start?: StartCheckoutResult | Error;
  read?: OwnerCommerceStatus | null;
  owned?: { memorialId: string } | null;
  traffic?: boolean;
  syncError?: boolean;
  quote?: FamilyQuote | null | Error;
  partners?: boolean;
} = {}) {
  const startCheckout = vi.fn(async () => {
    if (options.start instanceof Error) throw options.start;
    return options.start ?? { status: "redirect", checkoutUrl: STRIPE_URL };
  });
  const syncSession = vi.fn(async () => {
    if (options.syncError) throw new Error("database unavailable");
    return { result: "applied" as const, code: null };
  });
  const repository = stubRepository({
    readOwnerStatus: async () => (options.read === undefined ? status() : options.read),
    readOwnerReturn: async () => (options.owned === undefined ? { memorialId: MEMORIAL } : options.owned),
    readFamilyQuote: async () => {
      if (options.quote instanceof Error) throw options.quote;
      return options.quote === undefined
        ? { applicable: { source: "registry", version: VERSION, amountCents: 11_900, currency: "eur", taxBehavior: "inclusive", stripePriceRef: "price_Hidden", stripeProductRef: "prod_Hidden" }, lastAttempt: null }
        : options.quote;
    },
  });
  const family = createFamilyCommerce({
    environment: "test",
    checkout: { startCheckout } as CheckoutService,
    repository,
    sync: { syncSession } as unknown as PaymentSync,
    trafficAllowed: () => options.traffic ?? true,
    partners: options.partners,
  });
  return { family, startCheckout, syncSession, repository };
}

describe("10-C.1-C — familyStatus : ce que la famille voit", () => {
  it.each([
    ["free tribute, no attempt", status(), "space", "free", true],
    ["session open: payment not finalized, resumable", status({ block: "session_open", latest: latest("open", "pending", true) }), "return", "not_finalized", true],
    ["creation uncertain: verifying, nothing startable", status({ block: "attempt_in_progress", latest: latest("unknown") }), "return", "verifying", false],
    ["deferred payment method", status({ block: "attempt_in_progress", latest: latest("processing") }), "return", "deferred", false],
    ["paid, grant still pending: verifying", status({ block: "payment_under_review", latest: latest("paid") }), "return", "verifying", false],
    ["paid and granted: confirmed", status({ accessLevel: "complet", latest: latest("paid", "granted") }), "return", "confirmed", false],
    ["complete by another way: already complete", status({ accessLevel: "complet" }), "return", "already_complete", false],
    ["paid and held: review", status({ block: "payment_under_review", latest: latest("paid", "held") }), "return", "review", false],
    ["blocking incident: review", status({ block: "incident_open", latest: latest("expired", "not_applicable") }), "space", "review", false],
    ["failed, after the return", status({ latest: latest("failed", "not_applicable") }), "return", "failed", true],
    ["failed, in the family space", status({ latest: latest("failed", "not_applicable") }), "space", "free", true],
    ["expired, after a cancellation", status({ latest: latest("expired", "not_applicable") }), "return", "not_finalized", true],
    ["closed tribute", status({ closed: true, latest: latest("paid", "refused_deleted") }), "return", "closed", false],
    ["paid after closure", status({ latest: latest("paid", "refused_deleted") }), "return", "closed", false],
    ["deletion intent pending", status({ deletionPending: true }), "space", "closed", false],
  ] as const)("%s", (_label, read, context, view, canStart) => {
    const result = familyStatus(read, context);
    expect(result.view).toBe(view);
    expect(result.canStart).toBe(canStart);
    expect(result.settling).toBe(view === "verifying" || view === "deferred");
  });

  it("UX-14-B.1: failure preserves both C1C states while the family space shows the refusal", () => {
    const read = status({ latest: latest("failed", "not_applicable") });
    expect(familyStatus(read, "return")).toMatchObject({ view: "failed", canStart: true });
    expect(familyStatus(read, "space")).toMatchObject({ view: "free", presentation: "failed", canStart: true });
  });

  it.each(["space", "return"] as const)("UX-14-B.1: incompatible payment in %s stays generic review, with no second payment", (context) => {
    const read = status({ block: "incident_open", latest: latest("paid", "held") });
    expect(familyStatus(read, context)).toMatchObject({ view: "review", canStart: false, settling: false });
    expect(familyStatus(read, context).presentation).toBeUndefined();
  });

  it("UX-14-B.1: only a paid verification displays activation pending", () => {
    const read = status({ block: "payment_under_review", latest: latest("paid") });
    expect(familyStatus(read, "space")).toMatchObject({ view: "verifying", presentation: "activation_pending", canStart: false, settling: true });
    expect(familyStatus(status({ latest: latest("unknown") }), "space").presentation).toBeUndefined();
    expect(familyStatus(status({ latest: latest("paid", "held") }), "space").presentation).toBeUndefined();
  });

  it("never offers a start on a tribute with an attempt in progress, even if its view would allow it", () => {
    expect(familyStatus(status({ block: "attempt_in_progress" }), "space").canStart).toBe(false);
    expect(familyStatus(status({ block: "payment_under_review" }), "space").canStart).toBe(false);
  });

  it("carries only display facts: language, ambiance, never-published (no automatic publication)", () => {
    expect(familyStatus(status({ language: "es", skinVariant: "dark", memorialStatus: "ready" }), "space")).toMatchObject({ language: "es", ambiance: "dark", neverPublished: true });
    expect(familyStatus(status({ language: "xx", skinVariant: null, memorialStatus: "published" }), "space")).toMatchObject({ language: null, ambiance: "light", neverPublished: false });
  });
});

describe("10-C.1-C — start : le départ passe par le service Checkout réceptionné", () => {
  it("hands the browser ONLY the Stripe Checkout URL the service confirmed offerable", async () => {
    const { family, startCheckout } = harness();
    await expect(family.start(OWNER, MEMORIAL, SEEN)).resolves.toEqual({ kind: "redirect", url: STRIPE_URL });
    // The owner and the tribute are the server's; the browser only presents what it SAW (10-C.2), no currency, no order.
    expect(startCheckout).toHaveBeenCalledWith({ ownerId: OWNER, memorialId: MEMORIAL, presented: { version: VERSION, amountCents: 11_900 } });
  });

  it("refuses any destination that is not Stripe Checkout (defence in depth)", async () => {
    for (const url of ["https://evil.example/pay", "http://checkout.stripe.com/c/pay/x", "javascript:alert(1)", "https://checkout.stripe.com.evil.example/x"]) {
      const { family } = harness({ start: { status: "redirect", checkoutUrl: url } });
      await expect(family.start(OWNER, MEMORIAL, SEEN)).resolves.toEqual({ kind: "unavailable" });
    }
    expect(CHECKOUT_URL.test(STRIPE_URL)).toBe(true);
  });

  it.each([
    [{ status: "refused", reason: "already_complete" }, "already_complete"],
    [{ status: "refused", reason: "email_not_verified" }, "email_unverified"],
    [{ status: "refused", reason: "incident_open" }, "review"],
    [{ status: "refused", reason: "memorial_closed" }, "closed"],
    [{ status: "refused", reason: "deletion_pending" }, "closed"],
    [{ status: "refused", reason: "not_owner" }, "refused"],
    [{ status: "refused", reason: "not_open" }, "refused"],
    [{ status: "in_progress", reason: "attempt_in_progress" }, "pending"],
    [{ status: "in_progress", reason: "creation_pending" }, "pending"],
    [{ status: "in_progress", reason: "payment_under_review" }, "verifying"],
    [{ status: "unavailable", reason: "price_mismatch" }, "unavailable"],
  ] as const)("%o → %s, without a technical detail", async (start, kind) => {
    const { family } = harness({ start });
    await expect(family.start(OWNER, MEMORIAL, SEEN)).resolves.toEqual({ kind });
  });

  it("an engine failure is « unavailable », never an error page", async () => {
    const { family } = harness({ start: new Error("boom") });
    await expect(family.start(OWNER, MEMORIAL, SEEN)).resolves.toEqual({ kind: "unavailable" });
  });

  it("refuses malformed identifiers before any engine call", async () => {
    const { family, startCheckout } = harness();
    await expect(family.start("not-a-uuid", MEMORIAL, SEEN)).resolves.toEqual({ kind: "refused" });
    await expect(family.start(OWNER, "../../etc", SEEN)).resolves.toEqual({ kind: "refused" });
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("Chef 11 recovery not released: nothing starts", async () => {
    const { family, startCheckout } = harness({ traffic: false });
    await expect(family.start(OWNER, MEMORIAL, SEEN)).resolves.toEqual({ kind: "unavailable" });
    expect(startCheckout).not.toHaveBeenCalled();
  });
});

describe("10-C.2 — prix vu, prix applicable", () => {
  it("a changed price comes back as « price_changed » with the new quote: nothing is engaged", async () => {
    const { family, startCheckout } = harness({ start: { status: "price_changed", quote: { version: "pv:66666666-6666-4666-8666-666666666666", amountCents: 12_900 } } });
    await expect(family.start(OWNER, MEMORIAL, SEEN)).resolves.toEqual({ kind: "price_changed", price: { version: "pv:66666666-6666-4666-8666-666666666666", amountMinor: 12_900 } });
    expect(startCheckout).toHaveBeenCalledTimes(1);
  });

  it("no price seen is passed as such: the server answers with the price to confirm", async () => {
    const { family, startCheckout } = harness();
    await family.start(OWNER, MEMORIAL, null);
    expect(startCheckout).toHaveBeenCalledWith({ ownerId: OWNER, memorialId: MEMORIAL, presented: null });
  });

  it("quote: the price to display and the last attempt, without any Stripe identifier", async () => {
    const { family } = harness({ quote: { applicable: { source: "order", version: "pv:55555555-5555-4555-8555-555555555555", amountCents: 9_900, currency: "eur", taxBehavior: "inclusive", stripePriceRef: null, stripeProductRef: null }, lastAttempt: { version: "pv:55555555-5555-4555-8555-555555555555", amountCents: 9_900, currency: "eur" } } });
    const quote = await family.quote(OWNER, MEMORIAL);
    expect(quote).toEqual({ applicable: { version: "pv:55555555-5555-4555-8555-555555555555", amountMinor: 9_900 }, last: { version: "pv:55555555-5555-4555-8555-555555555555", amountMinor: 9_900 } });
    const plain = await harness().family.quote(OWNER, MEMORIAL);
    expect(JSON.stringify(plain)).not.toMatch(/Hidden|price_|prod_/);
  });

  it("quote: nothing during a recovery, for a foreign tribute, or with no active price", async () => {
    await expect(harness({ traffic: false }).family.quote(OWNER, MEMORIAL)).resolves.toBeNull();
    await expect(harness({ quote: null }).family.quote(OWNER, MEMORIAL)).resolves.toBeNull();
    await expect(harness({ quote: { applicable: null, lastAttempt: null } }).family.quote(OWNER, MEMORIAL)).resolves.toEqual({ applicable: null, last: null });
    await expect(harness().family.quote("x", MEMORIAL)).resolves.toBeNull();
  });
});

describe("10-C.1-C — returnFromCheckout : le retour n'est jamais une preuve", () => {
  it("checks the session belongs to THIS family before any provider call, then syncs through the unified path", async () => {
    const { family, repository, syncSession } = harness({ read: status({ accessLevel: "complet", latest: latest("paid", "granted") }) });
    const result = await family.returnFromCheckout(OWNER, SESSION);
    expect(result).toMatchObject({ kind: "state", memorialId: MEMORIAL, status: { view: "confirmed" } });
    expect(repository.calls).toEqual(["readOwnerReturn", "readOwnerStatus"]);
    expect(syncSession).toHaveBeenCalledTimes(1);
    expect(syncSession).toHaveBeenCalledWith(SESSION, "browser_return");
  });

  it("a session of another family (or unknown) is « unknown »: no provider call, no status", async () => {
    const { family, repository, syncSession } = harness({ owned: null });
    await expect(family.returnFromCheckout(OWNER, SESSION)).resolves.toEqual({ kind: "unknown" });
    expect(syncSession).not.toHaveBeenCalled();
    expect(repository.calls).toEqual(["readOwnerReturn"]);
  });

  it.each([undefined, ["cs_test_A", "cs_test_B"], "", "cs_live_FromAnotherEnvironment", "pi_123", "cs_test_bad'; drop table x;--", `cs_test_${"a".repeat(300)}`])(
    "a malformed or foreign session id (%s) is « unknown » without any read",
    async (sessionId) => {
      const { family, repository, syncSession } = harness();
      await expect(family.returnFromCheckout(OWNER, sessionId)).resolves.toEqual({ kind: "unknown" });
      expect(repository.calls).toEqual([]);
      expect(syncSession).not.toHaveBeenCalled();
    },
  );

  it("a return with no payment never confirms anything: the state is read from the database", async () => {
    const { family } = harness({ read: status({ block: "session_open", latest: latest("open", "pending", true) }) });
    await expect(family.returnFromCheckout(OWNER, SESSION)).resolves.toMatchObject({ kind: "state", status: { view: "not_finalized", canStart: true } });
  });

  it("the provider or database failing during the sync still shows the state known in the database", async () => {
    const { family } = harness({ syncError: true, read: status({ block: "payment_under_review", latest: latest("paid") }) });
    await expect(family.returnFromCheckout(OWNER, SESSION)).resolves.toMatchObject({ kind: "state", status: { view: "verifying", presentation: "activation_pending", settling: true } });
  });

  it("Chef 11 recovery not released: no read, no sync", async () => {
    const { family, repository, syncSession } = harness({ traffic: false });
    await expect(family.returnFromCheckout(OWNER, SESSION)).resolves.toEqual({ kind: "unavailable" });
    expect(repository.calls).toEqual([]);
    expect(syncSession).not.toHaveBeenCalled();
  });
});

describe("10-C.1-C — status", () => {
  it("reads one tribute for its owner only (null for anything else)", async () => {
    const { family } = harness({ read: null });
    await expect(family.status(OWNER, MEMORIAL)).resolves.toBeNull();
    await expect(family.status(OWNER, "nope")).resolves.toBeNull();
  });

  it("uses the family-space reading by default and the return reading on request", async () => {
    const { family } = harness({ read: status({ latest: latest("expired", "not_applicable") }) });
    await expect(family.status(OWNER, MEMORIAL)).resolves.toMatchObject({ view: "free" });
    await expect(family.status(OWNER, MEMORIAL, "return")).resolves.toMatchObject({ view: "not_finalized" });
  });
});

describe("INFLUENCE-01 — code partenaire", () => {
  it("programme fermé : aucun champ de plus ; ouvert : le code montré, ou null", async () => {
    const closed = harness();
    await closed.family.start(OWNER, MEMORIAL, { ...SEEN, partner: { code: "CAMILLE10", totalMinor: 10_710 } });
    expect(closed.startCheckout).toHaveBeenCalledWith(expect.not.objectContaining({ partner: expect.anything() }));
    const open = harness({ partners: true });
    await open.family.start(OWNER, MEMORIAL, { ...SEEN, partner: { code: "CAMILLE10", totalMinor: 10_710 } });
    expect(open.startCheckout).toHaveBeenLastCalledWith(expect.objectContaining({ partner: { code: "CAMILLE10", totalCents: 10_710 } }));
    await open.family.start(OWNER, MEMORIAL, SEEN);
    expect(open.startCheckout).toHaveBeenLastCalledWith(expect.objectContaining({ partner: null }));
  });
  it.each(["partner_code_unavailable", "partner_offer_changed"])("%s devient une invitation à reconfirmer", async (reason) => {
    const { family } = harness({ partners: true, start: { status: "refused", reason } });
    await expect(family.start(OWNER, MEMORIAL, SEEN)).resolves.toEqual({ kind: "code_unavailable" });
  });
});
