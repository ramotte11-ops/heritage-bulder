import type {
  ImageSources,
  OfferingsV1Box,
  OfferingsV1Card,
  OfferingsV1Composition,
  OfferingsV1Ink,
  OfferingsV1Scene,
  UniversalOfferingKind,
} from "@/config/symbolic-offerings-v1-tokens";

/**
 * Offrandes symboliques — habit Épure (13-L5-B), sur le MÊME moteur
 * `SymbolicOfferingsV1` que l'Intemporel : mêmes états (cartes → scène →
 * retour), même chorégraphie, même transmission et même signature. Seules
 * changent la composition et l'encre, posées dans la structure de
 * `config/symbolic-offerings-v1-tokens.ts` (contrat 13-C09 §1).
 *
 * Géométrie : `TOKENS_OFFRANDES_EPURE_V1_0.json` (paquet 13-C09), en px de
 * canevas du fond (Desktop 1672 × 941, Mobile 941 × 1672).
 *  - Cartes ivoire DYNAMIQUES (aucune carte cuite dans le fond) : plaque,
 *    illustration Line Art, titre, filet terre cuite, description ;
 *  - scène : la carte choisie, agrandie (×1,1 Desktop, ×1,25 Mobile), posée
 *    sur l'axe ; la bougie s'allume depuis ses trois calques (bougie éteinte,
 *    flamme née de la mèche, rayons) ;
 *  - ornements du Master : filets du lockup, rameau séparateur, cœur du pied ;
 *  - plaque : rayon 28, ombre `0 2px 4px rgba(0,0,0,.3)` (feuille de style).
 *
 * Illustrations posées par le centre de leur encre (alpha > 20, mesuré sur
 * les calques livrés) au centre du jeton, à l'échelle du jeton — comme le
 * rendu de qualification 13-C09.
 */

const IMG = "/assets/offrandes/epure/v1";

/** Fichiers Studio servis, nommés `<sha256>-<nom>` (paquet 13-C09). */
const FILES = {
  "lys": `${IMG}/illustrations/bc200cd47f08f2b9fa340c0a0e569c3490318abc38d72772de2294a1c45475f2-epure-offrandes-lys.webp`,
  "bougie": `${IMG}/illustrations/a62315a93a3f8f76b0179c6987badd996c8f327e8f05775e11f077fbfdf6bc2d-epure-offrandes-bougie.webp`,
  "coeur": `${IMG}/illustrations/4973d43624a220ff0d1fa72cf00af5a6cabdb75e2f295263a27fd8597a35219c-epure-offrandes-coeur.webp`,
  "bougie-eteinte": `${IMG}/illustrations/b1b9b6c77d791b8d23847bba0432b60ddea13f35e5dc5524fa0d20a88aaec020-epure-offrandes-bougie-eteinte.webp`,
  "flamme": `${IMG}/illustrations/e0799dc6191b14dec2284541532e4e573ff477c472a66b215a667377fc748c63-epure-offrandes-flamme.webp`,
  "rayons": `${IMG}/illustrations/87fa181964576dee567cca1499ec69c93d4c528ae14eab70f64b049ecb3f6c52-epure-offrandes-rayons.webp`,
  sprig: `${IMG}/ornements/565f6d88c0e6ea59de35b90bdab78914efe579619d2e9efc154427f7b66b1572-epure-offrandes-rameau-separateur.webp`,
  footHeart: `${IMG}/ornements/af7fc8f8cebb1a19bfb8540d7fb54295da15573003f11f69fa618413264c5c30-epure-offrandes-coeur-pied.webp`,
  desktop: { avif: `${IMG}/fonds/d84c1735ff661d6cf558e253e9013fff129d53185abf2008b53a530d296889ee-epure-offrandes-desktop.avif`, webp: `${IMG}/fonds/f3d024c228c95eeb7759384a437d0dd6e3298d6aae5e3bbcda15fb1ec09419b1-epure-offrandes-desktop.webp` },
  mobile: { avif: `${IMG}/fonds/7958ef8bc48e3049909d076f0bec1f47ae578c0424219d7ee1eb63aa2824007d-epure-offrandes-mobile.avif`, webp: `${IMG}/fonds/8992e396a68df9fede59554edc3b32f5372fb672ab006f2a0f753091aba65310-epure-offrandes-mobile.webp` },
} as const;

/** Calques Line Art livrés (px de calque) et centre de leur encre. */
const ILLUSTRATIONS: Readonly<Record<UniversalOfferingKind, { width: number; height: number; ink: readonly [number, number] }>> = {
  lys: { width: 320, height: 242, ink: [159, 125.5] },
  bougie: { width: 308, height: 244, ink: [153.5, 122.5] },
  coeur: { width: 325, height: 195, ink: [162.5, 101] },
};

/** Mèche de la bougie dans son calque (contrat 13-C09 §2). */
const WICK: readonly [number, number] = [158, 70];

const CARD_RADIUS = 28;
const CARD_INK = { title: "#012130", body: "#1E3E4A" } as const;
const CARD_RULE = "#DF7148";

function illustrationBox(kind: UniversalOfferingKind, center: readonly [number, number], scale: number): OfferingsV1Box {
  const I = ILLUSTRATIONS[kind];
  return {
    left: center[0] - I.ink[0] * scale,
    top: center[1] - I.ink[1] * scale,
    width: I.width * scale,
    height: I.height * scale,
  };
}

function card(
  kind: UniversalOfferingKind,
  box: OfferingsV1Box,
  fill: string,
  illustration: { center: readonly [number, number]; scale: number },
  title: { size: number; baseline: number },
  rule: { y: number; length: number; stroke: number },
  description: { size: number; baseline: number; step: number },
): OfferingsV1Card {
  return {
    kind,
    box,
    title: { lines: [], size: title.size, baseline: title.baseline, step: 0 },
    description: { lines: [], size: description.size, baseline: description.baseline, step: description.step },
    ink: CARD_INK,
    face: {
      fill,
      radius: CARD_RADIUS,
      // Sur la carte, la bougie est allumée : calque complet.
      illustration: { image: FILES[kind], box: illustrationBox(kind, illustration.center, illustration.scale) },
      rule: { y: rule.y, length: rule.length, stroke: rule.stroke, color: CARD_RULE },
    },
  };
}

/** Scène : la carte choisie, agrandie, l'illustration centrée sur sa plaque. */
function scenes(
  plate: OfferingsV1Box,
  fill: string,
  scale: number,
  phrase: { size: number; maxWidth: number; lineHeight: number },
  buttonMaxWidth: number,
): Record<UniversalOfferingKind, OfferingsV1Scene> {
  const center: [number, number] = [plate.left + plate.width / 2, plate.top + plate.height / 2];
  const base = (kind: UniversalOfferingKind): OfferingsV1Scene => ({
    object: FILES[kind],
    box: illustrationBox(kind, center, scale),
    plate: { box: plate, fill, radius: CARD_RADIUS },
    confirmation: { lines: [], size: phrase.size, lineHeight: phrase.lineHeight, textMaxWidth: phrase.maxWidth },
    lift: 0,
    buttonMaxWidth,
  });
  const candle = illustrationBox("bougie", center, scale);
  return {
    lys: base("lys"),
    coeur: base("coeur"),
    bougie: {
      ...base("bougie"),
      object: FILES["bougie-eteinte"],
      // Calques plein cadre, calés sur la bougie éteinte : la flamme naît de la mèche.
      flame: {
        image: FILES.flamme,
        box: candle,
        wick: [candle.left + WICK[0] * scale, candle.top + WICK[1] * scale],
      },
      rays: { image: FILES.rayons, box: candle },
    },
  };
}

const SPRIG = FILES.sprig;
const FOOT_HEART = FILES.footHeart;

export const OFFERINGS_EPURE_INK: OfferingsV1Ink = {
  title: "#F7ECDC",
  lockup: "#F3EDDE",
  body: "#EEEDE3",
  script: "#EA7246",
  buttonLine: "#F3EDDE",
  buttonLabel: "#F3EDDE",
  fieldFill: "rgba(0, 20, 24, 0.32)",
  fieldLine: "rgba(243, 237, 222, 0.62)",
  fieldHint: "rgba(243, 237, 222, 0.78)",
  fieldFocusFill: "rgba(0, 20, 24, 0.45)",
  fieldFocusLine: "#F3EDDE",
};

/** Encres d'ornement du Master Épure (filets du lockup, filets ivoire, pied). */
export const OFFERINGS_EPURE_ORNAMENT_INK = { lockupRule: "#C7633C", ivoryRule: "#E9E2D2", footer: "#F2F0E6" } as const;

/** Signature du lockup Épure : « HERITAGE / HOMMAGE » dans les trois langues. */
export const OFFERINGS_EPURE_SUBTITLE = "HOMMAGE";

const DESKTOP_FILL = "#F9EBD9";
const MOBILE_FILL = "#F9EDDF";

const desktop: OfferingsV1Composition<ImageSources> = {
  canvas: { width: 1672, height: 941 },
  fond: FILES.desktop,
  axis: 836,
  header: {
    heritage: { size: 32, baseline: 51, trackingEm: 0.16 },
    subtitle: { size: 16, baseline: 79, trackingEm: 0.34 },
    title: { size: 72, baseline: 165, trackingEm: 0.045 },
    script: { size: 74, baseline: 232 },
  },
  ornaments: {
    subtitleRules: { y: 74, length: 59, gap: 16, stroke: 2 },
    separator: { y: 270, ruleLength: 68, gap: 11, stroke: 1.5, sprig: { image: SPRIG, box: { left: 792, top: 248, width: 89, height: 45 } } },
    footer: { y: 816, ruleLength: 175, gap: 19, stroke: 1.5, heart: { image: FOOT_HEART, box: { left: 812, top: 794, width: 48, height: 45 } } },
  },
  confirmationLayout: {
    phraseBaseline: 325,
    inviteBaseline: 795,
    inviteSize: 24,
    actionsTop: 812,
    arrangement: "row",
    fieldWidth: 260,
    fieldHeight: 44,
    actionsMaxWidth: 760,
    phraseMaxWidth: 1100,
    buttonMaxWidth: 420,
    phraseSingleLine: true,
  },
  scenes: scenes({ left: 576, top: 362, width: 520, height: 380 }, DESKTOP_FILL, 1.1, { size: 29, maxWidth: 1100, lineHeight: 1.25 }, 420),
  selection: {
    decor: FILES.desktop,
    intro: { lines: [], size: 28, baseline: 325, step: 0, maxWidth: 1240, singleLine: true },
    footer: { lines: [], size: 29, baseline: 872, step: 0, maxWidth: 1240, trackingEm: 0.04, singleLine: true },
    cards: [
      card("lys", { left: 206, top: 371, width: 409, height: 398 }, DESKTOP_FILL, { center: [407, 497.5], scale: 0.9 }, { size: 32, baseline: 626 }, { y: 651, length: 85, stroke: 2.5 }, { size: 25, baseline: 693, step: 34 }),
      card("bougie", { left: 630, top: 371, width: 414, height: 398 }, DESKTOP_FILL, { center: [830, 494], scale: 0.9 }, { size: 32, baseline: 626 }, { y: 651, length: 85, stroke: 2.5 }, { size: 25, baseline: 693, step: 34 }),
      card("coeur", { left: 1059, top: 371, width: 412, height: 398 }, DESKTOP_FILL, { center: [1274.5, 485], scale: 0.9 }, { size: 32, baseline: 626 }, { y: 651, length: 85, stroke: 2.5 }, { size: 25, baseline: 693, step: 34 }),
    ],
  },
};

const mobile: OfferingsV1Composition<ImageSources> = {
  canvas: { width: 941, height: 1672 },
  fond: FILES.mobile,
  axis: 470,
  header: {
    heritage: { size: 45, baseline: 75, trackingEm: 0.13 },
    subtitle: { size: 22, baseline: 109, trackingEm: 0.34 },
    title: { size: 78, baseline: 210, trackingEm: 0.03 },
    script: { size: 72, baseline: 282 },
  },
  ornaments: {
    subtitleRules: { y: 103, length: 78, gap: 18, stroke: 2 },
    separator: { y: 329, ruleLength: 67, gap: 11, stroke: 1.5, sprig: { image: SPRIG, box: { left: 426, top: 306, width: 89, height: 45 } } },
    footer: { y: 1445, ruleLength: 146, gap: 17, stroke: 1.5, heart: { image: FOOT_HEART, box: { left: 444, top: 1420, width: 53, height: 50 } } },
  },
  confirmationLayout: {
    phraseBaseline: 395,
    inviteBaseline: 1128,
    inviteSize: 34,
    actionsTop: 1158,
    buttonTop: 1256,
    arrangement: "column",
    fieldWidth: 230,
    fieldHeight: 44,
    actionsMaxWidth: 640,
    phraseMaxWidth: 640,
    buttonMaxWidth: 640,
  },
  scenes: scenes({ left: 180, top: 545, width: 581, height: 500 }, MOBILE_FILL, 1.25, { size: 38, maxWidth: 640, lineHeight: 1.15 }, 640),
  selection: {
    decor: FILES.mobile,
    intro: { lines: [], size: 37, baseline: 395, step: 43.5, maxWidth: 640 },
    footer: { lines: [], size: 35, baseline: 1514, step: 43, maxWidth: 640, trackingEm: 0.04 },
    cards: [
      card("lys", { left: 58, top: 532, width: 404, height: 436 }, MOBILE_FILL, { center: [253, 679.5], scale: 1 }, { size: 39, baseline: 824 }, { y: 849, length: 94, stroke: 2.5 }, { size: 33, baseline: 895, step: 36 }),
      card("bougie", { left: 480, top: 532, width: 403, height: 436 }, MOBILE_FILL, { center: [681.5, 669.5], scale: 1 }, { size: 39, baseline: 824 }, { y: 849, length: 94, stroke: 2.5 }, { size: 33, baseline: 895, step: 36 }),
      card("coeur", { left: 242, top: 992, width: 457, height: 397 }, MOBILE_FILL, { center: [491.5, 1115], scale: 1 }, { size: 39, baseline: 1240 }, { y: 1268, length: 94, stroke: 2.5 }, { size: 33, baseline: 1316, step: 38 }),
    ],
  },
};

export const OFFERINGS_EPURE_TOKENS: Readonly<{ mobile: OfferingsV1Composition<ImageSources>; desktop: OfferingsV1Composition<ImageSources> }> = { mobile, desktop };

/** Ressources servies (contrôle d'existence par les tests). */
export const OFFERINGS_EPURE_ASSETS: readonly string[] = Object.values(FILES).flatMap((f) => (typeof f === "string" ? [f] : [f.avif, f.webp]));
