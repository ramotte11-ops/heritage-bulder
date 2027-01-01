import type { Language } from "@/config/languages";

/**
 * 07-MUSIQUE — le texte que la famille accepte avant de confirmer sa chanson.
 *
 * Chaque version est définitive : la preuve enregistrée ne garde que sa
 * référence et la langue, le texte se relit ici. Une nouvelle formulation est
 * une NOUVELLE version, ajoutée ; aucune n'est jamais modifiée ni retirée
 * (song-audio.test.ts en garde l'empreinte).
 *
 * Cette déclaration engage la famille. Elle n'est pas une licence acquise par
 * HERITAGE.
 */
export const RIGHTS_DECLARATION_TEXTS = Object.freeze({
  "2027-01": Object.freeze({
    fr: "Je confirme disposer des droits et autorisations nécessaires pour diffuser cette musique dans cet hommage.",
    en: "I confirm that I hold the rights and permissions needed to play this music in this tribute.",
    es: "Confirmo que dispongo de los derechos y autorizaciones necesarios para difundir esta música en este homenaje.",
  }),
}) satisfies Readonly<Record<string, Readonly<Record<Language, string>>>>;

export type RightsDeclarationVersion = keyof typeof RIGHTS_DECLARATION_TEXTS;

export const CURRENT_RIGHTS_DECLARATION: RightsDeclarationVersion = "2027-01";

export function rightsDeclarationText(version: string, language: Language): string | null {
  return Object.hasOwn(RIGHTS_DECLARATION_TEXTS, version) ? RIGHTS_DECLARATION_TEXTS[version as RightsDeclarationVersion][language] : null;
}
