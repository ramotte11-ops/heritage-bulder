// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "@/config/languages";
import type { PreviewOfferChoice, PreviewPublication, PublishFromPreviewOutcome } from "@/lib/memorial/publication-preview-types";
import type { PublicationRecap } from "@/lib/memorial/publication-recap";
import type { FamilyStartResult, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import { PreviewPublicationPanel } from "./PreviewPublicationPanel";
import { OfferChoice, formatOfferPrice } from "./publication/OfferChoice";

/**
 * Chef 10, 10-B1 — « E · Le choix de l'offre » dans « La dernière page » :
 * A → E → C (→ B) → confirmation, seulement quand le serveur l'a décrite ;
 * sinon les parcours A → C / A → D sont inchangés. Aucun droit premium n'est
 * acquis depuis l'écran.
 */

afterEach(cleanup);

// 09-Q — the confirmation page the panel leads to.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

vi.mock("@/components/auth/EmailVerificationStep", () => ({
  EmailVerificationStep: () => (
    <div data-email-verification="start">
      <h2 id="publication-stage-title">Confirmons votre adresse</h2>
    </div>
  ),
}));

const PO_SENTENCE = "Vous pourrez choisir l'Hommage Premium ultérieurement, sans recommencer votre hommage.";
const LAUNCH_PRICE = { version: "pv:fictive-99", amountMinor: 9900, currency: "EUR", taxIncluded: true, payment: "one_time" } as const;

function offer(overrides: { free?: PreviewOfferChoice["free"]["eligibility"]; price?: PreviewOfferChoice["complete"]["price"] } = {}): PreviewOfferChoice {
  return {
    free: { eligibility: overrides.free ?? "eligible", galleryLimit: 6 },
    complete: { price: overrides.price === undefined ? LAUNCH_PRICE : overrides.price, galleryTarget: 50, maxVideos: 3, maxVideoMinutes: 10, acquisition: "unavailable" },
  };
}

function publication(overrides: Partial<PreviewPublication> = {}): PreviewPublication {
  return {
    revision: 5,
    accessLevel: "avis",
    digest: "c".repeat(64),
    gallery: { total: 2, limit: 6, selection: undefined, proposed: false, choices: [] },
    premiumSections: [],
    readiness: "publishable",
    otherActiveFreeDrafts: 0,
    ...overrides,
  };
}

function recap(overrides: Partial<PublicationRecap> = {}): PublicationRecap {
  return {
    offer: "free",
    ambiance: "light",
    portrait: { name: "Éléonore Vasseur", birth: null, death: null, photoUrl: null, focal: null, crop: { focalX: 0.5, focalY: 0.5, zoom: 1 }, cropProfile: "intemporel" },
    visible: [{ sectionId: "hero", archived: false }, { sectionId: "gallery", archived: false }],
    galleryCount: 2,
    videoCount: null,
    previewOnlyVideoCount: 0,
    contributions: null,
    hiddenSections: [],
    ...overrides,
  };
}

function renderPanel(options: { publication?: PreviewPublication; recap?: PublicationRecap; outcome?: PublishFromPreviewOutcome; language?: Language; keyConversionHref?: string; startCheckout?: (price: PresentedQuote | null) => Promise<FamilyStartResult> } = {}) {
  const publish = vi.fn(async () => options.outcome ?? ("published" as PublishFromPreviewOutcome));
  const reload = vi.fn(async () => true);
  render(
    <PreviewPublicationPanel
      language={options.language ?? "fr"}
      publication={options.publication ?? publication({ offerChoice: offer() })}
      recap={options.recap ?? recap()}
      publish={publish}
      reload={reload}
      builderPath="/builder/memorial-a"
      onBackToCreation={vi.fn()}
      keyConversionHref={options.keyConversionHref}
      startCompleteCheckout={options.startCheckout}
    />,
  );
  fireEvent.click(document.querySelector<HTMLButtonElement>("[data-invitation-pill]")!);
  return { publish, reload };
}

const openA = () => fireEvent.click(document.querySelector<HTMLButtonElement>("[data-publication-cta]")!);
const stageE = () => document.querySelector("[data-publication-offer]");
const confirmButton = () => document.querySelector<HTMLButtonElement>("[data-publication-confirm]");

describe("10-B1 — activation : sans description du serveur, rien ne change", () => {
  it("no `offerChoice` (interface disabled): « Publier » opens C directly, as before", () => {
    renderPanel({ publication: publication() });
    openA();
    expect(stageE()).toBeNull();
    expect(confirmButton()).not.toBeNull();
  });

  it("a family already Premium never chooses again: A → D (even if E were described)", () => {
    renderPanel({ publication: publication({ accessLevel: "complet", premiumTerm: "active", offerChoice: offer() }), recap: recap({ offer: "complete" }) });
    openA();
    expect(stageE()).toBeNull();
    expect(screen.getByText("Dix ans")).toBeTruthy();
    expect(confirmButton()).not.toBeNull();
  });

  it("republication (08-C) and a missing main photo never show E", () => {
    renderPanel({ publication: publication({ readiness: "published", republication: "ready", offerChoice: offer() }) });
    expect(document.querySelector("[data-publication-cta]")).toBeNull();
    expect(document.querySelector("[data-republication-confirm]")).not.toBeNull();
    cleanup();
    renderPanel({ publication: publication({ readiness: "hero_photo_required", offerChoice: offer() }) });
    expect(document.querySelector("[data-publication-cta]")).toBeNull();
    expect(stageE()).toBeNull();
  });
});

describe("10-B1 — A → E → C", () => {
  it.each(["fr", "en", "es"] as const)("UX14: only the authorized key conversion of the current tribute is linked (%s)", (language) => {
    const href = `/owner/hommages/memorial-a/cle?langue=${language}&apercu=1`;
    const { publish } = renderPanel({ language, keyConversionHref: href });
    openA();
    const link = document.querySelector("[data-offer-key]");
    expect(link?.tagName).toBe("A");
    expect(link?.getAttribute("href")).toBe(href);
    expect(publish).not.toHaveBeenCalled();
    expect(confirmButton()).toBeNull();
  });

  it("UX14: blocks other choices while starting Checkout and restores them on a refusal", async () => {
    let finish!: (result: FamilyStartResult) => void;
    const start = vi.fn(() => new Promise<FamilyStartResult>((resolve) => { finish = resolve; }));
    const chosen = offer();
    const { publish } = renderPanel({
      publication: publication({ offerChoice: { ...chosen, complete: { ...chosen.complete, acquisition: "checkout" } } }),
      keyConversionHref: "/owner/hommages/memorial-a/cle?langue=fr&apercu=1",
      startCheckout: start,
    });
    openA();
    const checkout = document.querySelector<HTMLButtonElement>("[data-complete-checkout]")!;
    fireEvent.click(checkout);
    fireEvent.click(checkout);
    expect(start).toHaveBeenCalledOnce();
    expect(document.querySelector<HTMLButtonElement>("[data-offer-choose=free]")?.disabled).toBe(true);
    expect(document.querySelector("[data-offer-key]")?.getAttribute("href")).toBeNull();
    expect(publish).not.toHaveBeenCalled();
    finish({ kind: "refused" });
    await waitFor(() => expect(document.querySelector("[data-offer-key]")?.getAttribute("href")).toContain("/owner/hommages/memorial-a/cle"));
    expect(document.querySelector<HTMLButtonElement>("[data-offer-choose=free]")?.disabled).toBe(false);
  });
  it("« Publier mon hommage » opens E, inside the same publication stage; nothing can be confirmed there", () => {
    renderPanel();
    openA();
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("data-step")).toBe("offer");
    expect(within(dialog).getByRole("heading", { level: 2 }).textContent).toBe("Comment souhaitez-vous partager cet hommage ?");
    expect(dialog.getAttribute("aria-labelledby")).toBe("publication-stage-title");
    expect(confirmButton()).toBeNull();
    expect(within(dialog).getByText("Rien n'est publié avant votre confirmation.")).toBeTruthy();
  });

  it("the free choice opens the free recap C; « Confirmer » then publishes as before", async () => {
    const { publish } = renderPanel();
    openA();
    fireEvent.click(document.querySelector<HTMLButtonElement>("[data-offer-choose=free]")!);
    expect(stageE()).toBeNull();
    expect(screen.getByRole("dialog").getAttribute("data-step")).toBe("recap");
    expect(screen.getByText("Publication · Hommage gratuit")).toBeTruthy();
    fireEvent.click(confirmButton()!);
    await waitFor(() => expect(publish).toHaveBeenCalledWith(5, "c".repeat(64), undefined));
  });

  it("B is preserved: E → C → « Confirmer » → address check when the server asks for it", async () => {
    renderPanel({ outcome: "email_unverified" });
    openA();
    fireEvent.click(document.querySelector<HTMLButtonElement>("[data-offer-choose=free]")!);
    fireEvent.click(confirmButton()!);
    await waitFor(() => expect(document.querySelector("[data-email-verification=start]")).not.toBeNull());
    expect(screen.getByRole("dialog").getAttribute("data-step")).toBe("verify");
  });

  it("the complete choice acquires NOTHING: no D, no publication, a calm notice in its card", () => {
    const { publish } = renderPanel();
    openA();
    const complete = document.querySelector<HTMLButtonElement>("[data-offer-choose=complete]")!;
    fireEvent.click(complete);
    expect(complete.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText(/L'activation de l'Hommage Premium sera bientôt proposée ici/)).toBeTruthy();
    expect(stageE()).not.toBeNull();
    expect(confirmButton()).toBeNull();
    expect(screen.queryByText("Publication · Hommage Premium")).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });

  it("« Revenir à l'aperçu » and Escape leave E without publishing", () => {
    const { publish } = renderPanel();
    openA();
    fireEvent.click(screen.getByRole("button", { name: "Revenir à l'aperçu" }));
    expect(stageE()).toBeNull();
    openA();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(stageE()).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });

  it("E opens on its first available choice (keyboard)", async () => {
    renderPanel();
    openA();
    await waitFor(() => expect(document.activeElement?.getAttribute("data-offer-choose")).toBe("free"));
    cleanup();
    renderPanel({ publication: publication({ offerChoice: offer({ free: "used" }) }) });
    openA();
    await waitFor(() => expect(document.activeElement?.getAttribute("data-offer-choose")).toBe("complete"));
  });
});

describe("10-B1 — OfferChoice", () => {
  const show = (props: Partial<Parameters<typeof OfferChoice>[0]> = {}) => {
    const onChooseFree = vi.fn();
    render(<OfferChoice language="fr" offer={offer()} titleId="t" onChooseFree={onChooseFree} {...props} />);
    return onChooseFree;
  };

  it("the PO sentence, EXACTLY, right under the free choice, and describing it", () => {
    show();
    const free = document.querySelector<HTMLButtonElement>("[data-offer-choose=free]")!;
    const sentence = document.querySelector("[data-offer-free-later]")!;
    expect(sentence.textContent).toBe(PO_SENTENCE);
    expect(free.nextElementSibling).toBe(sentence);
    expect(free.getAttribute("aria-describedby")).toBe(sentence.id);
  });

  it("two offers of equal weight: same button, no badge, the key link only with the complete offer", () => {
    show();
    const [free, complete] = ["free", "complete"].map((name) => document.querySelector<HTMLElement>(`[data-offer=${name}]`)!);
    const freeButton = free.querySelector("[data-offer-choose]")!;
    const completeButton = complete.querySelector("[data-offer-choose]")!;
    expect(freeButton.className).toBe(completeButton.className);
    expect(free.querySelector("[data-offer-key]")).toBeNull();
    expect(complete.querySelector("[data-offer-key]")).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/QR|recommandé|populaire|meilleur/i);
  });

  it("the key link is never a way to /activate (that would create a NEW tribute)", () => {
    show();
    expect(document.querySelector("a[href]")).toBeNull();
    const key = screen.getByRole("button", { name: "Vous possédez déjà une clé HERITAGE ?" });
    expect(key.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(key);
    expect(key.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(/sans en créer un nouveau/)).toBeTruthy();
  });

  it("the free offer: 45 days, free of charge, six photographs; the complete: ten years, 50 photographs, 3 videos · 10 minutes", () => {
    show();
    const free = document.querySelector<HTMLElement>("[data-offer=free]")!;
    const complete = document.querySelector<HTMLElement>("[data-offer=complete]")!;
    expect(free.textContent).toContain("45");
    expect(free.textContent).toContain("Sans frais");
    expect(free.textContent).toContain("6 photographies");
    expect(complete.textContent).toContain("Dix ans");
    expect(complete.textContent).toContain("jusqu'à 50 photographies");
    // 10-C.1-C-R1 (décision PO, R4) : « jusqu'à 3 · 10 minutes » devient « 3 vidéos · 10 minutes au total ».
    expect(complete.textContent).toContain("3 vidéos · 10 minutes au total");
  });

  it("the launch price comes from the data: 99 € TTC · paiement unique; none configured → « Tarif à venir »", () => {
    show();
    const price = document.querySelector<HTMLElement>("[data-offer-price]")!;
    expect(price.textContent).toMatch(/^99\s€ TTC · paiement unique$/u);
    cleanup();
    show({ offer: offer({ price: null }) });
    expect(document.querySelector("[data-offer-price]")!.textContent).toBe("Tarif à venir");
  });

  it("free publication already used, or its period over: the free choice is disabled and says why; the complete one stays", () => {
    const onChooseFree = show({ offer: offer({ free: "used" }) });
    const free = document.querySelector<HTMLButtonElement>("[data-offer-choose=free]")!;
    expect(free.disabled).toBe(true);
    expect(document.querySelector("[data-offer-free-later]")).toBeNull();
    expect(document.querySelector("[data-offer-free-unavailable=used]")!.textContent).toMatch(/déjà utilisée/);
    expect(free.getAttribute("aria-describedby")).toBe(document.querySelector("[data-offer-free-unavailable]")!.id);
    fireEvent.click(free);
    expect(onChooseFree).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLButtonElement>("[data-offer-choose=complete]")!.disabled).toBe(false);
    cleanup();
    show({ offer: offer({ free: "expired" }) });
    expect(document.querySelector("[data-offer-free-unavailable=expired]")!.textContent).toMatch(/délai de publication gratuite/);
  });

  it("FR, EN, ES: titles, the free sentence and the price in each language's own layout", () => {
    for (const [language, title, sentence, price] of [
      ["fr", "Comment souhaitez-vous partager cet hommage ?", PO_SENTENCE, /^99\s€$/u],
      ["en", "How would you like to share this tribute?", "You will be able to choose the Premium tribute later, without starting your tribute over.", /^€99$/],
      ["es", "¿Cómo desea compartir este homenaje?", "Podrá elegir el Homenaje Premium más adelante, sin volver a empezar su homenaje.", /^99\s€$/u],
    ] as const) {
      render(<OfferChoice language={language} offer={offer()} titleId={`t-${language}`} onChooseFree={vi.fn()} />);
      expect(document.getElementById(`t-${language}`)!.textContent).toBe(title);
      expect(document.querySelector("[data-offer-free-later]")!.textContent).toBe(sentence);
      expect(formatOfferPrice(LAUNCH_PRICE, language)).toMatch(price);
      cleanup();
    }
  });
});
