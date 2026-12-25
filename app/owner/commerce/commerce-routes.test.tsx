// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { FamilyCommerce, FamilyCommerceStatus } from "@/lib/commerce/family/family-commerce";
import { TributeCard } from "@/components/owner/TributeCard";
import type { FamilyTribute } from "@/lib/owner/family-space";

/**
 * Chef 10, 10-C.1-C — les routes du parcours familial : l'identité est celle
 * de la session, l'hommage est ré-autorisé, le retour ne vaut jamais preuve.
 */

vi.mock("server-only", () => ({}));
vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--a", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--b", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--c", className: "" }),
  EB_Garamond: () => ({ variable: "--d", className: "" }),
  Playfair_Display: () => ({ variable: "--e", className: "" }),
  Inter: () => ({ variable: "--f", className: "" }),
}));
const cookieValue = vi.hoisted(() => ({ current: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "app.heritage.test", "x-forwarded-proto": "https" }),
  cookies: async () => ({ get: (name: string) => (name === "heritage_commerce_return" && cookieValue.current ? { name, value: cookieValue.current } : undefined) }),
}));
const { getHeritageActor, authorizeMemorialForRequest, familyCommerceRuntime, redirect } = vi.hoisted(() => ({
  getHeritageActor: vi.fn(),
  authorizeMemorialForRequest: vi.fn(),
  familyCommerceRuntime: vi.fn(),
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  }),
}));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor, authorizeMemorialForRequest }));
vi.mock("@/lib/commerce/family/runtime", () => ({
  familyCommerceRuntime,
  completeOfferAvailability: async () => ({ acquisition: "unavailable", price: null }),
  resumePrice: async (engine: FamilyCommerce, ownerId: string, memorialId: string) => {
    const quote = await engine.quote(ownerId, memorialId);
    return quote?.last ?? quote?.applicable ?? null;
  },
}));
vi.mock("next/navigation", () => ({ redirect, notFound: vi.fn(), useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const { startCompleteCheckoutAction, readCommerceStatusAction } = await import("./actions");
const { default: ReturnPage } = await import("./retour/page");
const { default: CancelPage } = await import("./annule/page");

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMORIAL = "22222222-2222-4222-8222-222222222222";
const owner = { audience: "owner", identity: { id: "auth-1", email: "f@example.test" }, owner: { id: OWNER }, isHeritageAdmin: false };

function status(overrides: Partial<FamilyCommerceStatus> = {}): FamilyCommerceStatus {
  return { view: "confirmed", canStart: false, settling: false, language: "es", ambiance: "dark", neverPublished: false, ...overrides };
}
function runtime(overrides: Partial<FamilyCommerce> = {}): FamilyCommerce {
  return {
    start: vi.fn(async () => ({ kind: "redirect" as const, url: "https://checkout.stripe.com/c/pay/cs_test_A" })),
    quote: vi.fn(async () => ({ applicable: { version: "pv:fictive-119", amountMinor: 11_900 }, last: null })),
    status: vi.fn(async () => status()),
    returnFromCheckout: vi.fn(async () => ({ kind: "state" as const, memorialId: MEMORIAL, status: status() })),
    ...overrides,
  };
}

beforeEach(() => {
  getHeritageActor.mockReset();
  authorizeMemorialForRequest.mockReset();
  familyCommerceRuntime.mockReset();
  cookieValue.current = undefined;
});
afterEach(cleanup);

describe("startCompleteCheckoutAction / readCommerceStatusAction", () => {
  it("closed by default: no runtime, nothing is authorized or started", async () => {
    familyCommerceRuntime.mockReturnValue(null);
    await expect(startCompleteCheckoutAction(MEMORIAL)).resolves.toEqual({ kind: "unavailable" });
    await expect(readCommerceStatusAction(MEMORIAL)).resolves.toEqual({ kind: "unavailable" });
    expect(authorizeMemorialForRequest).not.toHaveBeenCalled();
  });

  it("another family's tribute (or an unknown id) is refused before the engine", async () => {
    const engine = runtime();
    familyCommerceRuntime.mockReturnValue(engine);
    authorizeMemorialForRequest.mockResolvedValue({ status: "refused" });
    await expect(startCompleteCheckoutAction(MEMORIAL)).resolves.toEqual({ kind: "refused" });
    await expect(readCommerceStatusAction(MEMORIAL)).resolves.toEqual({ kind: "refused" });
    expect(engine.start).not.toHaveBeenCalled();
    expect(engine.status).not.toHaveBeenCalled();
  });

  it("starts for the SESSION's owner and the authorized tribute only", async () => {
    const engine = runtime();
    familyCommerceRuntime.mockReturnValue(engine);
    authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: OWNER, memorialId: MEMORIAL });
    await expect(startCompleteCheckoutAction(MEMORIAL)).resolves.toEqual({ kind: "redirect", url: "https://checkout.stripe.com/c/pay/cs_test_A" });
    // R-2: Stripe sends the family back to the address it left from.
    expect(familyCommerceRuntime).toHaveBeenCalledWith(process.env, "https://app.heritage.test");
    // No price seen: passed as such; the server will answer with the price to confirm (10-C.2).
    expect(engine.start).toHaveBeenCalledWith(OWNER, MEMORIAL, null);
    await startCompleteCheckoutAction(MEMORIAL, { version: "pv:fictive-119", amountMinor: 11_900 });
    expect(engine.start).toHaveBeenLastCalledWith(OWNER, MEMORIAL, { version: "pv:fictive-119", amountMinor: 11_900 });
    // Anything else from the browser is never trusted as a price: it counts as « nothing seen ».
    for (const forged of [{ version: "pv:x", amountMinor: 1.5 }, { version: "<script>", amountMinor: 1 }, { amountMinor: 100 }, "11900", [11_900], { version: "pv:x", amountMinor: 1, ownerId: "other" }]) {
      await startCompleteCheckoutAction(MEMORIAL, forged);
      const presented = vi.mocked(engine.start).mock.lastCall?.[2] ?? null;
      expect(presented === null || (presented.version === "pv:x" && presented.amountMinor === 1 && Object.keys(presented).length === 2)).toBe(true);
    }
    await expect(readCommerceStatusAction(MEMORIAL, "space")).resolves.toEqual({ kind: "status", status: status() });
    expect(engine.status).toHaveBeenCalledWith(OWNER, MEMORIAL, "space");
  });

  it("an authorization failure is « unavailable », never thrown to the browser", async () => {
    familyCommerceRuntime.mockReturnValue(runtime());
    authorizeMemorialForRequest.mockRejectedValue(new Error("db down"));
    await expect(startCompleteCheckoutAction(MEMORIAL)).resolves.toEqual({ kind: "unavailable" });
    await expect(readCommerceStatusAction(MEMORIAL)).resolves.toEqual({ kind: "unavailable" });
  });
});

describe("/owner/commerce/retour", () => {
  it("signed out: sign-in, then this page again; the session id is never copied into another URL", async () => {
    getHeritageActor.mockResolvedValue({ audience: "visitor", identity: null, owner: null, isHeritageAdmin: false });
    await expect(ReturnPage({ searchParams: Promise.resolve({ session_id: "cs_test_Secret" }) })).rejects.toThrow(/^NEXT_REDIRECT \/login\?next=\/owner\/commerce\/retour$/);
    await expect(ReturnPage({ searchParams: Promise.resolve({ session_id: "forged", langue: "es" }) })).rejects.toThrow(/^NEXT_REDIRECT \/login\?next=\/owner&langue=es$/);
  });

  it("R-2: signed in again, the kept reference is verified for the session's owner, exactly like Stripe's", async () => {
    const engine = runtime();
    familyCommerceRuntime.mockReturnValue(engine);
    getHeritageActor.mockResolvedValue(owner);
    cookieValue.current = "cs_test_Kept";
    render(await ReturnPage());
    expect(engine.returnFromCheckout).toHaveBeenCalledExactlyOnceWith(OWNER, "cs_test_Kept");
    // A new return always wins over an older kept reference.
    await ReturnPage({ searchParams: Promise.resolve({ session_id: "cs_test_New" }) });
    expect(engine.returnFromCheckout).toHaveBeenLastCalledWith(OWNER, "cs_test_New");
  });

  it("R-2: no reference at all (signed in from another browser): the family space, not an error", async () => {
    familyCommerceRuntime.mockReturnValue(runtime());
    getHeritageActor.mockResolvedValue(owner);
    await expect(ReturnPage()).rejects.toThrow(/^NEXT_REDIRECT \/owner$/);
  });

  it("the return is verified for the session's owner, with the untrusted id passed as is", async () => {
    const engine = runtime();
    familyCommerceRuntime.mockReturnValue(engine);
    getHeritageActor.mockResolvedValue(owner);
    render(await ReturnPage({ searchParams: Promise.resolve({ session_id: "cs_test_Abc" }) }));
    expect(engine.returnFromCheckout).toHaveBeenCalledWith(OWNER, "cs_test_Abc");
    // The tribute's own language and ambiance.
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Su homenaje completo está activado.");
    expect(document.querySelector("main[data-ambiance='dark']")).not.toBeNull();
    expect(document.body.textContent).not.toContain("cs_test_Abc");
  });

  it("UX14: a confirmed payment on a draft returns to that tribute's preview without publishing it", async () => {
    const engine = runtime({ returnFromCheckout: vi.fn(async () => ({ kind: "state" as const, memorialId: MEMORIAL, status: status({ neverPublished: true, language: "fr" }) })) });
    familyCommerceRuntime.mockReturnValue(engine);
    getHeritageActor.mockResolvedValue(owner);
    render(await ReturnPage({ searchParams: Promise.resolve({ session_id: "cs_test_Abc" }) }));
    expect(screen.getByRole("link", { name: "Poursuivre mon hommage" }).getAttribute("href")).toBe(`/builder/${MEMORIAL}?apercu=1`);
    expect(screen.getByText(/n'est pas publié automatiquement/)).toBeTruthy();
  });

  it("a signed-in person with no tribute, or the commerce closed, learns nothing", async () => {
    familyCommerceRuntime.mockReturnValue(runtime());
    getHeritageActor.mockResolvedValue({ ...owner, audience: "authenticated", owner: null });
    render(await ReturnPage({ searchParams: Promise.resolve({ session_id: "cs_test_Abc" }) }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nous n'avons pas retrouvé ce paiement.");
    cleanup();
    familyCommerceRuntime.mockReturnValue(null);
    getHeritageActor.mockResolvedValue(owner);
    render(await ReturnPage({ searchParams: Promise.resolve({ session_id: "cs_test_Abc" }) }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Le paiement est momentanément indisponible.");
  });
});

describe("/owner/commerce/annule", () => {
  it("leaving Stripe proves nothing: the real state is read, nothing is expired or recreated", async () => {
    const engine = runtime({ status: vi.fn(async () => status({ view: "not_finalized", canStart: true, language: "fr", ambiance: "light" })) });
    familyCommerceRuntime.mockReturnValue(engine);
    getHeritageActor.mockResolvedValue(owner);
    authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: OWNER, memorialId: MEMORIAL });
    render(await CancelPage({ searchParams: Promise.resolve({ memorial: MEMORIAL }) }));
    expect(engine.status).toHaveBeenCalledWith(OWNER, MEMORIAL, "return");
    expect(engine.start).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Votre paiement n'a pas été finalisé.");
    expect(screen.getByText("Votre hommage est toujours disponible, tel que vous l'avez laissé.")).toBeTruthy();
  });

  it("UX14: a draft with activation pending keeps a way back but offers no new payment", async () => {
    const engine = runtime({ status: vi.fn(async () => status({ view: "verifying", presentation: "activation_pending", canStart: false, language: "fr", neverPublished: true })) });
    familyCommerceRuntime.mockReturnValue(engine);
    getHeritageActor.mockResolvedValue(owner);
    authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: OWNER, memorialId: MEMORIAL });
    render(await CancelPage({ searchParams: Promise.resolve({ memorial: MEMORIAL }) }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("paiement est confirmé");
    expect(screen.queryByRole("button", { name: "Reprendre le paiement" })).toBeNull();
    expect(screen.getByRole("link", { name: "Poursuivre mon hommage" }).getAttribute("href")).toBe(`/builder/${MEMORIAL}?apercu=1`);
    expect(engine.start).not.toHaveBeenCalled();
  });

  it("a forged tribute id is « unknown »", async () => {
    const engine = runtime();
    familyCommerceRuntime.mockReturnValue(engine);
    getHeritageActor.mockResolvedValue(owner);
    authorizeMemorialForRequest.mockResolvedValue({ status: "refused" });
    render(await CancelPage({ searchParams: Promise.resolve({ memorial: "33333333-3333-4333-8333-333333333333" }) }));
    expect(engine.status).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nous n'avons pas retrouvé ce paiement.");
  });
});

describe("TributeCard — 10-C.1-C", () => {
  const tribute: FamilyTribute = {
    id: MEMORIAL,
    displayName: "Éléonore Vasseur",
    language: "fr",
    state: "published",
    years: "1931 – 2024",
    photo: null,
    publicSlug: "eleonore",
    freeDeadlines: null,
  };

  it("without the payment path, the card is unchanged", () => {
    render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} />);
    expect(document.querySelector("[data-tribute-commerce]")).toBeNull();
    expect(document.querySelector("[data-tribute-complete-offer]")).toBeNull();
  });

  it.each([
    ["free", true, "Hommage gratuit", true],
    ["confirmed", false, "Hommage complet", false],
    ["verifying", false, "Paiement en cours de confirmation", false],
    ["review", false, "Paiement en vérification complémentaire", false],
  ] as const)("%s: a discreet line, and the complete offer only when the server allows it", (view, canStart, label, link) => {
    render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} commerce={{ view, canStart }} />);
    expect(document.querySelector("[data-tribute-commerce]")?.textContent).toBe(label);
    const offer = document.querySelector("[data-tribute-complete-offer]");
    expect(offer !== null).toBe(link);
    if (offer) expect(offer.getAttribute("href")).toBe(`/owner/hommages/${MEMORIAL}/hommage-complet`);
  });

  it.each([
    ["free", "failed", true, "Paiement non abouti"],
    ["verifying", "activation_pending", false, "Paiement confirmé · activation en attente"],
  ] as const)("UX-14-B.1: %s displays %s without changing payment eligibility", (view, presentation, canStart, label) => {
    render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} commerce={{ view, presentation, canStart }} />);
    expect(document.querySelector("[data-tribute-commerce]")?.textContent).toBe(label);
    expect(document.querySelector("[data-tribute-complete-offer]") !== null).toBe(canStart);
  });
});
