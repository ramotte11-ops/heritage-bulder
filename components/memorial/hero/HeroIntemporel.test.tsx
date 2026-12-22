// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import type { HeroContent } from "@/types/hero";
import type { Media } from "@/types/media";
import {
  HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX,
  HERO_INTEMPOREL_DESKTOP_DARK_PHOTO_RUNTIME,
  HERO_INTEMPOREL_DESKTOP_LIGHT_PHOTO_RUNTIME,
  HERO_INTEMPOREL_MOBILE_DARK_NAME_TERRITORY,
  HERO_INTEMPOREL_MOBILE_DARK_PHOTO_RUNTIME,
  HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME,
  HERO_INTEMPOREL_MOBILE_SEPARATOR_GEOMETRY,
  HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT,
  HERO_INTEMPOREL_RUNTIME_MASTER_SPECS,
  HERO_INTEMPOREL_TYPOGRAPHY,
} from "@/config/hero-intemporel-tokens";
import { heroMobileLightPhotoCssTransform } from "@/lib/memorial/hero-mobile-light-photo-runtime";

/**
 * Mission 035 v4 (Studio V3 FINAL runtime masters) — contract tests for
 * the runtime-master Hero Intemporel renderer. Same discipline as every
 * other Guided Flow component test in this codebase: state/render
 * contracts, never computed CSS/pixel layout from the real browser
 * engine — except where a geometric proof is warranted (the "no
 * rotation anywhere" guard below), which stays a pure source-level check
 * rather than a real-browser measurement.
 */

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { HeroIntemporel, fitMobileContractName, fitMobileDarkName } = await import("./HeroIntemporel");

afterEach(cleanup);

const MEDIA_ID = "cccccccc-cccc-4ccc-8ccc-000000000001";

const MEDIA: Media = {
  id: MEDIA_ID,
  memorialId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  ownerId: "11111111-1111-4111-8111-111111111111",
  storagePath: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/${MEDIA_ID}/original.jpg`,
  mediaType: "photo",
  purpose: "hero",
  status: "ready",
  mimeType: "image/jpeg",
  originalFilename: null,
  sizeBytes: 12345,
  width: null,
  height: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const PHOTO = { media: MEDIA, readUrl: "https://storage.test/signed/reveal" };

const FULL_HERO: HeroContent = {
  displayName: "Jean Dupont",
  birth: { precision: "year", year: 1948 },
  death: { precision: "year", year: 2023 },
  shortPhrase: "Toujours dans nos cœurs",
  photo: { mediaId: MEDIA_ID, crop: { focalX: 0.5, focalY: 0.5, zoom: 1 } },
};

function renderHero(overrides: Partial<React.ComponentProps<typeof HeroIntemporel>> = {}) {
  return render(
    <HeroIntemporel
      hero={FULL_HERO}
      photo={PHOTO}
      skinVariant="light"
      language="fr"
      {...overrides}
    />,
  );
}

describe("HeroIntemporel — the Studio's own runtime masters, nothing recomposed", () => {
  it("lets the browser select one light master at the existing breakpoint", () => {
    const { container } = renderHero({ skinVariant: "light" });
    const picture = container.querySelector('picture[data-hero-responsive-master]')!;
    expect(picture.querySelector('source[media="(min-width: 960px)"]')?.getAttribute("srcset")).toContain(
      "hero-runtime-light-desktop.png",
    );
    expect(picture.querySelector("img")?.getAttribute("src")).toContain("hero-runtime-light-mobile.png");
    expect(picture.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector('img[src*="dark"]')).toBeNull();
  });

  it("lets the browser select one dark master at the existing breakpoint", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    const picture = container.querySelector('picture[data-hero-responsive-master]')!;
    expect(picture.querySelector('source[media="(min-width: 960px)"]')?.getAttribute("srcset")).toContain(
      "hero-runtime-dark-desktop.png",
    );
    expect(picture.querySelector("img")?.getAttribute("src")).toContain("hero-runtime-dark-mobile.png");
    expect(picture.querySelectorAll("img")).toHaveLength(1);
    expect(container.querySelector('img[src*="light"]')).toBeNull();
  });

  it.each(["light", "dark"] as const)("selects one responsive %s artwork without client viewport state", (variant) => {
    const { container } = renderHero({ skinVariant: variant });
    const picture = container.querySelector(`picture[data-hero-responsive-artwork="${variant}"]`)!;
    expect(picture.querySelectorAll("source")).toHaveLength(1);
    expect(picture.querySelector("source")?.getAttribute("media")).toBe("(min-width: 960px)");
    expect(picture.querySelectorAll("img")).toHaveLength(1);
  });

  it("never draws a paper, botanical, postcard, seal, or paperclip asset of its own", () => {
    const { container } = renderHero();

    const sources = Array.from(container.querySelectorAll("img")).map((img) => img.getAttribute("src"));
    for (const src of sources) {
      expect(src).not.toMatch(/paper|botanical|postcard|seal|paperclip|deckled/i);
    }
  });
});

describe("HeroIntemporel — photo window geometry (mission 035 v4, section 4)", () => {
  it.each(["light", "dark"] as const)(
    "renders the same local photo through the %s mobile and desktop runtimes",
    (skinVariant) => {
      const readUrl = "blob:guest-hero";
      const { container } = renderHero({
        skinVariant,
        photo: { readUrl, crop: { focalX: 0.3, focalY: 0.7, zoom: 1.4 } },
      });
      expect(container.querySelectorAll(`img[src="${readUrl}"]`)).toHaveLength(3);
      const master = container.querySelector('picture[data-hero-responsive-master]')!;
      expect(master.querySelector("img")?.getAttribute("src")).toContain(`hero-runtime-${skinVariant}-mobile.png`);
      expect(master.querySelector("source")?.getAttribute("srcset")).toContain(
        `hero-runtime-${skinVariant}-desktop.png`,
      );
    },
  );

  it("gives an explicit local crop priority and preserves the stored-Hero fallback", () => {
    const localCrop = { focalX: 0.15, focalY: 0.85, zoom: 1.8 };
    const local = renderHero({ photo: { readUrl: PHOTO.readUrl, crop: localCrop } });
    const localStyle = local.container.querySelector(`img[src="${PHOTO.readUrl}"]`)?.getAttribute("style");
    local.unmount();

    const matchingHero = renderHero({
      hero: { ...FULL_HERO, photo: { mediaId: MEDIA_ID, crop: localCrop } },
    });
    const fallbackStyle = matchingHero.container.querySelector(`img[src="${PHOTO.readUrl}"]`)?.getAttribute("style");
    expect(localStyle).toBe(fallbackStyle);
    matchingHero.unmount();

    const original = renderHero();
    const originalStyle = original.container.querySelector(`img[src="${PHOTO.readUrl}"]`)?.getAttribute("style");
    expect(localStyle).not.toBe(originalStyle);
  });

  it.each(["light", "dark"] as const)(
    "positions the %s desktop photo window from the manifest's own photoWindowPx, as a percentage of the master canvas",
    (variant) => {
      const spec = HERO_INTEMPOREL_RUNTIME_MASTER_SPECS[variant].desktop;
      const { container } = renderHero({ skinVariant: variant });

      const window_ = container.querySelector('[class*="photoWindow"]') as HTMLElement;
      expect(window_).toBeTruthy();

      const [canvasW, canvasH] = spec.dimensionsPx;
      const expectedLeftPct = (spec.photoWindowPx.x / canvasW) * 100;
      const expectedTopPct = (spec.photoWindowPx.y / canvasH) * 100;
      const expectedWidthPct = (spec.photoWindowPx.width / canvasW) * 100;
      const expectedHeightPct = (spec.photoWindowPx.height / canvasH) * 100;

      expect(window_.style.getPropertyValue("--win-xd")).toBe(`${expectedLeftPct}%`);
      expect(window_.style.getPropertyValue("--win-yd")).toBe(`${expectedTopPct}%`);
      expect(window_.style.getPropertyValue("--win-wd")).toBe(`${expectedWidthPct}%`);
      expect(window_.style.getPropertyValue("--win-hd")).toBe(`${expectedHeightPct}%`);
    },
  );

  it("carries the mobile window's own (different) geometry alongside the desktop one, switched by CSS alone", () => {
    const spec = HERO_INTEMPOREL_RUNTIME_MASTER_SPECS.light.mobile;
    const { container } = renderHero({ skinVariant: "light" });

    const window_ = container.querySelector('[class*="photoWindow"]') as HTMLElement;
    const [canvasW, canvasH] = spec.dimensionsPx;
    const expectedWidthPct = (spec.photoWindowPx.width / canvasW) * 100;
    const expectedHeightPct = (spec.photoWindowPx.height / canvasH) * 100;

    expect(window_.style.getPropertyValue("--win-wm")).toBe(`${expectedWidthPct}%`);
    expect(window_.style.getPropertyValue("--win-hm")).toBe(`${expectedHeightPct}%`);
    // Desktop and mobile geometry differ — both live on the same element,
    // only the 960px breakpoint (in CSS, not here) picks which applies.
    expect(canvasH).not.toBe(HERO_INTEMPOREL_RUNTIME_MASTER_SPECS.light.desktop.dimensionsPx[1]);
  });

  it("every photo window is 4:5, matching the Studio's own ratio for all 4 masters", () => {
    for (const variant of ["light", "dark"] as const) {
      for (const format of ["desktop", "mobile"] as const) {
        const { width, height } = HERO_INTEMPOREL_RUNTIME_MASTER_SPECS[variant][format].photoWindowPx;
        expect(width / height).toBeCloseTo(4 / 5, 2);
      }
    }
  });
});

describe("HeroIntemporel — Handoff V1.2 Mobile Light photo runtime", () => {
  const CSS_SOURCE = readFileSync(
    path.resolve(import.meta.dirname, "HeroIntemporel.module.css"),
    "utf8",
  );

  it("renders the authoritative projected/masked layer and CLEAN plate only for the light variant", () => {
    const { container, rerender } = renderHero({ skinVariant: "light" });

    const projected = container.querySelector('[data-hero-mobile-light-layer="projected-masked-photo"]');
    const plate = container.querySelector('[data-hero-mobile-light-layer="clean-plate"]') as HTMLImageElement;
    const mask = projected?.querySelector("mask image");
    expect(projected?.getAttribute("viewBox")).toBe("0 0 941 1672");
    expect(mask?.getAttribute("href")).toBe(HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME.maskSrc);
    expect(plate.src).toContain(HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME.plateSrc);

    rerender(
      <HeroIntemporel
        hero={FULL_HERO}
        photo={PHOTO}
        skinVariant="dark"
        language="fr"
      />,
    );
    expect(container.querySelector('[data-hero-mobile-light-layer="projected-masked-photo"]')).toBeNull();
    expect(container.querySelector('[data-hero-mobile-light-layer="clean-plate"]')).toBeNull();
  });

  it("uses the exact homography matrix on the logical 4:5 raster", () => {
    const { container } = renderHero();
    const raster = container.querySelector('[class*="mobileLightLogicalRaster"]') as HTMLElement;
    expect(raster.style.transform).toBe(heroMobileLightPhotoCssTransform());
  });

  it("preserves the saved Builder crop as the single upstream 4:5 framing decision", () => {
    const hero: HeroContent = {
      ...FULL_HERO,
      photo: { mediaId: MEDIA_ID, crop: { focalX: 0.2, focalY: 0.8, zoom: 1.75 } },
    };
    const { container } = renderHero({ hero });
    const photos = Array.from(container.querySelectorAll(`img[src="${PHOTO.readUrl}"]`)) as HTMLElement[];
    expect(photos).toHaveLength(3);
    expect(new Set(photos.map((photo) => photo.getAttribute("style"))).size).toBe(1);
    expect(photos[0].style.width).not.toBe("100%");
  });

  it("keeps the contractual paint order: photo, CLEAN plate, then dynamic content", () => {
    const { container } = renderHero();
    const photoLayer = container.querySelector('[data-hero-mobile-light-layer="projected-masked-photo"]')!;
    const plateLayer = container.querySelector('[data-hero-mobile-light-layer="clean-plate"]')!;
    const contentLayer = container.querySelector('[data-hero-mobile-light-layer="dynamic-content"]')!;

    expect(photoLayer.compareDocumentPosition(plateLayer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(plateLayer.compareDocumentPosition(contentLayer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(contentLayer.textContent).toContain("Jean Dupont");
    expect(contentLayer.textContent).toContain("1948 – 2023");
  });

  it("loads no QA, witness, Studio-authority or isolated-paperclip asset at runtime", () => {
    const { container } = renderHero();
    const assetReferences = [
      ...Array.from(container.querySelectorAll("img")).map((node) => node.getAttribute("src")),
      ...Array.from(container.querySelectorAll("image")).map((node) => node.getAttribute("href")),
    ].filter((value): value is string => value !== null);

    for (const reference of assetReferences) {
      expect(reference).not.toMatch(/\/qa\/|studio_authority|paperclip_foreground/i);
    }
  });

  it("scopes the replacement to Light below the 960px Desktop breakpoint", () => {
    expect(CSS_SOURCE).toContain("@media (max-width: 959.98px)");
    expect(CSS_SOURCE).toContain('[data-heritage-skin-variant="light"] .mobileLightPhotoRuntime');
    expect(CSS_SOURCE).toContain('[data-heritage-skin-variant="light"] .mobileLightRuntimePlate');
    expect(CSS_SOURCE).not.toContain('[data-heritage-skin-variant="dark"] .mobileLightPhotoRuntime');
  });

  it("negative control: reversing photo and plate is rejected by the paint-order assertion", () => {
    const assertPaintOrder = (layers: readonly string[]) => {
      expect(layers).toEqual(["projected-masked-photo", "clean-plate", "dynamic-content"]);
    };
    expect(() => assertPaintOrder(["clean-plate", "projected-masked-photo", "dynamic-content"])).toThrow();
  });

  it("negative control: bbox/contain/stretch/isolated-paperclip/raster-text alternatives are absent", () => {
    const { container } = renderHero({ skinVariant: "light" });
    const projected = container.querySelector('[data-hero-mobile-light-layer="projected-masked-photo"]');
    const SOURCE = readFileSync(path.resolve(import.meta.dirname, "HeroIntemporel.tsx"), "utf8");
    expect(projected?.querySelector("clipPath")).toBeNull();
    expect(projected?.querySelector("mask image")).toBeTruthy();
    expect(SOURCE).not.toMatch(/objectFit:\s*["']contain|paperclip_foreground|Élise Martin/);
    expect(SOURCE).toContain("maskSrc");
    expect(SOURCE).toContain("resolveHeroCropGeometry");
  });
});

describe("HeroIntemporel — Mobile Dark V2 Handoff Runtime V1", () => {
  const CSS_SOURCE = readFileSync(
    path.resolve(import.meta.dirname, "HeroIntemporel.module.css"),
    "utf8",
  );

  it("paints the projected family photo, authoritative overlay, then dynamic content", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    const layers = Array.from(container.querySelectorAll("[data-hero-mobile-dark-layer]"));

    expect(layers.map((node) => node.getAttribute("data-hero-mobile-dark-layer"))).toEqual([
      "projected-photo",
      "authoritative-overlay",
      "dynamic-content",
    ]);
    expect(layers[0].querySelector(`img[src="${PHOTO.readUrl}"]`)).toBeTruthy();
    expect((layers[1] as HTMLImageElement).src).toContain(
      HERO_INTEMPOREL_MOBILE_DARK_PHOTO_RUNTIME.overlaySrc,
    );
  });

  it("uses the real RGBA overlay as visibility authority, never a bbox mask", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    const projected = container.querySelector('[data-hero-mobile-dark-layer="projected-photo"]');
    expect(projected?.querySelector("mask, clipPath")).toBeNull();
    expect(container.querySelector('[data-hero-mobile-dark-layer="authoritative-overlay"]')).toBeTruthy();
  });

  it("renders exactly one authoritative Dark V2 overlay and no reconstructed artistic parts", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    expect(
      container.querySelectorAll('[data-hero-mobile-dark-layer="authoritative-overlay"]'),
    ).toHaveLength(1);
    expect(container.querySelector('[data-hero-mobile-dark-part="paperclip"]')).toBeNull();
    expect(container.querySelector('[data-hero-mobile-dark-part="leaf"]')).toBeNull();
    expect(container.querySelector('[data-hero-mobile-dark-part="seal"]')).toBeNull();
  });

  it("scopes the 982×1602 runtime to Dark below the 960px Desktop breakpoint", () => {
    expect(CSS_SOURCE).toContain("@media (max-width: 959.98px)");
    expect(CSS_SOURCE).toContain('[data-heritage-skin-variant="dark"] .mobileDarkPhotoRuntime');
    expect(CSS_SOURCE).toContain("aspect-ratio: 982 / 1602;");
    expect(CSS_SOURCE).not.toContain('[data-heritage-skin-variant="light"] .mobileDarkPhotoRuntime');
  });

  it("does not add a Mobile Dark runtime layer to Light", () => {
    const { container } = renderHero({ skinVariant: "light" });
    expect(container.querySelector("[data-hero-mobile-dark-layer]")).toBeNull();
  });
});

describe("HeroIntemporel — Desktop Light Handoff Runtime V1", () => {
  const CSS_SOURCE = readFileSync(
    path.resolve(import.meta.dirname, "HeroIntemporel.module.css"),
    "utf8",
  );

  it("paints the clipped projected photo, authoritative overlay, then dynamic content", () => {
    const { container } = renderHero({ skinVariant: "light" });
    const layers = Array.from(container.querySelectorAll("[data-hero-desktop-light-layer]"));
    expect(layers.map((node) => node.getAttribute("data-hero-desktop-light-layer"))).toEqual([
      "projected-clipped-photo",
      "authoritative-overlay",
      "dynamic-content",
    ]);
    expect(layers[0].querySelector(`img[src="${PHOTO.readUrl}"]`)).toBeTruthy();
    expect(layers[1].closest("picture")?.querySelector("source")?.getAttribute("srcset")).toContain(
      HERO_INTEMPOREL_DESKTOP_LIGHT_PHOTO_RUNTIME.overlaySrc,
    );
  });

  it("clips the projected photo to the exact quad before overlay composition", () => {
    const { container } = renderHero({ skinVariant: "light" });
    const projected = container.querySelector('[data-hero-desktop-light-layer="projected-clipped-photo"]');
    const polygon = projected?.querySelector("clipPath polygon");
    expect(polygon?.getAttribute("points")).toBe(
      HERO_INTEMPOREL_DESKTOP_LIGHT_PHOTO_RUNTIME.destinationQuadPx
        .map(([x, y]) => `${x},${y}`)
        .join(" "),
    );
    expect(projected?.querySelector("g")?.getAttribute("clip-path")).toMatch(
      /^url\(#hero-desktop-light-photo-clip-/,
    );
  });

  it("uses only the existing desktop breakpoint and the native 1672×941 ratio", () => {
    expect(CSS_SOURCE).toContain("@media (min-width: 960px)");
    expect(CSS_SOURCE).toContain("max-width: 1672px;");
    expect(CSS_SOURCE).toContain("aspect-ratio: 1672 / 941;");
    expect(CSS_SOURCE).not.toMatch(/min-width:\s*(1024|1280|1440|1672)px/);
  });

  it("does not add a Desktop Light runtime layer to Dark", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    expect(container.querySelector("[data-hero-desktop-light-layer]")).toBeNull();
  });
});

describe("HeroIntemporel — Desktop Dark Handoff Runtime V1", () => {
  it("paints the clipped projected photo, authoritative overlay, then dynamic content", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    const layers = Array.from(container.querySelectorAll("[data-hero-desktop-dark-layer]"));
    expect(layers.map((node) => node.getAttribute("data-hero-desktop-dark-layer"))).toEqual([
      "projected-clipped-photo",
      "authoritative-overlay",
      "dynamic-content",
    ]);
    expect(layers[0].querySelector(`img[src="${PHOTO.readUrl}"]`)).toBeTruthy();
    expect(layers[1].closest("picture")?.querySelector("source")?.getAttribute("srcset")).toContain(
      HERO_INTEMPOREL_DESKTOP_DARK_PHOTO_RUNTIME.overlaySrc,
    );
  });

  it("clips the projected photo to the exact quad before overlay composition", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    const projected = container.querySelector('[data-hero-desktop-dark-layer="projected-clipped-photo"]');
    const polygon = projected?.querySelector("clipPath polygon");
    expect(polygon?.getAttribute("points")).toBe(
      HERO_INTEMPOREL_DESKTOP_DARK_PHOTO_RUNTIME.destinationQuadPx
        .map(([x, y]) => `${x},${y}`)
        .join(" "),
    );
    expect(projected?.querySelector("g")?.getAttribute("clip-path")).toMatch(
      /^url\(#hero-desktop-dark-photo-clip-/,
    );
  });

  it("renders exactly one authoritative overlay and no reconstructed artistic element", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    expect(
      container.querySelectorAll('[data-hero-desktop-dark-layer="authoritative-overlay"]'),
    ).toHaveLength(1);
    expect(container.querySelector('[data-hero-desktop-dark-part="seal"]')).toBeNull();
    expect(container.querySelector('[data-hero-desktop-dark-part="botanical"]')).toBeNull();
  });

  it("does not add a Desktop Dark runtime layer to Light", () => {
    const { container } = renderHero({ skinVariant: "light" });
    expect(container.querySelector("[data-hero-desktop-dark-layer]")).toBeNull();
  });
});

describe("HeroIntemporel — B02-L2: the context label is gone for good, without replacement", () => {
  const FORMER_LABELS = [
    "Mémoire & Hommage",
    "Annonce & Hommage",
    "Memory & Tribute",
    "Announcement & Tribute",
    "Memoria y homenaje",
    "Anuncio y homenaje",
  ];

  it.each(["fr", "en", "es"] as const)("renders no context label in %s, and no « HERITAGE Hommage » substitute", (language) => {
    const { container } = renderHero({ language });
    for (const label of FORMER_LABELS) expect(screen.queryByText(label)).toBeNull();
    expect(container.textContent).not.toMatch(/Hommage|Tribute|homenaje/i);
    expect(container.querySelector('[class*="contextLabel"]')).toBeNull();
  });

  it("takes no editorial context at all — the prop no longer exists", () => {
    // @ts-expect-error — HeroIntemporelProps has no editorialContext any more.
    renderHero({ editorialContext: "announcement" });
    expect(screen.queryByText("Annonce & Hommage")).toBeNull();
  });

  it("still renders the name as the Hero's only heading, with dates and phrase", () => {
    renderHero({ language: "fr" });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Jean Dupont");
    expect(screen.getByText("Toujours dans nos cœurs")).toBeTruthy();
  });
});

describe("HeroIntemporel — Light/Dark scoping (mission section 9)", () => {
  it("scopes the render under data-heritage-skin / data-heritage-skin-variant, never prefers-color-scheme", () => {
    const { container } = renderHero({ skinVariant: "dark" });

    const scope = container.querySelector('[data-heritage-skin="intemporel"]');
    expect(scope).toBeTruthy();
    expect(scope?.getAttribute("data-heritage-skin-variant")).toBe("dark");
  });
});

describe("HeroIntemporel — dynamic content: photo, context label, name, dates, shortPhrase", () => {
  it("renders the family's own content — name, dates and phrase", () => {
    renderHero();

    expect(screen.getByText("Jean Dupont")).toBeTruthy();
    expect(screen.getByText("1948 – 2023")).toBeTruthy();
    expect(screen.getByText("Toujours dans nos cœurs")).toBeTruthy();
  });

  it("omits the dates line entirely when neither date is present — no reserved space", () => {
    renderHero({ hero: { ...FULL_HERO, birth: null, death: null } });
    expect(screen.queryByText(/–/)).toBeNull();
  });

  it("renders a single date alone when only one is present", () => {
    renderHero({ hero: { ...FULL_HERO, death: null } });
    expect(screen.getByText("1948")).toBeTruthy();
  });

  it("omits the short phrase entirely when absent — no invented content", () => {
    renderHero({ hero: { ...FULL_HERO, shortPhrase: null } });
    expect(screen.queryByText("Toujours dans nos cœurs")).toBeNull();
  });
});

describe("HeroIntemporel — accessibility", () => {
  it("marks every master/decorative image aria-hidden with an empty alt, and gives the real photo a real alt", () => {
    const { container } = renderHero();

    const images = Array.from(container.querySelectorAll("img"));
    const decorative = images.filter((img) => img.getAttribute("src") !== PHOTO.readUrl);
    expect(decorative.length).toBe(2); // one responsive master plus one responsive Light artwork
    for (const img of decorative) {
      expect(img.getAttribute("aria-hidden")).toBe("true");
      expect(img.getAttribute("alt")).toBe("");
    }

    const photoImgs = images.filter((img) => img.getAttribute("src") === PHOTO.readUrl);
    expect(photoImgs.length).toBe(3); // legacy path plus contracted Mobile and Desktop Light paths
    for (const img of photoImgs) expect(img.getAttribute("alt")).not.toBe("");
  });
});

describe("HeroIntemporel — a missing photo degrades cleanly, never crashes", () => {
  it("renders without a photo window when photo is null, master and text still render", () => {
    const { container } = renderHero({ hero: { ...FULL_HERO, photo: null }, photo: null });

    expect(container.querySelector(`img[src="${PHOTO.readUrl}"]`)).toBeNull();
    expect(
      container.querySelector('picture[data-hero-responsive-master] source[srcset*="hero-runtime-light-desktop.png"]'),
    ).toBeTruthy();
    expect(screen.getByText("Jean Dupont")).toBeTruthy();
  });
});

describe("HeroIntemporel — projective transforms remain isolated to their four runtimes", () => {
  const CSS_SOURCE = readFileSync(
    path.resolve(import.meta.dirname, "HeroIntemporel.module.css"),
    "utf8",
  );
  // Comments stripped first, same technique as this codebase's other
  // source-level guards — this file's own docstring-style comments
  // legitimately explain what it does NOT do (mentioning "rotate()" in
  // prose), which must never look identical to actually declaring it.
  const CSS_RULES_ONLY = CSS_SOURCE.replace(/\/\*[\s\S]*?\*\//g, "");

  it("the stylesheet defines no `rotate(` anywhere at all", () => {
    expect(CSS_RULES_ONLY).not.toMatch(/rotate\(/);
  });

  it.each([
    ["light", ["mobileLightLogicalRaster", "desktopLightLogicalRaster"]],
    ["dark", ["mobileDarkLogicalRaster", "desktopDarkLogicalRaster"]],
  ] as const)("keeps %s transforms on the two dedicated logical rasters only", (variant, classes) => {
    const { container } = renderHero({ skinVariant: variant });
    const transformed = Array.from(container.querySelectorAll<HTMLElement>("[style*='transform']"));
    expect(transformed).toHaveLength(2);
    expect(transformed.map((node) => node.className)).toEqual(
      expect.arrayContaining(classes.map((className) => expect.stringMatching(className))),
    );
    for (const node of transformed) expect(node.style.transform).not.toMatch(/rotate/);
  });
});

/**
 * Mission 035 v4 section 6 — the QG-locked three-tier (plus documented
 * fallback extrême) name-fitting strategy. jsdom performs no real text
 * layout, so `Range.getClientRects()` cannot report a real line count on
 * its own; these tests install a controlled stand-in for it to exercise
 * `useFitDisplayName`'s actual shrink loop deterministically, rather
 * than skip the behaviour entirely.
 */
describe("HeroIntemporel — displayedName fitting (mission 035 v4, section 6)", () => {
  let originalGetClientRects: typeof Range.prototype.getClientRects;

  beforeEach(() => {
    originalGetClientRects = Range.prototype.getClientRects;
  });

  afterEach(() => {
    Range.prototype.getClientRects = originalGetClientRects;
  });

  /** Simulates "this text currently wraps into N lines" purely as a
   * function of the element's OWN current inline font-size — exactly
   * what a real browser would report as smaller font-sizes let more
   * text fit per line. */
  function stubLineCountByFontSize(linesForFontSizePx: (px: number) => number) {
    Range.prototype.getClientRects = function (this: Range) {
      const container = this.commonAncestorContainer;
      const el = (
        container.nodeType === Node.ELEMENT_NODE ? container : container.parentElement
      ) as HTMLElement | null;
      const px = el ? Number.parseFloat(el.style.fontSize || "0") : 0;
      const lines = linesForFontSizePx(px);
      return { length: lines } as unknown as DOMRectList;
    };
  }

  // jsdom's default `window.innerWidth` (1024) is >= the 960px
  // breakpoint, so every case below exercises the DESKTOP bounds
  // (nominal 86, normal floor 56, extreme fallback floor 40) — see
  // HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX.

  it("tier 1 — keeps the nominal Studio size when the name already fits in 1 line", () => {
    stubLineCountByFontSize(() => 1);
    const { container } = renderHero({ hero: { ...FULL_HERO, displayName: "Ana Vives" } });

    const h1 = container.querySelector("h1") as HTMLElement;
    expect(Number.parseFloat(h1.style.fontSize)).toBe(86);
  });

  it("tier 2 — shrinks progressively, in whole steps, never below the normal floor, until it fits in <= 2 lines", () => {
    // 3 lines above 70px, 2 lines at 70px and below.
    stubLineCountByFontSize((px) => (px > 70 ? 3 : 2));
    const { container } = renderHero({
      hero: { ...FULL_HERO, displayName: "Marie-Alexandrine de Beaumont-Rousseau" },
    });

    const h1 = container.querySelector("h1") as HTMLElement;
    const finalSize = Number.parseFloat(h1.style.fontSize);
    expect(finalSize).toBe(70);
    expect(finalSize).toBeGreaterThanOrEqual(56); // never below the desktop normal floor
    // The full name is still there — never truncated, never ellipsized.
    expect(h1.textContent).toBe("Marie-Alexandrine de Beaumont-Rousseau");
  });

  it("tier 3 — allows a 3rd line AT the normal floor, without shrinking further, before any extreme fallback", () => {
    // Never fits in <= 2 lines at any size, but fits in exactly 3 lines
    // once it reaches the normal floor (56px) or below.
    stubLineCountByFontSize((px) => (px <= 56 ? 3 : 4));
    const { container } = renderHero({
      hero: { ...FULL_HERO, displayName: "Marie-Alexandrine de Beaumont-Rousseau" },
    });

    const h1 = container.querySelector("h1") as HTMLElement;
    const finalSize = Number.parseFloat(h1.style.fontSize);
    expect(finalSize).toBe(56); // settles exactly at the normal floor, no extreme fallback needed
    expect(h1.textContent).toBe("Marie-Alexandrine de Beaumont-Rousseau"); // never truncated
  });

  it("tier 4 — the documented fallback extrême: shrinks below the normal floor, the smallest amount needed, down to (never past) extremeFallbackMinPx, once still > 3 lines at the floor", () => {
    // Never fits in <= 3 lines above 45px; fits in exactly 3 lines at
    // 45px and below (well within the extreme floor of 40px).
    stubLineCountByFontSize((px) => (px <= 45 ? 3 : 4));
    const { container } = renderHero({
      hero: { ...FULL_HERO, displayName: "Marie-Alexandrine de Beaumont-Rousseau" },
    });

    const h1 = container.querySelector("h1") as HTMLElement;
    const finalSize = Number.parseFloat(h1.style.fontSize);
    expect(finalSize).toBe(45);
    expect(finalSize).toBeLessThan(56); // genuinely below the normal floor — this IS the fallback extrême
    expect(finalSize).toBeGreaterThanOrEqual(40); // never past the documented extreme floor
    expect(h1.textContent).toBe("Marie-Alexandrine de Beaumont-Rousseau"); // never truncated
  });

  it("never shrinks past the extreme floor even if the name still wraps past 3 lines there — no invented rule, name stays whole", () => {
    stubLineCountByFontSize(() => 5); // never fits, at any size
    const { container } = renderHero({
      hero: { ...FULL_HERO, displayName: "Marie-Alexandrine de Beaumont-Rousseau" },
    });

    const h1 = container.querySelector("h1") as HTMLElement;
    const finalSize = Number.parseFloat(h1.style.fontSize);
    expect(finalSize).toBe(40); // settles exactly at the extreme floor, no lower
    expect(h1.textContent).toBe("Marie-Alexandrine de Beaumont-Rousseau"); // never truncated
  });

  /**
   * QG Hero 375px long-name collision fix — a forensic measurement
   * against the real mobile master assets found Tier 4's name reaching
   * into the botanical decoration baked into the master, specifically at
   * narrow phone widths (measured colliding at 375px, safe at 390px/
   * 430px). These tests exercise the resulting `maxWidth` cap in
   * isolation from real layout, the same `stubLineCountByFontSize`
   * technique the tiers above already use.
   */
  describe("Tier 4 narrow-mobile safe-area cap (QG Hero 375px collision fix)", () => {
    function setViewportWidth(width: number) {
      Object.defineProperty(window, "innerWidth", { writable: true, configurable: true, value: width });
    }

    it("caps the element's own width AND uses the dedicated narrow-mobile floor once Tier 4 is reached, on a narrow mobile viewport (375px) — QG 'Option C'", () => {
      setViewportWidth(375);
      // Mobile bounds: nominal 72, normal floor 48. Never fits in <= 3
      // lines above 48px; still 5 lines at the SHARED extreme floor
      // (40px), but fits in exactly 4 once shrunk to the dedicated
      // narrow-mobile floor (32px) — the exact "Option C" QG validated
      // against the real 88%-capped render.
      stubLineCountByFontSize((px) => (px <= 32 ? 4 : 5));
      const { container } = renderHero({
        hero: {
          ...FULL_HERO,
          displayName: "Marie-Charlotte de La Fontaine-Delacroix-Beaumont du Plessis-Grandchamp",
        },
      });

      const h1 = container.querySelector("h1") as HTMLElement;
      expect(Number.parseFloat(h1.style.fontSize)).toBe(32); // the dedicated narrow-mobile floor, below the shared 40px
      expect(h1.style.maxWidth).toBe("88%"); // the QG-validated "Option C" safe-area cap
      expect(h1.textContent).toBe(
        "Marie-Charlotte de La Fontaine-Delacroix-Beaumont du Plessis-Grandchamp",
      ); // never truncated
    });

    it("never shrinks past the dedicated narrow-mobile floor (32px) even if still > 3 lines there", () => {
      setViewportWidth(375);
      stubLineCountByFontSize(() => 5); // never fits, at any size
      const { container } = renderHero({
        hero: {
          ...FULL_HERO,
          displayName: "Marie-Charlotte de La Fontaine-Delacroix-Beaumont du Plessis-Grandchamp",
        },
      });

      const h1 = container.querySelector("h1") as HTMLElement;
      expect(Number.parseFloat(h1.style.fontSize)).toBe(32); // settles exactly at the narrow-mobile floor, no lower
      expect(h1.style.maxWidth).toBe("88%");
    });

    it("still uses the SHARED 40px floor (never 32px) once Tier 4 is reached on a viewport wider than the narrow-mobile band", () => {
      setViewportWidth(390);
      // Same genuinely-extreme name; at 390px the cap never applies, so
      // the loop must stop at the ORIGINAL shared floor (40px), not the
      // narrow-mobile-only 32px one.
      stubLineCountByFontSize((px) => (px <= 32 ? 4 : 5));
      const { container } = renderHero({
        hero: {
          ...FULL_HERO,
          displayName: "Marie-Charlotte de La Fontaine-Delacroix-Beaumont du Plessis-Grandchamp",
        },
      });

      const h1 = container.querySelector("h1") as HTMLElement;
      expect(Number.parseFloat(h1.style.fontSize)).toBe(40); // stops at the SHARED floor — never reaches 32px here
      expect(h1.style.maxWidth).toBe("");
    });

    it("leaves Tiers 1-3 completely uncapped on the SAME narrow viewport — normal names are untouched", () => {
      setViewportWidth(375);
      stubLineCountByFontSize(() => 1); // fits in 1 line at nominal — Tier 1, never reaches Tier 4
      const { container } = renderHero({ hero: { ...FULL_HERO, displayName: "Éléonore Vasseur" } });

      const h1 = container.querySelector("h1") as HTMLElement;
      expect(Number.parseFloat(h1.style.fontSize)).toBe(72); // mobile nominal, untouched
      expect(h1.style.maxWidth).toBe(""); // no cap — Tier 1 never applies one
    });

    it("does not cap Tier 4 on desktop even at a narrow-mobile-equivalent pixel width", () => {
      // isDesktop is decided by the 960px breakpoint, never by this
      // narrow-mobile threshold — a desktop viewport must never trigger
      // the mobile-only cap even if some future desktop window happened
      // to sit below the raw NARROW_MOBILE_SAFE_AREA_MAX_WIDTH_PX value.
      setViewportWidth(1024); // real jsdom default; kept explicit here for clarity
      stubLineCountByFontSize(() => 5);
      const { container } = renderHero({
        hero: {
          ...FULL_HERO,
          displayName: "Marie-Alexandrine de Beaumont-Rousseau",
        },
      });

      const h1 = container.querySelector("h1") as HTMLElement;
      expect(h1.style.maxWidth).toBe("");
    });

    it("resets a previous narrow-mobile cap when a later fit finds Tiers 1-3 sufficient (e.g. a resize to a shorter effective wrap)", () => {
      setViewportWidth(375);
      let stage: "extreme" | "fits" = "extreme";
      stubLineCountByFontSize((px) => (stage === "extreme" ? (px <= 32 ? 4 : 5) : 1));

      const { container, rerender } = renderHero({
        hero: {
          ...FULL_HERO,
          displayName: "Marie-Charlotte de La Fontaine-Delacroix-Beaumont du Plessis-Grandchamp",
        },
      });
      const h1 = container.querySelector("h1") as HTMLElement;
      expect(h1.style.maxWidth).toBe("88%"); // Tier 4 cap applied first

      // Simulate the SAME element later fitting in 1 line (a shorter
      // name, or a resize) — the effect re-runs (text changed) and must
      // clear its own earlier cap rather than leaving it stuck.
      stage = "fits";
      rerender(
        <HeroIntemporel
          hero={{ ...FULL_HERO, displayName: "Ana Vives" }}
          photo={PHOTO}
          skinVariant="light"
          language="fr"
        />,
      );
      const h1Again = container.querySelector("h1") as HTMLElement;
      expect(h1Again.style.maxWidth).toBe("");
    });
  });
});

/**
 * Étape 2 — Assembleur du Memorial (QG C1/D2).
 */
describe("HeroIntemporel — Étape 2 assembler contract", () => {
  it("renders the photo from a bare { readUrl } — no Media row needed", () => {
    const { container } = renderHero({ photo: { readUrl: "https://storage.test/signed/assembly" } });
    expect(container.querySelector('img[src="https://storage.test/signed/assembly"]')).toBeTruthy();
  });

  it("still accepts T08's { media, readUrl } unchanged", () => {
    const { container } = renderHero({ photo: PHOTO });
    expect(container.querySelector(`img[src="${PHOTO.readUrl}"]`)).toBeTruthy();
  });

  it("the renderer itself caps its width at the desktop masters' native width (QG D2)", () => {
    const CSS = readFileSync(path.resolve(import.meta.dirname, "HeroIntemporel.module.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    const heroRule = CSS.match(/^\.hero\s*\{([^}]*)\}/m)?.[1] ?? "";
    for (const variant of ["light", "dark"] as const) {
      const [desktopWidth] = HERO_INTEMPOREL_RUNTIME_MASTER_SPECS[variant].desktop.dimensionsPx;
      expect(heroRule).toContain(`max-width: ${desktopWidth}px;`);
    }
    expect(heroRule).toContain("margin-inline: auto;");
  });
});

/**
 * HERO INTEMPOREL — MOBILE TEXT CONTRACT V1 REV1 (below 960px). Same
 * discipline as the rest of this file: render/state contracts plus
 * source-level CSS checks; the real-browser geometry is QA'd against the
 * contract with real witnesses, not here.
 */
describe("HeroIntemporel — Mobile Text Contract REV1", () => {
  const CSS_SOURCE = readFileSync(path.resolve(import.meta.dirname, "HeroIntemporel.module.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const MOBILE_BLOCKS = CSS_SOURCE.split("@media (max-width: 959.98px)").slice(1).join("\n");

  describe("fitMobileContractName — deterministic REV1 engine", () => {
    it("keeps a name that fits at the nominal 10vw — never the legacy 72px", () => {
      expect(fitMobileContractName(320, () => 1)).toEqual({ fontSizePx: 32, lines: 1, usedExtremeFallback: false });
      expect(fitMobileContractName(430, () => 1)).toEqual({ fontSizePx: 43, lines: 1, usedExtremeFallback: false });
    });

    it("lets a long name wrap to 2 lines at nominal size before any reduction", () => {
      const probe = vi.fn(() => 2);
      expect(fitMobileContractName(375, probe)).toEqual({ fontSizePx: 37.5, lines: 2, usedExtremeFallback: false });
      expect(probe).toHaveBeenCalledTimes(1);
    });

    it("then reduces in 1px steps until it fits 2 lines", () => {
      const sizes: number[] = [];
      const result = fitMobileContractName(375, (px) => {
        sizes.push(px);
        return px > 33 ? 3 : 2;
      });
      expect(sizes).toEqual([37.5, 36.5, 35.5, 34.5, 33.5, 32.5]);
      expect(result).toEqual({ fontSizePx: 32.5, lines: 2, usedExtremeFallback: false });
    });

    it("allows the exceptional 3rd line at the 7.6vw normal floor, without shrinking further", () => {
      const result = fitMobileContractName(375, (px) => (px > 28.5 ? 4 : 3));
      expect(result).toEqual({ fontSizePx: 28.5, lines: 3, usedExtremeFallback: false });
    });

    it("only then reduces toward the 6.8vw extreme floor", () => {
      const result = fitMobileContractName(375, (px) => (px > 26 ? 4 : 3));
      expect(result).toEqual({ fontSizePx: 25.5, lines: 3, usedExtremeFallback: true });
    });

    it("never goes below the extreme floor and never truncates — the remaining lines stay", () => {
      const result = fitMobileContractName(320, () => 5);
      expect(result.fontSizePx).toBeCloseTo(21.76, 10);
      expect(result.lines).toBe(5);
      expect(result.usedExtremeFallback).toBe(true);
    });
  });

  describe("fitMobileDarkName — art-aware adaptive engine (Mobile Dark only)", () => {
    const clean = (lines = 1) => ({ lines, intrusionPx: 0, paddingInlinePx: 0 });
    const touching = (lines = 1, intrusionPx = 5) => ({ lines, intrusionPx, paddingInlinePx: 0 });

    it("keeps the nominal 10vw when it is already clean — no needless reduction", () => {
      const probe = vi.fn(() => clean());
      expect(fitMobileDarkName(375, probe)).toEqual({ fontSizePx: 37.5, lines: 1, paddingInlinePx: 0, clean: true });
      expect(probe).toHaveBeenCalledTimes(1);
      expect(probe).toHaveBeenCalledWith(37.5, false);
    });

    it("reduces in 0.5px steps only until the first clean size: the largest clean one", () => {
      const sizes: number[] = [];
      const result = fitMobileDarkName(375, (px, balanced) => {
        if (!balanced) sizes.push(px);
        return px > 29.5 ? touching() : clean();
      });
      expect(sizes).toEqual([37.5, 37, 36.5, 36, 35.5, 35, 34.5, 34, 33.5, 33, 32.5, 32, 31.5, 31, 30.5, 30, 29.5]);
      expect(result).toEqual({ fontSizePx: 29.5, lines: 1, paddingInlinePx: 0, clean: true });
    });

    it("the size follows the content: a name that needs less room stays larger", () => {
      const shortName = fitMobileDarkName(390, (px) => (px > 30 ? touching() : clean()));
      const longName = fitMobileDarkName(390, (px) => (px > 22.5 ? touching() : clean()));
      expect(shortName.fontSizePx).toBe(30);
      expect(longName.fontSizePx).toBe(22.5);
    });

    it("at one size, prefers 1 line over the balanced 2-line layout", () => {
      const result = fitMobileDarkName(320, (_px, balanced) => (balanced ? clean(2) : clean(1)));
      expect(result.lines).toBe(1);
    });

    it("takes the balanced 2-line layout when it is the largest clean candidate", () => {
      const result = fitMobileDarkName(320, (px, balanced) =>
        balanced ? { lines: 2, intrusionPx: px > 28 ? 3 : 0, paddingInlinePx: 40 } : touching(1),
      );
      expect(result).toEqual({ fontSizePx: 28, lines: 2, paddingInlinePx: 40, clean: true });
    });

    it("never accepts 3 lines and never truncates; nothing clean → least intrusion", () => {
      const result = fitMobileDarkName(320, (px) => (px > 20 ? touching(3, 1) : touching(2, px - 10)));
      expect(result.clean).toBe(false);
      expect(result.lines).toBe(2);
      // least intrusion = the smallest size searched, the 3.25vw search bound
      expect(result.fontSizePx).toBeCloseTo(10.4, 10);
    });

    it("skips candidates the caller rejects (null)", () => {
      const result = fitMobileDarkName(320, (px, balanced) => (balanced ? null : px > 25 ? touching() : clean()));
      expect(result).toMatchObject({ fontSizePx: 25, lines: 1, clean: true });
    });
  });

  it("the Mobile Dark NAME territory is the measured profile of the frozen overlay", () => {
    const t = HERO_INTEMPOREL_MOBILE_DARK_NAME_TERRITORY;
    expect(t.canvasPx).toEqual(HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT.dark.canvasPx);
    expect(t.xStart).toBe(100);
    expect(t.xStep).toBe(2);
    expect(t.artLowestY).toHaveLength((882 - 100) / 2);
    expect(Math.min(...t.artLowestY)).toBeGreaterThanOrEqual(600);
    // never below the NAME's bottom anchor
    expect(Math.max(...t.artLowestY)).toBeLessThanOrEqual(HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT.dark.nameBox[3]);
  });

  it("balances a 2-line NAME on Mobile Dark only — Mobile Light keeps its wrapping", () => {
    expect(MOBILE_BLOCKS).toMatch(
      /\[data-heritage-skin="intemporel"\]\[data-heritage-skin-variant="dark"\] \.displayedName\s*\{\s*text-wrap:\s*balance;\s*\}/,
    );
    expect(CSS_SOURCE.split("@media (max-width: 959.98px)")[0]).not.toMatch(/text-wrap/);
    expect(CSS_SOURCE.match(/text-wrap/g)).toHaveLength(1);
  });

  it("Desktop 960–1279px only: FAMILY PHRASE at its own 34px floor with a hanging indent", () => {
    expect(HERO_INTEMPOREL_TYPOGRAPHY.shortPhrase.minPx).toBe(34);
    const band = CSS_SOURCE.split("@media (min-width: 960px) and (max-width: 1279.98px)");
    expect(band).toHaveLength(2);
    expect(band[1]).toMatch(
      /^\s*\{\s*\.shortPhrase\s*\{\s*box-sizing:\s*border-box;\s*font-size:\s*34px;\s*padding-left:\s*50px;\s*text-indent:\s*-50px;\s*\}\s*\}/,
    );
    // ≥1280px keeps the untouched phrase rule (clamp up to 42px), and nothing else in the band moves
    expect(CSS_SOURCE).toMatch(/\.shortPhrase\s*\{[^}]*font-size:\s*clamp\(34px, 6vw, 42px\);/);
    expect(band[1].split("}")[0]).not.toMatch(/displayedName|dates|textZone/);
  });

  it("Light renders no runtime separator — the plate's baked traits+cœur is the only one", () => {
    const { container } = renderHero({ skinVariant: "light" });
    expect(HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT.light.separator.mode).toBe("baked");
    expect(container.querySelector('[data-hero-mobile-text-contract="runtime-separator"]')).toBeNull();
  });

  it("Dark renders exactly one decorative runtime separator, between dates and phrase", () => {
    const { container } = renderHero({ skinVariant: "dark" });
    const separators = container.querySelectorAll('[data-hero-mobile-text-contract="runtime-separator"]');
    expect(separators).toHaveLength(1);
    const separator = separators[0];
    expect(separator.getAttribute("aria-hidden")).toBe("true");
    expect(separator.getAttribute("viewBox")).toBe(HERO_INTEMPOREL_MOBILE_SEPARATOR_GEOMETRY.viewBox);
    expect(separator.previousElementSibling?.textContent).toBe("1948 – 2023");
    expect(separator.nextElementSibling?.textContent).toBe("Toujours dans nos cœurs");
  });

  it("phrase absent: only the phrase node goes — the Dark separator stays, nothing is invented", () => {
    const { container } = renderHero({ skinVariant: "dark", hero: { ...FULL_HERO, shortPhrase: null } });
    const separator = container.querySelector('[data-hero-mobile-text-contract="runtime-separator"]');
    expect(separator).toBeTruthy();
    expect(separator?.nextElementSibling).toBeNull();
  });

  it.each(["light", "dark"] as const)("maps %s from its own native scene, never from the other variant", (variant) => {
    const m = HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT[variant];
    const [canvasW, canvasH] = m.canvasPx;
    const { container } = renderHero({ skinVariant: variant });
    const zone = container.querySelector('[class*="textZone"]') as HTMLElement;
    expect(zone.style.getPropertyValue("--mt-name-x")).toBe(`${(m.nameBox[0] / canvasW) * 100}%`);
    expect(zone.style.getPropertyValue("--mt-name-y1")).toBe(`${(m.nameBox[3] / canvasH) * 100}%`);
    expect(zone.style.getPropertyValue("--mt-dates-cy")).toBe(`${((m.datesBox[1] + m.datesBox[3]) / 2 / canvasH) * 100}%`);
    expect(zone.style.getPropertyValue("--mt-phrase-cy")).toBe(`${((m.phraseBox[1] + m.phraseBox[3]) / 2 / canvasH) * 100}%`);
    expect(zone.style.getPropertyValue("--mt-axis")).toBe(`${(m.axisX / canvasW) * 100}%`);
  });

  it("carries REV1's boxes (L7-F R03: light name/dates raised, dates widened) and corrected typography", () => {
    const c = HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT;
    expect(c.light.canvasPx).toEqual([941, 1672]);
    // L7-F R03 — name and dates 24 px above REV1, dates on the full column.
    expect(c.light.nameBox).toEqual([150, 984, 791, 1080]);
    expect(c.light.datesBox).toEqual([120, 1083, 821, 1107]);
    expect(c.light.separator.bbox).toEqual([346, 1134, 594, 1159]);
    expect(c.light.phraseBox).toEqual([145, 1174, 796, 1296]);
    expect(c.dark.canvasPx).toEqual([982, 1602]);
    expect(c.dark.nameBox).toEqual([155, 884, 827, 978]);
    expect(c.dark.datesBox).toEqual([130, 991, 852, 1017]);
    expect(c.dark.separator.bbox).toEqual([350, 1032, 632, 1062]);
    expect(c.dark.phraseBox).toEqual([150, 1082, 832, 1206]);
    expect(c.typography.name).toMatchObject({ vw: 10, normalMinVw: 7.6, extremeMinVw: 6.8, lineHeight: 0.95 });
    expect(c.typography.dates).toMatchObject({ vw: 3.25, lineHeight: 1.1 });
    expect(c.typography.phrase).toMatchObject({ vw: 5.15, lineHeight: 1.15, maxWidthVw: 72 });
  });

  it("applies the corrected sizes only below 960px", () => {
    expect(MOBILE_BLOCKS).toContain("font-size: 10cqw;");
    expect(MOBILE_BLOCKS).toContain("font-size: 3.25cqw;");
    expect(MOBILE_BLOCKS).toContain("font-size: 5.15cqw;");
    expect(MOBILE_BLOCKS).toContain("width: 72%;");
    expect(MOBILE_BLOCKS).toContain("container-type: inline-size;");
    const outside = CSS_SOURCE.split("@media (max-width: 959.98px)")[0];
    expect(outside).not.toMatch(/cqw/);
  });

  it("B02-L2 — no .contextLabel rule is left anywhere in the stylesheet", () => {
    expect(CSS_SOURCE).not.toMatch(/\.contextLabel/);
    expect(CSS_SOURCE).not.toMatch(/max-width:\s*959px/);
  });

  it("B02-L2 — the base rule keeps the label's former one-line box (13px × 1.2) as an empty spacer", () => {
    // A top-level rule (unindented — never inside a media block).
    expect(CSS_SOURCE).toMatch(/^\.textZone::before\s*\{\s*content:\s*"";\s*display:\s*block;\s*flex:\s*none;\s*height:\s*calc\(13px \* 1\.2\);\s*\}/m);
  });

  it("B02-L2 — below 960px the text contract reserves nothing (it never shows the label)", () => {
    expect(MOBILE_BLOCKS).toMatch(/\.textZone::before\s*\{\s*display:\s*none;\s*\}/);
  });

  it("Desktop keeps the label's structural space (18px line box + existing 0.5em gap) without its text", () => {
    const desktopBlocks = CSS_SOURCE.split("@media (min-width: 960px)").slice(1).join("\n");
    // HERO_INTEMPOREL_TYPOGRAPHY.contextLabel: 15px × 1.2 line-height = the historical label line box.
    expect(HERO_INTEMPOREL_TYPOGRAPHY.contextLabel.desktopPx * HERO_INTEMPOREL_TYPOGRAPHY.contextLabel.lineHeight).toBe(18);
    expect(desktopBlocks).toMatch(/\.textZone::before\s*\{\s*height:\s*calc\(15px \* 1\.2\);\s*\}/);
  });

  it("the runtime separator is laid out nowhere at or above 960px", () => {
    expect(CSS_SOURCE).toMatch(/^\.mobileSeparator\s*\{\s*display:\s*none;\s*\}/m);
  });
});

/**
 * Hero photo alignment (QG/PO decision) — below the 960px Desktop breakpoint
 * the photo is always placed by a Mobile photo runtime (projective, tilted
 * with the Polaroid), never by the legacy axis-aligned `photoWindow`, in
 * Light as in Dark. Desktop (>= 960px) is untouched. Source-level contracts;
 * the real-browser geometry is QA'd with captures, not here.
 */
describe("HeroIntemporel — photo alignment below 960px (Light and Dark)", () => {
  const CSS = readFileSync(path.resolve(import.meta.dirname, "HeroIntemporel.module.css"), "utf8")
    .replace(/\r\n/g, "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const SUB_DESKTOP = "@media (max-width: 959.98px)";
  const SUB_DESKTOP_BLOCKS = CSS.split(SUB_DESKTOP).slice(1).join("\n");
  const RUNTIME_DIR = path.resolve(import.meta.dirname, "../../../public/assets/hero/intemporel/runtime");

  it("no rule is scoped to the former 320–430px band any more", () => {
    expect(CSS).not.toContain("(min-width: 320px) and (max-width: 430px)");
  });

  it("the Light photo runtime, the Dark photo runtime and the text contract share the sub-960px band", () => {
    expect(CSS.split(SUB_DESKTOP).length - 1).toBe(3);
    expect(SUB_DESKTOP).toBe(`@media (max-width: ${HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX - 0.02}px)`);
  });

  it.each(["light", "dark"] as const)("%s: the legacy axis-aligned window and mobile master are hidden below 960px", (variant) => {
    const scope = `[data-heritage-skin="intemporel"][data-heritage-skin-variant="${variant}"]`;
    expect(SUB_DESKTOP_BLOCKS).toContain(`${scope} .photoWindow,\n  ${scope} .masterResponsive {\n    display: none;\n  }`);
  });

  it("Light shows its projected photo and clean plate below 960px; Dark its projected photo and overlay", () => {
    expect(SUB_DESKTOP_BLOCKS).toMatch(/\[data-heritage-skin-variant="light"\] \.mobileLightPhotoRuntime,\s*\[data-heritage-skin="intemporel"\]\[data-heritage-skin-variant="light"\] \.mobileLightRuntimePlate\s*\{\s*display:\s*block;/);
    expect(SUB_DESKTOP_BLOCKS).toMatch(/\[data-heritage-skin-variant="dark"\] \.mobileDarkPhotoRuntime,\s*\[data-heritage-skin="intemporel"\]\[data-heritage-skin-variant="dark"\] \.mobileDarkRuntimeOverlay\s*\{\s*display:\s*block;/);
  });

  it("Dark keeps its 982×1602 scene ratio below 960px", () => {
    expect(SUB_DESKTOP_BLOCKS).toMatch(/\[data-heritage-skin-variant="dark"\] \.hero\s*\{\s*aspect-ratio:\s*982 \/ 1602;\s*\}/);
  });

  it("the Desktop runtimes still start exactly at the 960px breakpoint", () => {
    expect(HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX).toBe(960);
    expect(CSS).toContain("@media (min-width: 960px)");
  });

  it.each(["light", "dark"] as const)("%s: the name-fitting engine follows the same sub-960px band", (variant) => {
    const queries: string[] = [];
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: (query: string) => {
        queries.push(query);
        return {
          matches: false,
          media: query,
          onchange: null,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
          dispatchEvent: () => false,
        } as MediaQueryList;
      },
    });
    try {
      renderHero({ skinVariant: variant });
    } finally {
      Reflect.deleteProperty(window, "matchMedia");
    }
    expect(queries).toContain("(max-width: 959.98px)");
    expect(queries.some((q) => q.includes("max-width: 430px"))).toBe(false);
  });

  it("Light uses the validated V2 plate and Desktop overlay, the V1 files stay on disk", () => {
    expect(HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME.plateSrc).toMatch(/HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_PLATE_RUNTIME_CLEAN_V2\.png$/);
    expect(HERO_INTEMPOREL_DESKTOP_LIGHT_PHOTO_RUNTIME.overlaySrc).toMatch(/HERO_INTEMPOREL_DESKTOP_LIGHT_ALPHA_RUNTIME_ASSET_V2\.png$/);
    expect(HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_RUNTIME.maskSrc).toMatch(/_MASK_RUNTIME_CLEAN_V1\.png$/);
    for (const v1 of [
      "HERO_INTEMPOREL_MOBILE_LIGHT_PHOTO_PLATE_RUNTIME_CLEAN_V1.png",
      "HERO_INTEMPOREL_DESKTOP_LIGHT_ALPHA_RUNTIME_ASSET_V1(1).png",
    ]) {
      expect(existsSync(path.join(RUNTIME_DIR, v1))).toBe(true);
    }
  });

  it("Dark keeps its authoritative overlays byte-for-byte (no Dark asset swapped)", () => {
    expect(HERO_INTEMPOREL_MOBILE_DARK_PHOTO_RUNTIME.overlaySha256).toBe("aab7752aad7d707a0db4c46cef344d852b32dfd86ee3dcfa4eeac1e09c1a36c0");
    expect(HERO_INTEMPOREL_DESKTOP_DARK_PHOTO_RUNTIME.overlaySha256).toBe("9e8419e9446838367210893897f1f02434e30a34e61f1231f04634d95a2d2f8b");
  });
});

/**
 * Correctif cadre Polaroid Desktop Light : les usures du cadre de l'overlay
 * V2 sont des pixels totalement transparents hors de la fenêtre photo. Le
 * Hero Light Desktop doit donc porter son propre fond ivoire, sinon la pile
 * de cartes sombre (#0d0b09) apparaît en taches noires dans l'aperçu et sur
 * la page publique. Le Hero Dark, le Mobile et les assets restent inchangés.
 */
describe("HeroIntemporel — fond ivoire sous le cadre Polaroid Desktop Light", () => {
  const CSS_RULES_ONLY = readFileSync(path.resolve(import.meta.dirname, "HeroIntemporel.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const LIGHT_HERO_BG = /\[data-heritage-skin="intemporel"\]\[data-heritage-skin-variant="light"\] \.hero \{\s*background-color: var\(--heritage-surface-page, #f6f1e7\);\s*\}/;

  function mediaBlocks(source: string): { query: string; body: string }[] {
    const blocks: { query: string; body: string }[] = [];
    const re = /@media\s*([^{]+)\{/g;
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
      let depth = 1;
      let index = re.lastIndex;
      while (depth > 0 && index < source.length) {
        if (source[index] === "{") depth += 1;
        if (source[index] === "}") depth -= 1;
        index += 1;
      }
      blocks.push({ query: match[1].trim(), body: source.slice(re.lastIndex, index - 1) });
    }
    return blocks;
  }

  it("le fond ivoire existe exactement une fois, dans le seul bloc Desktop (min-width: 960px)", () => {
    expect(CSS_RULES_ONLY.match(new RegExp(LIGHT_HERO_BG.source, "g"))).toHaveLength(1);
    const owners = mediaBlocks(CSS_RULES_ONLY).filter((block) => LIGHT_HERO_BG.test(block.body));
    expect(owners).toHaveLength(1);
    expect(owners[0].query).toBe("(min-width: 960px)");
  });

  it("aucun fond n'est ajouté au Hero Dark", () => {
    expect(CSS_RULES_ONLY).not.toMatch(/\[data-heritage-skin-variant="dark"\] \.hero \{[^}]*background/);
  });

  it("le jeton --heritage-surface-page vaut bien l'ivoire de repli #f6f1e7", () => {
    const primitives = readFileSync(path.resolve(import.meta.dirname, "../../../styles/tokens/primitives.css"), "utf8");
    const semantic = readFileSync(path.resolve(import.meta.dirname, "../../../styles/tokens/semantic.css"), "utf8");
    expect(primitives).toMatch(/--heritage-color-cream-100:\s*#f6f1e7;/);
    expect(semantic).toMatch(/--heritage-surface-page:\s*var\(--heritage-color-cream-100\);/);
  });

  it("l'overlay Desktop Light reste l'asset Studio d'origine, octet pour octet", () => {
    expect(HERO_INTEMPOREL_DESKTOP_LIGHT_PHOTO_RUNTIME.overlaySha256).toBe("6a614a9db6367eb7a9ad11a353df167504140b3d16455bd31615315382b86651");
  });
});

describe("13-L2 — dézoom Intemporel : marge basse du Polaroid", () => {
  function margins(container: HTMLElement) {
    return [...container.querySelectorAll<HTMLElement>("span[aria-hidden='true']")]
      .filter((span) => span.style.background !== "");
  }

  for (const skinVariant of ["light", "dark"] as const) {
    it(`${skinVariant} : sous le zoom 1, la photo reste en haut et la marge papier comble le bas, dans chaque couche`, () => {
      const { container } = renderHero({
        skinVariant,
        hero: { ...FULL_HERO, photo: { mediaId: MEDIA_ID, crop: { focalX: 0.5, focalY: 0.5, zoom: 0.85 } } },
      });
      const layers = margins(container);
      // La fenêtre de base + les couches runtime Mobile et Desktop de la variante.
      expect(layers.length).toBeGreaterThanOrEqual(3);
      for (const layer of layers) expect(layer.style.background.toLowerCase()).toMatch(/#faeedf|rgb\(250, 238, 223\)/);
      const photos = [...container.querySelectorAll<HTMLImageElement>("img[src='https://storage.test/signed/reveal']")];
      expect(photos.length).toBe(layers.length);
      for (const img of photos) {
        expect(img.style.top).toBe("0%");
        expect(parseFloat(img.style.height)).toBeCloseTo(85, 6);
      }
    });

    it(`${skinVariant} : un cadrage historique (zoom ≥ 1) n'a aucune marge — rendu inchangé`, () => {
      const { container } = renderHero({ skinVariant });
      expect(margins(container)).toHaveLength(0);
    });
  }
});
