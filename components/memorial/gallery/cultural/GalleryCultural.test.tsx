// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { ARTISTIC_CATALOGUE, artisticIdentity, galleryCompositionOf } from "@/config/artistic-catalogue";
import { GALLERY_COMPOSITIONS, GALLERY_GEOMETRY, GALLERY_TITLE, galleryGeometryOf, type GalleryComposition } from "@/config/gallery-compositions";
import type { CaptionMeasurer } from "@/lib/memorial/gallery/caption-layout";
import { maskFromRects } from "@/lib/memorial/gallery/title-glyph-mask";

/** 13-B.08 — the cultural Galleries: registry, shared positions, wiring.
 * Pixels are qualified in the browser. */
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});
const fake: CaptionMeasurer = {
  measure: (t) => ({ width: t.length * 11.5, actualBoundingBoxLeft: 0, actualBoundingBoxRight: t.length * 11.5, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 8 }),
  fontAscent: 22,
  fontDescent: 8,
};
const { x, title, subtitle } = GALLERY_TITLE.epure.desktop;
const MASK = maskFromRects([
  { x0: x - 470, y0: title.baseline - 52, x1: x + 470, y1: title.baseline + 3 },
  { x0: x - 430, y0: subtitle.baseline - 38, x1: x + 430, y1: subtitle.baseline + 16 },
]);
const FONT = { measurer: fake, fontFamily: "La Belle Aurore", fontCheck: true, faces: [] };
vi.mock("@/lib/memorial/gallery/use-caption-measurer", () => ({ useCaptionMeasurer: () => FONT }));
vi.mock("@/lib/memorial/gallery/title-glyph-mask", async (orig) => ({
  ...(await orig<typeof import("@/lib/memorial/gallery/title-glyph-mask")>()),
  measureTitleGlyphMask: async () => ({ mask: MASK, fontsChecked: true }),
}));

const { GalleryIntemporel } = await import("../GalleryIntemporel");
const { runDesktopGallery } = await import("@/lib/memorial/gallery/gallery-desktop-runtime");
const { runMobileGallery } = await import("@/lib/memorial/gallery/gallery-mobile-runtime");
const { a13FamilyFixture } = await import("@/lib/memorial/a13-desktop-flow-fixtures");

let width = 1670;
const nativeRect = HTMLElement.prototype.getBoundingClientRect;
HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
  if (!this.matches("[data-memorial-gallery], [data-testid=a13-mobile-gallery], [data-testid=a13-mobile-full-album]")) return nativeRect.call(this);
  return { x: 0, y: 0, left: 0, top: 0, width, height: 0, right: width, bottom: 0, toJSON: () => ({}) } as DOMRect;
};
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
window.scrollTo = vi.fn() as never;
afterEach(cleanup);

type Id = keyof typeof GALLERY_COMPOSITIONS;
const IDS = Object.keys(GALLERY_COMPOSITIONS) as Id[];
const CULTURAL = ARTISTIC_CATALOGUE.filter((entry) => entry.universe !== "universel");
const files = (c: GalleryComposition, format: "mobile" | "desktop") => [c.paper[format].master, c.paper[format].band].flatMap(({ avif, webp }) => [avif, webp]);

describe("registry", () => {
  it("one composition per cultural identity, in the ambiance of its mock-up, with its own files", () => {
    expect(IDS).toHaveLength(10);
    for (const entry of CULTURAL) {
      const composition: GalleryComposition = GALLERY_COMPOSITIONS[entry.id as Id];
      expect(composition.id).toBe(entry.id);
      expect(composition.collection).toBe(entry.collection);
      expect(composition.variant).toBe(entry.collection === "epure" ? "light" : "dark");
      const own = [...files(composition, "mobile"), ...files(composition, "desktop")];
      expect(new Set(own).size).toBe(8);
      for (const src of own) {
        expect(src).toContain(`-${entry.collection}-${entry.universe}-gallery-`);
        expect(existsSync(join(process.cwd(), "public", src)), src).toBe(true);
      }
    }
  });

  it("served to its own identity, never to a universal tribute", () => {
    for (const entry of ARTISTIC_CATALOGUE) {
      expect(galleryCompositionOf(artisticIdentity(entry.id))).toBe((GALLERY_COMPOSITIONS as Record<string, GalleryComposition>)[entry.id] ?? null);
    }
  });
});

describe("the positions shared by the five universes", () => {
  const RATIOS = { p: [1200, 1600], l: [1600, 1200], s: [1400, 1400], n: [1080, 1920], w: [1920, 1080], o: [2700, 900] } as const;
  const family = (shape: string, captioned: boolean) =>
    [...shape].map((k) => ({ width: RATIOS[k as "p"][0], height: RATIOS[k as "p"][1], focal: null, caption: captioned ? "Tous deux sur la colline, 1982" : null }));

  it.each(["intemporel", "epure"] as const)("%s: six and more, every ratio, with and without captions: whole, in order, every caption readable on Desktop", (collection) => {
    for (const shape of ["pppppp", "llllll", "ssssss", "nwnwnw", "oploplop", "lnpslnps"]) for (const captioned of [false, true]) {
      const media = family(shape, captioned);
      const geometry = galleryGeometryOf(collection, media);
      const desktop = runDesktopGallery(media, (m) => m.caption, fake, MASK, geometry.desktop);
      expect(desktop.status, shape).toBe("PASS");
      const mobile = runMobileGallery({ media, captionOf: (m) => m.caption, measurer: fake, stageWidth: 390, geometry: geometry.mobile });
      expect(mobile.status, shape).toBe("PASS");
      for (const run of [desktop, mobile]) {
        expect(run.entries.map((e) => e.mediaIndex).sort()).toEqual([0, 1, 2, 3, 4, 5]);
        expect(run.hasCta).toBe(media.length > 6);
      }
      // Desktop: every paper is whole between the title and the foot of the scene.
      for (const { slot, layout: { outer: o } } of desktop.entries) {
        const a = (slot.rotationDeg * Math.PI) / 180;
        const ys = [o.x, o.x + o.width].flatMap((px) => [o.y, o.y + o.height].map((py) => slot.center.y + px * Math.sin(a) + py * Math.cos(a)));
        expect(Math.min(...ys), `${shape} ${slot.slotId}`).toBeGreaterThan(225);
        expect(Math.max(...ys), `${shape} ${slot.slotId}`).toBeLessThan(930);
      }
    }
  });

  it("captions space the prints, a landscape first is centred, and only the first six count", () => {
    const G = GALLERY_GEOMETRY.epure;
    expect(galleryGeometryOf("epure", family("pppppp", false))).toBe(G.plain.tall);
    expect(galleryGeometryOf("epure", family("sppppp", false))).toBe(G.plain.upright);
    expect(galleryGeometryOf("epure", family("lppppp", true))).toBe(G.captioned.wide);
    expect(galleryGeometryOf("epure", [...family("pppppp", false), ...family("p", true)])).toBe(G.plain.tall);
  });
});

describe("rendering", () => {
  async function mount(id: Id | null, n: number, at: number) {
    width = at;
    const composition: GalleryComposition | undefined = id ? GALLERY_COMPOSITIONS[id] : undefined;
    const epure = id?.startsWith("epure");
    const media = a13FamilyFixture(n, "mixte");
    const { container } = render(
      <GalleryIntemporel media={media} theme={composition?.variant ?? "light"} title="Souvenirs de famille" subtitle="Les instants" language="fr" {...(epure ? { collection: "epure" as const } : {})} composition={composition} />,
    );
    await waitFor(() => expect(container.querySelector("[data-gallery-outcome=resolved]")).not.toBeNull(), { timeout: 60000 });
    return { container, media };
  }

  it.each(IDS)("%s: its own decor for the format on screen, nothing of another identity, the family's photographs untouched", async (id) => {
    for (const [at, format, other] of [[1670, "desktop", "mobile"], [390, "mobile", "desktop"]] as const) {
      const { container, media } = await mount(id, 7, at);
      const html = container.innerHTML;
      const composition: GalleryComposition = GALLERY_COMPOSITIONS[id];
      expect(html).toContain(composition.paper[format].master.avif);
      expect(html).not.toContain(composition.paper[other].master.avif);
      const decor = [...html.matchAll(/\/assets\/[^"')&]+/g)].map((m) => m[0]);
      for (const src of decor) expect([...files(composition, format), composition.collection === "intemporel" ? composition.polaroid : ""], src).toContain(src);
      const shown = [...container.querySelectorAll<HTMLImageElement>("[data-print] img")].map((img) => img.getAttribute("src"));
      for (const m of media.slice(0, 6)) expect(shown).toContain(m.src);
      expect(container.querySelector("[data-gallery-title] h2")!.textContent).toBe("Souvenirs de famille");
      cleanup();
    }
  });

  it("the Album keeps every photograph on the identity's decor; the universal Gallery has none of it", async () => {
    const { container } = await mount("intemporel-juif", 14, 1670);
    fireEvent.click(container.querySelector("[data-testid=cta-7plus]")!);
    const page = document.querySelector("[data-memorial-gallery-page]")!;
    expect(page.querySelectorAll("[data-print][role=button]")).toHaveLength(14);
    expect(page.querySelector("[data-gallery-ground=intemporel-juif]")).not.toBeNull();
    cleanup();
    const universal = await mount(null, 7, 1670);
    expect(universal.container.innerHTML).not.toMatch(/data-gallery-(ground|identity|title)|data-aged-print|cultures/);
  });
});
