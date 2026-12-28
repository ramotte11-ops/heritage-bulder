import { DECOR_FINGERPRINTS as F } from "@/config/decor-fingerprints";
import { HERO_COMPOSITIONS } from "@/config/hero-compositions";
import type { BandPaperTokens } from "@/config/epure-paper";
import type { DeathNoticeEpureComposition, DeathNoticeInk, DeathNoticeIntemporelComposition } from "./types";

export * from "./types";
export * from "./layout";

/**
 * 13-B.04 — the cultural Avis de décès, by artistic identity. A new universe
 * adds its two entries here and nothing else: the identity stored for the
 * Hero already selects them (`config/artistic-catalogue.ts`).
 */

const MOBILE = { canvas: { width: 941, height: 1671 }, fadePx: 40 } as const;
const DESKTOP = { canvas: { width: 1672, height: 941 }, fadePx: 40 } as const;

type Asset = { src: string };
/** Master and band, AVIF first. */
type Images = readonly [masterAvif: Asset, master: Asset, bandAvif: Asset, band: Asset];

function paper(mobile: Images, mobileCut: number, desktop: Images, desktopCut: number): BandPaperTokens {
  const images = ([masterAvif, master, bandAvif, band]: Images) => ({
    master: { avif: masterAvif.src, webp: master.src },
    band: { avif: bandAvif.src, webp: band.src },
  });
  return {
    mobile: { ...MOBILE, ...images(mobile), cutY: mobileCut },
    desktop: { ...DESKTOP, ...images(desktop), cutY: desktopCut },
  };
}

function intemporel(
  universe: "musulman" | "chretien" | "juif" | "indien" | "africain",
  own: {
    images: readonly [mobile: Images, desktop: Images];
    pictos: readonly [mobile: Asset, desktop: Asset];
    ink: DeathNoticeInk;
    inscriptionAt: DeathNoticeIntemporelComposition["inscriptionAt"];
  },
): DeathNoticeIntemporelComposition {
  // The Hero's drawing, its ink and its proofreading status: never restated.
  const { inscription, inscriptionInk } = HERO_COMPOSITIONS[`intemporel-${universe}`];
  return {
    id: `intemporel-${universe}`,
    collection: "intemporel",
    variant: "dark",
    paper: paper(own.images[0], 900, own.images[1], 500),
    sprites: { mobile: { src: own.pictos[0].src, cells: 7 }, desktop: { src: own.pictos[1].src, cells: 6 } },
    ink: own.ink,
    inscription,
    inscriptionInk,
    inscriptionAt: own.inscriptionAt,
  };
}

function epure(
  universe: string,
  own: {
    images: readonly [mobile: Images, desktop: Images];
    pictos: readonly [mobile: Asset, desktop: Asset];
    ink: DeathNoticeInk;
    mobileCut?: number;
    desktopCut?: number;
  },
): DeathNoticeEpureComposition {
  return {
    id: `epure-${universe}`,
    collection: "epure",
    variant: "light",
    paper: paper(own.images[0], own.mobileCut ?? 967, own.images[1], own.desktopCut ?? 560),
    sprites: { mobile: { src: own.pictos[0].src, cells: 6 }, desktop: { src: own.pictos[1].src, cells: 5 } },
    ink: own.ink,
  };
}

export const DEATH_NOTICE_COMPOSITIONS = {
  "intemporel-chretien": intemporel("chretien", {
    images: [
      [F.chretienAvisIntemporelMobileMasterAvif, F.chretienAvisIntemporelMobileMaster, F.chretienAvisIntemporelMobileBandAvif, F.chretienAvisIntemporelMobileBand],
      [F.chretienAvisIntemporelDesktopMasterAvif, F.chretienAvisIntemporelDesktopMaster, F.chretienAvisIntemporelDesktopBandAvif, F.chretienAvisIntemporelDesktopBand],
    ],
    pictos: [F.chretienAvisIntemporelMobilePictos, F.chretienAvisIntemporelDesktopPictos],
    ink: { name: "#EED7C7", text: "#EED9CB", label: "#E4C6B6", accent: "#B9846A", rule: "rgba(185, 132, 106, 0.62)" },
    inscriptionAt: [695, 28, 290],
  }),
  "epure-chretien": epure("chretien", {
    images: [
      [F.chretienAvisEpureMobileMasterAvif, F.chretienAvisEpureMobileMaster, F.chretienAvisEpureMobileBandAvif, F.chretienAvisEpureMobileBand],
      [F.chretienAvisEpureDesktopMasterAvif, F.chretienAvisEpureDesktopMaster, F.chretienAvisEpureDesktopBandAvif, F.chretienAvisEpureDesktopBand],
    ],
    pictos: [F.chretienAvisEpureMobilePictos, F.chretienAvisEpureDesktopPictos],
    ink: { name: "#340A45", text: "#1B0B20", label: "#531A52", accent: "#6E3F78", rule: "rgba(52, 10, 69, 0.5)" },
  }),
  "intemporel-musulman": intemporel("musulman", {
    images: [
      [F.musulmanAvisIntemporelMobileMasterAvif, F.musulmanAvisIntemporelMobileMaster, F.musulmanAvisIntemporelMobileBandAvif, F.musulmanAvisIntemporelMobileBand],
      [F.musulmanAvisIntemporelDesktopMasterAvif, F.musulmanAvisIntemporelDesktopMaster, F.musulmanAvisIntemporelDesktopBandAvif, F.musulmanAvisIntemporelDesktopBand],
    ],
    pictos: [F.musulmanAvisIntemporelMobilePictos, F.musulmanAvisIntemporelDesktopPictos],
    ink: { name: "#FAF0D6", text: "#FAF0D6", label: "#F6E8C6", accent: "#DFB765", rule: "rgba(223, 183, 101, 0.62)" },
    inscriptionAt: [672, 42, 338],
  }),
  "epure-musulman": epure("musulman", {
    images: [
      [F.musulmanAvisEpureMobileMasterAvif, F.musulmanAvisEpureMobileMaster, F.musulmanAvisEpureMobileBandAvif, F.musulmanAvisEpureMobileBand],
      [F.musulmanAvisEpureDesktopMasterAvif, F.musulmanAvisEpureDesktopMaster, F.musulmanAvisEpureDesktopBandAvif, F.musulmanAvisEpureDesktopBand],
    ],
    pictos: [F.musulmanAvisEpureMobilePictos, F.musulmanAvisEpureDesktopPictos],
    ink: { name: "#06331F", text: "#0B150F", label: "#0A3320", accent: "#2F6B45", rule: "rgba(6, 51, 31, 0.5)" },
    mobileCut: 954,
  }),
  "intemporel-juif": intemporel("juif", {
    images: [
      [F.juifAvisIntemporelMobileMasterAvif, F.juifAvisIntemporelMobileMaster, F.juifAvisIntemporelMobileBandAvif, F.juifAvisIntemporelMobileBand],
      [F.juifAvisIntemporelDesktopMasterAvif, F.juifAvisIntemporelDesktopMaster, F.juifAvisIntemporelDesktopBandAvif, F.juifAvisIntemporelDesktopBand],
    ],
    pictos: [F.juifAvisIntemporelMobilePictos, F.juifAvisIntemporelDesktopPictos],
    ink: { name: "#F2E1CE", text: "#F2E3D0", label: "#EFE0CC", accent: "#CB9472", rule: "rgba(203, 148, 114, 0.62)" },
    inscriptionAt: [721, 44, 230],
  }),
  "epure-juif": epure("juif", {
    images: [
      [F.juifAvisEpureMobileMasterAvif, F.juifAvisEpureMobileMaster, F.juifAvisEpureMobileBandAvif, F.juifAvisEpureMobileBand],
      [F.juifAvisEpureDesktopMasterAvif, F.juifAvisEpureDesktopMaster, F.juifAvisEpureDesktopBandAvif, F.juifAvisEpureDesktopBand],
    ],
    pictos: [F.juifAvisEpureMobilePictos, F.juifAvisEpureDesktopPictos],
    ink: { name: "#04164A", text: "#0A1030", label: "#0A1A56", accent: "#33427E", rule: "rgba(4, 22, 74, 0.5)" },
  }),
  "intemporel-indien": intemporel("indien", {
    images: [
      [F.indienAvisIntemporelMobileMasterAvif, F.indienAvisIntemporelMobileMaster, F.indienAvisIntemporelMobileBandAvif, F.indienAvisIntemporelMobileBand],
      [F.indienAvisIntemporelDesktopMasterAvif, F.indienAvisIntemporelDesktopMaster, F.indienAvisIntemporelDesktopBandAvif, F.indienAvisIntemporelDesktopBand],
    ],
    pictos: [F.indienAvisIntemporelMobilePictos, F.indienAvisIntemporelDesktopPictos],
    ink: { name: "#F6DAC2", text: "#F7DCC6", label: "#F2D6C4", accent: "#D0826B", rule: "rgba(208, 130, 107, 0.62)" },
    inscriptionAt: [709, 40, 250],
  }),
  "epure-indien": epure("indien", {
    images: [
      [F.indienAvisEpureMobileMasterAvif, F.indienAvisEpureMobileMaster, F.indienAvisEpureMobileBandAvif, F.indienAvisEpureMobileBand],
      [F.indienAvisEpureDesktopMasterAvif, F.indienAvisEpureDesktopMaster, F.indienAvisEpureDesktopBandAvif, F.indienAvisEpureDesktopBand],
    ],
    pictos: [F.indienAvisEpureMobilePictos, F.indienAvisEpureDesktopPictos],
    ink: { name: "#470419", text: "#2E0A12", label: "#560E22", accent: "#8A4238", rule: "rgba(71, 4, 25, 0.5)" },
  }),
  "intemporel-africain": intemporel("africain", {
    images: [
      [F.africainAvisIntemporelMobileMasterAvif, F.africainAvisIntemporelMobileMaster, F.africainAvisIntemporelMobileBandAvif, F.africainAvisIntemporelMobileBand],
      [F.africainAvisIntemporelDesktopMasterAvif, F.africainAvisIntemporelDesktopMaster, F.africainAvisIntemporelDesktopBandAvif, F.africainAvisIntemporelDesktopBand],
    ],
    pictos: [F.africainAvisIntemporelMobilePictos, F.africainAvisIntemporelDesktopPictos],
    ink: { name: "#F9DBB3", text: "#F9DBB7", label: "#F9DCBC", accent: "#DE9763", rule: "rgba(222, 151, 99, 0.62)" },
    inscriptionAt: [718, 28, 240],
  }),
  "epure-africain": epure("africain", {
    images: [
      [F.africainAvisEpureMobileMasterAvif, F.africainAvisEpureMobileMaster, F.africainAvisEpureMobileBandAvif, F.africainAvisEpureMobileBand],
      [F.africainAvisEpureDesktopMasterAvif, F.africainAvisEpureDesktopMaster, F.africainAvisEpureDesktopBandAvif, F.africainAvisEpureDesktopBand],
    ],
    pictos: [F.africainAvisEpureMobilePictos, F.africainAvisEpureDesktopPictos],
    ink: { name: "#4E1406", text: "#4C1108", label: "#521408", accent: "#98491F", rule: "rgba(78, 20, 6, 0.5)" },
    // Above the wash of the right edge.
    desktopCut: 505,
  }),
} as const;

export type DeathNoticeCompositionId = keyof typeof DEATH_NOTICE_COMPOSITIONS;
