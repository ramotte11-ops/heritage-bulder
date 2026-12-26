import { DECOR_FINGERPRINTS as F } from "@/config/decor-fingerprints";
import type { BandPaperTokens } from "@/config/epure-paper";
import type { CeremonyEpureComposition, CeremonyInk, CeremonyIntemporelComposition } from "./types";

export * from "./types";
export * from "./layout";

/**
 * 13-B.05 — the cultural Cérémonies, by artistic identity. A new universe
 * adds its two entries here and nothing else: the identity stored for the
 * Hero already selects them (`config/artistic-catalogue.ts`).
 */

type Asset = { src: string };
/** Master and band (AVIF first), then the picto sprite. */
type Images = readonly [masterAvif: Asset, master: Asset, bandAvif: Asset, band: Asset, pictos: Asset];

interface Own {
  images: readonly [mobile: Images, desktop: Images];
  ink: CeremonyInk;
}

const FADE = 40;

function paper([mobile, desktop]: Own["images"], canvases: readonly [height: number, width: number], desktopCut: number): BandPaperTokens {
  const images = ([masterAvif, master, bandAvif, band]: Images) => ({
    master: { avif: masterAvif.src, webp: master.src },
    band: { avif: bandAvif.src, webp: band.src },
  });
  return {
    mobile: { canvas: { width: 941, height: canvases[0] }, fadePx: FADE, cutY: 900, ...images(mobile) },
    desktop: { canvas: { width: canvases[1], height: 941 }, fadePx: FADE, cutY: desktopCut, ...images(desktop) },
  };
}

const sprites = ([mobile, desktop]: Own["images"]) => ({ mobile: mobile[4].src, desktop: desktop[4].src });

const intemporel = (universe: string, { images, ink }: Own): CeremonyIntemporelComposition => ({
  id: `intemporel-${universe}`,
  collection: "intemporel",
  variant: "dark",
  paper: paper(images, [1671, 1670], 470),
  sprites: sprites(images),
  ink,
});

const epure = (universe: string, { images, ink }: Own): CeremonyEpureComposition => ({
  id: `epure-${universe}`,
  collection: "epure",
  variant: "light",
  paper: paper(images, [1672, 1671], 480),
  sprites: sprites(images),
  ink,
});

export const CEREMONY_COMPOSITIONS = {
  "intemporel-musulman": intemporel("musulman", {
    images: [
      [F.musulmanCeremonieIntemporelMobileMasterAvif, F.musulmanCeremonieIntemporelMobileMaster, F.musulmanCeremonieIntemporelMobileBandAvif, F.musulmanCeremonieIntemporelMobileBand, F.musulmanCeremonieIntemporelMobilePictos],
      [F.musulmanCeremonieIntemporelDesktopMasterAvif, F.musulmanCeremonieIntemporelDesktopMaster, F.musulmanCeremonieIntemporelDesktopBandAvif, F.musulmanCeremonieIntemporelDesktopBand, F.musulmanCeremonieIntemporelDesktopPictos],
    ],
    ink: { title: "#FEFBE8", text: "#FEFCEC", label: "#FDFAEA", accent: "#DFB765", card: "rgba(0, 0, 0, 0.04)" },
  }),
  "epure-musulman": epure("musulman", {
    images: [
      [F.musulmanCeremonieEpureMobileMasterAvif, F.musulmanCeremonieEpureMobileMaster, F.musulmanCeremonieEpureMobileBandAvif, F.musulmanCeremonieEpureMobileBand, F.musulmanCeremonieEpureMobilePictos],
      [F.musulmanCeremonieEpureDesktopMasterAvif, F.musulmanCeremonieEpureDesktopMaster, F.musulmanCeremonieEpureDesktopBandAvif, F.musulmanCeremonieEpureDesktopBand, F.musulmanCeremonieEpureDesktopPictos],
    ],
    ink: { title: "#051E15", text: "#0B150F", label: "#0A1A12", accent: "#0A4426", card: "transparent" },
  }),
  "intemporel-chretien": intemporel("chretien", {
    images: [
      [F.chretienCeremonieIntemporelMobileMasterAvif, F.chretienCeremonieIntemporelMobileMaster, F.chretienCeremonieIntemporelMobileBandAvif, F.chretienCeremonieIntemporelMobileBand, F.chretienCeremonieIntemporelMobilePictos],
      [F.chretienCeremonieIntemporelDesktopMasterAvif, F.chretienCeremonieIntemporelDesktopMaster, F.chretienCeremonieIntemporelDesktopBandAvif, F.chretienCeremonieIntemporelDesktopBand, F.chretienCeremonieIntemporelDesktopPictos],
    ],
    ink: { title: "#F1D7C8", text: "#F0DACB", label: "#EDD6C8", accent: "#BE8A78", card: "rgba(0, 0, 0, 0.08)" },
  }),
  "epure-chretien": epure("chretien", {
    images: [
      [F.chretienCeremonieEpureMobileMasterAvif, F.chretienCeremonieEpureMobileMaster, F.chretienCeremonieEpureMobileBandAvif, F.chretienCeremonieEpureMobileBand, F.chretienCeremonieEpureMobilePictos],
      [F.chretienCeremonieEpureDesktopMasterAvif, F.chretienCeremonieEpureDesktopMaster, F.chretienCeremonieEpureDesktopBandAvif, F.chretienCeremonieEpureDesktopBand, F.chretienCeremonieEpureDesktopPictos],
    ],
    ink: { title: "#2B0B38", text: "#2A0C35", label: "#33103F", accent: "#542C5B", card: "transparent" },
  }),
  "intemporel-juif": intemporel("juif", {
    images: [
      [F.juifCeremonieIntemporelMobileMasterAvif, F.juifCeremonieIntemporelMobileMaster, F.juifCeremonieIntemporelMobileBandAvif, F.juifCeremonieIntemporelMobileBand, F.juifCeremonieIntemporelMobilePictos],
      [F.juifCeremonieIntemporelDesktopMasterAvif, F.juifCeremonieIntemporelDesktopMaster, F.juifCeremonieIntemporelDesktopBandAvif, F.juifCeremonieIntemporelDesktopBand, F.juifCeremonieIntemporelDesktopPictos],
    ],
    ink: { title: "#F3E4D3", text: "#F3E6D6", label: "#EFE2D3", accent: "#BE967C", card: "rgba(0, 0, 0, 0.04)" },
  }),
  "epure-juif": epure("juif", {
    images: [
      [F.juifCeremonieEpureMobileMasterAvif, F.juifCeremonieEpureMobileMaster, F.juifCeremonieEpureMobileBandAvif, F.juifCeremonieEpureMobileBand, F.juifCeremonieEpureMobilePictos],
      [F.juifCeremonieEpureDesktopMasterAvif, F.juifCeremonieEpureDesktopMaster, F.juifCeremonieEpureDesktopBandAvif, F.juifCeremonieEpureDesktopBand, F.juifCeremonieEpureDesktopPictos],
    ],
    ink: { title: "#041646", text: "#0A1640", label: "#0A184A", accent: "#1F3468", card: "transparent" },
  }),
  "intemporel-indien": intemporel("indien", {
    images: [
      [F.indienCeremonieIntemporelMobileMasterAvif, F.indienCeremonieIntemporelMobileMaster, F.indienCeremonieIntemporelMobileBandAvif, F.indienCeremonieIntemporelMobileBand, F.indienCeremonieIntemporelMobilePictos],
      [F.indienCeremonieIntemporelDesktopMasterAvif, F.indienCeremonieIntemporelDesktopMaster, F.indienCeremonieIntemporelDesktopBandAvif, F.indienCeremonieIntemporelDesktopBand, F.indienCeremonieIntemporelDesktopPictos],
    ],
    ink: { title: "#F7E0CE", text: "#F6E1D4", label: "#F2DACC", accent: "#C98570", card: "rgba(0, 0, 0, 0.06)" },
  }),
  "epure-indien": epure("indien", {
    images: [
      [F.indienCeremonieEpureMobileMasterAvif, F.indienCeremonieEpureMobileMaster, F.indienCeremonieEpureMobileBandAvif, F.indienCeremonieEpureMobileBand, F.indienCeremonieEpureMobilePictos],
      [F.indienCeremonieEpureDesktopMasterAvif, F.indienCeremonieEpureDesktopMaster, F.indienCeremonieEpureDesktopBandAvif, F.indienCeremonieEpureDesktopBand, F.indienCeremonieEpureDesktopPictos],
    ],
    ink: { title: "#48041B", text: "#52061F", label: "#5B0820", accent: "#7B2737", card: "transparent" },
  }),
  "intemporel-africain": intemporel("africain", {
    images: [
      [F.africainCeremonieIntemporelMobileMasterAvif, F.africainCeremonieIntemporelMobileMaster, F.africainCeremonieIntemporelMobileBandAvif, F.africainCeremonieIntemporelMobileBand, F.africainCeremonieIntemporelMobilePictos],
      [F.africainCeremonieIntemporelDesktopMasterAvif, F.africainCeremonieIntemporelDesktopMaster, F.africainCeremonieIntemporelDesktopBandAvif, F.africainCeremonieIntemporelDesktopBand, F.africainCeremonieIntemporelDesktopPictos],
    ],
    ink: { title: "#FADBAE", text: "#FBDFB6", label: "#FADDB6", accent: "#E48A55", card: "rgba(20, 4, 0, 0.18)" },
  }),
  "epure-africain": epure("africain", {
    images: [
      [F.africainCeremonieEpureMobileMasterAvif, F.africainCeremonieEpureMobileMaster, F.africainCeremonieEpureMobileBandAvif, F.africainCeremonieEpureMobileBand, F.africainCeremonieEpureMobilePictos],
      [F.africainCeremonieEpureDesktopMasterAvif, F.africainCeremonieEpureDesktopMaster, F.africainCeremonieEpureDesktopBandAvif, F.africainCeremonieEpureDesktopBand, F.africainCeremonieEpureDesktopPictos],
    ],
    ink: { title: "#351607", text: "#331208", label: "#3C1509", accent: "#83391A", card: "transparent" },
  }),
} as const;
