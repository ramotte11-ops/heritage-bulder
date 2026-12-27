import type { OfferingKind } from "@/config/symbolic-offerings-v1-tokens";

/**
 * 13-B.10 — le catalogue des gestes symboliques, par univers artistique.
 *
 * Deux gestes sont communs à tous (la fleur, le cœur) ; le troisième dépend
 * de l'univers PUBLIÉ. Chaque geste a sa propre identité : une diya n'est
 * jamais enregistrée comme une bougie. La même règle est appliquée par la base
 * (`symbolic_gesture_offered_v1`), seule autorité sur ce qui est accepté ; un
 * test compare les deux.
 *
 * La graine est un geste proposé par HERITAGE : elle ne prétend représenter
 * aucune tradition commune aux cultures africaines.
 */
export const COMMON_GESTURES = ["lys", "coeur"] as const satisfies readonly OfferingKind[];

/** Le geste propre d'un univers ; `null` = identité universelle. */
const SPECIFIC_GESTURES = {
  universel: "bougie",
  chretien: "bougie",
  musulman: "douaa",
  juif: "pierre",
  indien: "diya",
  africain: "graine",
} as const satisfies Record<string, OfferingKind>;

export function specificGestureOf(universe: string | null | undefined): OfferingKind {
  if (universe === null || universe === undefined) return SPECIFIC_GESTURES.universel;
  return SPECIFIC_GESTURES[universe as keyof typeof SPECIFIC_GESTURES] ?? SPECIFIC_GESTURES.universel;
}

/** Les trois gestes proposés, dans l'ordre des cartes. */
export function offeredGestures(universe: string | null | undefined): readonly OfferingKind[] {
  return ["lys", specificGestureOf(universe), "coeur"];
}
