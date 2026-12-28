// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import type { HeroContent, HeroCrop } from "@/types/hero";
import type { MemorialContent } from "@/types/memorial";
import { ACCESS_LEVELS } from "@/config/access-levels";
import type { ArtisticIdentityId } from "@/config/artistic-catalogue";
import { HERO_COMPOSITIONS } from "@/config/hero-compositions";
import { HERO_INTEMPOREL_MOBILE_DARK_PHOTO_RUNTIME } from "@/config/hero-intemporel-tokens";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { FIXTURE_READ_URL, fullAnnouncement, recordingResolver } from "@/lib/memorial/assembly/test-fixtures";
import {
  cancelArtisticTrial,
  resolveArtisticConfirmation,
  shownVariant,
  startArtisticTrial,
  tryArtisticIdentity,
  type ArtisticTrial,
} from "@/lib/memorial/artistic-trial";
import { computePublicationPreview } from "@/lib/memorial/publication-preview";
import { HERO_CROP_PROFILES, resolveHeroCropGeometry } from "@/lib/memorial/hero-crop-geometry";

vi.mock("next/font/google", () => {
  const font = (variable: string) => () => ({ variable, className: "" });
  return {
    Allura: font("allura"),
    Cormorant_Garamond: font("cormorant"),
    La_Belle_Aurore: font("aurore"),
    EB_Garamond: font("garamond"),
    Playfair_Display: font("playfair"),
    Inter: font("inter"),
  };
});

const { ArtisticHero } = await import("./ArtisticHero");
const { HeroIntemporel } = await import("./HeroIntemporel");
const { HeroEpure } = await import("./HeroEpure");

afterEach(cleanup);

const CROP: HeroCrop = { focalX: 0.3, focalY: 0.4, zoom: 1.6 };
const EPURE_CROP: HeroCrop = { focalX: 0.7, focalY: 0.2, zoom: 1.2 };
const HERO: HeroContent = {
  displayName: "Élise Martin",
  birth: { precision: "year", year: 1931 },
  death: { precision: "year", year: 2020 },
  shortPhrase: "Une phrase de la famille",
  photo: { mediaId: "cccccccc-cccc-4ccc-8ccc-000000000001", crop: CROP, cropsBySkin: { epure: EPURE_CROP } },
};
const PHOTO = { readUrl: "https://storage.test/signed/photo" };
const photosOf = (root: ParentNode) => [...root.querySelectorAll<HTMLImageElement>(`img[src='${PHOTO.readUrl}']`)];
const frame = (img: HTMLImageElement) => [img.style.left, img.style.top, img.style.width, img.style.height];
const show = (identity: Parameters<typeof ArtisticHero>[0]["identity"], variant: "light" | "dark" = "light", hero = HERO) =>
  render(<ArtisticHero identity={identity} skinVariant={variant} hero={hero} photo={PHOTO} language="fr" />);

function loadAll(images: HTMLImageElement[], width: number, height: number) {
  for (const img of images) {
    Object.defineProperties(img, { naturalWidth: { value: width, configurable: true }, naturalHeight: { value: height, configurable: true } });
    fireEvent.load(img);
  }
}

describe("13-B.01 — the preview is the public rendering", () => {
  it.each([
    ["intemporel", "light", "intemporel-universel"],
    ["intemporel", "dark", "intemporel-universel"],
    ["epure", "light", "epure-universel"],
  ] as const)("%s %s: same HTML as the assembled memorial, Gratuit and Premium alike", async (skin, skinVariant, identity) => {
    for (const accessLevel of ACCESS_LEVELS) {
      const preview = computePublicationPreview({ draft: fullAnnouncement(), accessLevel, skin });
      expect(preview.ok).toBe(true);
      if (!preview.ok) return;
      const content = preview.projection.content as MemorialContent;
      const publishedHero = content.hero as HeroContent;
      const assembled = await assembleMemorial(
        { content, skin, skinVariant, language: "fr", accessLevel } as Parameters<typeof assembleMemorial>[0],
        { resolveMedia: recordingResolver().resolve },
      );
      const section = assembled.sections.find((entry) => entry.sectionId === "hero");
      expect(section).toBeDefined();
      const published =
        section!.rendererKey === "HeroEpure"
          ? renderToStaticMarkup(<HeroEpure {...section!.props} />)
          : section!.rendererKey === "HeroIntemporel"
            ? renderToStaticMarkup(<HeroIntemporel {...section!.props} />)
            : null;
      expect(
        renderToStaticMarkup(
          <ArtisticHero identity={identity} skinVariant={skinVariant} hero={publishedHero} photo={{ readUrl: FIXTURE_READ_URL }} language="fr" />,
        ),
      ).toBe(published);
    }
  });

  it("a universal Hero carries no trace of a composition", () => {
    for (const identity of ["intemporel-universel", "epure-universel"] as const) {
      expect(show(identity).container.innerHTML).not.toMatch(/data-hero-composition|data-hero-inscription|--hc-|musulman|chretien|juif|indien|africain/);
      cleanup();
    }
  });
});

describe("13-B.01 — pilot compositions", () => {
  it.each(
    Object.values(HERO_COMPOSITIONS).map(({ id, variant }) => [id as ArtisticIdentityId, variant] as const),
  )("%s shows the family's data on its own decor, whatever the wished ambiance", (identity, ambiance) => {
    const { container } = show(identity, ambiance === "dark" ? "light" : "dark");
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    expect(container.textContent).toContain("Élise Martin");
    expect(container.textContent).toContain("1931 – 2020");
    expect(container.textContent).toContain("Une phrase de la famille");
    expect(container.textContent).not.toMatch(/Ahmed|1948/);
    expect(container.querySelector("[data-heritage-skin-variant]")?.getAttribute("data-heritage-skin-variant")).toBe(ambiance);
    expect(container.querySelector("[data-hero-composition]")?.getAttribute("data-hero-composition")).toBe(identity);
    // No universal decor is even requested.
    const sources = [...container.querySelectorAll("img,source")].map((el) => el.getAttribute("src") ?? el.getAttribute("srcset") ?? "");
    for (const src of sources.filter((value) => value.startsWith("/assets/"))) expect(src).toContain(identity.split("-")[1]);
  });

  it("each culture has one inscription, a shared vector layer recoloured by each composition", () => {
    const inks = Object.values(HERO_COMPOSITIONS).map((composition) => {
      const { container } = show(composition.id as ArtisticIdentityId);
      const layers = [...container.querySelectorAll<SVGElement>(`svg[data-hero-inscription='${composition.inscription!.validated ? "validated" : "provisional"}']`)];
      expect(layers).toHaveLength(2); // one per format, one displayed at a time
      for (const layer of layers) {
        expect(layer.getAttribute("role")).toBe("img");
        expect(layer.getAttribute("aria-label")).toBe(composition.inscription!.text);
        expect(layer.getAttribute("lang")).toBe(composition.inscription!.lang);
        expect(layer.querySelector("use")?.getAttribute("href")).toBe(`${composition.inscription!.src}#inscription`);
      }
      const ink = layers[0].style.color;
      cleanup();
      return ink;
    });
    expect(new Set(inks).size).toBe(10);
    expect(new Set(Object.values(HERO_COMPOSITIONS).map(({ inscription }) => inscription!.src)).size).toBe(5);
    const bare = { ...HERO_COMPOSITIONS["epure-musulman"], inscription: null };
    const { container } = render(<HeroEpure hero={HERO} photo={PHOTO} language="fr" composition={bare} />);
    expect(container.querySelector("[data-hero-inscription]")).toBeNull();
  });

  it("every cultural identity renders without photo, dates or phrase", () => {
    const empty: HeroContent = { ...HERO, birth: null, death: null, shortPhrase: null };
    for (const identity of Object.keys(HERO_COMPOSITIONS) as (keyof typeof HERO_COMPOSITIONS)[]) {
      const { container } = render(<ArtisticHero identity={identity} skinVariant="light" hero={empty} photo={null} language="fr" />);
      expect(container.textContent).toContain("Élise Martin");
      expect(photosOf(container)).toHaveLength(0);
      expect(container.querySelectorAll("[data-hero-inscription]").length).toBeGreaterThan(0);
      cleanup();
    }
  });
});

describe("13-B.01 — one crop per collection, shared by its universes", () => {
  it.each([
    [900, 1200],
    [1800, 1200],
  ])("Épure: universal and Muslim place a %i × %i photo identically, from cropsBySkin.epure", (width, height) => {
    const frames = (["epure-universel", "epure-musulman"] as const).map((identity) => {
      const { container } = show(identity);
      const images = photosOf(container);
      loadAll(images, width, height);
      const result = images.map(frame);
      cleanup();
      return result;
    });
    expect(frames[1]).toEqual(frames[0]);
    const expected = resolveHeroCropGeometry({ naturalWidth: width, naturalHeight: height }, EPURE_CROP, HERO_CROP_PROFILES.epure);
    expect(frames[0][0][2]).toBe(`${expected.widthPercent}%`);
  });

  it("Intemporel: the Muslim plane reuses the universal Dark crop, never Épure's", () => {
    const dark = (identity: "intemporel-universel" | "intemporel-musulman") => {
      const { container } = show(identity, "dark");
      const images = photosOf(container).filter((img) => img.closest("foreignObject") !== null);
      loadAll(images, 1800, 1200);
      const result = images.map(frame);
      cleanup();
      return result;
    };
    expect(dark("intemporel-musulman")).toHaveLength(2);
    expect(dark("intemporel-musulman")).toEqual(dark("intemporel-universel"));
    const { logicalRasterPx } = HERO_INTEMPOREL_MOBILE_DARK_PHOTO_RUNTIME;
    expect(logicalRasterPx.width / logicalRasterPx.height).toBe(4 / 5);
    expect(HERO_COMPOSITIONS["intemporel-musulman"].mobile.photo.logicalRasterPx).toEqual(logicalRasterPx);
  });

  it("a trial, its cancellation and its confirmation send nothing and store nothing", () => {
    const spies = [
      vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network")),
      vi.spyOn(Storage.prototype, "setItem"),
      vi.spyOn(XMLHttpRequest.prototype, "send"),
    ];
    let trial = startArtisticTrial({ skin: "intemporel", skinVariant: "light" })!;
    const view = (current: ArtisticTrial) => (
      <ArtisticHero identity={current.shownIdentity} skinVariant={shownVariant(current)} hero={HERO} photo={PHOTO} language="fr" />
    );
    const { container, rerender } = render(view(trial));
    const before = container.innerHTML;
    for (const id of ["intemporel-musulman", "epure-musulman", "epure-universel"] as const) {
      trial = tryArtisticIdentity(trial, id);
      rerender(view(trial));
      resolveArtisticConfirmation(trial);
      expect(container.innerHTML).not.toBe(before);
    }
    trial = cancelArtisticTrial(trial);
    rerender(view(trial));
    expect(container.textContent).toBe("Élise Martin1931 – 2020Une phrase de la famille");
    expect(container.querySelector("[data-hero-composition]")).toBeNull();
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    expect(document.cookie).toBe("");
  });

  it("a trial never mutates the memorial's content", () => {
    const before = structuredClone(HERO);
    for (const identity of ["intemporel-musulman", "epure-musulman", "epure-universel"] as const) show(identity, "dark");
    expect(HERO).toEqual(before);
  });
});

describe("13-B.01 — the photo is never stretched", () => {
  it.each(["intemporel-universel", "epure-universel", "intemporel-musulman", "epure-musulman"] as const)(
    "%s: covers around the focal point before activation, exact geometry once measured",
    (identity) => {
      const { container } = show(identity, "dark");
      const images = photosOf(container);
      expect(images.length).toBeGreaterThan(0);
      for (const img of images) {
        expect(img.style.objectFit).toBe("cover");
        expect(img.style.objectPosition).toBe(identity.startsWith("epure") ? "70% 20%" : "30% 40%");
      }
      loadAll(images, 1800, 1200);
      for (const img of images) expect(img.getAttribute("style")).not.toContain("object-");
    },
  );

  it("measures a photo already loaded before hydration (no load event any more)", async () => {
    const element = <ArtisticHero identity="epure-universel" skinVariant="light" hero={HERO} photo={PHOTO} language="fr" />;
    const host = document.createElement("div");
    document.body.append(host);
    host.innerHTML = renderToString(element);
    for (const img of photosOf(host)) {
      Object.defineProperties(img, { complete: { value: true }, naturalWidth: { value: 1800 }, naturalHeight: { value: 1200 } });
    }
    const root = await act(async () => hydrateRoot(host, element));
    const expected = resolveHeroCropGeometry({ naturalWidth: 1800, naturalHeight: 1200 }, EPURE_CROP, HERO_CROP_PROFILES.epure);
    for (const img of photosOf(host)) expect(img.style.width).toBe(`${expected.widthPercent}%`);
    await act(async () => root.unmount());
    host.remove();
  });
});
