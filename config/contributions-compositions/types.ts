/**
 * 13-B.12 — a cultural declination of « Contributions des proches », as DATA
 * only. The one Contributions engine (deposit, moderation, scenes, reading,
 * Album) accepts an optional composition and, without one, draws exactly the
 * universal rubrique.
 *
 * It dresses what surrounds the contributions: the ground and its peripheral
 * ornaments, the separators, the title and button inks. It says NOTHING of the
 * cards — message cards, « Pour la famille », Polaroid — whose paper, colours,
 * ornaments and geometry are shared by every family of a collection.
 */
export interface ContributionsGround {
  /** Head and foot of the decor, transparent towards the paper; the paper repeats between them. */
  top: string;
  middle: string;
  bottom: string;
  /** Sprig of the separators. */
  sprig: string;
  /** Separator rules. */
  rule: string;
  /** The paper's tone: before the images, and under the Album. */
  tone: string;
}

export interface ContributionsInk {
  title: string;
  /** Subtitle, closing phrase, preview note. */
  text: string;
  /** « Laisser un message ». */
  buttonFill: string;
  buttonText: string;
  /** Quill of that button. */
  quill: string;
  /** « Voir tous les messages »: border and text. */
  outline: string;
}

export interface ContributionsComposition {
  id: string;
  collection: "intemporel" | "epure";
  /** Both collections show this rubrique on light paper (mission 13-B.12). */
  variant: "light";
  mobile: ContributionsGround;
  desktop: ContributionsGround;
  ink: ContributionsInk;
}
