import { describe, expect, it } from "vitest";
import { LIFE_STORY_EXCERPT_MAX, lifeStoryExcerpt } from "./life-story-excerpt";

const size = (text: string) => Array.from(text).length;

describe("lifeStoryExcerpt (13-B.06)", () => {
  it("jusqu'à 240 caractères : le texte tient, aucun extrait", () => {
    expect(LIFE_STORY_EXCERPT_MAX).toBe(240);
    expect(lifeStoryExcerpt("")).toBeNull();
    expect(lifeStoryExcerpt("a".repeat(240))).toBeNull();
    expect(lifeStoryExcerpt("🌊".repeat(240))).toBeNull();
  });

  it("au-delà : 240 au plus, points de suspension compris, et seulement des mots entiers", () => {
    const words = "Elle aimait par-dessus tout les longues promenades au bord de la mer avec ses petits-enfants et le café du matin".split(" ");
    for (let extra = 1; extra < 60; extra += 1) {
      const text = `${"x".repeat(extra)} ${words.join(" ")} ${words.join(" ")} ${words.join(" ")}`;
      const excerpt = lifeStoryExcerpt(text)!;
      expect(size(excerpt)).toBeLessThanOrEqual(240);
      expect(excerpt.endsWith("…")).toBe(true);
      const shown = excerpt.slice(0, -1);
      expect(text.startsWith(shown)).toBe(true);
      expect(text[shown.length]).toMatch(/[\s,]/);
    }
  });

  it("un mot qui finit exactement à la limite est gardé", () => {
    const text = `${"a".repeat(119)} ${"b".repeat(119)} suite`;
    expect(lifeStoryExcerpt(text)).toBe(`${"a".repeat(119)} ${"b".repeat(119)}…`);
  });

  it("pas de ponctuation suspendue avant les points de suspension", () => {
    const text = `${"a".repeat(230)} oui, « ${"b".repeat(40)}`;
    expect(lifeStoryExcerpt(text)).toBe(`${"a".repeat(230)} oui…`);
  });

  it("un premier mot démesuré est montré jusqu'à la place disponible, jamais un extrait vide", () => {
    expect(lifeStoryExcerpt("a".repeat(500))).toBe(`${"a".repeat(239)}…`);
    const family = "👨‍👩‍👧‍👦";
    const excerpt = lifeStoryExcerpt(family.repeat(60))!;
    expect(size(excerpt)).toBeLessThanOrEqual(240);
    expect(excerpt.slice(0, -1).replaceAll(family, "")).toBe("");
  });
});
