import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ARTISTIC_CATALOGUE, contributionsCompositionOf } from "@/config/artistic-catalogue";
import { buildFounderAtelierContent, resolveFounderAtelierMedia } from "@/lib/admin/founder-atelier-fixture";
import { commitA15 } from "@/lib/builder/guided-flow/contributions-step";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { adaptContributionsV1Section } from "@/lib/memorial/assembly/renderer-adapters";
import { CONTRIBUTIONS_COMPOSITIONS, CONTRIBUTIONS_EMPTY_CARD, type ContributionsComposition } from "./index";

vi.mock("server-only", () => ({}));

const ALL: ContributionsComposition[] = Object.values(CONTRIBUTIONS_COMPOSITIONS);
const GROUNDS = ALL.flatMap((c) => (["mobile", "desktop"] as const).map((format) => ({ id: `${c.id} ${format}`, c, ground: c[format], format })));

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};
const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("13-B.12 — vingt compositions des Contributions", () => {
  it("cinq univers, deux collections, deux formats, toujours en Light", () => {
    expect(GROUNDS).toHaveLength(20);
    expect(new Set(GROUNDS.map(({ ground }) => ground.top)).size).toBe(20);
    expect(new Set(ALL.map((c) => c.variant))).toEqual(new Set(["light"]));
  });

  it.each(GROUNDS)("$id : ressources de l'univers, présentes ; encres lisibles sur le papier", ({ c, ground, format }) => {
    const [collection, universe] = c.id.split("-");
    expect(collection).toBe(c.collection);
    for (const [part, url] of [["haut", ground.top], ["milieu", ground.middle], ["bas", ground.bottom], ["rameau", ground.sprig]] as const) {
      expect(url).toMatch(new RegExp(`^/assets/fingerprinted/[0-9a-f]{64}-${collection}-${universe}-contributions-${format}-${part}\\.webp$`));
      expect(existsSync(path.join(process.cwd(), "public", url)), url).toBe(true);
    }
    for (const ink of [c.ink.title, c.ink.text, c.ink.outline]) expect(contrast(ink, ground.tone)).toBeGreaterThan(7);
    expect(contrast(c.ink.buttonText, c.ink.buttonFill)).toBeGreaterThan(7);
    expect(contrast(c.ink.quill, c.ink.buttonFill)).toBeGreaterThan(3);
  });

  it("les compositions ne disent rien des cartes, et aucun texte n'y figure", () => {
    for (const c of ALL) {
      expect(Object.keys(c).sort()).toEqual(["collection", "desktop", "id", "ink", "mobile", "variant"]);
      expect(Object.keys(c.ink).sort()).toEqual(["buttonFill", "buttonText", "outline", "quill", "text", "title"]);
    }
    expect(JSON.stringify(ALL)).not.toMatch(/famille|heritage|polaroid|carte/i);
  });

  it("les cartes, leur habit et le moteur ne lisent jamais la composition", () => {
    for (const file of [
      "components/memorial/contributions/ContributionCards.tsx",
      "components/memorial/contributions/contributions-dress.tsx",
      "components/memorial/contributions/ContributionPhotoViewer.tsx",
      "components/memorial/contributions/ContributionDepositWindow.tsx",
      "components/memorial/contributions/contributions-host.tsx",
      "lib/memorial/contributions/contributions-scene.ts",
      "lib/memorial/contributions/contributions-album.ts",
    ]) expect(read(file), file).not.toMatch(/composition(s-composition|sComposition|al)|-culture-/i);
  });

  it("la carte de l'état vide Intemporel est présente dans les deux formats", () => {
    for (const { src } of Object.values(CONTRIBUTIONS_EMPTY_CARD)) expect(existsSync(path.join(process.cwd(), "public", src)), src).toBe(true);
  });

  it("l'identité du HERO choisit la composition ; les universelles n'en ont aucune", () => {
    for (const identity of ARTISTIC_CATALOGUE) {
      const composition = contributionsCompositionOf(identity);
      if (identity.universe === "universel") expect(composition).toBeNull();
      else expect(composition?.id).toBe(`${identity.collection}-${identity.universe}`);
    }
  });
});

describe("13-B.12 — aperçu et page publique", () => {
  it("la même assemblée donne la même composition au brouillon et à la copie publiée", async () => {
    const a15 = commitA15(buildFounderAtelierContent(), { condolences: true, stories: true, photos: true });
    if (!a15.ok) throw new Error("contenu de test refusé");
    for (const identity of ARTISTIC_CATALOGUE) {
      const universe = identity.universe === "universel" ? null : identity.universe;
      const shown = async (content: typeof a15.content) => {
        const assembled = await assembleMemorial({ skin: identity.collection, skinVariant: "light", language: "fr", content, artisticUniverse: universe }, { resolveMedia: resolveFounderAtelierMedia });
        return assembled.status === "assembled" ? assembled.sections.find((section) => section.sectionId === "testimonials")?.props : null;
      };
      const [draft, published] = [await shown(a15.content), await shown(JSON.parse(JSON.stringify(a15.content)))];
      expect(draft).toBeTruthy();
      expect(draft).toEqual(published);
      expect((draft as { composition?: ContributionsComposition }).composition?.id).toBe(universe === null ? undefined : `${identity.collection}-${universe}`);
    }
  });

  it("l'adaptateur transmet la composition de la collection affichée, jamais une autre", async () => {
    const run = (skin: "intemporel" | "epure", contributionsComposition?: ContributionsComposition | null) =>
      adaptContributionsV1Section({ content: buildFounderAtelierContent(), skin, skinVariant: "light", language: "fr", resolveMedia: async () => null, contributionsComposition } as never);
    expect(await run("epure", CONTRIBUTIONS_COMPOSITIONS["epure-juif"])).toMatchObject({ ok: true, props: { composition: { id: "epure-juif" } } });
    for (const result of [await run("intemporel", CONTRIBUTIONS_COMPOSITIONS["epure-juif"]), await run("epure", null), await run("intemporel")]) {
      expect(result.ok).toBe(true);
      expect(result.ok && "composition" in result.props).toBe(false);
    }
  });
});
