import { DECOR_FINGERPRINTS as F } from "@/config/decor-fingerprints";
import type { VideoComposition, VideoGround, VideoInk } from "./types";

export * from "./types";

/**
 * 13-B.11 — the cultural video rubriques, by artistic identity. A new
 * universe adds its two entries here and nothing else: the identity stored
 * for the Hero already selects them (`config/artistic-catalogue.ts`).
 */

type Asset = { src: string };

interface Own {
  /** AVIF then WebP, Mobile then Desktop. */
  images: readonly [mobileAvif: Asset, mobile: Asset, desktopAvif: Asset, desktop: Asset];
  /** Mobile, then Desktop. */
  tones: readonly [mobile: string, desktop: string];
  ink: VideoInk;
}

/** The Studio canvases; the scene keeps exactly their proportions. */
export const VIDEO_CANVASES = {
  intemporel: { mobile: { width: 1136, height: 1840 }, desktop: { width: 2048, height: 1118 } },
  epure: { mobile: { width: 1156, height: 2048 }, desktop: { width: 2048, height: 1130 } },
} as const;

function grounds(collection: keyof typeof VIDEO_CANVASES, { images: [mobileAvif, mobile, desktopAvif, desktop], tones }: Own): { mobile: VideoGround; desktop: VideoGround } {
  return {
    mobile: { avif: mobileAvif.src, webp: mobile.src, tone: tones[0], ...VIDEO_CANVASES[collection].mobile },
    desktop: { avif: desktopAvif.src, webp: desktop.src, tone: tones[1], ...VIDEO_CANVASES[collection].desktop },
  };
}

const intemporel = (universe: string, own: Own): VideoComposition => ({
  id: `intemporel-${universe}`,
  collection: "intemporel",
  variant: "dark",
  ...grounds("intemporel", own),
  ink: own.ink,
});

const epure = (universe: string, own: Own): VideoComposition => ({
  id: `epure-${universe}`,
  collection: "epure",
  variant: "light",
  ...grounds("epure", own),
  ink: own.ink,
});

export const VIDEO_COMPOSITIONS = {
  "intemporel-musulman": intemporel("musulman", {
    images: [F.musulmanVideoIntemporelMobileFondAvif, F.musulmanVideoIntemporelMobileFond, F.musulmanVideoIntemporelDesktopFondAvif, F.musulmanVideoIntemporelDesktopFond],
    tones: ["#011913", "#021F17"],
    ink: { text: "#F1D9B4", line: "#C9AE7C", rule: "#A58F66", frame: "#E0B982" },
  }),
  "epure-musulman": epure("musulman", {
    images: [F.musulmanVideoEpureMobileFondAvif, F.musulmanVideoEpureMobileFond, F.musulmanVideoEpureDesktopFondAvif, F.musulmanVideoEpureDesktopFond],
    tones: ["#FDF9EF", "#FCF9F3"],
    ink: { text: "#08301D", line: "#08301D", rule: "#B68817", frame: "#C6A65C" },
  }),
  "intemporel-chretien": intemporel("chretien", {
    images: [F.chretienVideoIntemporelMobileFondAvif, F.chretienVideoIntemporelMobileFond, F.chretienVideoIntemporelDesktopFondAvif, F.chretienVideoIntemporelDesktopFond],
    tones: ["#200435", "#2F0535"],
    ink: { text: "#EFCFB4", line: "#D39A80", rule: "#A9706A", frame: "#E79C70" },
  }),
  "epure-chretien": epure("chretien", {
    images: [F.chretienVideoEpureMobileFondAvif, F.chretienVideoEpureMobileFond, F.chretienVideoEpureDesktopFondAvif, F.chretienVideoEpureDesktopFond],
    tones: ["#FAF1E4", "#F9F0EC"],
    ink: { text: "#3B0E62", line: "#3B0E62", rule: "#B98A2E", frame: "#C6A65C" },
  }),
  "intemporel-juif": intemporel("juif", {
    images: [F.juifVideoIntemporelMobileFondAvif, F.juifVideoIntemporelMobileFond, F.juifVideoIntemporelDesktopFondAvif, F.juifVideoIntemporelDesktopFond],
    tones: ["#011125", "#031225"],
    ink: { text: "#EED0AC", line: "#C4977A", rule: "#A07C68", frame: "#E0AE84" },
  }),
  "epure-juif": epure("juif", {
    images: [F.juifVideoEpureMobileFondAvif, F.juifVideoEpureMobileFond, F.juifVideoEpureDesktopFondAvif, F.juifVideoEpureDesktopFond],
    tones: ["#FBF3E8", "#F0EDE9"],
    ink: { text: "#06224F", line: "#06224F", rule: "#BC8A24", frame: "#C6A65C" },
  }),
  "intemporel-indien": intemporel("indien", {
    images: [F.indienVideoIntemporelMobileFondAvif, F.indienVideoIntemporelMobileFond, F.indienVideoIntemporelDesktopFondAvif, F.indienVideoIntemporelDesktopFond],
    tones: ["#32010C", "#2E030D"],
    ink: { text: "#F1CBA3", line: "#E0957A", rule: "#B4654F", frame: "#F2B48C" },
  }),
  "epure-indien": epure("indien", {
    images: [F.indienVideoEpureMobileFondAvif, F.indienVideoEpureMobileFond, F.indienVideoEpureDesktopFondAvif, F.indienVideoEpureDesktopFond],
    tones: ["#FBF0E0", "#FCF1E9"],
    ink: { text: "#470F20", line: "#470F20", rule: "#B8862F", frame: "#C6A65C" },
  }),
  "intemporel-africain": intemporel("africain", {
    images: [F.africainVideoIntemporelMobileFondAvif, F.africainVideoIntemporelMobileFond, F.africainVideoIntemporelDesktopFondAvif, F.africainVideoIntemporelDesktopFond],
    tones: ["#521503", "#601905"],
    ink: { text: "#F8C896", line: "#E6916A", lineDesktop: "#F2AA86", rule: "#C0694A", frame: "#F8A16A" },
  }),
  "epure-africain": epure("africain", {
    images: [F.africainVideoEpureMobileFondAvif, F.africainVideoEpureMobileFond, F.africainVideoEpureDesktopFondAvif, F.africainVideoEpureDesktopFond],
    tones: ["#FCEBD7", "#FCEDDC"],
    ink: { text: "#3D1A0A", line: "#3D1A0A", rule: "#B4743C", frame: "#C6A65C" },
  }),
} as const satisfies Record<string, VideoComposition>;
