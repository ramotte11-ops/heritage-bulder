import { describe, expect, it, vi } from "vitest";
import type { CheckoutService, StartCheckoutResult } from "@/lib/commerce/stripe/checkout-service";
import type { OwnerCommerceStatus } from "@/lib/commerce/stripe/commerce-repository";
import type { PaymentSync } from "@/lib/commerce/stripe/payment-sync";
import { stubRepository } from "@/lib/commerce/stripe/test-repository";
import { CHECKOUT_URL, createFamilyCommerce, familyStatus } from "./family-commerce";

/**
 * Chef 10, 10-C.1-C — le parcours familial relié au moteur réceptionné :
 * aucun second moteur, aucune décision prise sur la foi du navigateur.
 */

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMORIAL = "22222222-2222-4222-8222-222222222222";
const SESSION = "cs_test_FamilySession123";
const STRIPE_URL = "https://checkout.stripe.com/c/pay/cs_test_FamilySession123";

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
  });
  const family = createFamilyCommerce({
    environment: "test",
    checkout: { startCheckout } as CheckoutService,
    repository,
    sync: { syncSession } as unknown as PaymentSync,
    trafficAllowed: () => options.traffic ?? true,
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
    await expect(family.start(OWNER, MEMORIAL)).resolves.toEqual({ kind: "redirect", url: STRIPE_URL });
    // The owner and the tribute are the server's; nothing else is passed (no price, no currency, no order).
    expect(startCheckout).toHaveBeenCalledWith({ ownerId: OWNER, memorialId: MEMORIAL });
  });

  it("refuses any destination that is not Stripe Checkout (defence in depth)", async () => {
    for (const url of ["https://evil.example/pay", "http://checkout.stripe.com/c/pay/x", "javascript:alert(1)", "https://checkout.stripe.com.evil.example/x"]) {
      const { family } = harness({ start: { status: "redirect", checkoutUrl: url } });
      await expect(family.start(OWNER, MEMORIAL)).resolves.toEqual({ kind: "unavailable" });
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
    await expect(family.start(OWNER, MEMORIAL)).resolves.toEqual({ kind });
  });

  it("an engine failure is « unavailable », never an error page", async () => {
    const { family } = harness({ start: new Error("boom") });
    await expect(family.start(OWNER, MEMORIAL)).resolves.toEqual({ kind: "unavailable" });
  });

  it("refuses malformed identifiers before any engine call", async () => {
    const { family, startCheckout } = harness();
    await expect(family.start("not-a-uuid", MEMORIAL)).resolves.toEqual({ kind: "refused" });
    await expect(family.start(OWNER, "../../etc")).resolves.toEqual({ kind: "refused" });
    expect(startCheckout).not.toHaveBeenCalled();
  });

  it("Chef 11 recovery not released: nothing starts", async () => {
    const { family, startCheckout } = harness({ traffic: false });
    await expect(family.start(OWNER, MEMORIAL)).resolves.toEqual({ kind: "unavailable" });
    expect(startCheckout).not.toHaveBeenCalled();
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
    await expect(family.returnFromCheckout(OWNER, SESSION)).resolves.toMatchObject({ kind: "state", status: { view: "verifying", settling: true } });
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
