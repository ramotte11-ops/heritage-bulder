// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import type { HeroContent } from "@/types/hero";
import type { DeathNoticeContent } from "@/types/death-notice";
import { ARTISTIC_CATALOGUE, artisticIdentity, deathNoticeCompositionOf } from "@/config/artistic-catalogue";
import {
  DEATH_NOTICE_CELLS,
  DEATH_NOTICE_COMPOSITIONS,
  DEATH_NOTICE_CULTURAL_ORDER,
  deathNoticeCulturalColumns,
} from "@/config/death-notice-compositions";
import { HERO_COMPOSITIONS } from "@/config/hero-compositions";
import { DEATH_NOTICE_V2_PILOT_CASES } from "../v2/pilot-fixtures";

/** 13-B.04 — the ten cultural Avis de décès (× Mobile, Desktop): state and
 * wiring contracts. Pixels are qualified in the browser. */
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { DeathNoticeEpure } = await import("../epure/DeathNoticeEpure");
const { DeathNoticeV2 } = await import("../v2/DeathNoticeV2");

afterEach(cleanup);

const HERO = {
  displayName: "Prénom Nom",
  birth: { precision: "year", year: 1948 },
  death: { precision: "year", year: 2023 },
  shortPhrase: null,
  photo: null,
} as HeroContent;
const FULL: DeathNoticeContent = {
  announcementText: "Une annonce de la famille.",
  precisions: { generalLocation: "Un lieu", familyMessage: "Un mot", thought: "Une pensée", quote: "Une citation", other: "Une précision" },
};
const CULTURAL = ARTISTIC_CATALOGUE.filter((entry) => entry.universe !== "universel");

function notice(id: (typeof CULTURAL)[number]["id"], deathNotice = FULL, hero = HERO, language: "fr" | "en" | "es" = "fr") {
  const identity = artisticIdentity(id);
  const props = { hero, deathNotice, language, composition: deathNoticeCompositionOf(identity) };
  return identity.collection === "epure" ? <DeathNoticeEpure {...props} skinVariant="light" /> : <DeathNoticeV2 {...props} skinVariant="dark" />;
}
const publicFile = (src: string) => join(process.cwd(), "public", src);

describe("registry: one composition per cultural identity", () => {
  it("ten identities, each with its own papers and ornaments, none for the universal ones", () => {
    expect(CULTURAL).toHaveLength(10);
    const files = CULTURAL.flatMap((entry) => {
      const composition = deathNoticeCompositionOf(entry)!;
      expect(composition.id).toContain(entry.id);
      expect(composition.collection).toBe(entry.collection);
      expect(entry.ambiances).toEqual([composition.variant]);
      return [
        ...(["mobile", "desktop"] as const).flatMap((format) => [
          composition.paper[format].master.avif, composition.paper[format].master.webp,
          composition.paper[format].band.avif, composition.paper[format].band.webp,
          composition.sprites[format].src,
        ]),
      ];
    });
    expect(new Set(files).size).toBe(100);
    for (const src of files) {
      expect(src).toMatch(/^\/assets\/fingerprinted\/[0-9a-f]+-/);
      expect(existsSync(publicFile(src)), src).toBe(true);
    }
    for (const id of ["intemporel-universel", "epure-universel"] as const) expect(deathNoticeCompositionOf(artisticIdentity(id))).toBeNull();
    expect(Object.keys(DEATH_NOTICE_COMPOSITIONS)).toHaveLength(10);
  });

  it("every ornament a format draws has its cell in the sprite", () => {
    const optional = { mobile: { intemporel: 7, epure: 6 }, desktop: { intemporel: 6, epure: 5 } } as const;
    for (const entry of CULTURAL) {
      const { collection, sprites } = deathNoticeCompositionOf(entry)!;
      for (const format of ["mobile", "desktop"] as const) expect(sprites[format].cells).toBe(optional[format][collection]);
      expect(DEATH_NOTICE_CELLS[collection].slice(0, 5)).toEqual(DEATH_NOTICE_CULTURAL_ORDER);
      expect(DEATH_NOTICE_CELLS[collection].at(-1)).toBe("title");
      expect(DEATH_NOTICE_CELLS[collection]).toHaveLength(sprites.mobile.cells);
    }
  });
});

describe("the shared sheet: family texts only, same rules as the universal notice", () => {
  it.each(CULTURAL.map((entry) => entry.id))("%s: fields, headings, language and scope", (id) => {
    const { container, getByTestId } = render(notice(id));
    const section = getByTestId("death-notice-cultural");
    expect(section.dataset.composition).toBe(deathNoticeCompositionOf(artisticIdentity(id))!.id);
    expect(section.closest(`[data-heritage-skin='${artisticIdentity(id).collection}']`)).not.toBeNull();
    expect(container.querySelector("h1")!.textContent).toBe("Avis de décès");
    expect([...container.querySelectorAll("[data-field]")].map((node) => node.getAttribute("data-field"))).toEqual([...DEATH_NOTICE_CULTURAL_ORDER]);
    for (const value of [HERO.displayName, FULL.announcementText, ...Object.values(FULL.precisions)]) expect(container.textContent).toContain(value);
    // The only drawn text is the family's and the interface's: nothing cultural is written.
    expect(container.textContent).not.toMatch(/Maison de la Paix|Mosquée|Synagogue|Église|Temple/);
    cleanup();
    expect(render(notice(id, FULL, HERO, "en")).container.textContent).not.toContain("Avis de décès");
  });

  it.each(CULTURAL.map((entry) => entry.id))("%s: absent precisions leave no label, rule or ornament behind", (id) => {
    const none = { ...FULL, precisions: { generalLocation: null, familyMessage: null, thought: null, quote: null, other: null } } as DeathNoticeContent;
    const empty = render(notice(id, none)).container;
    expect(empty.querySelector("[data-field],[data-row-rule],[data-column-rule]")).toBeNull();
    cleanup();
    const two = render(notice(id, { ...FULL, precisions: { ...none.precisions, thought: "a", other: "b" } } as DeathNoticeContent)).container;
    expect([...two.querySelectorAll("[data-field]")].map((node) => node.getAttribute("data-field"))).toEqual(["thought", "other"]);
    expect(two.querySelectorAll("[data-row-rule]")).toHaveLength(1);
  });

  it("a very long notice is shown whole: never cut, folded or summarised", () => {
    const long = DEATH_NOTICE_V2_PILOT_CASES.find((entry) => entry.id === "long")!;
    for (const { id } of CULTURAL) {
      const text = render(notice(id, long.deathNotice, long.hero)).container.textContent!.replace(/\s+/g, " ");
      expect(text).toContain(long.deathNotice.announcementText!.split(/\n+/).at(-1)!.trim().replace(/\s+/g, " "));
      cleanup();
    }
  });
});

describe("collections stay separate, the universal notice untouched", () => {
  it("without a composition, no cultural attribute, paper or ornament", () => {
    for (const universal of [
      <DeathNoticeEpure key="e" hero={HERO} deathNotice={FULL} language="fr" skinVariant="light" />,
      <DeathNoticeV2 key="i" hero={HERO} deathNotice={FULL} language="fr" skinVariant="dark" />,
    ]) {
      expect(renderToStaticMarkup(universal)).not.toMatch(/data-composition|-(musulman|juif|chretien|indien|africain)-avis-/);
    }
  });

  it("an inscription only where the art direction has one: Intemporel, hidden on Mobile", () => {
    const css = readFileSync(join(process.cwd(), "components/memorial/death-notice/cultural/DeathNoticeCultural.module.css"), "utf8");
    expect(css).toMatch(/\.inscription \{\s*display: none;/);
    for (const entry of CULTURAL) {
      const src = HERO_COMPOSITIONS[entry.id as keyof typeof HERO_COMPOSITIONS].inscription!.src;
      expect(renderToStaticMarkup(notice(entry.id)).includes(src), entry.id).toBe(entry.collection === "intemporel");
    }
  });
});

describe("deathNoticeCulturalColumns", () => {
  it("1 to 5 columns, centred, never overlapping, inside the canvas", () => {
    for (const collection of ["intemporel", "epure"] as const) {
      const five = deathNoticeCulturalColumns(collection, 5);
      const axis = five[2].center;
      for (let count = 1; count <= 5; count += 1) {
        const columns = deathNoticeCulturalColumns(collection, count);
        expect(columns.reduce((sum, column) => sum + column.center, 0) / count).toBeCloseTo(axis, 6);
        columns.forEach((column, index) => {
          expect(column.center - column.half).toBeGreaterThan(60);
          expect(column.center + column.half).toBeLessThan(1612);
          if (index > 0) expect(columns[index - 1].center + columns[index - 1].half).toBeLessThan(column.center - column.half);
        });
      }
      expect(deathNoticeCulturalColumns(collection, 0)).toEqual([]);
    }
  });
});
