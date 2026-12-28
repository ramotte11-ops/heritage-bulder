import {
  CONTRIBUTIONS_SCENE_SEARCH,
  contributionsSceneSteps,
  type ContributionSceneItem,
  type ContributionScenePlacement,
  type ContributionsSceneOptions,
} from "@/lib/memorial/contributions/contributions-scene";

/**
 * 13-B.14, complément PO — la COMPOSITION DE SECOURS de la scène principale.
 *
 * Arbitrage PO du 27/12/2026 : une rubrique qui a des contributions en montre
 * toujours. Quand le moteur n'a trouvé aucune composition (des photographies
 * trop hautes pour la bande, surtout), ou qu'il n'a pas pu répondre, la scène
 * est composée autrement :
 *
 *  1. toutes les photographies sont réduites ENSEMBLE, d'une même proportion,
 *     la plus grande qui convienne : entières, jamais rognées ni déformées ;
 *  2. si aucune réduction raisonnable ne suffit, la scène montre une
 *     contribution de moins, la dernière. Elle reste dans l'Album, que
 *     « Voir tous les messages » ouvre alors.
 *
 * Rien d'autre ne change : ancrages, inclinaisons, profondeurs, zones
 * réservées et règles de recouvrement du Master, cartes de texte à leur taille.
 * C'est la première passe du même moteur (cartes fixes, ordre des
 * contributions gardé) : quelques essais courts, toujours les mêmes. Le plus
 * souvent quelques millisecondes, 0,4 s au pire mesuré, hors du fil de la page.
 *
 * Une composition que le moteur a trouvée ne passe jamais par ici.
 */

/** Réductions essayées, de la plus légère à la plus forte (le moteur descend de lui-même à 0,85). */
export const CONTRIBUTIONS_RESCUE_SCALES = [0.9, 0.85, 0.8, 0.75, 0.7] as const;

export function* contributionsRescueSteps(items: readonly ContributionSceneItem[], options: ContributionsSceneOptions): Generator<void, ContributionScenePlacement[], void> {
  for (let shown = items.length; shown > 0; shown--) {
    const visible = items.slice(0, shown);
    for (const scale of visible.some((it) => it.kind === "photo") ? CONTRIBUTIONS_RESCUE_SCALES : [1]) {
      const search = { ...CONTRIBUTIONS_SCENE_SEARCH, polaroidScale: { preferred: [scale, scale] as [number, number], hard: [scale, scale] as [number, number] } };
      const r = yield* contributionsSceneSteps(visible, { ...options, search, brief: true });
      if (r.status === "PASS") return r.placements;
    }
  }
  return [];
}

/** Le secours d'un trait (tests) ; la page et le serveur le déroulent essai par essai. */
export function contributionsRescue(items: readonly ContributionSceneItem[], options: ContributionsSceneOptions): ContributionScenePlacement[] {
  const steps = contributionsRescueSteps(items, options);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
