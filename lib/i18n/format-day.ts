import type { Language } from "@/config/languages";

const LOCALES: Record<Language, string> = { fr: "fr-FR", en: "en-GB", es: "es-ES" };

/** A stored instant as a day in words, in the family's calendar, never cut at a
 * line's end; `null` when unreadable. */
export function dayInWords(language: Language, instant: string | null | undefined): string | null {
  if (!instant || Number.isNaN(Date.parse(instant))) return null;
  return new Intl.DateTimeFormat(LOCALES[language], { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date(instant)).replaceAll(" ", "\u00a0");
}
