/**
 * Chef 14, 14-T2 — états d'écran de la conversion Premium par clé.
 * Module pur, sans dépendance serveur : partagé par l'action serveur (qui
 * le calcule) et par le composant client (qui l'affiche). Les phrases
 * décrivent uniquement l'état RELU en base ; rien n'est promis au-delà.
 */

import type { Language } from "@/config/languages";
import { enKeyConversion } from "@/lib/i18n/dictionaries/en";
import { esKeyConversion } from "@/lib/i18n/dictionaries/es";
import { frKeyConversion } from "@/lib/i18n/dictionaries/fr";

export type KeyConversionStage = "draft" | "online" | "private_after_expiry" | "withdrawn" | "offline_editing";

/** L'état de l'hommage tel que la base l'a relu (sous-ensemble utile à l'écran). */
export interface TributeStageInput {
  everPublished: boolean;
  publiclyVisible: boolean;
  withdrawn: boolean;
  status: string;
}

export type KeyConversionNotice =
  | "missing_key"
  | "invalid_key"
  | "key_refused"
  | "key_expired"
  | "key_pending"
  | "authority_required"
  | "already_premium"
  | "not_recoverable"
  | "memorial_closed"
  | "deletion_pending"
  | "email_unverified"
  | "payment_in_progress"
  | "conversion_pending"
  | "confirmation_required"
  | "rate_limited"
  | "refused"
  | "unavailable";

export type KeyConversionView =
  | { step: "enter"; notice: KeyConversionNotice | null }
  | { step: "confirm"; stage: KeyConversionStage; keyExpiresAt: string | null; notice: KeyConversionNotice | null }
  | { step: "done"; stage: KeyConversionStage; completeUntil: string | null }
  | { step: "stopped"; notice: KeyConversionNotice };

export const INITIAL_KEY_CONVERSION_VIEW: KeyConversionView = { step: "enter", notice: null };

/** Où en est l'hommage, AVANT (prévisualisation) ou APRÈS (résultat) la conversion. */
export function tributeStage(state: TributeStageInput): KeyConversionStage {
  if (!state.everPublished) return "draft";
  if (state.publiclyVisible) return "online";
  if (state.withdrawn) return "withdrawn";
  if (state.status === "published") return "private_after_expiry";
  return "offline_editing";
}

/**
 * Les textes du parcours, en FR, EN et ES : le sous-dictionnaire
 * `enKeyConversion` (et ses traductions `fr`/`es`, typées sur les mêmes
 * clés) du système de traduction existant. Aucune phrase n'est écrite ici.
 */
type KeyConversionTextKey = keyof typeof enKeyConversion;

const KEY_CONVERSION_TEXTS: Readonly<Record<Language, Readonly<Record<KeyConversionTextKey, string>>>> = {
  en: enKeyConversion,
  fr: frKeyConversion,
  es: esKeyConversion,
};

const DATE_LOCALES: Readonly<Record<Language, string>> = { en: "en-GB", fr: "fr-FR", es: "es-ES" };

export interface KeyConversionTexts {
  text(key: KeyConversionTextKey, values?: Readonly<Record<string, string>>): string;
  /** Les avantages Premium ; la durée n'y est dite qu'une fois, avec son vrai point de départ. */
  benefits(stage: KeyConversionStage): readonly string[];
  stageBefore(stage: KeyConversionStage): string;
  stageAfter(stage: KeyConversionStage): string;
  notice(notice: KeyConversionNotice): string;
  /** Date de calendrier dans la langue de l'écran, ou `null` si absente ou illisible. */
  date(iso: string | null): string | null;
}

export function keyConversionTexts(language: Language): KeyConversionTexts {
  const dictionary = KEY_CONVERSION_TEXTS[language];
  const text = (key: KeyConversionTextKey, values: Readonly<Record<string, string>> = {}) =>
    dictionary[key].replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? values[name] : whole));
  return {
    text,
    benefits: (stage) => [
      text(stage === "draft" ? "keyConversion.term.draft" : "keyConversion.term.started"),
      text("keyConversion.benefit2"),
      text("keyConversion.benefit3"),
      text("keyConversion.benefit4"),
      text("keyConversion.benefit5"),
    ],
    stageBefore: (stage) => text(`keyConversion.before.${stage}`),
    stageAfter: (stage) => text(`keyConversion.after.${stage}`),
    notice: (notice) => text(`keyConversion.notice.${notice}`),
    date(iso) {
      if (iso === null) return null;
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return null;
      return new Intl.DateTimeFormat(DATE_LOCALES[language], {
        day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
      }).format(date);
    },
  };
}

/** Les refus qui ne laissent rien à corriger dans la saisie de la clé. */
export const TERMINAL_NOTICES: ReadonlySet<KeyConversionNotice> = new Set([
  "already_premium",
  "not_recoverable",
  "memorial_closed",
  "deletion_pending",
  "email_unverified",
  "payment_in_progress",
  "conversion_pending",
]);
