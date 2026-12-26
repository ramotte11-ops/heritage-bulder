import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ARTISTIC_CATALOGUE,
  UNIVERSE_IDS,
  artisticAmbiance,
  artisticIdentity,
  artisticIdentityOf,
  offersStoredAmbianceChoice,
  shownAmbiance,
  storedArtisticIdentity,
  heroCompositionOf,
  isArtisticIdentityId,
  isOpenToFamilies,
} from "./artistic-catalogue";
import { HERO_COLLECTION_FONTS, HERO_COMPOSITIONS } from "./hero-compositions";
import { COLLECTION_IDS, COLLECTIONS } from "./skins";
import { COLLECTION_CARDS } from "@/components/builder/collection-cards";

const file = (src: string) => join(process.cwd(), "public", src);

describe("13-B.01 — artistic catalogue", () => {
  it("covers the V1 target once: 2 collections × 6 universes", () => {
    expect(ARTISTIC_CATALOGUE.map((entry) => entry.id)).toEqual(
      COLLECTION_IDS.flatMap((collection) => UNIVERSE_IDS.map((universe) => `${collection}-${universe}`)),
    );
    expect(ARTISTIC_CATALOGUE).toHaveLength(12);
  });

  it("opens only the two universal identities; the two Muslim ones are pilots, the rest planned", () => {
    const ids = (stage: string) => ARTISTIC_CATALOGUE.filter((entry) => entry.stage === stage).map((entry) => entry.id);
    expect(ARTISTIC_CATALOGUE.filter(isOpenToFamilies).map((entry) => entry.id)).toEqual(["intemporel-universel", "epure-universel"]);
    expect(ids("pilot")).toEqual(["intemporel-musulman", "epure-musulman"]);
    expect(ids("planned")).toHaveLength(8);
  });

  it("a planned identity exposes nothing to render or show", () => {
    for (const entry of ARTISTIC_CATALOGUE.filter((e) => e.stage === "planned")) {
      expect(entry).toMatchObject({ ambiances: [], thumbnail: null, heroRenderer: null, heroComposition: null });
    }
  });

  it("reads family and ambiances from COLLECTIONS, never a copy", () => {
    for (const entry of ARTISTIC_CATALOGUE) expect(entry.family).toBe(COLLECTIONS[entry.collection].family);
    expect(artisticIdentity("intemporel-universel").ambiances).toBe(COLLECTIONS.intemporel.variants);
    expect(artisticIdentity("intemporel-musulman").ambiances).toEqual(["dark"]);
    expect(artisticIdentity("epure-musulman").ambiances).toEqual(["light"]);
  });

  it("the choice screen's cards show the catalogue's own thumbnails", () => {
    for (const id of COLLECTION_IDS) expect(COLLECTION_CARDS[id].art).toBe(artisticIdentity(`${id}-universel`).thumbnail);
  });

  it("every thumbnail is a light file, distinct from the Hero's HD decors", () => {
    for (const { thumbnail } of ARTISTIC_CATALOGUE) {
      if (thumbnail === null) continue;
      for (const src of [thumbnail.avif, thumbnail.fallback]) {
        expect(statSync(file(src)).size).toBeLessThan(100_000);
        expect(src).toContain("collection-card-");
      }
    }
  });

  it("every decor of a composition exists in public/, and carries no demo portrait or text", () => {
    const sources = JSON.stringify(HERO_COMPOSITIONS).match(/\/assets\/[^"]+/g)!;
    expect(sources.length).toBeGreaterThan(10);
    for (const src of sources) {
      expect(existsSync(file(src)), src).toBe(true);
      expect(src).not.toMatch(/demo/);
    }
    expect(JSON.stringify(HERO_COMPOSITIONS)).not.toMatch(/Ahmed|Benali|1948|2023/);
  });

  it("one calligraphy for the culture, not yet accepted by the PO: enough to keep an identity closed", () => {
    const inscriptions = Object.values(HERO_COMPOSITIONS).map((composition) => composition.inscription!);
    expect(new Set(inscriptions).size).toBe(1);
    expect(inscriptions[0].validated).toBe(false);
    const pilot = artisticIdentity("epure-musulman");
    expect(isOpenToFamilies({ ...pilot, stage: "qualified" })).toBe(false);
  });

  it("the calligraphy file is a recolourable drawing: one path, no font, no text, the announced size", () => {
    const { src, size, text } = HERO_COMPOSITIONS["epure-musulman"].inscription!;
    const svg = readFileSync(file(src), "utf8");
    expect(svg).toContain(`viewBox="0 0 ${size.width} ${size.height}"`);
    expect(svg).toContain(`<title>${text}</title>`);
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('id="inscription" fill="currentColor"');
    expect(svg).not.toMatch(/<text|font|<image|<script|href/);
    expect([...text.replace(/[\u064b-\u0652]/g, "")].join("")).toBe("سلام قولا من رب رحيم");
  });

  it("a culture brings no typeface: each collection keeps its own three", () => {
    for (const composition of Object.values(HERO_COMPOSITIONS)) {
      expect(composition.fonts).toBe(HERO_COLLECTION_FONTS[composition.collection]);
    }
    expect(Object.values(HERO_COLLECTION_FONTS.epure).join()).toMatch(/Playfair Display.*Inter.*EB Garamond/);
    expect(Object.values(HERO_COLLECTION_FONTS.intemporel).join()).toMatch(/Cormorant Garamond.*hero-script/);
    // Same declarations as the universal sheets, so the same loaded files.
    const epure = readFileSync(join(process.cwd(), "components/memorial/hero/HeroEpure.module.css"), "utf8");
    for (const font of Object.values(HERO_COLLECTION_FONTS.epure)) expect(epure).toContain(`font-family: ${font};`);
    const intemporel = readFileSync(join(process.cwd(), "components/memorial/hero/HeroIntemporel.module.css"), "utf8");
    for (const font of Object.values(HERO_COLLECTION_FONTS.intemporel)) expect(intemporel).toContain(`font-family: ${font};`);
  });

  it("stores and finds back each of the twelve identities, the universal ones without a universe", () => {
    for (const identity of ARTISTIC_CATALOGUE) {
      const stored = storedArtisticIdentity(identity);
      expect(stored).toEqual({ skin: identity.collection, artisticUniverse: identity.universe === "universel" ? null : identity.universe });
      expect(artisticIdentityOf(stored.skin, stored.artisticUniverse)).toBe(identity);
    }
    expect(artisticIdentityOf("epure", undefined)?.id).toBe("epure-universel");
  });

  it("never a default for a historical cultural skin or an unknown universe", () => {
    for (const skin of ["musulman", "juif", "hindou", "inconnu", null, undefined]) {
      expect(artisticIdentityOf(skin, null)).toBeNull();
      expect(artisticIdentityOf(skin, "musulman")).toBeNull();
    }
    for (const universe of ["universel", "hindou", "", 1, {}]) expect(artisticIdentityOf("epure", universe)).toBeNull();
  });

  it("shows a cultural identity's own ambiance and leaves the universal rules alone", () => {
    expect(shownAmbiance("intemporel", "musulman", "light")).toBe("dark");
    expect(shownAmbiance("epure", "musulman", "dark")).toBe("light");
    expect(shownAmbiance("epure", null, "dark")).toBe("dark");
    expect(offersStoredAmbianceChoice("intemporel", null)).toBe(true);
    expect(offersStoredAmbianceChoice("intemporel", "musulman")).toBe(false);
    expect(offersStoredAmbianceChoice("epure", null)).toBe(false);
  });

  it("guards ids and ambiances", () => {
    expect(isArtisticIdentityId("epure-africain")).toBe(true);
    for (const value of ["epure", "epure-x", "constructor", 3, null]) expect(isArtisticIdentityId(value)).toBe(false);
    expect(artisticAmbiance(artisticIdentity("intemporel-musulman"), "light")).toBe("dark");
    expect(artisticAmbiance(artisticIdentity("intemporel-universel"), "dark")).toBe("dark");
    expect(artisticAmbiance(artisticIdentity("epure-juif"), "light")).toBeNull();
    expect(heroCompositionOf(artisticIdentity("epure-universel"))).toBeNull();
  });
});
