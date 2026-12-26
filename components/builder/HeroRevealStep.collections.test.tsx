// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * 13-L2 — sub-lots B and C: T08's artistic selection and the reveal of
 * either collection. Same discipline as HeroRevealStep.test.tsx: state and
 * write contracts, never computed layout. The single-collection screen is
 * proven unchanged by HeroRevealStep.test.tsx itself (it never passes
 * `collections`).
 */

const { useRouter, routerRefresh } = vi.hoisted(() => {
  const refresh = vi.fn();
  return { routerRefresh: refresh, useRouter: vi.fn(() => ({ refresh })) };
});
vi.mock("next/navigation", () => ({ useRouter }));
vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
}));

const { HeroRevealStep } = await import("./HeroRevealStep");
const { BuilderStepCompletionProvider, JourneyContext } = await import("./journey/journey-context");
const { DraftRevisionProvider } = await import("@/lib/builder/draft-revision");
const { EPURE_DEFAULT_HERO_CROP } = await import("@/lib/memorial/hero-crop-geometry");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => routerRefresh.mockClear());

const MEDIA_ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
const BOTH = ["intemporel", "epure"] as const;

const CONTENT = {
  hero: {
    displayName: "Jean Dupont",
    birth: { precision: "year", year: 1948 },
    death: { precision: "year", year: 2023 },
    shortPhrase: "Toujours dans nos cœurs",
    photo: { mediaId: MEDIA_ID, crop: { focalX: 0.5, focalY: 0.5, zoom: 1 } },
  },
  guidedFlow: {
    T04: { status: "skipped" },
    T05: { status: "completed" },
    T06: { status: "completed" },
    T07: { status: "completed" },
  },
} as const;

const MEDIA = { id: MEDIA_ID, purpose: "hero", status: "ready" } as const;
const PHOTO = { media: MEDIA, readUrl: "https://storage.test/signed/reveal" };

function authProps(overrides: Record<string, unknown> = {}) {
  return {
    language: "fr" as const,
    content: CONTENT as never,
    photo: PHOTO as never,
    initialSkinVariant: "dark" as const,
    collections: BOTH,
    initialSkin: "intemporel" as const,
    persist: vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" }),
    saveSkinVariant: vi.fn().mockResolvedValue(undefined),
    saveSkin: vi.fn().mockResolvedValue({ status: "saved" }),
    ...overrides,
  };
}

function choose(name: RegExp) {
  fireEvent.click(screen.getByRole("radio", { name }));
  fireEvent.click(screen.getByRole("button", { name: "Découvrir mon hommage" }));
}

describe("13-L2-B — the artistic selection", () => {
  it("opens on the question, two equal cards, none preselected, no price and no Hero yet", () => {
    const view = render(<HeroRevealStep {...authProps()} />);

    expect(screen.getByRole("heading", { name: "Quelle atmosphère souhaitez-vous donner à son hommage ?" })).toBeTruthy();
    const group = screen.getByRole("radiogroup");
    const radios = screen.getAllByRole("radio") as HTMLInputElement[];
    expect(radios).toHaveLength(2);
    expect(radios.every((radio) => !radio.checked)).toBe(true);
    expect(group.textContent).toContain("Le charme des souvenirs, la douceur des matières et l'élégance du temps.");
    expect(group.textContent).toContain("La finesse du trait, la lumière et la simplicité.");
    expect(group.textContent).toContain("Clair et sombre");
    expect(view.container.querySelectorAll('[data-swatch]')).toHaveLength(3);
    expect(view.container.textContent).not.toMatch(/€|prix|price/i);
    expect(view.container.querySelector("[data-hero-renderer]")).toBeNull();
    expect((screen.getByRole("button", { name: "Découvrir mon hommage" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("choosing a card enables « Découvrir mon hommage », which writes nothing", () => {
    const props = authProps();
    render(<HeroRevealStep {...props} />);
    choose(/Épure/);

    expect(props.saveSkin).not.toHaveBeenCalled();
    expect(props.saveSkinVariant).not.toHaveBeenCalled();
    expect(props.persist).not.toHaveBeenCalled();
  });
});

describe("13-L2-C — the reveal of either collection", () => {
  it("UX-H: the whole Hero, « Agrandir » and « Continuer » are one screen; enlarging writes nothing", () => {
    HTMLDialogElement.prototype.showModal ??= function showModal(this: HTMLDialogElement) { this.open = true; };
    const props = authProps();
    const { container } = render(<HeroRevealStep {...props} />);
    choose(/Épure/);
    const room = container.querySelector("[data-hero-glance]")!;
    const opening = room.closest("main")!.firstElementChild!;
    const enlarge = screen.getByRole("button", { name: "Agrandir" });
    for (const command of [enlarge, screen.getByRole("button", { name: "Continuer" })]) expect(opening.contains(command)).toBe(true);
    fireEvent.click(enlarge);
    expect(container.querySelector<HTMLDialogElement>("[data-hero-enlarged]")!.open).toBe(true);
    for (const write of [props.persist, props.saveSkin, props.saveSkinVariant]) expect(write).not.toHaveBeenCalled();
  });

  it("Épure: the Épure Hero, no ambiance control; the other collection brings Intemporel and its ambiance back", () => {
    const view = render(<HeroRevealStep {...authProps()} />);
    choose(/Épure/);

    expect(view.container.querySelector('[data-hero-collection="epure"]')).toBeTruthy();
    expect(view.container.querySelector('[data-hero-renderer="epure"]')).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Ambiance de votre hommage" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Découvrir l'autre collection" }));
    expect(view.container.querySelector('[data-hero-collection="intemporel"]')).toBeTruthy();
    expect(view.container.querySelector('[data-hero-renderer="epure"]')).toBeNull();
    expect(screen.getByRole("group", { name: "Ambiance de votre hommage" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Continuer" })).toBeTruthy();
  });

  it("confirming Épure writes the collection, keeps the stored ambiance, prepositions Épure's crop, then completes T08", async () => {
    const order: string[] = [];
    const props = authProps({
      saveSkin: vi.fn().mockImplementation(async () => {
        order.push("saveSkin");
        return { status: "saved" };
      }),
      persist: vi.fn().mockImplementation(async () => {
        order.push("persist");
        return { updatedAt: "2026-01-01T00:00:00.000Z" };
      }),
    });
    render(<HeroRevealStep {...props} />);
    choose(/Épure/);
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(order).toEqual(["saveSkin", "persist"]);
    expect(props.saveSkin).toHaveBeenCalledWith("epure");
    expect(props.saveSkinVariant).not.toHaveBeenCalled();
    const saved = props.persist.mock.calls[0][0] as {
      hero: { photo: { crop: unknown; cropsBySkin: { epure: unknown } } };
      guidedFlow: { T08: unknown };
    };
    expect(saved.hero.photo.cropsBySkin.epure).toEqual(EPURE_DEFAULT_HERO_CROP);
    expect(saved.hero.photo.crop).toEqual(CONTENT.hero.photo.crop);
    expect(saved.guidedFlow.T08).toEqual({ status: "completed" });
  });

  it("confirming Épure keeps a crop the family already set", async () => {
    const own = { focalX: 0.4, focalY: 0.2, zoom: 1.3 };
    const content = { ...CONTENT, hero: { ...CONTENT.hero, photo: { ...CONTENT.hero.photo, cropsBySkin: { epure: own } } } };
    const props = authProps({ content: content as never });
    render(<HeroRevealStep {...props} />);
    choose(/Épure/);
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    await vi.waitFor(() => expect(props.persist).toHaveBeenCalled());
    expect((props.persist.mock.calls[0][0] as { hero: { photo: { cropsBySkin: { epure: unknown } } } }).hero.photo.cropsBySkin.epure).toEqual(own);
  });

  it("confirming Intemporel writes the collection, then the previewed ambiance, then T08", async () => {
    const order: string[] = [];
    const props = authProps({
      saveSkin: vi.fn().mockImplementation(async () => void order.push("saveSkin")),
      saveSkinVariant: vi.fn().mockImplementation(async () => void order.push("saveSkinVariant")),
      persist: vi.fn().mockImplementation(async () => {
        order.push("persist");
        return { updatedAt: "2026-01-01T00:00:00.000Z" };
      }),
    });
    render(<HeroRevealStep {...props} />);
    choose(/Intemporel/);
    fireEvent.click(screen.getByRole("radio", { name: "Claire" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(order).toEqual(["saveSkin", "saveSkinVariant", "persist"]);
    expect(props.saveSkin).toHaveBeenCalledWith("intemporel");
    expect(props.saveSkinVariant).toHaveBeenCalledWith("light");
  });

  it("a collection conflict stops everything: no ambiance, no T08", async () => {
    const props = authProps({ saveSkin: vi.fn().mockResolvedValue({ status: "conflict" }) });
    render(<HeroRevealStep {...props} />);
    choose(/Intemporel/);
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    await screen.findByRole("alert");
    expect(props.saveSkinVariant).not.toHaveBeenCalled();
    expect(props.persist).not.toHaveBeenCalled();
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("a revision of a confirmed T08 opens straight on the stored collection's reveal", () => {
    const content = { ...CONTENT, guidedFlow: { ...CONTENT.guidedFlow, T08: { status: "completed" } } };
    const view = render(<HeroRevealStep {...authProps({ content: content as never, initialSkin: "epure" })} />);

    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(view.container.querySelector('[data-hero-renderer="epure"]')).toBeTruthy();
  });

  it("« Ajuster la photo » goes back to T07, every crop kept", async () => {
    const own = { focalX: 0.4, focalY: 0.2, zoom: 1.3 };
    const content = { ...CONTENT, hero: { ...CONTENT.hero, photo: { ...CONTENT.hero.photo, cropsBySkin: { epure: own } } } };
    const props = authProps({ content: content as never });
    render(<HeroRevealStep {...props} />);
    choose(/Épure/);
    fireEvent.click(screen.getByRole("button", { name: "Ajuster la photo" }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    const saved = props.persist.mock.calls[0][0] as { hero: unknown; guidedFlow: Record<string, unknown> };
    expect(saved.hero).toEqual(content.hero);
    expect(saved.guidedFlow.T07).toBeUndefined();
    expect(saved.guidedFlow.T08).toBeUndefined();
    expect(saved.guidedFlow.T06).toEqual({ status: "completed" });
    expect(props.saveSkin).not.toHaveBeenCalled();
  });

  it("a single collection keeps the historical screen: no selection, no collection actions", () => {
    render(<HeroRevealStep {...authProps({ collections: ["intemporel"] })} />);

    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("button", { name: "Découvrir l'autre collection" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Ajuster la photo" })).toBeNull();
    expect(screen.getByRole("button", { name: /^continuer$/i })).toBeTruthy();
  });
});

describe("13-L2-B/C — local guest mode", () => {
  const LOCAL_CONTENT = { ...CONTENT, hero: { ...CONTENT.hero, photo: null } } as never;
  const LOCAL_PHOTO = {
    localId: "local-hero",
    blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }),
    mimeType: "image/webp" as const,
    width: 1800,
    height: 1200,
    crop: { focalX: 0.25, focalY: 0.75, zoom: 1.6 },
    readUrl: "blob:guest-hero",
  };
  const SAVED = { status: "saved" as const, updatedAt: "2026-10-26T11:00:00.000Z", revision: 5 };

  function renderLocal(photo: Record<string, unknown> = LOCAL_PHOTO) {
    const done = vi.fn();
    const completeReveal = vi.fn().mockResolvedValue(SAVED);
    const reopenCrop = vi.fn().mockResolvedValue(SAVED);
    render(
      <DraftRevisionProvider initialRevision={4} initialContent={LOCAL_CONTENT}>
        <BuilderStepCompletionProvider finishStep={done}>
          <HeroRevealStep
            mode="local"
            language="fr"
            content={LOCAL_CONTENT}
            initialSkinVariant="dark"
            collections={BOTH}
            initialSkin="intemporel"
            localMedia={{ photo: photo as never, progress: 0.5, completeReveal, reopenCrop }}
          />
        </BuilderStepCompletionProvider>
      </DraftRevisionProvider>,
    );
    return { done, completeReveal, reopenCrop };
  }

  it("confirming Épure records the collection and Épure's prepositioning, the ambiance untouched", async () => {
    const { done, completeReveal } = renderLocal();
    choose(/Épure/);
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(completeReveal).toHaveBeenCalledWith("dark", 4, {
      skinId: "epure",
      cropsBySkin: { epure: EPURE_DEFAULT_HERO_CROP },
    });
  });

  it("confirming Intemporel records the collection and the previewed ambiance, crops untouched", async () => {
    const own = { focalX: 0.4, focalY: 0.2, zoom: 1.3 };
    const { done, completeReveal } = renderLocal({ ...LOCAL_PHOTO, cropsBySkin: { epure: own } });
    choose(/Intemporel/);
    fireEvent.click(screen.getByRole("radio", { name: "Claire" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(completeReveal).toHaveBeenCalledWith("light", 4, { skinId: "intemporel" });
  });

  it("« Ajuster la photo » reopens T07 through the local port", async () => {
    const { done, reopenCrop, completeReveal } = renderLocal();
    choose(/Intemporel/);
    fireEvent.click(screen.getByRole("button", { name: "Ajuster la photo" }));

    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(reopenCrop).toHaveBeenCalledWith(4);
    expect(completeReveal).not.toHaveBeenCalled();
  });
});

describe("13-L2-D — « Changer de style »: T08 reopened for revision", () => {
  const CONFIRMED = { ...CONTENT, guidedFlow: { ...CONTENT.guidedFlow, T08: { status: "completed" } } };

  function renderRevision(props: ReturnType<typeof authProps>) {
    const journey = {
      language: "fr",
      snapshot: { sections: [], current: null, revising: "reveal", reviewingSection: "gallery", review: false },
      skinVariant: "dark",
      collections: BOTH,
      openScreen: vi.fn(),
      resume: vi.fn().mockResolvedValue(true),
      finishReview: vi.fn(),
      finishStep: vi.fn(),
      hasPendingInput: () => false,
      backNavigationFailed: false,
    };
    const view = render(
      <JourneyContext.Provider value={journey as never}>
        <HeroRevealStep {...props} />
      </JourneyContext.Provider>,
    );
    return { journey, view };
  }

  it("opens on the stored collection; « Annuler » leaves without writing anything, even after a trial", async () => {
    const props = authProps({ content: CONFIRMED as never, initialSkin: "intemporel" });
    const { journey, view } = renderRevision(props);

    expect(view.container.querySelector('[data-hero-collection="intemporel"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Découvrir l'autre collection" }));
    expect(view.container.querySelector('[data-hero-renderer="epure"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));

    await vi.waitFor(() => expect(journey.resume).toHaveBeenCalledOnce());
    expect(props.saveSkin).not.toHaveBeenCalled();
    expect(props.saveSkinVariant).not.toHaveBeenCalled();
    expect(props.persist).not.toHaveBeenCalled();
  });

  it("« Confirmer ce style » writes the new collection, then T08, and hands back to the journey", async () => {
    const props = authProps({ content: CONFIRMED as never, initialSkin: "intemporel" });
    const { journey } = renderRevision(props);
    fireEvent.click(screen.getByRole("button", { name: "Découvrir l'autre collection" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer ce style" }));

    await vi.waitFor(() => expect(journey.finishStep).toHaveBeenCalledOnce());
    expect(props.saveSkin).toHaveBeenCalledWith("epure");
    expect(props.persist).toHaveBeenCalledOnce();
  });
});

describe("13-L2-R1 — « Choisir cette collection » from the Preview's comparison", () => {
  const CONFIRMED = { ...CONTENT, guidedFlow: { ...CONTENT.guidedFlow, T08: { status: "completed" } } };

  function renderAdoption(props: ReturnType<typeof authProps>) {
    const journey = {
      language: "fr",
      snapshot: { sections: [], current: null, revising: "reveal", reviewingSection: null, review: false },
      skinVariant: "dark",
      collections: BOTH,
      returnToPreview: true,
      openScreen: vi.fn(),
      resume: vi.fn().mockResolvedValue(true),
      finishReview: vi.fn(),
      finishStep: vi.fn(),
      hasPendingInput: () => false,
      backNavigationFailed: false,
    };
    const view = render(
      <JourneyContext.Provider value={journey as never}>
        <HeroRevealStep {...props} />
      </JourneyContext.Provider>,
    );
    return { journey, view };
  }

  it("opens directly on the collection just discovered, never back on the stored one", () => {
    const props = authProps({ content: CONFIRMED as never, initialSkin: "intemporel", initialChoice: "epure" });
    const { view } = renderAdoption(props);

    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(view.container.querySelector('[data-hero-collection="epure"]')).toBeTruthy();
    expect(view.container.querySelector('[data-hero-renderer="epure"]')).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirmer ce style" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Annuler" })).toBeTruthy();
    expect(props.saveSkin).not.toHaveBeenCalled();
    expect(props.persist).not.toHaveBeenCalled();
  });

  it("the explicit confirmation writes the chosen collection, then T08", async () => {
    const props = authProps({ content: CONFIRMED as never, initialSkin: "intemporel", initialChoice: "epure" });
    const { journey } = renderAdoption(props);
    fireEvent.click(screen.getByRole("button", { name: "Confirmer ce style" }));

    await vi.waitFor(() => expect(journey.finishStep).toHaveBeenCalledOnce());
    expect(props.saveSkin).toHaveBeenCalledWith("epure");
    expect(props.saveSkinVariant).not.toHaveBeenCalled();
    expect(props.persist).toHaveBeenCalledOnce();
  });

  it("« Annuler » leaves without writing anything", async () => {
    const props = authProps({ content: CONFIRMED as never, initialSkin: "epure", initialChoice: "intemporel" });
    const { journey, view } = renderAdoption(props);
    expect(view.container.querySelector('[data-hero-collection="intemporel"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));

    await vi.waitFor(() => expect(journey.resume).toHaveBeenCalledOnce());
    expect(props.saveSkin).not.toHaveBeenCalled();
    expect(props.saveSkinVariant).not.toHaveBeenCalled();
    expect(props.persist).not.toHaveBeenCalled();
  });

  it("is ignored before T08 is confirmed (the selection stays unselected) and with a single collection", () => {
    render(<HeroRevealStep {...authProps({ initialChoice: "epure" })} />);
    expect(screen.getByRole("radiogroup")).toBeTruthy();
    for (const radio of screen.getAllByRole("radio")) expect((radio as HTMLInputElement).checked).toBe(false);
    cleanup();

    const single = render(
      <HeroRevealStep {...authProps({ content: CONFIRMED as never, collections: ["intemporel"], initialChoice: "epure" })} />,
    );
    expect(single.container.querySelector('[data-hero-renderer="epure"]')).toBeNull();
  });
});

describe("13-L2-R1 — the selector's illustrations", () => {
  it("each card carries its collection's decorative illustration (empty alt), fingerprinted, with an AVIF source", () => {
    const view = render(<HeroRevealStep {...authProps()} />);
    const pictures = view.container.querySelectorAll("label picture");
    expect(pictures).toHaveLength(2);
    const [intemporel, epure] = Array.from(pictures);
    expect(intemporel.querySelector("img")?.getAttribute("alt")).toBe("");
    expect(intemporel.querySelector("img")?.getAttribute("src")).toMatch(
      /^\/assets\/fingerprinted\/[0-9a-f]{64}-collection-card-intemporel\.jpg$/,
    );
    expect(intemporel.querySelector("source")?.getAttribute("srcset")).toMatch(/collection-card-intemporel\.avif$/);
    expect(epure.querySelector("img")?.getAttribute("src")).toMatch(
      /^\/assets\/fingerprinted\/[0-9a-f]{64}-collection-card-epure\.jpg$/,
    );
    expect(epure.querySelector("source")?.getAttribute("srcset")).toMatch(/collection-card-epure\.avif$/);
    expect(screen.getByRole("radio", { name: /Intemporel/ })).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Épure/ })).toBeTruthy();
  });
});
