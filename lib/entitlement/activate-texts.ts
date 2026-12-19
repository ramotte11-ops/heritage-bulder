import type { Language } from "@/config/languages";
import { enActivate } from "@/lib/i18n/dictionaries/en";
import { esActivate } from "@/lib/i18n/dictionaries/es";
import { frActivate } from "@/lib/i18n/dictionaries/fr";

/**
 * T2-UX (UX-04) — the words of `/activate` in FR, EN and ES: the
 * `enActivate` sub-dictionary (and its `fr`/`es` translations, typed on the
 * same keys), as for the key conversion. Display only.
 */
export type ActivateTextKey = keyof typeof enActivate;

const ACTIVATE_TEXTS: Readonly<Record<Language, Readonly<Record<ActivateTextKey, string>>>> = {
  en: enActivate,
  fr: frActivate,
  es: esActivate,
};

export function activateText(language: Language, key: ActivateTextKey): string {
  return ACTIVATE_TEXTS[language][key];
}
