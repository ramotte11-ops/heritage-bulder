import type { SkinVariant } from "@/config/skins";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import type { ContributionSceneItem } from "./contributions-scene";
import { albumOrder, selectSceneContributions } from "./public-contributions";
import type { PublicContribution, PublicContributionsInitial } from "./public-contribution-types";

/**
 * 13-B.14 — ce que la scène principale montre, en fonctions pures : la page
 * (rubrique) et le serveur (placements gardés) les partagent, pour demander
 * exactement la même composition.
 */

/** La forme d'une contribution pour le moteur ; `null` : rien à poser (photographie sans dimensions, texte absent). */
export function sceneItemOf(c: PublicContribution): ContributionSceneItem | null {
  if (c.type === "photo") {
    return c.photo && c.photo.width && c.photo.height ? { id: c.id, kind: "photo", photo: { width: c.photo.width, height: c.photo.height } } : null;
  }
  return c.text ? { id: c.id, kind: c.type === "condolence" ? "condolence" : "story" } : null;
}

/** La scène O8 : au plus quatre contributions lisibles des catégories en vigueur. */
export function publicSceneItems(items: readonly PublicContribution[], extras: readonly PublicContribution[], categories: PublicContributionsInitial["categories"]): ContributionSceneItem[] {
  const readable = [...albumOrder(items, categories), ...albumOrder(extras, categories)].filter((c) => sceneItemOf(c) !== null);
  return selectSceneContributions(readable, categories).map((c) => sceneItemOf(c)!);
}

/** L'habit de la scène : Épure, sinon l'ambiance — celle de l'identité culturelle quand il y en a une. */
export function contributionsThemeOf(section: { skinVariant: SkinVariant; collection?: "epure"; composition?: { variant: SkinVariant } }): ContributionsTheme {
  return section.collection === "epure" ? "epure" : (section.composition?.variant ?? section.skinVariant);
}
