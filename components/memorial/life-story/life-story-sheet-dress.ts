import type { LifeStoryComposition } from "@/config/life-story-compositions";
import { LIFE_STORY_CELLS, LIFE_STORY_CULTURAL_MEASURES } from "@/config/life-story-compositions";
import { RECIT_EPURE_PAPER } from "@/config/recit-de-vie-epure-tokens";
import { RECIT_V2_MOBILE_ARTWORKS, type RecitV2Artwork, type RecitV2MobileArtworkTokens } from "@/config/recit-de-vie-v2-tokens";

/**
 * 13-B.06 — l'habit du feuillet « Lire la suite » : le papier, l'encre et le
 * filet de la composition affichée, rien d'autre. Un seul feuillet pour
 * toutes les collections et tous les univers ; seules ces valeurs changent,
 * et aucune image étrangère à la composition n'y figure.
 */

interface SheetPaper {
  images: string;
  sizes: string;
  repeat: string;
  blend: string;
}

export interface LifeStorySheetDress {
  id: string;
  collection: "intemporel" | "epure";
  /** Fond uni sous le papier : le texte reste lisible avant toute image. */
  ground: string;
  title: string;
  text: string;
  accent: string;
  paper: { mobile: SheetPaper; desktop: SheetPaper };
  /** Le motif culturel (première cellule du sprite de la composition). */
  symbol?: { mobile: string; desktop: string; cells: { mobile: number; desktop: number }; ratio: { mobile: number; desktop: number } };
}

const v2 = (artwork: RecitV2Artwork, T: RecitV2MobileArtworkTokens, ground: string): LifeStorySheetDress => {
  const paper = (P: Pick<RecitV2MobileArtworkTokens, "paperGrains" | "paperProfile">): SheetPaper => ({
    images: [...P.paperGrains.map((grain) => `url(${grain.src})`), P.paperProfile].join(", "),
    sizes: [...P.paperGrains.map((grain) => `${grain.tileWidth}px auto`), "100% 100%"].join(", "),
    repeat: [...P.paperGrains.map(() => "repeat"), "no-repeat"].join(", "),
    blend: [...P.paperGrains.map((grain) => grain.blend), "normal"].join(", "),
  });
  return { id: artwork, collection: "intemporel", ground, title: T.ink, text: T.ink, accent: T.accentRule, paper: { mobile: paper(T), desktop: paper(T.desktop) } };
};

export const RECIT_V2_SHEET_DRESS: Readonly<Record<RecitV2Artwork, LifeStorySheetDress>> = {
  ivoireChampagne: v2("ivoireChampagne", RECIT_V2_MOBILE_ARTWORKS.ivoireChampagne, "#f3dcc0"),
  bleuPetrole: v2("bleuPetrole", RECIT_V2_MOBILE_ARTWORKS.bleuPetrole, "#00171d"),
};

const epurePaper = ({ grain, tone }: (typeof RECIT_EPURE_PAPER)["mobile"]): SheetPaper => ({
  images: `url(${grain.src}), url(${tone})`,
  sizes: `${grain.tileWidth}px auto, 100% 100%`,
  repeat: "repeat, no-repeat",
  blend: "multiply, normal",
});

export const RECIT_EPURE_SHEET_DRESS: LifeStorySheetDress = {
  id: "epure",
  collection: "epure",
  ground: "#203845",
  title: "#f7f5f0",
  text: "#f7f5f0",
  accent: "#d3583b",
  paper: { mobile: epurePaper(RECIT_EPURE_PAPER.mobile), desktop: epurePaper(RECIT_EPURE_PAPER.desktop) },
};

/** 13-B.07 — ce qu'une composition culturelle, de quelque rubrique que ce
 * soit, apporte à son feuillet : son papier, ses encres et son motif. */
export function compositionSheetDress(
  composition: Pick<LifeStoryComposition, "id" | "collection" | "paper" | "sprites" | "ground"> & { ink: { title: string; text: string; accent: string } },
  { cells, ratio }: Pick<NonNullable<LifeStorySheetDress["symbol"]>, "cells" | "ratio">,
): LifeStorySheetDress {
  const { collection, ink, paper, sprites } = composition;
  const band = ({ band: { avif, webp } }: LifeStoryComposition["paper"]["mobile"]): SheetPaper => ({
    images: `image-set(url(${avif}) type("image/avif"), url(${webp}) type("image/webp"))`,
    sizes: "100% auto",
    repeat: "repeat",
    blend: "normal",
  });
  return {
    id: composition.id,
    collection,
    ground: composition.ground,
    title: ink.title,
    text: ink.text,
    accent: ink.accent,
    paper: { mobile: band(paper.mobile), desktop: band(paper.desktop) },
    symbol: { ...sprites, cells, ratio },
  };
}

export function culturalSheetDress(composition: LifeStoryComposition): LifeStorySheetDress {
  const { mobile, desktop } = LIFE_STORY_CULTURAL_MEASURES[composition.collection];
  const cells = LIFE_STORY_CELLS[composition.collection];
  return compositionSheetDress(composition, {
    cells: { mobile: cells.mobile.length, desktop: cells.desktop.length },
    ratio: { mobile: mobile.cell.height / mobile.cell.width, desktop: desktop.cell.height / desktop.cell.width },
  });
}
