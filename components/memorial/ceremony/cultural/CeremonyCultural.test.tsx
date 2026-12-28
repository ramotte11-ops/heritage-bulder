// @vitest-environment jsdom
import { existsSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CeremonyContent } from "@/types/ceremony";
import { ARTISTIC_CATALOGUE, artisticIdentity, ceremonyCompositionOf } from "@/config/artistic-catalogue";
import {
  CEREMONY_CELLS,
  CEREMONY_COMPOSITIONS,
  CEREMONY_CULTURAL_MEASURES,
  ceremonyCulturalVars,
  closingBaseline,
} from "@/config/ceremony-compositions";
import { ceremonyMapUrl } from "../v2/format";
import { CEREMONY_V2_PILOT_CASES } from "../v2/pilot-fixtures";

/** 13-B.05 — the ten cultural Cérémonies (× Mobile, Desktop): state and
 * wiring contracts. Pixels are qualified in the browser. */
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { CeremonyEpure } = await import("../epure/CeremonyEpure");
const { CeremonyV2 } = await import("../v2/CeremonyV2");

afterEach(cleanup);

const CULTURAL = ARTISTIC_CATALOGUE.filter((entry) => entry.universe !== "universel");
const IDS = CULTURAL.map((entry) => entry.id);
type Id = (typeof IDS)[number];

const EMPTY: CeremonyContent = { date: null, time: null, venueName: null, address: null, access: null, note: null };
const FULL: CeremonyContent = {
  date: "2026-11-14",
  time: "18:30",
  venueName: "Salle des Tilleuls",
  address: "38 rue de Cléry\nParis",
  access: "Accès par la cour.",
  note: "Merci de venir en couleurs.",
  programme: [
    { id: "m1", time: "18:00", label: "Accueil", detail: "Au jardin" },
    { id: "m2", time: null, label: "Lecture", detail: null },
  ],
};

function ceremony(id: Id, content = FULL, language: "fr" | "en" | "es" = "fr", headingLevel?: "section") {
  const identity = artisticIdentity(id);
  const props = { ceremony: content, language, headingLevel, composition: ceremonyCompositionOf(identity) };
  return identity.collection === "epure" ? <CeremonyEpure {...props} skinVariant="light" /> : <CeremonyV2 {...props} skinVariant="dark" />;
}
const cards = (root: HTMLElement) => [...root.querySelectorAll("[data-card]")].map((node) => node.getAttribute("data-card"));

describe("registry: one composition per cultural identity", () => {
  it("ten identities, each with its own papers and ornaments, none for the universal ones", () => {
    expect(CULTURAL).toHaveLength(10);
    const files = CULTURAL.flatMap((entry) => {
      const composition = ceremonyCompositionOf(entry)!;
      expect(composition.id).toBe(entry.id);
      expect(composition.collection).toBe(entry.collection);
      expect(entry.ambiances).toEqual([composition.variant]);
      return (["mobile", "desktop"] as const).flatMap((format) => [
        composition.paper[format].master.avif, composition.paper[format].master.webp,
        composition.paper[format].band.avif, composition.paper[format].band.webp,
        composition.sprites[format],
      ]);
    });
    expect(new Set(files).size).toBe(100);
    for (const entry of CULTURAL) for (const src of [ceremonyCompositionOf(entry)!.sprites.mobile, ceremonyCompositionOf(entry)!.paper.desktop.master.avif])
      expect(src).toContain(`-${entry.collection}-${entry.universe}-ceremonie-`);
    for (const src of files) {
      expect(src).toMatch(/^\/assets\/fingerprinted\/[0-9a-f]{64}-/);
      expect(existsSync(join(process.cwd(), "public", src)), src).toBe(true);
    }
    for (const id of ["intemporel-universel", "epure-universel"] as const) expect(ceremonyCompositionOf(artisticIdentity(id))).toBeNull();
    expect(Object.keys(CEREMONY_COMPOSITIONS)).toHaveLength(10);
  });

  it("the reference sheet fits its canvas, and every length is a number", () => {
    for (const collection of ["intemporel", "epure"] as const) {
      for (const format of ["mobile", "desktop"] as const) {
        const measures = CEREMONY_CULTURAL_MEASURES[collection][format];
        expect(closingBaseline(measures)).toBeLessThan(measures.canvasHeight - 60);
        const { left, width, columnGap } = measures.cards;
        const right = left + width + (columnGap > 0 ? columnGap + width : 0);
        expect(left).toBeGreaterThan(50);
        expect(right).toBeLessThan((format === "mobile" ? 941 : 1670) - 50);
        expect(CEREMONY_CELLS[collection][format].slice(0, 4)).toEqual(["dateTime", "place", "programme", "practical"]);
      }
      for (const [key, value] of Object.entries(ceremonyCulturalVars(collection))) expect(Number.isFinite(value), key).toBe(true);
    }
  });
});

describe("the shared sheet: family texts only, same rules as the universal ceremony", () => {
  it.each(IDS)("%s: cartouches, headings, link, language and scope", (id) => {
    const { container, getByTestId } = render(ceremony(id));
    const section = getByTestId("ceremony-cultural");
    expect(section.dataset.composition).toBe(id);
    expect(section.closest(`[data-heritage-skin='${artisticIdentity(id).collection}']`)).not.toBeNull();
    expect(cards(container)).toEqual(["dateTime", "place", "programme", "practical"]);
    expect(container.querySelector("h1")!.textContent).toBe("Cérémonie");
    for (const value of [FULL.venueName!, FULL.address!, FULL.access!, FULL.note!, "Accueil", "Au jardin", "Lecture"]) expect(container.textContent).toContain(value);
    const link = container.querySelector("a")!;
    expect(link.getAttribute("href")).toBe(ceremonyMapUrl(FULL.venueName, FULL.address!));
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    // Nothing cultural is written, and no ornament is announced.
    expect(container.textContent).not.toMatch(/Paix|Mosquée|Synagogue|Église|Temple|Maison/);
    for (const node of container.querySelectorAll("[data-ornament]")) expect(node.getAttribute("aria-hidden")).toBe("true");
    cleanup();
    const english = render(ceremony(id, FULL, "en", "section")).container;
    expect(english.textContent).not.toContain("Cérémonie");
    expect(english.querySelector("h1")).toBeNull();
    expect(english.querySelectorAll("h3")).toHaveLength(4);
  });

  it.each(IDS)("%s: an absent field leaves no cartouche, link, time column or picto behind", (id) => {
    const of = (content: CeremonyContent) => {
      cleanup();
      return render(ceremony(id, content)).container;
    };
    const nothing = of(EMPTY);
    expect(cards(nothing)).toEqual([]);
    expect(nothing.querySelector("[data-ornament]:not([data-ornament='symbol']), a")).toBeNull();
    expect(cards(of({ ...EMPTY, time: "09:00" }))).toEqual(["dateTime"]);
    const venue = of({ ...EMPTY, venueName: "Un lieu" });
    expect(cards(venue)).toEqual(["place"]);
    expect(venue.querySelector("a")).toBeNull();
    expect(cards(of({ ...EMPTY, programme: [] }))).toEqual([]);
    expect(of({ ...EMPTY, programme: [{ id: "a", time: null, label: "Accueil", detail: null }] }).querySelector("ol")!.dataset.timed).toBe("false");
    expect(cards(of({ ...EMPTY, note: "Merci" }))).toEqual(["practical"]);
  });

  it("very long contents are shown whole, every moment included", () => {
    const { ceremony: long } = CEREMONY_V2_PILOT_CASES.find((entry) => entry.id === "long")!;
    for (const id of IDS) {
      const { container } = render(ceremony(id, long));
      for (const value of [long.venueName!, long.address!, long.access!, long.note!]) expect(container.textContent).toContain(value);
      expect([...container.querySelectorAll("[data-moment]")].map((node) => node.getAttribute("data-moment"))).toEqual(long.programme!.map((moment) => moment.id));
      cleanup();
    }
  });
});

describe("collections stay separate, the universal ceremonies untouched", () => {
  it("without a composition, no cultural attribute, paper or ornament", () => {
    for (const universal of [
      <CeremonyEpure key="e" ceremony={FULL} language="fr" skinVariant="light" />,
      <CeremonyV2 key="l" ceremony={FULL} language="fr" skinVariant="light" />,
      <CeremonyV2 key="d" ceremony={FULL} language="fr" skinVariant="dark" composition={null} />,
    ]) {
      expect(renderToStaticMarkup(universal)).not.toMatch(/data-composition|-(musulman|juif|chretien|indien|africain)-ceremonie-/);
    }
  });

  it("the family's words never depend on the universe", () => {
    const words = new Set(IDS.map((id) => {
      const text = render(ceremony(id)).container.textContent;
      cleanup();
      return text;
    }));
    expect(words.size).toBe(1);
  });
});
