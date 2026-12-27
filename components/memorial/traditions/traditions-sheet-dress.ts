import type { SkinVariant } from "@/config/skins";
import type { LifeStorySheetDress } from "@/components/memorial/life-story/life-story-sheet-dress";
import { TRADITIONS_EPURE_PAPER } from "@/config/traditions-epure-tokens";
import { TRADITIONS_V2_TOKENS } from "@/config/traditions-v2-tokens";

/**
 * 13-B.08 — « Lire la suite » of the universal Traditions & repères: the
 * grain of the rubrique's own paper on its median tone, and its inks. No
 * ornament and nothing of the Masters.
 */

type Grains = readonly { src: string; tileWidth: number; blend: string }[];

const grained = (grains: Grains) => ({
  images: grains.map(({ src }) => `url(${src})`).join(", "),
  sizes: grains.map(({ tileWidth }) => `${tileWidth}px auto`).join(", "),
  repeat: grains.map(() => "repeat").join(", "),
  blend: grains.map(({ blend }) => blend).join(", "),
});

function v2(variant: SkinVariant, ground: string, text: string, accent: string): LifeStorySheetDress {
  const tokens = TRADITIONS_V2_TOKENS[variant];
  const mobile = grained(tokens?.mobile.paperGrains ?? []);
  return {
    id: `traditions-${variant}`,
    collection: "intemporel",
    ground,
    title: tokens?.mobile.ink ?? text,
    text,
    accent,
    paper: { mobile, desktop: tokens?.desktop ? grained(tokens.desktop.paperGrains) : mobile },
  };
}

export const TRADITIONS_V2_SHEET_DRESS: Readonly<Record<SkinVariant, LifeStorySheetDress>> = {
  light: v2("light", "#f0dfcc", "#1d1b16", "rgb(74 72 62 / 0.9)"),
  dark: v2("dark", "#2f1b0e", "#e8dfd2", "rgb(224 178 122 / 0.9)"),
};

const epure = (format: "mobile" | "desktop") => grained([{ ...TRADITIONS_EPURE_PAPER[format].grain, blend: "multiply" }]);

export const TRADITIONS_EPURE_SHEET_DRESS: LifeStorySheetDress = {
  id: "traditions-epure",
  collection: "epure",
  ground: "#fefdfd",
  title: "#012126",
  text: "#012126",
  accent: "#d3583b",
  paper: { mobile: epure("mobile"), desktop: epure("desktop") },
};
