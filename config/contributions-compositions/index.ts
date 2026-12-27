import { DECOR_FINGERPRINTS as F } from "@/config/decor-fingerprints";
import type { ContributionsComposition, ContributionsGround } from "./types";

export * from "./types";

/**
 * 13-B.12 — the cultural Contributions, by artistic identity. A new universe
 * adds its two entries here and nothing else: the identity stored for the
 * Hero already selects them (`config/artistic-catalogue.ts`).
 */

type Asset = { src: string };

const ground = (top: Asset, middle: Asset, bottom: Asset, sprig: Asset, tone: string, rule: string): ContributionsGround => ({
  top: top.src,
  middle: middle.src,
  bottom: bottom.src,
  sprig: sprig.src,
  tone,
  rule,
});

/**
 * Empty state, Intemporel: the validated central card (its papers, frame and
 * sprigs) lifted as it is from the universal Light ground, laid on the
 * universe's own. Same place, in source pixels of the scene.
 */
export const CONTRIBUTIONS_EMPTY_CARD = {
  desktop: { src: F.contributionsIntemporelVideDesktopCarte.src, box: { x0: 400, y0: 277, x1: 1265, y1: 737 } },
  mobile: { src: F.contributionsIntemporelVideMobileCarte.src, box: { x0: 98, y0: 457, x1: 842, y1: 1214 } },
} as const;

export const CONTRIBUTIONS_COMPOSITIONS = {
  "intemporel-musulman": {
    id: "intemporel-musulman",
    collection: "intemporel",
    variant: "light",
    mobile: ground(F.musulmanContributionsIntemporelMobileHaut, F.musulmanContributionsIntemporelMobileMilieu, F.musulmanContributionsIntemporelMobileBas, F.musulmanContributionsIntemporelMobileRameau, "#FAEDE0", "#0D120D"),
    desktop: ground(F.musulmanContributionsIntemporelDesktopHaut, F.musulmanContributionsIntemporelDesktopMilieu, F.musulmanContributionsIntemporelDesktopBas, F.musulmanContributionsIntemporelDesktopRameau, "#FBEDDD", "#A87B32"),
    ink: { title: "#021608", text: "#0A1A10", buttonFill: "#023023", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#021608" },
  },
  "epure-musulman": {
    id: "epure-musulman",
    collection: "epure",
    variant: "light",
    mobile: ground(F.musulmanContributionsEpureMobileHaut, F.musulmanContributionsEpureMobileMilieu, F.musulmanContributionsEpureMobileBas, F.musulmanContributionsEpureMobileRameau, "#FBF3E7", "#0A1D15"),
    desktop: ground(F.musulmanContributionsEpureDesktopHaut, F.musulmanContributionsEpureDesktopMilieu, F.musulmanContributionsEpureDesktopBas, F.musulmanContributionsEpureDesktopRameau, "#FAEDDD", "#A87B32"),
    ink: { title: "#04200F", text: "#07150C", buttonFill: "#003322", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#04200F" },
  },
  "intemporel-chretien": {
    id: "intemporel-chretien",
    collection: "intemporel",
    variant: "light",
    mobile: ground(F.chretienContributionsIntemporelMobileHaut, F.chretienContributionsIntemporelMobileMilieu, F.chretienContributionsIntemporelMobileBas, F.chretienContributionsIntemporelMobileRameau, "#FCECDB", "#562B4B"),
    desktop: ground(F.chretienContributionsIntemporelDesktopHaut, F.chretienContributionsIntemporelDesktopMilieu, F.chretienContributionsIntemporelDesktopBas, F.chretienContributionsIntemporelDesktopRameau, "#F8E6D5", "#A3795A"),
    ink: { title: "#350D44", text: "#3B103F", buttonFill: "#341544", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#350D44" },
  },
  "epure-chretien": {
    id: "epure-chretien",
    collection: "epure",
    variant: "light",
    mobile: ground(F.chretienContributionsEpureMobileHaut, F.chretienContributionsEpureMobileMilieu, F.chretienContributionsEpureMobileBas, F.chretienContributionsEpureMobileRameau, "#FBEEDE", "#5A2456"),
    desktop: ground(F.chretienContributionsEpureDesktopHaut, F.chretienContributionsEpureDesktopMilieu, F.chretienContributionsEpureDesktopBas, F.chretienContributionsEpureDesktopRameau, "#FBEAD9", "#8A4F80"),
    ink: { title: "#3E0949", text: "#490E48", buttonFill: "#3B0F48", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#3E0949" },
  },
  "intemporel-juif": {
    id: "intemporel-juif",
    collection: "intemporel",
    variant: "light",
    mobile: ground(F.juifContributionsIntemporelMobileHaut, F.juifContributionsIntemporelMobileMilieu, F.juifContributionsIntemporelMobileBas, F.juifContributionsIntemporelMobileRameau, "#FCECDA", "#0E1130"),
    desktop: ground(F.juifContributionsIntemporelDesktopHaut, F.juifContributionsIntemporelDesktopMilieu, F.juifContributionsIntemporelDesktopBas, F.juifContributionsIntemporelDesktopRameau, "#FCECD9", "#B0803C"),
    ink: { title: "#041743", text: "#091031", buttonFill: "#001C54", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#041743" },
  },
  "epure-juif": {
    id: "epure-juif",
    collection: "epure",
    variant: "light",
    mobile: ground(F.juifContributionsEpureMobileHaut, F.juifContributionsEpureMobileMilieu, F.juifContributionsEpureMobileBas, F.juifContributionsEpureMobileRameau, "#FBF1E3", "#272E5C"),
    desktop: ground(F.juifContributionsEpureDesktopHaut, F.juifContributionsEpureDesktopMilieu, F.juifContributionsEpureDesktopBas, F.juifContributionsEpureDesktopRameau, "#F9ECDC", "#B0803C"),
    ink: { title: "#041A3C", text: "#080F2B", buttonFill: "#00214A", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#041A3C" },
  },
  "intemporel-indien": {
    id: "intemporel-indien",
    collection: "intemporel",
    variant: "light",
    mobile: ground(F.indienContributionsIntemporelMobileHaut, F.indienContributionsIntemporelMobileMilieu, F.indienContributionsIntemporelMobileBas, F.indienContributionsIntemporelMobileRameau, "#FCEEDE", "#A8602C"),
    desktop: ground(F.indienContributionsIntemporelDesktopHaut, F.indienContributionsIntemporelDesktopMilieu, F.indienContributionsIntemporelDesktopBas, F.indienContributionsIntemporelDesktopRameau, "#FBEBD9", "#B07A3A"),
    ink: { title: "#3D0418", text: "#400912", buttonFill: "#48091F", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#3D0418" },
  },
  "epure-indien": {
    id: "epure-indien",
    collection: "epure",
    variant: "light",
    mobile: ground(F.indienContributionsEpureMobileHaut, F.indienContributionsEpureMobileMilieu, F.indienContributionsEpureMobileBas, F.indienContributionsEpureMobileRameau, "#FBEBDA", "#3C070E"),
    desktop: ground(F.indienContributionsEpureDesktopHaut, F.indienContributionsEpureDesktopMilieu, F.indienContributionsEpureDesktopBas, F.indienContributionsEpureDesktopRameau, "#FAEADA", "#B07A3A"),
    ink: { title: "#3F0518", text: "#410910", buttonFill: "#490C23", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#3F0518" },
  },
  "intemporel-africain": {
    id: "intemporel-africain",
    collection: "intemporel",
    variant: "light",
    mobile: ground(F.africainContributionsIntemporelMobileHaut, F.africainContributionsIntemporelMobileMilieu, F.africainContributionsIntemporelMobileBas, F.africainContributionsIntemporelMobileRameau, "#FCEBD7", "#1B140C"),
    desktop: ground(F.africainContributionsIntemporelDesktopHaut, F.africainContributionsIntemporelDesktopMilieu, F.africainContributionsIntemporelDesktopBas, F.africainContributionsIntemporelDesktopRameau, "#FAE7D2", "#9A6230"),
    ink: { title: "#321003", text: "#260C02", buttonFill: "#7E2602", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#321003" },
  },
  "epure-africain": {
    id: "epure-africain",
    collection: "epure",
    variant: "light",
    mobile: ground(F.africainContributionsEpureMobileHaut, F.africainContributionsEpureMobileMilieu, F.africainContributionsEpureMobileBas, F.africainContributionsEpureMobileRameau, "#FDE9D4", "#320A00"),
    desktop: ground(F.africainContributionsEpureDesktopHaut, F.africainContributionsEpureDesktopMilieu, F.africainContributionsEpureDesktopBas, F.africainContributionsEpureDesktopRameau, "#FCE7D5", "#A05A3C"),
    ink: { title: "#3F1002", text: "#3E0E05", buttonFill: "#8B2402", buttonText: "#FBF3E4", quill: "#E3B765", outline: "#3F1002" },
  },
} as const satisfies Record<string, ContributionsComposition>;
