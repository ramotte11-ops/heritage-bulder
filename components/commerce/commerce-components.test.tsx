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
const PRICE = { version: "pv:fictive-119", amountMinor: 11_900, currency: "EUR", taxIncluded: true, payment: "one_time" } as const;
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
    <CompleteCheckoutButton language="fr" start={start} label="Choisir l'Hommage Premium" className="c" noticeClassName="n" alertClassName="a" navigate={navigate} />,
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
  ] as const)("%s: a calm message, with no second payment during uncertainty", async (kind, key) => {
    const { navigate, element } = button(async () => ({ kind }) as FamilyStartResult);
    fireEvent.click(element);
    await screen.findByText(translate("fr", key));
    expect(navigate).not.toHaveBeenCalled();
    expect(element).toHaveProperty("disabled", ["pending", "verifying", "review", "already_complete"].includes(kind));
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
  it.each(["fr", "en", "es"] as const)("activation pending in %s uses the presentation state without offering payment", (language) => {
    const start = vi.fn();
    render(<CommerceStatusPanel language={language} ambiance="light" initial={{ kind: "state", status: familyStatus({ view: "verifying", presentation: "activation_pending", canStart: false, settling: true }) }} startCheckout={start} builderHref="/builder/m" spaceHref="/owner" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(translate(language, "commerce.activationPendingTitle"));
    expect(document.querySelector("[data-complete-checkout]")).toBeNull();
    expect(start).not.toHaveBeenCalled();
  });

  it("confirmed: « activé » only when the database granted it; no automatic publication", () => {
    render(
      <CommerceStatusPanel language="fr" ambiance="dark" initial={{ kind: "state", status: familyStatus({ view: "confirmed", canStart: false }) }} builderHref="/builder/m" spaceHref="/owner" />,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Votre Hommage Premium est activé.");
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
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your Premium tribute is active.");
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
    const choose = screen.getByRole("button", { name: "Choisir l'Hommage Premium" });
    expect(choose.hasAttribute("data-complete-checkout")).toBe(true);
    expect(document.querySelector("[data-offer-complete-soon]")).toBeNull();
    fireEvent.click(choose);
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    expect(document.body.textContent).toContain("jusqu'à 500 photographies");
    // 10-C.1-C-R1 (décision PO, R4) : formulation des vidéos.
    expect(document.body.textContent).toContain("6 vidéos · 20 minutes au total");
  });

  it("without the action (guest Builder, pilots) or with acquisition unavailable: 10-B1 unchanged", () => {
    const { unmount } = render(<OfferChoice language="fr" offer={offer("checkout")} titleId="t" onChooseFree={vi.fn()} />);
    expect(document.querySelector("[data-complete-checkout]")).toBeNull();
    expect(document.querySelector("[data-offer-choose='complete']")).not.toBeNull();
    unmount();
    render(<OfferChoice language="fr" offer={offer("unavailable")} titleId="t" onChooseFree={vi.fn()} startCheckout={vi.fn()} />);
    expect(document.querySelector("[data-complete-checkout]")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Choisir l'Hommage Premium" }));
    expect(screen.getByText(translate("fr", "offer.completeSoon"))).toBeTruthy();
  });

  it("keeps the validated sentence exactly, and only when the free offer is accessible", () => {
    const sentence = "Vous pourrez choisir l'Hommage Premium ultérieurement, sans recommencer votre hommage.";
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
      portrait: { name: "Éléonore Vasseur", birth: null, death: null, photoUrl: null, focal: null, crop: { focalX: 0.5, focalY: 0.5, zoom: 1 }, cropProfile: "intemporel" },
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
    // UX-D3 — the panel is opened from its pill.
    fireEvent.click(document.querySelector<HTMLButtonElement>("[data-invitation-pill]")!);
    // UX-G — the free publication is used: said first, then the possibilities.
    fireEvent.click(screen.getByRole("button", { name: "Voir les possibilités" }));
    const choose = await screen.findByRole("button", { name: "Choisir l'Hommage Premium" });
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
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Prolonger la mémoire de votre proche"); // 10-C.1-C-R1 (décision PO, R4)
    expect(screen.getByText(translate("fr", "commerce.offerStaysPrivate"))).toBeTruthy();
    expect(document.querySelector("[data-offer-price='11900']")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/offre limitée|dernière chance|plus que|countdown|expire dans/i);
  });
});

/**
 * 10-C.1-C-R1 — finitions PO : une seule action principale par écran, selon
 * la fonction réelle du bouton ; jamais une nouvelle tentative mise en avant
 * quand un encaissement est incertain ; point de départ des dix ans conforme
 * au contrat de conversion.
 */
describe("10-C.1-C-R1 — hiérarchie des actions et formulations", () => {
  const ranks = () =>
    [...document.querySelectorAll("[data-action-rank]")].map((element) => `${element.textContent}:${element.getAttribute("data-action-rank")}`);

  it("verification exhausted: « Vérifier à nouveau » is primary, the way back secondary, no payment button", () => {
    render(
      <CommerceStatusPanel
        language="fr"
        ambiance="light"
        initial={{ kind: "state", status: familyStatus({ view: "verifying", canStart: false, settling: true }) }}
        refresh={vi.fn()}
        builderHref="/builder/m"
        spaceHref="/owner"
        pollDelaysMs={[]}
      />,
    );
    expect(ranks()).toEqual(["Vérifier à nouveau:primary", "Poursuivre mon hommage:secondary", "Retour à mon espace famille:secondary"]);
    expect(document.querySelector("[data-complete-checkout]")).toBeNull();
  });

  it("a deferred payment offers no new attempt; a lone action is the primary one", () => {
    render(
      <CommerceStatusPanel
        language="fr"
        ambiance="dark"
        initial={{ kind: "state", status: familyStatus({ view: "deferred", canStart: false, settling: true }) }}
        builderHref="/builder/m"
        spaceHref="/owner"
      />,
    );
    expect(ranks()).toEqual(["Poursuivre mon hommage:primary", "Retour à mon espace famille:secondary"]);
    expect(document.querySelector("[data-complete-checkout]")).toBeNull();
  });

  it("confirmed: continuing is primary, the family space secondary", () => {
    render(
      <CommerceStatusPanel language="fr" ambiance="light" initial={{ kind: "state", status: familyStatus({ view: "confirmed", canStart: false }) }} builderHref="/builder/m" spaceHref="/owner" />,
    );
    expect(ranks()).toEqual(["Poursuivre mon hommage:primary", "Retour à mon espace famille:secondary"]);
  });

  it("not finalized: the resume payment button is primary only because the server allows it", () => {
    render(
      <CommerceStatusPanel
        language="fr"
        ambiance="light"
        initial={{ kind: "state", status: familyStatus({ view: "not_finalized", canStart: true }) }}
        startCheckout={vi.fn()}
        builderHref="/builder/m"
        spaceHref="/owner"
      />,
    );
    const resume = screen.getByRole("button", { name: "Reprendre le paiement" });
    expect(resume.className).toContain("primaryAction");
    expect(ranks()).toEqual(["Poursuivre mon hommage:secondary"]);
  });

  it("ten years: from the first publication for a never-published tribute, from the activation otherwise", () => {
    const { unmount } = render(
      <CompleteOfferPage language="fr" ambiance="light" complete={complete()} start={vi.fn()} neverPublished withdrawn={false} spaceHref="/owner" />,
    );
    expect(document.body.textContent).toContain(translate("fr", "publish.completeYearsText"));
    unmount();
    render(<CompleteOfferPage language="es" ambiance="light" complete={complete()} start={vi.fn()} neverPublished={false} withdrawn={false} spaceHref="/owner" />);
    expect(document.body.textContent).toContain(translate("es", "commerce.yearsFromActivation"));
    expect(document.body.textContent).not.toContain(translate("es", "publish.completeYearsText"));
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Prolongar la memoria de su ser querido");
    expect(document.body.textContent).toContain("6 vídeos · 20 minutos en total");
  });

  it("the offer page: the complete-offer button is primary, the way back secondary", () => {
    render(<CompleteOfferPage language="en" ambiance="dark" complete={complete()} start={vi.fn()} neverPublished withdrawn={false} spaceHref="/owner" />);
    expect(screen.getByRole("button", { name: translate("en", "offer.completeCta") }).className).toContain("primaryAction");
    expect(ranks()).toEqual(["Back to my family space:secondary"]);
    expect(document.body.textContent).toContain("6 videos · 20 minutes in total");
  });
});
