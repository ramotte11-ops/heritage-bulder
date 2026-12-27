import { DECOR_FINGERPRINTS as F } from "@/config/decor-fingerprints";
import type { BandPaperTokens } from "@/config/epure-paper";
import type { GalleryEpureComposition, GalleryInk, GalleryIntemporelComposition } from "./types";

export * from "./types";
export * from "./layout";

/**
 * 13-B.08 — the cultural Galleries, by artistic identity. A new universe adds
 * its two entries here and nothing else: the identity stored for the Hero
 * already selects them (`config/artistic-catalogue.ts`).
 */

type Asset = { src: string };
type Images = readonly [masterAvif: Asset, master: Asset, bandAvif: Asset, band: Asset];

interface Own {
  images: readonly [mobile: Images, desktop: Images];
  ground: string;
  ink: GalleryInk;
  desktopInk: GalleryInk;
}

const FADE = 56;

/** Canvases of the A13 engine; the cut is where the ornaments leave a clear strip. */
function paper([mobile, desktop]: Own["images"], mobileCut: number, desktopCut: number): BandPaperTokens {
  const images = ([masterAvif, master, bandAvif, band]: Images) => ({
    master: { avif: masterAvif.src, webp: master.src },
    band: { avif: bandAvif.src, webp: band.src },
  });
  return {
    mobile: { canvas: { width: 941, height: 1672 }, fadePx: FADE, cutY: mobileCut, ...images(mobile) },
    desktop: { canvas: { width: 1670, height: 941 }, fadePx: FADE, cutY: desktopCut, ...images(desktop) },
  };
}

const intemporel = (universe: string, { images, ...own }: Own): GalleryIntemporelComposition => ({
  id: `intemporel-${universe}`,
  collection: "intemporel",
  variant: "dark",
  paper: paper(images, 1165, 500),
  polaroid: F.culturesGalleryIntemporelPolaroid.src,
  ...own,
});

const epure = (universe: string, { images, ...own }: Own): GalleryEpureComposition => ({
  id: `epure-${universe}`,
  collection: "epure",
  variant: "light",
  paper: paper(images, 900, 540),
  ...own,
});

export const GALLERY_COMPOSITIONS = {
  "intemporel-musulman": intemporel("musulman", {
    images: [
      [F.musulmanGalleryIntemporelMobileMasterAvif, F.musulmanGalleryIntemporelMobileMaster, F.musulmanGalleryIntemporelMobileBandAvif, F.musulmanGalleryIntemporelMobileBand],
      [F.musulmanGalleryIntemporelDesktopMasterAvif, F.musulmanGalleryIntemporelDesktopMaster, F.musulmanGalleryIntemporelDesktopBandAvif, F.musulmanGalleryIntemporelDesktopBand],
    ],
    ground: "#062114",
    ink: { title: "#F6F2DA", subtitle: "#EEF1DA" },
    desktopInk: { title: "#F5EFDE", subtitle: "#F3F5E6" },
  }),
  "epure-musulman": epure("musulman", {
    images: [
      [F.musulmanGalleryEpureMobileMasterAvif, F.musulmanGalleryEpureMobileMaster, F.musulmanGalleryEpureMobileBandAvif, F.musulmanGalleryEpureMobileBand],
      [F.musulmanGalleryEpureDesktopMasterAvif, F.musulmanGalleryEpureDesktopMaster, F.musulmanGalleryEpureDesktopBandAvif, F.musulmanGalleryEpureDesktopBand],
    ],
    ground: "#FDF8F5",
    ink: { title: "#06291D", subtitle: "#090D0A" },
    desktopInk: { title: "#072217", subtitle: "#0A110E" },
  }),
  "intemporel-chretien": intemporel("chretien", {
    images: [
      [F.chretienGalleryIntemporelMobileMasterAvif, F.chretienGalleryIntemporelMobileMaster, F.chretienGalleryIntemporelMobileBandAvif, F.chretienGalleryIntemporelMobileBand],
      [F.chretienGalleryIntemporelDesktopMasterAvif, F.chretienGalleryIntemporelDesktopMaster, F.chretienGalleryIntemporelDesktopBandAvif, F.chretienGalleryIntemporelDesktopBand],
    ],
    ground: "#2F1138",
    ink: { title: "#E4C8B8", subtitle: "#E5CFBE" },
    desktopInk: { title: "#ECD6C7", subtitle: "#EFDED1" },
  }),
  "epure-chretien": epure("chretien", {
    images: [
      [F.chretienGalleryEpureMobileMasterAvif, F.chretienGalleryEpureMobileMaster, F.chretienGalleryEpureMobileBandAvif, F.chretienGalleryEpureMobileBand],
      [F.chretienGalleryEpureDesktopMasterAvif, F.chretienGalleryEpureDesktopMaster, F.chretienGalleryEpureDesktopBandAvif, F.chretienGalleryEpureDesktopBand],
    ],
    ground: "#FEF6EF",
    ink: { title: "#2D074C", subtitle: "#2D0F3F" },
    desktopInk: { title: "#3C1360", subtitle: "#401562" },
  }),
  "intemporel-juif": intemporel("juif", {
    images: [
      [F.juifGalleryIntemporelMobileMasterAvif, F.juifGalleryIntemporelMobileMaster, F.juifGalleryIntemporelMobileBandAvif, F.juifGalleryIntemporelMobileBand],
      [F.juifGalleryIntemporelDesktopMasterAvif, F.juifGalleryIntemporelDesktopMaster, F.juifGalleryIntemporelDesktopBandAvif, F.juifGalleryIntemporelDesktopBand],
    ],
    ground: "#031945",
    ink: { title: "#E6CFB9", subtitle: "#E6D7C4" },
    desktopInk: { title: "#EAD4B9", subtitle: "#E8DCCC" },
  }),
  "epure-juif": epure("juif", {
    images: [
      [F.juifGalleryEpureMobileMasterAvif, F.juifGalleryEpureMobileMaster, F.juifGalleryEpureMobileBandAvif, F.juifGalleryEpureMobileBand],
      [F.juifGalleryEpureDesktopMasterAvif, F.juifGalleryEpureDesktopMaster, F.juifGalleryEpureDesktopBandAvif, F.juifGalleryEpureDesktopBand],
    ],
    ground: "#FCF5EE",
    ink: { title: "#052755", subtitle: "#11254A" },
    desktopInk: { title: "#062C5F", subtitle: "#122958" },
  }),
  "intemporel-indien": intemporel("indien", {
    images: [
      [F.indienGalleryIntemporelMobileMasterAvif, F.indienGalleryIntemporelMobileMaster, F.indienGalleryIntemporelMobileBandAvif, F.indienGalleryIntemporelMobileBand],
      [F.indienGalleryIntemporelDesktopMasterAvif, F.indienGalleryIntemporelDesktopMaster, F.indienGalleryIntemporelDesktopBandAvif, F.indienGalleryIntemporelDesktopBand],
    ],
    ground: "#3D0819",
    ink: { title: "#EFCEB9", subtitle: "#F0CFC0" },
    desktopInk: { title: "#F1D5BE", subtitle: "#F3DDCA" },
  }),
  "epure-indien": epure("indien", {
    images: [
      [F.indienGalleryEpureMobileMasterAvif, F.indienGalleryEpureMobileMaster, F.indienGalleryEpureMobileBandAvif, F.indienGalleryEpureMobileBand],
      [F.indienGalleryEpureDesktopMasterAvif, F.indienGalleryEpureDesktopMaster, F.indienGalleryEpureDesktopBandAvif, F.indienGalleryEpureDesktopBand],
    ],
    ground: "#FCF3ED",
    ink: { title: "#5C0F1E", subtitle: "#571520" },
    desktopInk: { title: "#490B17", subtitle: "#4C0E17" },
  }),
  "intemporel-africain": intemporel("africain", {
    images: [
      [F.africainGalleryIntemporelMobileMasterAvif, F.africainGalleryIntemporelMobileMaster, F.africainGalleryIntemporelMobileBandAvif, F.africainGalleryIntemporelMobileBand],
      [F.africainGalleryIntemporelDesktopMasterAvif, F.africainGalleryIntemporelDesktopMaster, F.africainGalleryIntemporelDesktopBandAvif, F.africainGalleryIntemporelDesktopBand],
    ],
    ground: "#822C0A",
    ink: { title: "#F4D1A8", subtitle: "#F8D3AD" },
    desktopInk: { title: "#F1D2AD", subtitle: "#F5DABB" },
  }),
  "epure-africain": epure("africain", {
    images: [
      [F.africainGalleryEpureMobileMasterAvif, F.africainGalleryEpureMobileMaster, F.africainGalleryEpureMobileBandAvif, F.africainGalleryEpureMobileBand],
      [F.africainGalleryEpureDesktopMasterAvif, F.africainGalleryEpureDesktopMaster, F.africainGalleryEpureDesktopBandAvif, F.africainGalleryEpureDesktopBand],
    ],
    ground: "#FDF3E8",
    ink: { title: "#792507", subtitle: "#6D2812" },
    desktopInk: { title: "#94350D", subtitle: "#8D391A" },
  }),
} as const;
