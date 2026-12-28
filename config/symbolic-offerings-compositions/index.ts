import { DECOR_FINGERPRINTS as F, type DecorFingerprintKey } from "@/config/decor-fingerprints";
import { specificGestureOf } from "@/config/symbolic-gestures";
import { OFFERINGS_EPURE_INK } from "@/config/symbolic-offerings-epure-tokens";
import {
  OFFERINGS_V1_INK,
  type OfferingKind,
  type OfferingsEngineComposition,
  type OfferingsV1Box,
  type OfferingsV1Card,
  type OfferingsV1Divider,
  type OfferingsV1Ink,
  type OfferingsV1Plate,
  type OfferingsV1Scene,
  type OfferingsV1Shadow,
} from "@/config/symbolic-offerings-v1-tokens";
import { OFFERINGS_MEASURES, type OfferingsMeasures } from "./measures";
import type { OfferingsCulturalComposition } from "./types";

export * from "./types";

/**
 * 13-B.10 — les Gestes symboliques des cinq univers, dans les deux
 * collections : vingt compositions pour l'unique moteur A15.
 *
 * La géométrie est commune à une collection et à un format (mesurée sur les
 * maquettes, écarts ≤ 3 px) ; ce que chaque univers apporte (encres, boîtes
 * des illustrations, ornements) vient de `./measures.ts`.
 *
 * Intemporel : cartes au cadre de métal ; la scène pose l'objet, indépendant,
 * sur un médaillon — les objets HD universels pour la fleur, le cœur et la
 * bougie. Épure : cartes ivoire ; la scène agrandit l'illustration, dont la
 * flamme ou la graine sont des calques séparés.
 */
type Universe = "chretien" | "musulman" | "juif" | "indien" | "africain";
type Format = "Mobile" | "Desktop";

const HD = "/assets/offrandes/v1/objets";
const HD_INDIEN = "/assets/offrandes/cultures/objets";

const src = (key: string): string => F[key as DecorFingerprintKey].src;
const box = ([left, top, width, height]: readonly [number, number, number, number]): OfferingsV1Box => ({ left, top, width, height });
const measuresOf = (id: string): OfferingsMeasures => (OFFERINGS_MEASURES as Readonly<Record<string, OfferingsMeasures>>)[id];

const LARGE: OfferingsV1Shadow = { dx: 6, dy: 11, sigma: 12, color: "rgba(78,52,30,0.3)" };
const CONTACT: OfferingsV1Shadow = { dx: 2, dy: 4, sigma: 4, color: "rgba(60,40,22,0.18)" };

/** Ce qui ne dépend que de la collection et du format (px de canevas). */
interface Layout {
  canvas: { width: number; height: number };
  axis: number;
  cards: readonly [OfferingsV1Box, OfferingsV1Box, OfferingsV1Box];
  title: { size: number; baselines: readonly [number, number, number] };
  rule: { dy: number; length: number };
  text: { size: number; dy: number; step: number };
  plate: OfferingsV1Box;
  /** Plus grande boîte de l'objet (Intemporel) ou de l'illustration (Épure). */
  object: { width: number; height: number };
  header: OfferingsEngineComposition["header"];
  intro: OfferingsEngineComposition["selection"]["intro"];
  footer: OfferingsEngineComposition["selection"]["footer"];
  thanks: { size: number; baseline: number };
  confirmation: OfferingsEngineComposition["confirmationLayout"];
  phrase: { size: number; lineHeight: number };
}

const rect = (left: number, top: number, right: number, bottom: number): OfferingsV1Box => ({ left, top, width: right - left, height: bottom - top });

const LAYOUTS: Readonly<Record<"intemporelMobile" | "intemporelDesktop" | "epureMobile" | "epureDesktop", Layout>> = {
  intemporelMobile: {
    canvas: { width: 941, height: 1667 },
    axis: 472,
    cards: [rect(74, 459, 461, 874), rect(485, 459, 870, 874), rect(253, 889, 690, 1291)],
    title: { size: 38, baselines: [748, 748, 1164] },
    rule: { dy: 20, length: 56 },
    text: { size: 28, dy: 61, step: 33 },
    plate: rect(172, 462, 772, 932),
    object: { width: 470, height: 330 },
    header: {
      heritage: { size: 37.5, baseline: 77, trackingEm: 0.1 },
      subtitle: { size: 14.5, baseline: 99, trackingEm: 0.2 },
      title: { size: 78, baseline: 206 },
      script: { size: 66, baseline: 264 },
    },
    intro: { lines: [], size: 34, baseline: 316, step: 35.5, maxWidth: 560 },
    footer: { lines: [], size: 30, baseline: 1386, step: 34, maxWidth: 670 },
    thanks: { size: 35, baseline: 1446 },
    confirmation: { phraseBaseline: 336, inviteBaseline: 988, inviteSize: 29, actionsTop: 1012, buttonTop: 1128, arrangement: "column", fieldWidth: 210, fieldHeight: 44, actionsMaxWidth: 540, phraseMaxWidth: 520, buttonMaxWidth: 460 },
    phrase: { size: 33, lineHeight: 1.2 },
  },
  intemporelDesktop: {
    canvas: { width: 1672, height: 948 },
    axis: 837,
    cards: [rect(172, 358, 599, 760), rect(623, 358, 1051, 760), rect(1074, 358, 1500, 760)],
    title: { size: 45, baselines: [634, 634, 634] },
    rule: { dy: 19, length: 76 },
    text: { size: 31, dy: 57, step: 35 },
    plate: rect(577, 354, 1097, 744),
    object: { width: 400, height: 280 },
    header: {
      heritage: { size: 41, baseline: 57, trackingEm: 0.1 },
      subtitle: { size: 15, baseline: 85, trackingEm: 0.2 },
      title: { size: 94, baseline: 176 },
      script: { size: 84, baseline: 234 },
    },
    intro: { lines: [], size: 38, baseline: 291, step: 0, maxWidth: 1180, singleLine: true, italic: true },
    footer: { lines: [], size: 36, baseline: 842, step: 0, maxWidth: 800, italic: true },
    thanks: { size: 41, baseline: 894 },
    confirmation: { phraseBaseline: 291, inviteBaseline: 788, inviteSize: 25, actionsTop: 806, arrangement: "row", fieldWidth: 220, fieldHeight: 44, actionsMaxWidth: 700, phraseMaxWidth: 1000, buttonMaxWidth: 420, phraseSingleLine: true },
    phrase: { size: 32, lineHeight: 1.25 },
  },
  epureMobile: {
    canvas: { width: 941, height: 1667 },
    axis: 470,
    cards: [rect(40, 496, 463, 882), rect(478, 496, 903, 882), rect(200, 901, 742, 1249)],
    title: { size: 45, baselines: [741, 741, 1117] },
    rule: { dy: 23, length: 76 },
    text: { size: 34, dy: 64, step: 38 },
    plate: rect(160, 484, 781, 944),
    object: { width: 560, height: 400 },
    header: {
      heritage: { size: 41, baseline: 60, trackingEm: 0.13 },
      subtitle: { size: 19, baseline: 90, trackingEm: 0.34 },
      title: { size: 102, baseline: 246, trackingEm: 0.01 },
      script: { size: 85, baseline: 312 },
    },
    intro: { lines: [], size: 40, baseline: 415, step: 44, maxWidth: 720, singleLine: true, italic: true },
    footer: { lines: [], size: 39, baseline: 1357, step: 40, maxWidth: 700, italic: true },
    thanks: { size: 46, baseline: 1424 },
    confirmation: { phraseBaseline: 416, inviteBaseline: 1000, inviteSize: 34, actionsTop: 1024, buttonTop: 1140, arrangement: "column", fieldWidth: 230, fieldHeight: 44, actionsMaxWidth: 640, phraseMaxWidth: 680, buttonMaxWidth: 640 },
    phrase: { size: 37, lineHeight: 1.16 },
  },
  epureDesktop: {
    canvas: { width: 1672, height: 913 },
    axis: 836,
    cards: [rect(139, 355, 598, 691), rect(616, 355, 1062, 691), rect(1080, 355, 1536, 691)],
    title: { size: 42, baselines: [573, 573, 573] },
    rule: { dy: 18, length: 74 },
    text: { size: 31, dy: 55, step: 33 },
    plate: rect(566, 352, 1106, 692),
    object: { width: 500, height: 300 },
    header: {
      heritage: { size: 32, baseline: 34, trackingEm: 0.16 },
      subtitle: { size: 15, baseline: 59, trackingEm: 0.34 },
      title: { size: 102, baseline: 143, trackingEm: 0.02 },
      script: { size: 88, baseline: 205 },
    },
    intro: { lines: [], size: 40, baseline: 273, step: 0, maxWidth: 1260, singleLine: true, italic: true },
    footer: { lines: [], size: 39, baseline: 798, step: 0, maxWidth: 900, italic: true },
    thanks: { size: 45, baseline: 863 },
    confirmation: { phraseBaseline: 273, inviteBaseline: 744, inviteSize: 25, actionsTop: 762, arrangement: "row", fieldWidth: 260, fieldHeight: 44, actionsMaxWidth: 760, phraseMaxWidth: 1100, buttonMaxWidth: 420, phraseSingleLine: true },
    phrase: { size: 33, lineHeight: 1.25 },
  },
};

const CARD_KEYS = ["Lys", "Geste", "Coeur"] as const;

function cards(L: Layout, M: OfferingsMeasures, kinds: readonly OfferingKind[], prefix: string, plate: Omit<OfferingsV1Plate, "box">): OfferingsV1Card[] {
  const art = [M.lys, M.geste, M.coeur];
  return kinds.map((kind, i) => {
    const baseline = L.title.baselines[i];
    return {
      kind,
      box: L.cards[i],
      title: { lines: [], size: L.title.size, baseline, step: 0 },
      description: { lines: [], size: L.text.size, baseline: baseline + L.text.dy, step: L.text.step },
      ink: { title: M.ink.cardTitle, body: M.ink.cardBody },
      face: {
        ...plate,
        illustration: { image: src(`${prefix}Card${CARD_KEYS[i]}`), box: box(art[i]) },
        rule: { y: baseline + L.rule.dy, length: L.rule.length, stroke: 2.5, color: prefix.includes("Epure") ? M.ink.cardRule : M.ink.script },
      },
    };
  });
}

const scene = (L: Layout, plate: OfferingsV1Plate, own: Pick<OfferingsV1Scene, "object" | "box"> & Partial<OfferingsV1Scene>): OfferingsV1Scene => ({
  plate,
  confirmation: { lines: [], ...L.phrase, textMaxWidth: L.confirmation.phraseMaxWidth ?? 600 },
  lift: 0,
  buttonMaxWidth: L.confirmation.buttonMaxWidth ?? 420,
  ...own,
});

/** Boîte de rapport `width / height`, la plus grande dans l'objet, centrée. */
function centred(L: Layout, width: number, height: number, factor = 1): OfferingsV1Box {
  const k = Math.min(L.object.width / width, L.object.height / height) * factor;
  const cx = L.plate.left + L.plate.width / 2;
  const cy = L.plate.top + L.plate.height / 2;
  return { left: cx - (width * k) / 2, top: cy - (height * k) / 2, width: width * k, height: height * k };
}

/** La flamme HD, seule source de lumière des bougies et des diyas Intemporel :
 * sa base (0,509 ; 0,9135 de l'image) est posée sur la mèche. */
function flameOn(wick: readonly [number, number], width: number): Pick<OfferingsV1Scene, "flame" | "halo"> {
  const height = (width * 2) / 3;
  return {
    flame: { image: `${HD}/flamme`, box: { left: wick[0] - width * 0.509, top: wick[1] - height * 0.9135, width, height }, wick },
    halo: { cx: wick[0], cy: wick[1] - height * 0.46, rx: width * 0.7, ry: width * 0.756, peak: 0.22, rgb: [255, 226, 180] },
  };
}

function intemporelScenes(L: Layout, M: OfferingsMeasures, universe: Universe, format: Format, plate: OfferingsV1Plate): OfferingsEngineComposition["scenes"] {
  const cx = L.plate.left + L.plate.width / 2;
  const cy = L.plate.top + L.plate.height / 2;
  const disc = { cx, cy, r: L.plate.height * 0.43 };
  const make = (object: string, b: OfferingsV1Box, extra: Partial<OfferingsV1Scene> = {}) => scene(L, plate, { object, box: b, disc, shadows: [LARGE, CONTACT], ...extra });
  const hd = centred(L, 1536, 1024, 1.05);
  // Feuillages bordeaux des maquettes indiennes (le lys Mobile garde l'olive).
  const own = (kind: "lys" | "coeur") => (universe === "indien" && (kind === "coeur" || format === "Desktop") ? `${HD_INDIEN}/offrandes-${kind}-indien` : `${HD}/${kind}`);
  const common = { lys: make(own("lys"), hd), coeur: make(own("coeur"), hd) };
  switch (specificGestureOf(universe)) {
    case "douaa":
      return { ...common, douaa: make(F.culturesOfferingsMisbaha.src, centred(L, 620, 432)) };
    case "pierre":
      return { ...common, pierre: make(F.culturesOfferingsStone.src, centred(L, 631, 401)) };
    case "diya": {
      const b = { ...centred(L, 540, 380, 0.92) };
      b.top += b.height * 0.1;
      const k = b.width / 540;
      return { ...common, diya: make(F.culturesOfferingsDiya.src, b, flameOn([b.left + 280.5 * k, b.top + 38 * k], 250 * k)) };
    }
    case "graine": {
      const b = { ...centred(L, 592, 392, 0.95) };
      b.top += b.height * 0.05;
      const k = b.width / 592;
      return {
        ...common,
        graine: make(F.culturesOfferingsBowl.src, b, {
          deposit: { image: F.culturesOfferingsSeed.src, box: { left: b.left + 177 * k, top: b.top - 32 * k, width: 299 * k, height: 182 * k } },
        }),
      };
    }
    default: {
      // Proportions de la bougie universelle (boîte 622 × 415).
      const b = { ...hd, top: hd.top + hd.height * 0.08 };
      const k = b.width / 622;
      return {
        ...common,
        bougie: make(`${HD}/bougie`, b, {
          ...flameOn([b.left + 317.72 * k, b.top + 101.25 * k], 239 * k),
          wax: { cx: 317.72 * k, cy: 111.38 * k, rx: 151.88 * k, ry: 70.88 * k, peak: 0.42, rgb: [255, 214, 150] },
        }),
      };
    }
  }
}

/** Marge de l'image du cadre autour de son trait (px de canevas). */
const FRAME_OUTSETS: Readonly<Record<Universe, readonly [number, number]>> = {
  musulman: [7, 10],
  chretien: [12, 9],
  juif: [10, 8],
  indien: [13, 10],
  africain: [11, 8],
};

/** Mèche des illustrations Épure, dans le calque natif, et taille du calque. */
const EPURE_WICKS: Readonly<Record<string, { wick: readonly [number, number]; size: readonly [number, number] }>> = {
  chretienMobile: { wick: [188, 107], size: [387, 245] },
  chretienDesktop: { wick: [176, 94], size: [345, 219] },
  indienMobile: { wick: [169, 97], size: [348, 245] },
  indienDesktop: { wick: [166.5, 81], size: [366, 219] },
};

function epureScenes(L: Layout, M: OfferingsMeasures, universe: Universe, format: Format, prefix: string, plate: OfferingsV1Plate): OfferingsEngineComposition["scenes"] {
  const at = (b: readonly [number, number, number, number]) => centred(L, b[2], b[3]);
  const gesture = at(M.geste);
  const common = {
    lys: scene(L, plate, { object: src(`${prefix}CardLys`), box: at(M.lys) }),
    coeur: scene(L, plate, { object: src(`${prefix}CardCoeur`), box: at(M.coeur) }),
  };
  const kind = specificGestureOf(universe);
  if (kind === "bougie" || kind === "diya") {
    const { wick, size } = EPURE_WICKS[`${universe}${format}`];
    return {
      ...common,
      [kind]: scene(L, plate, {
        object: src(`${prefix}Unlit`),
        box: gesture,
        rays: { image: src(`${prefix}Halo`), box: gesture },
        flame: {
          image: src(`${prefix}Flame`),
          box: gesture,
          wick: [gesture.left + (gesture.width * wick[0]) / size[0], gesture.top + (gesture.height * wick[1]) / size[1]],
        },
      }),
    };
  }
  if (kind === "graine") {
    return { ...common, graine: scene(L, plate, { object: src(`${prefix}Bowl`), box: gesture, deposit: { image: src(`${prefix}Seed`), box: gesture } }) };
  }
  return { ...common, [kind]: scene(L, plate, { object: src(`${prefix}CardGeste`), box: gesture }) };
}

function compose(collection: "intemporel" | "epure", universe: Universe, format: Format): OfferingsEngineComposition {
  const intemporel = collection === "intemporel";
  const prefix = `${universe}Offerings${intemporel ? "Intemporel" : "Epure"}${format}`;
  const L = LAYOUTS[`${collection}${format}`];
  const M = measuresOf(`${collection}-${universe}-${format.toLowerCase()}`);
  const kinds: readonly OfferingKind[] = ["lys", specificGestureOf(universe), "coeur"];
  const plate: Omit<OfferingsV1Plate, "box"> = {
    fill: M.ink.paper,
    radius: 38,
    ...(intemporel && { frame: { image: src(`${prefix}Frame`), slice: 84, outset: FRAME_OUTSETS[universe] } }),
  };
  const scenePlate = { ...plate, box: L.plate };
  const motif = (name: "Sep" | "Pied" | "Coeur", b: readonly [number, number, number, number]) => ({ image: src(`${prefix}Orn${name}`), box: box(b) });
  const divider = (y: number, rules: OfferingsV1Divider["rules"], own: Partial<OfferingsV1Divider> = {}): OfferingsV1Divider => ({
    y,
    rules,
    color: intemporel && format === "Mobile" ? M.ink.title : M.ink.script,
    ...own,
  });
  const heart = M.heart === null ? undefined : motif("Coeur", M.heart);
  const sepY = Math.round(M.sep[1] + M.sep[3] / 2);
  const cultural: OfferingsEngineComposition["cultural"] = intemporel
    ? format === "Mobile"
      ? {
          lockupLeft: 413,
          headerDividers: [divider(sepY, [[350, 431], [510, 592]], { motif: motif("Sep", M.sep) })],
          cardDividers: [
            divider(1330, [], { motif: motif("Pied", M.pied) }),
            divider(1480, [], { motif: heart }),
            divider(1514, [[376, 464], [478, 566]], { gem: 471 }),
          ],
          thanks: { ...L.thanks, color: M.ink.thanks },
          footerColor: M.ink.footer,
          tag: { x: 846, y: 240, size: 27, step: 35, rotate: -11, heart: { image: src(`${prefix}OrnCoeur`), box: { left: 834, top: 320, width: 34, height: 41 } } },
        }
      : {
          lockupLeft: 783,
          headerDividers: [divider(325, [[612, 787], [892, 1066]], { motif: motif("Sep", M.sep) })],
          cardDividers: [
            divider(797, [[594, 783], [896, 1084]], { motif: motif("Pied", M.pied) }),
            divider(923, [[684, 811], [868, 996]], { motif: heart }),
          ],
          thanks: { ...L.thanks, color: M.ink.thanks },
          footerColor: M.ink.footer,
        }
    : format === "Mobile"
      ? {
          headerDividers: [divider(359, [[318, 414], [526, 622]], { motif: motif("Sep", M.sep) })],
          cardDividers: [
            divider(1296, [[258, 421], [521, 682]], { motif: motif("Pied", M.pied) }),
            divider(1462, [[338, 433], [507, 604]], { motif: heart }),
          ],
          thanks: { ...L.thanks, color: M.ink.thanks },
          footerColor: M.ink.footer,
        }
      : {
          headerDividers: [divider(317, [[530, 796], [876, 1143]], { motif: motif("Sep", M.sep) })],
          cardDividers: [divider(737, [[552, 796], [876, 1122]], { motif: motif("Pied", M.pied) })],
          thanks: { ...L.thanks, color: M.ink.thanks },
          footerColor: M.ink.footer,
        };
  const front = FRONTS[`${prefix}Front`];
  if (front !== undefined) cultural.front = { image: src(`${prefix}Front`), box: front };
  const fond = { avif: src(`${prefix}FondAvif`), webp: src(`${prefix}Fond`) };
  return {
    canvas: L.canvas,
    axis: L.axis,
    fond,
    header: L.header,
    confirmationLayout: L.confirmation,
    // Filets officiels du logo Épure ; l'Intemporel n'en a pas.
    ...(!intemporel && {
      ornaments: {
        subtitleRules: { y: L.header.subtitle.baseline - 5, length: 62, gap: 16, stroke: 2 },
        separator: { y: 0, ruleLength: 0, gap: 0, stroke: 0, sprig: motif("Sep", M.sep) },
        footer: { y: 0, ruleLength: 0, gap: 0, stroke: 0, heart: motif("Pied", M.pied) },
      },
    }),
    scenes: intemporel ? intemporelScenes(L, M, universe, format, scenePlate) : epureScenes(L, M, universe, format, prefix, scenePlate),
    selection: { decor: fond, intro: L.intro, footer: L.footer, cards: cards(L, M, kinds, prefix, plate) },
    cultural,
  };
}

/** Le décor qui passe devant la première carte : bouton (Mobile), feuilles
 * et pointe du médaillon (juif, Desktop). */
const BUD: OfferingsV1Box = { left: 44, top: 736, width: 72, height: 64 };
const FRONTS: Readonly<Record<string, OfferingsV1Box>> = {
  chretienOfferingsIntemporelMobileFront: BUD,
  musulmanOfferingsIntemporelMobileFront: BUD,
  juifOfferingsIntemporelMobileFront: BUD,
  indienOfferingsIntemporelMobileFront: BUD,
  africainOfferingsIntemporelMobileFront: BUD,
  juifOfferingsIntemporelDesktopFront: { left: 188, top: 716, width: 224, height: 96 },
};

function ink(collection: "intemporel" | "epure", M: OfferingsMeasures): OfferingsV1Ink {
  const base = collection === "intemporel" ? OFFERINGS_V1_INK.light : OFFERINGS_EPURE_INK;
  const { title, script, body, lockup } = M.ink;
  return collection === "intemporel"
    ? { ...base, title, script, body, lockup, buttonLine: script, buttonLabel: title, fieldLine: script, fieldHint: body, fieldFocusLine: title }
    : { ...base, title, script, body, lockup, buttonLine: title, buttonLabel: title };
}

function composition<C extends "intemporel" | "epure", U extends Universe>(collection: C, universe: U, veil: string): OfferingsCulturalComposition {
  return {
    id: `${collection}-${universe}`,
    collection,
    ink: ink(collection, measuresOf(`${collection}-${universe}-mobile`)),
    veil,
    mobile: compose(collection, universe, "Mobile"),
    desktop: compose(collection, universe, "Desktop"),
  };
}

const PAPER = "rgb(243 227 213)";

export const SYMBOLIC_OFFERINGS_COMPOSITIONS = {
  "intemporel-musulman": composition("intemporel", "musulman", PAPER),
  "epure-musulman": composition("epure", "musulman", "#02170F"),
  "intemporel-chretien": composition("intemporel", "chretien", PAPER),
  "epure-chretien": composition("epure", "chretien", "#190630"),
  "intemporel-juif": composition("intemporel", "juif", PAPER),
  "epure-juif": composition("epure", "juif", "#04152B"),
  "intemporel-indien": composition("intemporel", "indien", PAPER),
  "epure-indien": composition("epure", "indien", "#2A0514"),
  "intemporel-africain": composition("intemporel", "africain", PAPER),
  "epure-africain": composition("epure", "africain", "#3A0C02"),
} as const;
