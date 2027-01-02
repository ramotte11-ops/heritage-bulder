// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { drawnMaster } from "@/lib/memorial/decor/drawn-master";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { A13_ALBUM_MOBILE_MATERIALS as MAT } from "@/config/album-a13-mobile-light";
import type { CaptionMeasurer } from "@/lib/memorial/gallery/caption-layout";
import { layoutAlbumMobile } from "@/lib/memorial/album/album-mobile-layout";
import { albumMobileFixture } from "@/lib/memorial/album/album-mobile-pilot-fixtures";
import { A13_ALBUM_MOBILE_DARK_MATERIALS as DARK } from "@/config/album-a13-mobile-dark-material";

/**
 * A13 Full Album Mobile Light — render contracts only (materials, family
 * order, depth, controls, lazy loading). Pixels, seams and reachability are
 * proven in the browser pilot (`/pilot/a13-album-mobile-light`).
 */

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "v-cormorant", className: "" }),
  La_Belle_Aurore: () => ({ variable: "v-aurore", className: "" }),
  Playfair_Display: () => ({ variable: "v-playfair", className: "" }),
  Inter: () => ({ variable: "v-inter", className: "" }),
  EB_Garamond: () => ({ variable: "v-eb", className: "" }),
}));

const { AlbumMobileTable } = await import("./AlbumMobileTable");

afterEach(cleanup);

const fake: CaptionMeasurer = {
  measure: (t) => ({ width: t.length * 11.5, actualBoundingBoxLeft: 0, actualBoundingBoxRight: t.length * 11.5, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 8 }),
  fontAscent: 22,
  fontDescent: 8,
};

function tableFor(n: number, captions: "aucune" | "32" = "32") {
  const fx = albumMobileFixture(n, "natural-mix", captions);
  const layout = layoutAlbumMobile(fx, fake, 390);
  const media = fx.map((m, i) => ({ mediaId: m.mediaId, src: `/p/${i}.jpg`, alt: `Souvenir ${i + 1}` }));
  return { layout, media };
}

describe("AlbumMobileTable", () => {
  it("materials: the TOP once at 0, then BODY tiles faded in over 112 then 64 source px; the Master is never drawn", () => {
    const { layout, media } = tableFor(40);
    const { container } = render(<AlbumMobileTable layout={layout} media={media} language="fr" />);
    const tiles = [...container.querySelectorAll<HTMLImageElement>("[data-material]")];
    expect(tiles.map((t) => t.dataset.material)).toEqual(["top", ...Array(tiles.length - 1).fill("body")]);
    expect(drawnMaster(tiles[0])).toBe(MAT.top.src);
    expect(tiles.slice(1).every((t) => drawnMaster(t) === MAT.body.src)).toBe(true);
    expect(tiles.map((t) => Number(t.dataset.materialFade))).toEqual([0, 112, ...Array(tiles.length - 2).fill(64)]);
    expect(tiles[0].style.top).toBe("calc(0 * var(--k))");
    expect(tiles[1].style.top).toBe(`calc(${1536 - 112} * var(--k))`);
    expect(tiles.every((t) => t.style.height === "calc(1536 * var(--k))")).toBe(true);
    expect(tiles[0].style.maskImage).toBe("");
    expect(tiles[1].style.maskImage).toBe("linear-gradient(to bottom, transparent 0, #000 calc(112 * var(--k)))");
    expect(container.innerHTML).not.toMatch(/MASTER/i);
    const canvas = container.querySelector<HTMLElement>("[data-album-mobile-canvas]")!;
    expect(canvas.style.height).toBe(`calc(${layout.height} * var(--k))`);
  });

  it("every memory once, in family order, as a button opening its own memory; depth = z-index only; later groups lazy", () => {
    const { layout, media } = tableFor(11);
    const onActivate = vi.fn();
    const { container } = render(<AlbumMobileTable layout={layout} media={media} language="fr" onActivate={onActivate} />);
    const slots = [...container.querySelectorAll<HTMLElement>("[data-slot-id]")];
    expect(slots.map((s) => Number(s.dataset.mediaIndex))).toEqual(layout.prints.map((_, i) => i));
    slots.forEach((s, i) => expect(s.style.zIndex).toBe(String(layout.prints[i].slot.zIndex)));
    const buttons = [...container.querySelectorAll<HTMLElement>("[data-print][role=button]")];
    expect(buttons).toHaveLength(11);
    fireEvent.click(buttons[4]);
    fireEvent.keyDown(buttons[7], { key: "Enter" });
    fireEvent.keyDown(buttons[9], { key: " " });
    expect(onActivate.mock.calls).toEqual([
      [media[4].mediaId, 4],
      [media[7].mediaId, 7],
      [media[9].mediaId, 9],
    ]);
    const photos = [...container.querySelectorAll<HTMLImageElement>("[data-print] img")];
    expect(photos.slice(0, 3).every((p) => p.getAttribute("loading") === "eager")).toBe(true);
    expect(photos.slice(3).every((p) => p.getAttribute("loading") === "lazy")).toBe(true);
    expect(container.querySelector("section")!.getAttribute("aria-label")).toBe("Album de souvenirs");
    expect([...container.querySelectorAll("[data-album-group]")].map((g) => g.getAttribute("data-album-grammar"))).toEqual(["TOP3", "PAIR_A", "PAIR_B", "PAIR_A", "PAIR_B"]);
  });

  it("the caption band is drawn grown downward (window untouched); a print without caption is named by its position", () => {
    const withCap = tableFor(7, "32");
    const without = tableFor(7, "aucune");
    const a = render(<AlbumMobileTable layout={withCap.layout} media={withCap.media} language="en" onActivate={() => {}} />);
    const b = render(<AlbumMobileTable layout={without.layout} media={without.media} language="en" onActivate={() => {}} />);
    const win = (c: HTMLElement) => [...c.querySelectorAll<HTMLElement>("[data-print] > div:last-of-type")].map((d) => d.getAttribute("style"));
    expect(win(a.container)).toEqual(win(b.container));
    expect(b.container.querySelector("[data-print]")!.getAttribute("aria-label")).toBe("Memory 1 of 7");
    expect(a.container.querySelectorAll("[data-testid^=caption-]").length).toBe(7);
  });
});

/** Geometry-only serialisation: every attribute and inline style minus the material (theme marker, tile sources, Dark per-print properties). */
function geometryDom(root: HTMLElement) {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.removeAttribute("data-a13-theme");
  clone.querySelectorAll("*").forEach((el) => {
    if (el.hasAttribute("data-material")) el.removeAttribute("src");
    if (el.matches("picture > source")) el.removeAttribute("srcset");
    const st = (el as HTMLElement).style;
    if (st) for (const name of [...st].filter((n) => n.startsWith("--a13-dark-"))) st.removeProperty(name);
  });
  return clone.outerHTML;
}

describe("Full Album Mobile Dark — the same table, Dark materials only", () => {
  it("Dark renders the Light geometry DOM byte for byte for short and long Albums (material only differs)", () => {
    for (const n of [7, 11, 40]) {
      const { layout, media } = tableFor(n);
      const light = render(<AlbumMobileTable layout={layout} media={media} language="fr" />);
      const lightRoot = light.getByTestId("album-memory-table");
      const lightDom = geometryDom(lightRoot);
      const lightHtml = lightRoot.outerHTML;
      light.unmount();
      const explicit = render(<AlbumMobileTable layout={layout} media={media} language="fr" theme="light" />);
      expect(explicit.getByTestId("album-memory-table").outerHTML, `n=${n}`).toBe(lightHtml);
      expect(lightHtml).not.toContain("data-a13-theme");
      explicit.unmount();
      const dark = render(<AlbumMobileTable layout={layout} media={media} language="fr" theme="dark" />);
      const root = dark.getByTestId("album-memory-table");
      expect(geometryDom(root), `n=${n}`).toBe(lightDom);
      expect(root.dataset.a13Theme).toBe("dark");
      dark.unmount();
    }
  });

  it("the Studio Dark TOP once, the Dark BODY stacked below with the Light crossfades; every print carries the Dark material", () => {
    const { layout, media } = tableFor(40);
    const { container } = render(<AlbumMobileTable layout={layout} media={media} language="fr" theme="dark" />);
    const tiles = [...container.querySelectorAll<HTMLImageElement>("[data-material]")];
    expect(tiles.map((t) => t.dataset.material)).toEqual(["top", ...Array(tiles.length - 1).fill("body")]);
    expect(drawnMaster(tiles[0])).toBe(DARK.top.src);
    expect(tiles.slice(1).every((t) => drawnMaster(t) === DARK.body.src)).toBe(true);
    expect(tiles.map((t) => Number(t.dataset.materialFade))).toEqual([0, 112, ...Array(tiles.length - 2).fill(64)]);
    expect([DARK.top.width, DARK.top.height, DARK.body.width, DARK.body.height]).toEqual([MAT.top.width, MAT.top.height, MAT.body.width, MAT.body.height]);
    expect(container.innerHTML).not.toContain(MAT.top.src);
    expect(container.innerHTML).not.toContain(MAT.body.src);
    const prints = [...container.querySelectorAll<HTMLElement>("figure[data-print]")];
    expect(prints).toHaveLength(40);
    for (const el of prints) expect(el.style.getPropertyValue("--a13-dark-paper")).toMatch(/^#[0-9A-F]{6}$/);
  });
});


describe("Recette Builder V1 — « Galerie de souvenirs » (withTitle)", () => {
  it("absent by default: no title, no shift layer, the layout's own materials", () => {
    const { layout, media } = tableFor(12);
    const { container } = render(<AlbumMobileTable layout={layout} media={media} language="fr" />);
    expect(container.querySelector("h2")).toBeNull();
    expect(container.querySelector("[data-album-shift]")).toBeNull();
    expect(container.querySelectorAll("[data-material]")).toHaveLength(layout.materials.length);
  });

  it("the title, the prints translated down, and the materials covering the taller page (Light and Dark)", () => {
    const { layout, media } = tableFor(12);
    for (const theme of ["light", "dark"] as const) {
      const { container } = render(<AlbumMobileTable layout={layout} media={media} language="fr" theme={theme} withTitle />);
      expect(container.querySelector("h2")!.textContent).toBe("Galerie de souvenirs");
      const canvas = container.querySelector<HTMLElement>("[data-album-title-offset]")!;
      const offset = Number(canvas.dataset.albumTitleOffset);
      expect(offset).toBeGreaterThan(0);
      const top = container.querySelector<HTMLElement>("[data-album-shift]")!.style.top;
      expect(Number(/calc\(([\d.]+) \* var\(--k\)\)/.exec(top)![1])).toBeCloseTo(offset, 2);
      const tiles = [...container.querySelectorAll<HTMLElement>("[data-material]")];
      const last = tiles.at(-1)!;
      expect(Number(last.dataset.materialY) + 1536).toBeGreaterThanOrEqual(layout.height + offset);
      expect(tiles[0].dataset.material).toBe("top");
      cleanup();
    }
  });
});
