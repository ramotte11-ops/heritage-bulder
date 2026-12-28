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
  type UniverseId,
  heroCompositionOf,
  isArtisticIdentityId,
  isOpenToFamilies,
} from "./artistic-catalogue";
import { HERO_COLLECTION_FONTS, HERO_COMPOSITIONS } from "./hero-compositions";
import { COLLECTION_IDS, COLLECTIONS } from "./skins";
import { COLLECTION_CARDS } from "@/components/builder/collection-cards";

const file = (src: string) => join(process.cwd(), "public", src);

/**
 * The universes open to families. Adding one is a PO decision, taken once its
 * inscription has been read (`docs/qg-qual-01-finalisation.md` § 3): the name
 * goes here, `stage: "qualified"` on its two identities in the catalogue, and
 * `validated: true` on its inscription in `config/hero-compositions/`.
 */
const OPEN_UNIVERSES: readonly UniverseId[] = ["universel", "musulman", "chretien", "juif", "indien", "africain"];

describe("13-B.01 — artistic catalogue", () => {
  it("covers the V1 target once: 2 collections × 6 universes", () => {
    expect(ARTISTIC_CATALOGUE.map((entry) => entry.id)).toEqual(
      COLLECTION_IDS.flatMap((collection) => UNIVERSE_IDS.map((universe) => `${collection}-${universe}`)),
    );
    expect(ARTISTIC_CATALOGUE).toHaveLength(12);
  });

  it("opens the universes the PO accepted, with their two identities, and no other", () => {
    for (const entry of ARTISTIC_CATALOGUE) {
      const open = OPEN_UNIVERSES.includes(entry.universe);
      expect(isOpenToFamilies(entry), entry.id).toBe(open);
      expect(entry.stage, entry.id).toBe(open ? "qualified" : "pilot");
    }
  });

  it("each of the twelve identities has its own composition and thumbnail; a cultural one a single ambiance", () => {
    for (const entry of ARTISTIC_CATALOGUE) {
      const universal = entry.universe === "universel";
      expect(entry.heroComposition).toBe(universal ? null : entry.id);
      expect(entry.heroRenderer).not.toBeNull();
      if (universal) continue;
      expect(entry.ambiances).toEqual([entry.collection === "intemporel" ? "dark" : "light"]);
      expect(entry.thumbnail!.avif).toContain(`collection-card-${entry.id}.avif`);
      expect(JSON.stringify(heroCompositionOf(entry))).not.toMatch(
        new RegExp(UNIVERSE_IDS.filter((other) => other !== entry.universe && other !== "universel").map((other) => `/[^"]*-${other}-`).join("|")),
      );
    }
    expect(new Set(ARTISTIC_CATALOGUE.map((entry) => entry.thumbnail!.avif)).size).toBe(12);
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
    expect(JSON.stringify(HERO_COMPOSITIONS)).not.toMatch(/Ahmed|Benali|David Cohen|Pierre Martin|Rajesh|Sharma|Amadou|Diallo|1948|2023/);
  });

  it("one inscription per culture; until it is accepted, its two identities stay closed whatever their stage", () => {
    for (const universe of UNIVERSE_IDS.filter((id) => id !== "universel")) {
      const [intemporel, epure] = COLLECTION_IDS.map((collection) => artisticIdentity(`${collection}-${universe}`));
      expect(heroCompositionOf(intemporel)!.inscription).toBe(heroCompositionOf(epure)!.inscription);
      const accepted = OPEN_UNIVERSES.includes(universe);
      expect(heroCompositionOf(epure)!.inscription!.validated, universe).toBe(accepted);
      for (const identity of [intemporel, epure]) expect(isOpenToFamilies({ ...identity, stage: "qualified" })).toBe(accepted);
    }
  });

  it.each([
    ["musulman", "ar", "سلام قولا من رب رحيم"],
    ["chretien", "la", "Pax tecum"],
    ["juif", "he", "לזכר עולם"],
    ["indien", "sa", "ॐ शान्तिः"],
    ["africain", "zu", "Ubuntu"],
  ] as const)("the « %s » inscription is a recolourable drawing: one path, no font, no text, the announced size", (universe, lang, letters) => {
    const { src, size, text, lang: announced } = HERO_COMPOSITIONS[`epure-${universe}`].inscription!;
    expect(announced).toBe(lang);
    const svg = readFileSync(file(src), "utf8");
    expect(svg).toContain(`viewBox="0 0 ${size.width} ${size.height}"`);
    expect(svg).toContain(`<title>${text}</title>`);
    expect(svg.match(/<path /g)).toHaveLength(1);
    expect(svg).toContain('id="inscription" fill="currentColor"');
    expect(svg).not.toMatch(/<text|font|<image|<script|href/);
    // Arabic and Hebrew: compared without their vowel points.
    expect(text.replace(/[\u064b-\u0652\u05b0-\u05bc]/g, "")).toBe(letters);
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
    expect(artisticAmbiance(artisticIdentity("epure-juif"), "dark")).toBe("light");
    expect(artisticAmbiance({ ...artisticIdentity("epure-juif"), ambiances: [] }, "light")).toBeNull();
    expect(heroCompositionOf(artisticIdentity("epure-universel"))).toBeNull();
  });
});
