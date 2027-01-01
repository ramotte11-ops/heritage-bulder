import type { StepId } from "./human-steps";

/**
 * UX-B — how much each step moves the Builder's progress bar (PO): by
 * rubrique and by importance, no longer one screen = one share.
 *
 * THE one place to adjust the coefficients. They are relative (any total
 * works); they add up to 100 so that each one reads as a percentage.
 *
 *   Votre proche .................. 44   (identity and portrait first)
 *   L'annonce de décès ............ 10
 *   La cérémonie .................. 12
 *   Traditions & repères ..........  5
 *   Quelques mots sur la personne . 11
 *   Vos souvenirs en images ....... 10
 *   Contributions des proches .....  3
 *   Vos souvenirs en vidéo ........  3
 *   La chanson de sa vie ..........  2
 *
 * Progress only ever measures the path: it never says whether the tribute
 * may be published (publication-policy.ts and the server decide that).
 */
export const PROGRESS_WEIGHTS = {
  person: { T03: 12, T04: 4, A00: 4, T05: 4, T06: 9, T07: 5, T08: 6 },
  deathNotice: { A01: 6, A02: 2, A03: 2 },
  ceremony: { A04: 4, A05: 2, A06: 2, A07: 2, A14: 1, A08: 1 },
  traditions: { A09: 5 },
  personSheet: { A10: 5, A11: 3, A12: 3 },
  gallery: { A13: 10 },
  contributions: { A15: 3 },
  video: { A16: 3 },
  music: { A17: 2 },
} as const satisfies Record<string, Partial<Record<StepId, number>>>;

/** Every step a screen exists for, with its weight. The `final` group
 * (P01-V04) has no screen and no weight. */
export const STEP_WEIGHTS: Readonly<Partial<Record<StepId, number>>> = Object.assign({}, ...Object.values(PROGRESS_WEIGHTS));
