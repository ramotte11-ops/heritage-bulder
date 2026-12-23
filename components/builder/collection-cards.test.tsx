// @vitest-environment jsdom
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * UX-B — the Builder is ready for collections that do not exist yet. Three
 * FICTIONAL ones are registered for this file only, on another offer, through
 * the registries alone: no Builder screen is touched. They stand for a future
 * cultural universe; they are not one.
 */

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const skins = await import("@/config/skins");
const { OFFERS } = await import("@/config/offers");
const { SECTION_RENDERERS } = await import("@/config/memorial-section-renderers");
const { COLLECTION_CARDS } = await import("./collection-cards");

const FUTURE = ["test-classique", "test-epure", "test-fermee"];
(skins.COLLECTION_IDS as unknown as string[]).push(...FUTURE);
Object.assign(skins.COLLECTIONS, {
  "test-classique": { variants: ["light"], family: "intemporel", openToFamilies: true },
  "test-epure": { variants: ["light", "dark"], family: "epure", openToFamilies: true },
  "test-fermee": { variants: ["light", "dark"], family: "intemporel", openToFamilies: false },
});
Object.assign(OFFERS.hindou, { allowedSkins: FUTURE });
FUTURE.forEach((id, index) => {
  const name = (["common.back", "common.cancel", "common.save"] as const)[index];
  Object.assign(COLLECTION_CARDS, { [id]: { ...COLLECTION_CARDS.intemporel, name } });
  Object.assign(SECTION_RENDERERS.hero!, { [id]: id === "test-epure" ? "HeroEpure" : "HeroIntemporel" });
});

const { builderCollectionChoices } = await import("@/lib/memorial/collection-access");
const { HeroRevealStep } = await import("./HeroRevealStep");
const { HeroCropStep } = await import("./HeroCropStep");

afterEach(cleanup);

const CONTENT = {
  hero: {
    displayName: "Jean Dupont",
    birth: { precision: "year", year: 1948 },
    death: { precision: "year", year: 2023 },
    shortPhrase: null,
    photo: { mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001", crop: { focalX: 0.5, focalY: 0.5, zoom: 1 } },
  },
  guidedFlow: { T04: { status: "skipped" }, T05: { status: "completed" }, T06: { status: "completed" }, T07: { status: "completed" } },
};
const PHOTO = {
  media: { id: "cccccccc-cccc-4ccc-8ccc-000000000001", purpose: "hero", status: "ready" },
  readUrl: "https://storage.test/signed/photo",
};

function props(collections: readonly string[]) {
  return {
    language: "fr",
    content: CONTENT,
    photo: PHOTO,
    initialSkinVariant: "light",
    collections,
    initialSkin: collections[0],
    persist: vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" }),
    saveSkinVariant: vi.fn().mockResolvedValue(undefined),
    saveSkin: vi.fn().mockResolvedValue({ status: "saved" }),
  };
}

function shown() {
  const stage = document.querySelector<HTMLElement>("[data-hero-collection]");
  return `${stage?.dataset.heroCollection} ${stage?.dataset.heroSkinVariant}`;
}

describe("future collections, through the registries alone", () => {
  it("offers the open collections of the memorial's own offer, never a closed one nor another offer's", () => {
    expect(builderCollectionChoices("test-epure", { ownerId: "o" })).toEqual(["test-classique", "test-epure"]);
    expect(builderCollectionChoices("intemporel", { ownerId: "o" })).toEqual(["intemporel", "epure"]);
  });

  it("the selector shows exactly the offered collections", () => {
    render(<HeroRevealStep {...(props(builderCollectionChoices("test-epure", { ownerId: null })) as unknown as ComponentProps<typeof HeroRevealStep>)} />);
    expect((screen.getAllByRole("radio") as HTMLInputElement[]).map((radio) => radio.value)).toEqual(["test-classique", "test-epure"]);
  });

  it("« Ambiance » follows the ambiances really shipped, and both choices are written", async () => {
    const given = props(["test-classique", "test-epure"]);
    render(<HeroRevealStep {...(given as unknown as ComponentProps<typeof HeroRevealStep>)} />);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Découvrir mon hommage" }));
    expect(shown()).toBe("test-classique light");
    expect(screen.queryByRole("group", { name: "Ambiance de votre hommage" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Découvrir l'autre collection" }));
    fireEvent.click(screen.getByRole("radio", { name: "Sombre" }));
    expect(shown()).toBe("test-epure dark");
    expect(document.querySelector('[data-hero-renderer="epure"]')).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));
    await waitFor(() => expect(given.persist).toHaveBeenCalledOnce());
    expect(given.saveSkin).toHaveBeenCalledWith("test-epure");
    expect(given.saveSkinVariant).toHaveBeenCalledWith("dark");
    // Its family is Épure: the crop goes to the existing place.
    expect(given.persist.mock.calls[0][0].hero.photo.cropsBySkin.epure).toBeTruthy();
  });

  it("with more than two collections, each other one is named", () => {
    render(<HeroRevealStep {...(props(FUTURE) as unknown as ComponentProps<typeof HeroRevealStep>)} />);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.click(screen.getByRole("button", { name: "Découvrir mon hommage" }));
    expect(screen.getByRole("button", { name: "Découvrir « Annuler »" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Découvrir l'autre collection" })).toBeNull();
  });

  it("the crop screen gives one tool per artistic family, two at most, whatever the number of collections", () => {
    render(<HeroCropStep {...(props(["intemporel", "epure", ...FUTURE]) as unknown as ComponentProps<typeof HeroCropStep>)} />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "Cadrage 1 sur 2 Intemporel",
      "Cadrage 2 sur 2 Épure",
    ]);
    cleanup();
    render(<HeroCropStep {...(props(["test-classique", "test-fermee"]) as unknown as ComponentProps<typeof HeroCropStep>)} />);
    expect(screen.queryAllByRole("heading", { level: 2 })).toHaveLength(0);
  });
});
