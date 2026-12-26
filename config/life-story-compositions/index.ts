import { DECOR_FINGERPRINTS as F } from "@/config/decor-fingerprints";
import type { BandPaperTokens } from "@/config/epure-paper";
import type { LifeStoryEpureComposition, LifeStoryInk, LifeStoryIntemporelComposition } from "./types";

export * from "./types";
export * from "./layout";

/**
 * 13-B.06 — the cultural Récits de vie, by artistic identity. A new universe
 * adds its two entries here and nothing else: the identity stored for the
 * Hero already selects them (`config/artistic-catalogue.ts`).
 */

type Asset = { src: string };
/** Master and band (AVIF first), then the ornament sprite. */
type Images = readonly [masterAvif: Asset, master: Asset, bandAvif: Asset, band: Asset, pictos: Asset];

interface Own<Mobile> {
  images: readonly [mobile: Mobile, desktop: Images];
  ground: string;
  ink: LifeStoryInk;
}

const FADE = 40;

function paper(mobile: Images, desktop: Images): BandPaperTokens {
  const images = ([masterAvif, master, bandAvif, band]: Images) => ({
    master: { avif: masterAvif.src, webp: master.src },
    band: { avif: bandAvif.src, webp: band.src },
  });
  return {
    mobile: { canvas: { width: 941, height: 1672 }, fadePx: FADE, cutY: 930, ...images(mobile) },
    desktop: { canvas: { width: 1671, height: 941 }, fadePx: FADE, cutY: 500, ...images(desktop) },
  };
}

const intemporel = (universe: string, { images: [mobile, desktop], ground, ink }: Own<Images>): LifeStoryIntemporelComposition => ({
  id: `intemporel-${universe}`,
  collection: "intemporel",
  variant: "light",
  paper: paper(mobile, desktop),
  sprites: { mobile: mobile[4].src, desktop: desktop[4].src },
  ground,
  ink,
});

/** `null`: the Mobile mock-up is awaited. The Desktop files stand in for it
 * so that the entry is complete, and `awaiting` keeps it from being served. */
const epure = (universe: string, { images: [mobile, desktop], ground, ink }: Own<Images | null>): LifeStoryEpureComposition => ({
  id: `epure-${universe}`,
  collection: "epure",
  variant: "dark",
  paper: paper(mobile ?? desktop, desktop),
  sprites: { mobile: (mobile ?? desktop)[4].src, desktop: desktop[4].src },
  ground,
  ink,
  ...(mobile === null ? { awaiting: "mobile" as const } : {}),
});

export const LIFE_STORY_COMPOSITIONS = {
  "intemporel-musulman": intemporel("musulman", {
    images: [
      [F.musulmanRecitIntemporelMobileMasterAvif, F.musulmanRecitIntemporelMobileMaster, F.musulmanRecitIntemporelMobileBandAvif, F.musulmanRecitIntemporelMobileBand, F.musulmanRecitIntemporelMobilePictos],
      [F.musulmanRecitIntemporelDesktopMasterAvif, F.musulmanRecitIntemporelDesktopMaster, F.musulmanRecitIntemporelDesktopBandAvif, F.musulmanRecitIntemporelDesktopBand, F.musulmanRecitIntemporelDesktopPictos],
    ],
    ground: "#FCF4E8",
    ink: { title: "#04200F", text: "#0B1D12", number: "#03200F", accent: "#A87B33" },
  }),
  "epure-musulman": epure("musulman", {
    images: [
      null,
      [F.musulmanRecitEpureDesktopMasterAvif, F.musulmanRecitEpureDesktopMaster, F.musulmanRecitEpureDesktopBandAvif, F.musulmanRecitEpureDesktopBand, F.musulmanRecitEpureDesktopPictos],
    ],
    ground: "#022315",
    ink: { title: "#F7F4E5", text: "#E5ECE1", number: "#E8BF80", accent: "#E3B670" },
  }),
  "intemporel-chretien": intemporel("chretien", {
    images: [
      [F.chretienRecitIntemporelMobileMasterAvif, F.chretienRecitIntemporelMobileMaster, F.chretienRecitIntemporelMobileBandAvif, F.chretienRecitIntemporelMobileBand, F.chretienRecitIntemporelMobilePictos],
      [F.chretienRecitIntemporelDesktopMasterAvif, F.chretienRecitIntemporelDesktopMaster, F.chretienRecitIntemporelDesktopBandAvif, F.chretienRecitIntemporelDesktopBand, F.chretienRecitIntemporelDesktopPictos],
    ],
    ground: "#FCF2E7",
    ink: { title: "#2B0A40", text: "#2D103C", number: "#2E0A46", accent: "#9A7255" },
  }),
  "epure-chretien": epure("chretien", {
    images: [
      null,
      [F.chretienRecitEpureDesktopMasterAvif, F.chretienRecitEpureDesktopMaster, F.chretienRecitEpureDesktopBandAvif, F.chretienRecitEpureDesktopBand, F.chretienRecitEpureDesktopPictos],
    ],
    ground: "#3B194D",
    ink: { title: "#EFD8CB", text: "#E9D5D8", number: "#B9897A", accent: "#B08474" },
  }),
  "intemporel-juif": intemporel("juif", {
    images: [
      [F.juifRecitIntemporelMobileMasterAvif, F.juifRecitIntemporelMobileMaster, F.juifRecitIntemporelMobileBandAvif, F.juifRecitIntemporelMobileBand, F.juifRecitIntemporelMobilePictos],
      [F.juifRecitIntemporelDesktopMasterAvif, F.juifRecitIntemporelDesktopMaster, F.juifRecitIntemporelDesktopBandAvif, F.juifRecitIntemporelDesktopBand, F.juifRecitIntemporelDesktopPictos],
    ],
    ground: "#FDF2E6",
    ink: { title: "#04194A", text: "#0F1C46", number: "#021C48", accent: "#A97A48" },
  }),
  "epure-juif": epure("juif", {
    images: [
      null,
      [F.juifRecitEpureDesktopMasterAvif, F.juifRecitEpureDesktopMaster, F.juifRecitEpureDesktopBandAvif, F.juifRecitEpureDesktopBand, F.juifRecitEpureDesktopPictos],
    ],
    ground: "#012049",
    ink: { title: "#E8DCCD", text: "#DAD7D6", number: "#B8937C", accent: "#A98A7A" },
  }),
  "intemporel-indien": intemporel("indien", {
    images: [
      [F.indienRecitIntemporelMobileMasterAvif, F.indienRecitIntemporelMobileMaster, F.indienRecitIntemporelMobileBandAvif, F.indienRecitIntemporelMobileBand, F.indienRecitIntemporelMobilePictos],
      [F.indienRecitIntemporelDesktopMasterAvif, F.indienRecitIntemporelDesktopMaster, F.indienRecitIntemporelDesktopBandAvif, F.indienRecitIntemporelDesktopBand, F.indienRecitIntemporelDesktopPictos],
    ],
    ground: "#FDF2E5",
    ink: { title: "#3C0819", text: "#45131F", number: "#3E0819", accent: "#AF7A45" },
  }),
  "epure-indien": epure("indien", {
    images: [
      null,
      [F.indienRecitEpureDesktopMasterAvif, F.indienRecitEpureDesktopMaster, F.indienRecitEpureDesktopBandAvif, F.indienRecitEpureDesktopBand, F.indienRecitEpureDesktopPictos],
    ],
    ground: "#3A0C19",
    ink: { title: "#F8E3CF", text: "#EED5CB", number: "#CF8A6A", accent: "#BF7A62" },
  }),
  "intemporel-africain": intemporel("africain", {
    images: [
      [F.africainRecitIntemporelMobileMasterAvif, F.africainRecitIntemporelMobileMaster, F.africainRecitIntemporelMobileBandAvif, F.africainRecitIntemporelMobileBand, F.africainRecitIntemporelMobilePictos],
      [F.africainRecitIntemporelDesktopMasterAvif, F.africainRecitIntemporelDesktopMaster, F.africainRecitIntemporelDesktopBandAvif, F.africainRecitIntemporelDesktopBand, F.africainRecitIntemporelDesktopPictos],
    ],
    ground: "#FDECD9",
    ink: { title: "#2E1005", text: "#30150B", number: "#311105", accent: "#B1602C" },
  }),
  "epure-africain": epure("africain", {
    images: [
      null,
      [F.africainRecitEpureDesktopMasterAvif, F.africainRecitEpureDesktopMaster, F.africainRecitEpureDesktopBandAvif, F.africainRecitEpureDesktopBand, F.africainRecitEpureDesktopPictos],
    ],
    ground: "#792304",
    ink: { title: "#FCE1BE", text: "#FAD8BA", number: "#F0955A", accent: "#E58548" },
  }),
} as const;
