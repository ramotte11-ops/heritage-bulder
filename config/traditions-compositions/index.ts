import { DECOR_FINGERPRINTS as F } from "@/config/decor-fingerprints";
import type { BandPaperTokens } from "@/config/epure-paper";
import type { TraditionsEpureComposition, TraditionsInk, TraditionsIntemporelComposition } from "./types";

export * from "./types";
export * from "./layout";

/**
 * 13-B.07 — the cultural Traditions & repères, by artistic identity. A new
 * universe adds its two entries here and nothing else: the identity stored
 * for the Hero already selects them (`config/artistic-catalogue.ts`).
 */

type Asset = { src: string };
/** Master and band (AVIF first), then the ornament sprite. */
type Images = readonly [masterAvif: Asset, master: Asset, bandAvif: Asset, band: Asset, pictos: Asset];
type CardImages = readonly [...Images, card: Asset];

interface Own<I extends Images | CardImages = Images> {
  images: readonly [mobile: I, desktop: I];
  ground: string;
  ink: TraditionsInk;
  mobileInk?: Partial<TraditionsInk>;
}

const FADE = 40;

/** Canvases of the universal rubrique in the same collection and ambiance. */
function paper(
  [mobile, desktop]: readonly [Images | CardImages, Images | CardImages],
  mobileHeight: number,
  desktopCanvas: { width: number; height: number },
  desktopCut: number,
): BandPaperTokens {
  const images = ([masterAvif, master, bandAvif, band]: Images | CardImages) => ({
    master: { avif: masterAvif.src, webp: master.src },
    band: { avif: bandAvif.src, webp: band.src },
  });
  return {
    mobile: { canvas: { width: 941, height: mobileHeight }, fadePx: FADE, cutY: 930, ...images(mobile) },
    desktop: { canvas: desktopCanvas, fadePx: FADE, cutY: desktopCut, ...images(desktop) },
  };
}

const intemporel = (universe: string, { images, ground, ink, mobileInk }: Own<CardImages>): TraditionsIntemporelComposition => ({
  id: `intemporel-${universe}`,
  collection: "intemporel",
  variant: "dark",
  paper: paper(images, 1671, { width: 1670, height: 942 }, 455),
  sprites: { mobile: images[0][4].src, desktop: images[1][4].src },
  cards: { mobile: images[0][5].src, desktop: images[1][5].src },
  ground,
  ink,
  mobileInk,
});

const epure = (universe: string, { images, ground, ink, mobileInk }: Own): TraditionsEpureComposition => ({
  id: `epure-${universe}`,
  collection: "epure",
  variant: "light",
  paper: paper(images, 1672, { width: 1671, height: 941 }, 480),
  sprites: { mobile: images[0][4].src, desktop: images[1][4].src },
  ground,
  ink,
  mobileInk,
});

export const TRADITIONS_COMPOSITIONS = {
  "intemporel-musulman": intemporel("musulman", {
    images: [
      [F.musulmanTraditionsIntemporelMobileMasterAvif, F.musulmanTraditionsIntemporelMobileMaster, F.musulmanTraditionsIntemporelMobileBandAvif, F.musulmanTraditionsIntemporelMobileBand, F.musulmanTraditionsIntemporelMobilePictos, F.musulmanTraditionsIntemporelMobileCard],
      [F.musulmanTraditionsIntemporelDesktopMasterAvif, F.musulmanTraditionsIntemporelDesktopMaster, F.musulmanTraditionsIntemporelDesktopBandAvif, F.musulmanTraditionsIntemporelDesktopBand, F.musulmanTraditionsIntemporelDesktopPictos, F.musulmanTraditionsIntemporelDesktopCard],
    ],
    ground: "#03231A",
    ink: { kicker: "#FAFCED", title: "#FDFAE7", text: "#FBFEF1", accent: "#E9DC9C", label: "#040A05", cardText: "#040301", cardAccent: "#965B14", outline: "transparent", card: "transparent" },
  }),
  "epure-musulman": epure("musulman", {
    images: [
      [F.musulmanTraditionsEpureMobileMasterAvif, F.musulmanTraditionsEpureMobileMaster, F.musulmanTraditionsEpureMobileBandAvif, F.musulmanTraditionsEpureMobileBand, F.musulmanTraditionsEpureMobilePictos],
      [F.musulmanTraditionsEpureDesktopMasterAvif, F.musulmanTraditionsEpureDesktopMaster, F.musulmanTraditionsEpureDesktopBandAvif, F.musulmanTraditionsEpureDesktopBand, F.musulmanTraditionsEpureDesktopPictos],
    ],
    ground: "#FCF5EA",
    ink: { kicker: "#885A15", title: "#022E1A", text: "#192F1D", accent: "#84611F", label: "#0E2918", cardText: "#142E1B", cardAccent: "#A67832", outline: "#B0924E", card: "#FCF5EA" },
    mobileInk: { kicker: "#835815", title: "#03311A", outline: "#A98743", card: "#FDF3E1" },
  }),
  "intemporel-chretien": intemporel("chretien", {
    images: [
      [F.chretienTraditionsIntemporelMobileMasterAvif, F.chretienTraditionsIntemporelMobileMaster, F.chretienTraditionsIntemporelMobileBandAvif, F.chretienTraditionsIntemporelMobileBand, F.chretienTraditionsIntemporelMobilePictos, F.chretienTraditionsIntemporelMobileCard],
      [F.chretienTraditionsIntemporelDesktopMasterAvif, F.chretienTraditionsIntemporelDesktopMaster, F.chretienTraditionsIntemporelDesktopBandAvif, F.chretienTraditionsIntemporelDesktopBand, F.chretienTraditionsIntemporelDesktopPictos, F.chretienTraditionsIntemporelDesktopCard],
    ],
    ground: "#36173F",
    ink: { kicker: "#EBD4C6", title: "#F1DBCA", text: "#F3E1D4", accent: "#C39A92", label: "#380F4A", cardText: "#371143", cardAccent: "#7F552F", outline: "transparent", card: "transparent" },
  }),
  "epure-chretien": epure("chretien", {
    images: [
      [F.chretienTraditionsEpureMobileMasterAvif, F.chretienTraditionsEpureMobileMaster, F.chretienTraditionsEpureMobileBandAvif, F.chretienTraditionsEpureMobileBand, F.chretienTraditionsEpureMobilePictos],
      [F.chretienTraditionsEpureDesktopMasterAvif, F.chretienTraditionsEpureDesktopMaster, F.chretienTraditionsEpureDesktopBandAvif, F.chretienTraditionsEpureDesktopBand, F.chretienTraditionsEpureDesktopPictos],
    ],
    ground: "#FCF3E9",
    ink: { kicker: "#825527", title: "#341041", text: "#3C1A41", accent: "#A37D55", label: "#40104C", cardText: "#381441", cardAccent: "#A0764A", outline: "#C09A72", card: "#FCF3E9" },
    mobileInk: { kicker: "#7F5022", title: "#250836", label: "#330E41", cardText: "#300E3C", accent: "#88603A", outline: "#A07B51", card: "#FCF0E0" },
  }),
  "intemporel-juif": intemporel("juif", {
    images: [
      [F.juifTraditionsIntemporelMobileMasterAvif, F.juifTraditionsIntemporelMobileMaster, F.juifTraditionsIntemporelMobileBandAvif, F.juifTraditionsIntemporelMobileBand, F.juifTraditionsIntemporelMobilePictos, F.juifTraditionsIntemporelMobileCard],
      [F.juifTraditionsIntemporelDesktopMasterAvif, F.juifTraditionsIntemporelDesktopMaster, F.juifTraditionsIntemporelDesktopBandAvif, F.juifTraditionsIntemporelDesktopBand, F.juifTraditionsIntemporelDesktopPictos, F.juifTraditionsIntemporelDesktopCard],
    ],
    ground: "#021F4B",
    ink: { kicker: "#E8DCCF", title: "#F2E2D0", text: "#EDE5DD", accent: "#BFA08F", label: "#0C1B45", cardText: "#101D42", cardAccent: "#85572E", outline: "transparent", card: "transparent" },
  }),
  "epure-juif": epure("juif", {
    images: [
      [F.juifTraditionsEpureMobileMasterAvif, F.juifTraditionsEpureMobileMaster, F.juifTraditionsEpureMobileBandAvif, F.juifTraditionsEpureMobileBand, F.juifTraditionsEpureMobilePictos],
      [F.juifTraditionsEpureDesktopMasterAvif, F.juifTraditionsEpureDesktopMaster, F.juifTraditionsEpureDesktopBandAvif, F.juifTraditionsEpureDesktopBand, F.juifTraditionsEpureDesktopPictos],
    ],
    ground: "#FBF2E6",
    ink: { kicker: "#0D2045", title: "#021B42", text: "#17223A", accent: "#967449", label: "#0A1C42", cardText: "#101D39", cardAccent: "#99713F", outline: "#B79A74", card: "#FBF2E6" },
    mobileInk: { kicker: "#825623", title: "#04183D", accent: "#856435", outline: "#A9854F", card: "#FCF0E4" },
  }),
  "intemporel-indien": intemporel("indien", {
    images: [
      [F.indienTraditionsIntemporelMobileMasterAvif, F.indienTraditionsIntemporelMobileMaster, F.indienTraditionsIntemporelMobileBandAvif, F.indienTraditionsIntemporelMobileBand, F.indienTraditionsIntemporelMobilePictos, F.indienTraditionsIntemporelMobileCard],
      [F.indienTraditionsIntemporelDesktopMasterAvif, F.indienTraditionsIntemporelDesktopMaster, F.indienTraditionsIntemporelDesktopBandAvif, F.indienTraditionsIntemporelDesktopBand, F.indienTraditionsIntemporelDesktopPictos, F.indienTraditionsIntemporelDesktopCard],
    ],
    ground: "#4C0A1B",
    ink: { kicker: "#F3D0BF", title: "#F5D3BE", text: "#F9DAC8", accent: "#CC8B78", label: "#5A0A1A", cardText: "#590B1A", cardAccent: "#8D5437", outline: "transparent", card: "transparent" },
  }),
  "epure-indien": epure("indien", {
    images: [
      [F.indienTraditionsEpureMobileMasterAvif, F.indienTraditionsEpureMobileMaster, F.indienTraditionsEpureMobileBandAvif, F.indienTraditionsEpureMobileBand, F.indienTraditionsEpureMobilePictos],
      [F.indienTraditionsEpureDesktopMasterAvif, F.indienTraditionsEpureDesktopMaster, F.indienTraditionsEpureDesktopBandAvif, F.indienTraditionsEpureDesktopBand, F.indienTraditionsEpureDesktopPictos],
    ],
    ground: "#FCF1E7",
    ink: { kicker: "#641B22", title: "#3B0314", text: "#501720", accent: "#A47E62", label: "#4C0D1B", cardText: "#4D101B", cardAccent: "#A5774F", outline: "#C49F88", card: "#FCF1E7" },
    mobileInk: { kicker: "#8A571D", title: "#3A0812", text: "#480F17", accent: "#916431", outline: "#AA8152", card: "#FCEEDF" },
  }),
  "intemporel-africain": intemporel("africain", {
    images: [
      [F.africainTraditionsIntemporelMobileMasterAvif, F.africainTraditionsIntemporelMobileMaster, F.africainTraditionsIntemporelMobileBandAvif, F.africainTraditionsIntemporelMobileBand, F.africainTraditionsIntemporelMobilePictos, F.africainTraditionsIntemporelMobileCard],
      [F.africainTraditionsIntemporelDesktopMasterAvif, F.africainTraditionsIntemporelDesktopMaster, F.africainTraditionsIntemporelDesktopBandAvif, F.africainTraditionsIntemporelDesktopBand, F.africainTraditionsIntemporelDesktopPictos, F.africainTraditionsIntemporelDesktopCard],
    ],
    ground: "#6F220A",
    ink: { kicker: "#F6CDA3", title: "#FBD7A9", text: "#FBDAB5", accent: "#DB8350", label: "#411C08", cardText: "#3B1906", cardAccent: "#A05015", outline: "transparent", card: "transparent" },
  }),
  "epure-africain": epure("africain", {
    images: [
      [F.africainTraditionsEpureMobileMasterAvif, F.africainTraditionsEpureMobileMaster, F.africainTraditionsEpureMobileBandAvif, F.africainTraditionsEpureMobileBand, F.africainTraditionsEpureMobilePictos],
      [F.africainTraditionsEpureDesktopMasterAvif, F.africainTraditionsEpureDesktopMaster, F.africainTraditionsEpureDesktopBandAvif, F.africainTraditionsEpureDesktopBand, F.africainTraditionsEpureDesktopPictos],
    ],
    ground: "#FCEDDA",
    ink: { kicker: "#AA4C16", title: "#331102", text: "#441B0D", accent: "#A3693F", label: "#3C1307", cardText: "#3D1408", cardAccent: "#A05C2C", outline: "#C8976E", card: "#FCEDDA" },
    mobileInk: { kicker: "#844B17", title: "#661903", text: "#68210D", label: "#671C07", cardText: "#651B09", accent: "#875728", outline: "#A67B4C", card: "#FBEAD3" },
  }),
} as const;
