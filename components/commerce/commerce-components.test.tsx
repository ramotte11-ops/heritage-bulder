// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FamilyCommerceStatus, FamilyStartResult } from "@/lib/commerce/family/family-commerce-types";
import type { CommerceStatusResult } from "@/lib/commerce/family/family-commerce-types";
import type { PreviewOfferChoice, PreviewPublication } from "@/lib/memorial/publication-preview-types";
import type { PublicationRecap } from "@/lib/memorial/publication-recap";
import { translate } from "@/lib/i18n/translate";
import { CompleteCheckoutButton } from "./CompleteCheckoutButton";
import { CommerceStatusPanel } from "./CommerceStatusPanel";
import { CompleteOfferPage } from "./CompleteOfferPage";
import { OfferChoice } from "@/components/builder/preview/publication/OfferChoice";
import { PreviewPublicationPanel } from "@/components/builder/preview/PreviewPublicationPanel";

/**
 * Chef 10, 10-C.1-C — les écrans du parcours familial de paiement : une
 * seule demande à la fois, aucune confirmation prématurée, une consultation
 * bornée, aucune donnée technique montrée.
 */

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--a", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--b", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--c", className: "" }),
  EB_Garamond: () => ({ variable: "--d", className: "" }),
  Playfair_Display: () => ({ variable: "--e", className: "" }),
  Inter: () => ({ variable: "--f", className: "" }),
}));
vi.mock("@/components/auth/EmailVerificationStep", () => ({
  EmailVerificationStep: () => <div data-email-verification="start" />,
}));

const STRIPE_URL = "https://checkout.stripe.com/c/pay/cs_test_Abc";
const PRICE = { amountMinor: 11_900, currency: "EUR", taxIncluded: true, payment: "one_time" } as const;
const complete = (acquisition: "checkout" | "unavailable" = "checkout"): PreviewOfferChoice["complete"] => ({
  price: PRICE,
  galleryTarget: 500,
  maxVideos: 6,
  maxVideoMinutes: 20,
  acquisition,
});

function familyStatus(overrides: Partial<FamilyCommerceStatus> = {}): FamilyCommerceStatus {
  return { view: "free", canStart: true, settling: false, language: "fr", ambiance: "light", neverPublished: true, ...overrides };
}

function button(start: () => Promise<FamilyStartResult>, navigate = vi.fn()) {
  render(
    <CompleteCheckoutButton language="fr" start={start} label="Choisir l'hommage complet" className="c" noticeClassName="n" alertClassName="a" navigate={navigate} />,
  );
  return { navigate, element: screen.getByRole("button") };
}

describe("CompleteCheckoutButton", () => {
  it("one request at a time: a double click starts ONE checkout, then leaves for the server-checked URL", async () => {
    let resolve!: (value: FamilyStartResult) => void;
    const start = vi.fn(() => new Promise<FamilyStartResult>((done) => (resolve = done)));
    const { navigate, element } = button(start);
    fireEvent.click(element);
    fireEvent.click(element);
    expect(start).toHaveBeenCalledTimes(1);
    expect(element).toHaveProperty("disabled", true);
    expect(element.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByText("Préparation de votre paiement sécurisé…")).toBeTruthy();
    await act(async () => resolve({ kind: "redirect", url: STRIPE_URL }));
    expect(navigate).toHaveBeenCalledWith(STRIPE_URL);
    // It stays waiting while leaving: no second payment can be started.
    fireEvent.click(element);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["pending", "commerce.pendingText"],
    ["verifying", "commerce.verifyingText"],
    ["already_complete", "commerce.alreadyCompleteTitle"],
    ["review", "commerce.reviewTitle"],
    ["closed", "commerce.closedTitle"],
    ["refused", "commerce.refused"],
    ["unavailable", "commerce.unavailableText"],
  ] as const)("%s: a calm message, no navigation, the button usable again", async (kind, key) => {
    const { navigate, element } = button(async () => ({ kind }) as FamilyStartResult);
    fireEvent.click(element);
    await screen.findByText(translate("fr", key));
    expect(navigate).not.toHaveBeenCalled();
    expect(element).toHaveProperty("disabled", false);
  });

  it("an unverified address opens the existing verification step", async () => {
    const { element } = button(async () => ({ kind: "email_unverified" }));
    fireEvent.click(element);
    await screen.findByText(translate("fr", "commerce.emailUnverified"));
    // Lazy-loaded, exactly as in the publication panel.
    await waitFor(() => expect(document.querySelector("[data-email-verification]")).not.toBeNull());
  });

  it("a thrown action is « unavailable », never a technical message", async () => {
    const { element } = button(async () => {
      throw new Error("ECONNRESET at 10.0.0.1");
    });
    fireEvent.click(element);
    await screen.findByText(translate("fr", "commerce.unavailableText"));
    expect(document.body.textContent).not.toContain("ECONNRESET");
  });
});

describe("CommerceStatusPanel", () => {
  it("confirmed: « activé » only when the database granted it; no automatic publication", () => {
    render(
      <CommerceStatusPanel language="fr" ambiance="dark" initial={{ kind: "state", status: familyStatus({ view: "confirmed", canStart: false }) }} builderHref="/builder/m" spaceHref="/owner" />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Votre hommage complet est activé.");
    expect(screen.getByText(translate("fr", "commerce.notPublishedYet"))).toBeTruthy();
    expect(document.querySelector("[data-ambiance='dark']")).not.toBeNull();
    expect(screen.getByRole("link", { name: "Poursuivre mon hommage" }).getAttribute("href")).toBe("/builder/m");
  });

  it("verifying: re-reads the database at most four times, spaced, then only on the family's gesture", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async (): Promise<CommerceStatusResult> => ({ kind: "status", status: familyStatus({ view: "verifying", canStart: false, settling: true }) }));
    render(
      <CommerceStatusPanel
        language="fr"
        ambiance="light"
        initial={{ kind: "state", status: familyStatus({ view: "verifying", canStart: false, settling: true }) }}
        refresh={refresh}
        builderHref="/builder/m"
        spaceHref="/owner"
      />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nous vérifions actuellement votre paiement.");
    expect(document.body.textContent).toContain("Aucun nouveau paiement n'est nécessaire");
    for (const delay of [3_000, 6_000, 12_000, 24_000]) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(delay);
      });
    }
    expect(refresh).toHaveBeenCalledTimes(4);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60_000);
    });
    expect(refresh).toHaveBeenCalledTimes(4);
    expect(screen.getByText(translate("fr", "commerce.stillVerifying"))).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Vérifier à nouveau" }));
    });
    expect(refresh).toHaveBeenCalledTimes(5);
  });

  it("a re-read that finds the grant shows the confirmation and stops", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async (): Promise<CommerceStatusResult> => ({ kind: "status", status: familyStatus({ view: "confirmed", canStart: false, neverPublished: false }) }));
    render(
      <CommerceStatusPanel language="en" ambiance="light" initial={{ kind: "state", status: familyStatus({ view: "verifying", canStart: false, settling: true }) }} refresh={refresh} builderHref="/builder/m" spaceHref="/owner" />,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000);
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your complete tribute is active.");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("not finalized: the tribute is still available, and the payment can be resumed only if the server allows it", () => {
    const start = vi.fn(async (): Promise<FamilyStartResult> => ({ kind: "pending" }));
    const { unmount } = render(
      <CommerceStatusPanel language="es" ambiance="light" initial={{ kind: "state", status: familyStatus({ view: "not_finalized" }) }} startCheckout={start} builderHref="/builder/m" spaceHref="/owner" />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Su pago no se ha completado.");
    expect(screen.getByRole("button", { name: "Retomar el pago" })).toBeTruthy();
    unmount();
    render(
      <CommerceStatusPanel language="fr" ambiance="light" initial={{ kind: "state", status: familyStatus({ view: "review", canStart: false }) }} startCheckout={start} builderHref="/builder/m" spaceHref="/owner" />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Votre paiement nécessite une vérification complémentaire.");
    expect(screen.queryByRole("button", { name: "Reprendre le paiement" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/incident|held|cs_|pi_|payment_state/i);
  });

  it("unknown and unavailable screens say nothing about which session or order exists", () => {
    render(<CommerceStatusPanel language="fr" ambiance="light" initial={{ kind: "unknown" }} builderHref={null} spaceHref="/owner" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Nous n'avons pas retrouvé ce paiement.");
    expect(screen.getByRole("link", { name: "Retour à mon espace famille" }).getAttribute("href")).toBe("/owner");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("never polls without a server re-read (no Stripe call from the browser)", async () => {
    vi.useFakeTimers();
    render(<CommerceStatusPanel language="fr" ambiance="light" initial={{ kind: "state", status: familyStatus({ view: "deferred", canStart: false, settling: true }) }} builderHref={null} spaceHref="/owner" />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.queryByText(translate("fr", "commerce.stillVerifying"))).toBeNull();
  });
});

describe("OfferChoice — 10-C.1-C", () => {
  const offer = (acquisition: "checkout" | "unavailable"): PreviewOfferChoice => ({ free: { eligibility: "eligible", galleryLimit: 6 }, complete: complete(acquisition) });

  it("checkout open and the bound action given: the same button leaves for the payment", async () => {
    const start = vi.fn(async (): Promise<FamilyStartResult> => ({ kind: "unavailable" }));
    render(<OfferChoice language="fr" offer={offer("checkout")} titleId="t" onChooseFree={vi.fn()} startCheckout={start} />);
    const choose = screen.getByRole("button", { name: "Choisir l'hommage complet" });
    expect(choose.hasAttribute("data-complete-checkout")).toBe(true);
    expect(document.querySelector("[data-offer-complete-soon]")).toBeNull();
    fireEvent.click(choose);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(document.body.textContent).toContain("jusqu'à 500 photographies");
    expect(document.body.textContent).toContain("jusqu'à 6 · 20 minutes");
  });

  it("without the action (guest Builder, pilots) or with acquisition unavailable: 10-B1 unchanged", () => {
    const { unmount } = render(<OfferChoice language="fr" offer={offer("checkout")} titleId="t" onChooseFree={vi.fn()} />);
    expect(document.querySelector("[data-complete-checkout]")).toBeNull();
    expect(document.querySelector("[data-offer-choose='complete']")).not.toBeNull();
    unmount();
    render(<OfferChoice language="fr" offer={offer("unavailable")} titleId="t" onChooseFree={vi.fn()} startCheckout={vi.fn()} />);
    expect(document.querySelector("[data-complete-checkout]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choisir l'hommage complet" }));
    expect(screen.getByText(translate("fr", "offer.completeSoon"))).toBeTruthy();
  });

  it("keeps the validated sentence exactly, and only when the free offer is accessible", () => {
    const sentence = "Vous pourrez choisir l'hommage complet ultérieurement, sans recommencer votre hommage.";
    const { unmount } = render(<OfferChoice language="fr" offer={offer("checkout")} titleId="t" onChooseFree={vi.fn()} startCheckout={vi.fn()} />);
    expect(screen.getByText(sentence)).toBeTruthy();
    unmount();
    render(
      <OfferChoice language="fr" offer={{ ...offer("checkout"), free: { eligibility: "used", galleryLimit: 6 } }} titleId="t" onChooseFree={vi.fn()} startCheckout={vi.fn()} />,
    );
    expect(screen.queryByText(sentence)).toBeNull();
  });

  it("the Preview panel passes the bound action to E, and E focuses its first available choice", async () => {
    const publication: PreviewPublication = {
      revision: 5,
      accessLevel: "avis",
      digest: "c".repeat(64),
      gallery: { total: 2, limit: 6, selection: undefined, proposed: false, choices: [] },
      premiumSections: [],
      readiness: "publishable",
      otherActiveFreeDrafts: 0,
      offerChoice: { free: { eligibility: "expired", galleryLimit: 6 }, complete: complete("checkout") },
    };
    const recap: PublicationRecap = {
      offer: "free",
      ambiance: "light",
      portrait: { name: "Éléonore Vasseur", birth: null, death: null, photoUrl: null, focal: null },
      visible: [{ sectionId: "hero", archived: false }],
      galleryCount: 2,
      videoCount: null,
      previewOnlyVideoCount: 0,
      contributions: null,
      hiddenSections: [],
    };
    const start = vi.fn(async (): Promise<FamilyStartResult> => ({ kind: "review" }));
    render(
      <PreviewPublicationPanel
        language="fr"
        publication={publication}
        recap={recap}
        publish={vi.fn()}
        reload={vi.fn(async () => true)}
        builderPath="/builder/m"
        onBackToCreation={vi.fn()}
        startCompleteCheckout={start}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    const choose = await screen.findByRole("button", { name: "Choisir l'hommage complet" });
    await waitFor(() => expect(document.activeElement).toBe(choose));
    fireEvent.click(choose);
    await screen.findByText(translate("fr", "commerce.reviewTitle"));
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe("CompleteOfferPage", () => {
  it("offers the same complete card, says what stays private, and never pressures", () => {
    render(
      <CompleteOfferPage language="fr" ambiance="dark" complete={complete()} start={vi.fn()} neverPublished={false} withdrawn spaceHref="/owner?hommage=m" />,
    );
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Donner à cet hommage toute sa place");
    expect(screen.getByText(translate("fr", "commerce.offerStaysPrivate"))).toBeTruthy();
    expect(document.querySelector("[data-offer-price='11900']")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/offre limitée|dernière chance|plus que|countdown|expire dans/i);
  });
});
