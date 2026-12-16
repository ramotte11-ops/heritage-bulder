"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import { CONTRIBUTIONS_CARD_INK, CONTRIBUTIONS_LINE_HEIGHT, CONTRIBUTIONS_RENDER_ASSETS as ASSETS } from "@/config/contributions-render-v1";
import {
  CONTRIBUTIONS_EPURE_CARDS,
  CONTRIBUTIONS_EPURE_CONDOLENCE_FRAME,
  CONTRIBUTIONS_EPURE_FILES as EPURE,
  CONTRIBUTIONS_EPURE_INK as INK,
  CONTRIBUTIONS_EPURE_POLAROID,
  CONTRIBUTIONS_EPURE_RATIOS as RATIO,
  type EpureCardDress,
} from "@/config/contributions-epure-v1";
import type { ContributionTextFormat } from "@/lib/memorial/contributions/contribution-shapes";

/**
 * 13-L5 — l'HABIT des cartes des Contributions (papiers, ornements, encres,
 * cadre, repères). Les scènes, l'Album et la lecture agrandie sont ceux du
 * moteur ; seul l'habit change d'une collection à l'autre. L'habit
 * Intemporel reprend, valeur pour valeur, les constantes M5–M6.
 */

type Frame = "desktop" | "mobile";
type Frac4 = readonly [number, number, number, number];

export interface ContributionsDress {
  collection: "intemporel" | "epure";
  frame: Frame;
  paper: Record<ContributionTextFormat | "polaroid", string>;
  /** Rameau d'une carte : fichier et rapport largeur / hauteur. */
  sprig: Record<ContributionTextFormat, { src: string; ratio: number }>;
  ink: {
    story: string;
    storySignature: string;
    storyRule: string;
    condolence: string;
    condolenceOverline: string;
    condolenceSignature: string;
    condolenceFrame: string;
    polaroidCaption: string;
  };
  /** Bords déchirés des récits, ruban du Polaroid (Intemporel). */
  deckle: boolean;
  tape: boolean;
  /** Interligne des corps de texte. */
  lineHeight: Record<ContributionTextFormat, number>;
  /** Filet avant la signature : position x (fractions) et y (fraction), ou null. */
  rule: Record<ContributionTextFormat, { x: readonly [number, number]; y: number } | null>;
  /** Cadre de la condoléance (fractions) ; null = cadre Intemporel. */
  condolenceFrame: { outer: Frac4; inner: Frac4; cornerReturns: boolean } | null;
  /** Repère « agrandir » propre à la collection (fractions du papier), sinon le repère du moteur. */
  glyph: { card: (format: ContributionTextFormat) => Frac4 | null; polaroid: Frac4 | null; color: (format: ContributionTextFormat | "polaroid") => string } | null;
  /** Épure : corps proportionnels au papier (Desktop). */
  cards: Readonly<Record<ContributionTextFormat, EpureCardDress>> | null;
  captionSizeOfH: number | null;
}

function intemporel(frame: Frame): ContributionsDress {
  return {
    collection: "intemporel",
    frame,
    paper: { condolence: ASSETS.paper.petrol, "story-tall": ASSETS.paper.ivory, "story-wide": ASSETS.paper.peach, polaroid: ASSETS.paper.polaroid },
    sprig: {
      condolence: { src: ASSETS.condolenceSprig, ratio: 72 / 95 },
      "story-tall": { src: ASSETS.storySprig, ratio: 87 / 135 },
      "story-wide": { src: ASSETS.storySprig, ratio: 87 / 135 },
    },
    ink: {
      story: CONTRIBUTIONS_CARD_INK.story,
      storySignature: CONTRIBUTIONS_CARD_INK.storySignature,
      storyRule: "#3a3029",
      condolence: CONTRIBUTIONS_CARD_INK.condolence,
      condolenceOverline: CONTRIBUTIONS_CARD_INK.condolenceOverline,
      condolenceSignature: CONTRIBUTIONS_CARD_INK.condolenceSignature,
      condolenceFrame: CONTRIBUTIONS_CARD_INK.condolenceFrame,
      polaroidCaption: CONTRIBUTIONS_CARD_INK.polaroidCaption,
    },
    deckle: true,
    tape: true,
    lineHeight: { condolence: CONTRIBUTIONS_LINE_HEIGHT, "story-tall": CONTRIBUTIONS_LINE_HEIGHT, "story-wide": CONTRIBUTIONS_LINE_HEIGHT },
    rule: { condolence: null, "story-tall": { x: [0.43, 0.59], y: 0.76 }, "story-wide": { x: [0.43, 0.59], y: 0.72 } },
    condolenceFrame: null,
    glyph: null,
    cards: null,
    captionSizeOfH: null,
  };
}

function epure(frame: Frame): ContributionsDress {
  const C = CONTRIBUTIONS_EPURE_CARDS;
  return {
    collection: "epure",
    frame,
    paper: { condolence: EPURE.paperPetrol, "story-tall": EPURE.paperIvory, "story-wide": EPURE.paperPeach, polaroid: EPURE.paperPolaroid },
    sprig: {
      condolence: frame === "desktop" ? { src: EPURE.sprigCondolence, ratio: RATIO.sprigCondolence } : { src: EPURE.sprigGold, ratio: RATIO.sprigGold },
      "story-tall": { src: EPURE.sprigIvory, ratio: RATIO.sprigIvory },
      "story-wide": { src: EPURE.sprigPeach, ratio: RATIO.sprigPeach },
    },
    ink: {
      story: INK.story,
      storySignature: INK.storySignature,
      storyRule: INK.storyRule,
      condolence: INK.condolence,
      condolenceOverline: INK.condolenceOverline,
      condolenceSignature: INK.condolenceSignature[frame],
      condolenceFrame: INK.condolenceAccent[frame],
      polaroidCaption: INK.polaroidCaption,
    },
    deckle: false,
    tape: false,
    lineHeight: { condolence: C.condolence.lineHeight, "story-tall": C["story-tall"].lineHeight, "story-wide": C["story-wide"].lineHeight },
    rule: { condolence: null, "story-tall": C["story-tall"].rule, "story-wide": C["story-wide"].rule },
    condolenceFrame: { ...CONTRIBUTIONS_EPURE_CONDOLENCE_FRAME, cornerReturns: CONTRIBUTIONS_EPURE_CONDOLENCE_FRAME.cornerReturns[frame] },
    glyph: {
      card: (format) => C[format].expandGlyph[frame],
      polaroid: CONTRIBUTIONS_EPURE_POLAROID.expandGlyph[frame],
      color: (format) => (format === "condolence" ? INK.condolenceAccent[frame] : format === "polaroid" ? "#FFFFFF" : INK.expandGlyph),
    },
    cards: C,
    captionSizeOfH: CONTRIBUTIONS_EPURE_POLAROID.captionSizeOfH,
  };
}

const CACHE = new Map<string, ContributionsDress>();

/** L'habit d'un thème dans un repère (mémorisé : même objet à chaque appel). */
export function contributionsDress(theme: ContributionsTheme, frame: Frame): ContributionsDress {
  const key = `${theme === "epure" ? "epure" : "intemporel"}-${frame}`;
  let d = CACHE.get(key);
  if (!d) {
    d = theme === "epure" ? epure(frame) : intemporel(frame);
    CACHE.set(key, d);
  }
  return d;
}

const DressContext = createContext<ContributionsDress>(contributionsDress("light", "mobile"));

export function ContributionsDressProvider({ theme, frame, children }: { theme: ContributionsTheme; frame: Frame; children: ReactNode }) {
  return <DressContext.Provider value={contributionsDress(theme, frame)}>{children}</DressContext.Provider>;
}

/** L'habit des cartes en cours (Intemporel Mobile par défaut, comme avant L5). */
export function useContributionsDress(): ContributionsDress {
  return useContext(DressContext);
}
