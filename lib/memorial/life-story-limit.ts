import type { Language } from "@/config/languages";
import type { MemorialContent } from "@/types/memorial";

/**
 * 13-B.06 — la longueur d'un chapitre du Récit de vie (arbitrage PO) : 3 000
 * caractères, comptés en points de code Unicode comme PostgreSQL le fait
 * (`char_length`). Même règle dans l'atelier, sur le serveur et en base
 * (`guard_life_story_length_v1`).
 *
 * Un texte enregistré plus long, écrit quand aucune limite n'existait, n'est
 * jamais coupé ni refusé : il peut rester tel quel ou raccourcir, pas s'allonger.
 */
export const LIFE_STORY_CHAPTER_MAX = 3000;

export const LIFE_STORY_CHAPTER_KEYS = ["personWords", "lovedThings", "legacy"] as const;
export type LifeStoryChapterKey = (typeof LIFE_STORY_CHAPTER_KEYS)[number];

export function lifeStoryChapterLength(text: string | null): number {
  return text === null ? 0 : Array.from(text).length;
}

/** « 3 000 », "3,000", « 3.000 » : toujours séparé, comme l'écrit la famille. */
export function formatCount(value: number, language: Language): string {
  return new Intl.NumberFormat({ fr: "fr-FR", en: "en-GB", es: "es-ES" }[language], { useGrouping: "always" }).format(value);
}

/** `next` peut-il remplacer `stored` ? */
export function acceptsLifeStoryChapter(stored: string | null, next: string | null): boolean {
  const length = lifeStoryChapterLength(next);
  return length <= LIFE_STORY_CHAPTER_MAX || length <= lifeStoryChapterLength(stored);
}

function rawText(content: MemorialContent, key: LifeStoryChapterKey): string | null {
  const chapter = (content as Record<string, unknown>)[key];
  const text = typeof chapter === "object" && chapter !== null ? (chapter as { text?: unknown }).text : null;
  return typeof text === "string" ? text : null;
}

/** Les trois chapitres de `next` peuvent-ils remplacer ceux de `stored` ? */
export function acceptsLifeStoryChapters(stored: MemorialContent, next: MemorialContent): boolean {
  return LIFE_STORY_CHAPTER_KEYS.every((key) => acceptsLifeStoryChapter(rawText(stored, key), rawText(next, key)));
}
