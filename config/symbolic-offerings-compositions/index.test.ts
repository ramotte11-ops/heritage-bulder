import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { symbolicOfferingsCompositionOf, ARTISTIC_CATALOGUE } from "@/config/artistic-catalogue";
import { offeredGestures, specificGestureOf } from "@/config/symbolic-gestures";
import { adaptSymbolicOfferingsV1Section } from "@/lib/memorial/assembly/renderer-adapters";
import { OFFERING_KINDS } from "@/config/symbolic-offerings-v1-tokens";
import { SYMBOLIC_OFFERINGS_COMPOSITIONS } from "./index";

const ROOT = process.cwd();
const ALL = Object.values(SYMBOLIC_OFFERINGS_COMPOSITIONS);
const LAYOUTS = ALL.flatMap((c) => (["mobile", "desktop"] as const).map((f) => [`${c.id} ${f}`, c, c[f]] as const));

describe("13-B.10 — catalogue des gestes par univers", () => {
  const sql = readFileSync(path.join(ROOT, "supabase/migrations/20261227090000_chef13_b10_cultural_gestures.sql"), "utf8");

  it("chaque univers a son geste propre, avec sa propre identité", () => {
    expect(offeredGestures(null)).toEqual(["lys", "bougie", "coeur"]);
    expect(["chretien", "musulman", "juif", "indien", "africain"].map(specificGestureOf)).toEqual(["bougie", "douaa", "pierre", "diya", "graine"]);
  });

  it("la base applique exactement le même catalogue", () => {
    const rows = [...sql.matchAll(/when '(\w+)' then '(\w+)'/g)].map((m) => [m[1], m[2]]);
    expect(rows).toHaveLength(6);
    for (const [universe, kind] of rows) expect(specificGestureOf(universe === "universel" ? null : universe), universe).toBe(kind);
    expect(sql).toContain("p_kind in ('lys', 'coeur')");
  });

  it("la migration n'écrit dans aucune ligne existante", () => {
    expect(sql).not.toMatch(/\bdelete from\b|\bdrop table\b|update public\.symbolic_offerings\b/i);
  });
});

describe("13-B.10 — vingt compositions", () => {
  it("cinq univers, deux collections, deux formats", () => {
    expect(LAYOUTS).toHaveLength(20);
  });

  it.each(LAYOUTS)("%s : trois cartes, trois scènes, celles de l'univers ; ressources présentes", (_id, composition, layout) => {
    const universe = composition.id.split("-")[1];
    expect(layout.selection.cards.map((c) => c.kind)).toEqual(offeredGestures(universe));
    expect(Object.keys(layout.scenes).sort()).toEqual([...offeredGestures(universe)].sort());
    const urls = [...new Set(JSON.stringify(layout).match(/\/assets\/[^"]+/g))].flatMap((u) => (/\.\w+$/.test(u) ? [u] : [`${u}.avif`, `${u}.webp`]));
    for (const url of urls) expect(existsSync(path.join(ROOT, "public", url)), url).toBe(true);
  });

  it.each(LAYOUTS)("%s : seules la bougie et la diya s'allument, à partir d'un objet éteint ; seule la graine se dépose", (_id, _composition, layout) => {
    for (const kind of OFFERING_KINDS) {
      const scene = layout.scenes[kind];
      if (scene === undefined) continue;
      expect(scene.flame !== undefined, kind).toBe(kind === "bougie" || kind === "diya");
      expect(scene.deposit !== undefined, kind).toBe(kind === "graine");
      if (scene.flame !== undefined) expect(scene.flame.image).not.toBe(scene.object);
    }
  });

  it("la même identité artistique donne la même composition ; les universelles n'en ont aucune", () => {
    for (const identity of ARTISTIC_CATALOGUE) {
      const composition = symbolicOfferingsCompositionOf(identity);
      if (identity.universe === "universel") expect(composition).toBeNull();
      else expect(composition?.id).toBe(`${identity.collection}-${identity.universe}`);
    }
  });

  it("n'habille que la collection publiée : une composition d'une autre collection est ignorée", async () => {
    const adapt = async (skin: "intemporel" | "epure") => {
      const result = await adaptSymbolicOfferingsV1Section({ skin, skinVariant: "light", language: "fr", symbolicOfferingsComposition: SYMBOLIC_OFFERINGS_COMPOSITIONS["epure-juif"] } as never);
      return result.ok ? (result.props as { composition?: { id: string } }).composition?.id : "refus";
    };
    expect(await adapt("epure")).toBe("epure-juif");
    expect(await adapt("intemporel")).toBeUndefined();
  });
});
