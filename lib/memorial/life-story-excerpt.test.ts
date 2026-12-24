import { describe, expect, it } from "vitest";
import { LIFE_STORY_EXCERPT_MAX, lifeStoryExcerpt } from "./life-story-excerpt";

const size = (text: string) => Array.from(text).length;

describe("lifeStoryExcerpt (UX-F)", () => {
  it("jusqu'à 140 caractères : le texte tient, aucun extrait", () => {
    expect(LIFE_STORY_EXCERPT_MAX).toBe(140);
    expect(lifeStoryExcerpt("")).toBeNull();
    expect(lifeStoryExcerpt("a".repeat(140))).toBeNull();
    expect(lifeStoryExcerpt("🌊".repeat(140))).toBeNull();
  });

  it("au-delà : 140 au plus, points de suspension compris, et seulement des mots entiers", () => {
    const words = "Elle aimait par-dessus tout les longues promenades au bord de la mer avec ses petits-enfants et le café du matin".split(" ");
    for (let extra = 1; extra < 60; extra += 1) {
      const text = `${"x".repeat(extra)} ${words.join(" ")} ${words.join(" ")}`;
      const excerpt = lifeStoryExcerpt(text)!;
      expect(size(excerpt)).toBeLessThanOrEqual(140);
      expect(excerpt.endsWith("…")).toBe(true);
      const shown = excerpt.slice(0, -1);
      expect(text.startsWith(shown)).toBe(true);
      expect(text[shown.length]).toMatch(/[\s,]/);
    }
  });

  it("un mot qui finit exactement à la limite est gardé", () => {
    const text = `${"a".repeat(69)} ${"b".repeat(69)} suite`;
    expect(lifeStoryExcerpt(text)).toBe(`${"a".repeat(69)} ${"b".repeat(69)}…`);
  });

  it("pas de ponctuation suspendue avant les points de suspension", () => {
    const text = `${"a".repeat(130)} oui, « ${"b".repeat(40)}`;
    expect(lifeStoryExcerpt(text)).toBe(`${"a".repeat(130)} oui…`);
  });

  it("un premier mot démesuré est montré jusqu'à la place disponible, jamais un extrait vide", () => {
    expect(lifeStoryExcerpt("a".repeat(500))).toBe(`${"a".repeat(139)}…`);
    const family = "👨‍👩‍👧‍👦";
    const excerpt = lifeStoryExcerpt(family.repeat(60))!;
    expect(size(excerpt)).toBeLessThanOrEqual(140);
    expect(excerpt.slice(0, -1).replaceAll(family, "")).toBe("");
  });
});
