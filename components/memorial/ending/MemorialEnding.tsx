import type { CSSProperties } from "react";
import { ebGaramondItalic, playfairDisplay } from "@/components/builder/fonts";
import { artisticIdentity, contributionsCompositionOf, type ArtisticIdentityId } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import type { SectionId } from "@/config/sections";
import type { Skin, SkinVariant } from "@/config/skins";
import { translate } from "@/lib/i18n/translate";
import styles from "./MemorialEnding.module.css";

/**
 * 07-MUSIQUE-C — la fin de composition de TOUT hommage (décision PO) : le
 * papier de la dernière rubrique se prolonge, un filet s'efface vers les bords,
 * la marque signe. Ni menu, ni nouveau logo : la signature est celle de
 * HERITAGE (`BuilderBrand`), dans son propre lettrage. « Signaler la musique »
 * se lit en dernier, seulement quand l'hommage public fait entendre une chanson.
 *
 * Hors de tout Master. Une rubrique finit en clair ou en sombre selon la
 * composition : la fin suit celle qui la précède. Les univers donnent leurs
 * couleurs, déjà validées pour « Contributions des proches » (papier et encre ;
 * sombre : leur encre de titre, leur ivoire et leur or) ; les compositions
 * universelles ont les leurs, relevées au bas de leurs rubriques.
 */
type Tones = { paper: readonly [mobile: string, desktop: string]; rule: string; ink: string };
type Ends = { clear: Tones; dark: Tones; darkAfter: readonly SectionId[] };

const INTEMPOREL_CLEAR: Tones = { paper: ["#faddbf", "#fde6cc"], rule: "#a8835a", ink: "#4a3a2b" };

const UNIVERSAL: Record<"light" | "dark" | "epure", Ends> = {
  light: {
    clear: INTEMPOREL_CLEAR,
    dark: { paper: ["#011a1b", "#07211f"], rule: "#a8835a", ink: "#eadcc2" },
    darkAfter: ["deathNotice", "ceremony", "story"],
  },
  dark: {
    clear: INTEMPOREL_CLEAR,
    dark: { paper: ["#231810", "#1a110a"], rule: "#9a7b52", ink: "#dccbae" },
    darkAfter: ["hero", "deathNotice", "ceremony", "traditions", "gallery", "symbolicOfferings", "testimonials"],
  },
  epure: {
    clear: { paper: ["#f9f5f6", "#f9f6f7"], rule: "#b88474", ink: "#23404a" },
    dark: { paper: ["#0f303c", "#0a2f38"], rule: "#b88474", ink: "#f3ece2" },
    darkAfter: ["story", "symbolicOfferings", "video"],
  },
};

const UNIVERSE_DARK_AFTER: Record<"intemporel" | "epure", readonly SectionId[]> = {
  intemporel: ["hero", "deathNotice", "ceremony", "traditions", "gallery", "video"],
  epure: ["story", "symbolicOfferings"],
};

function endsOf(skin: Skin | null, skinVariant: SkinVariant, identity: ArtisticIdentityId | undefined): Ends {
  const universe = identity === undefined ? null : contributionsCompositionOf(artisticIdentity(identity));
  if (universe === null) return UNIVERSAL[skin === "epure" ? "epure" : skinVariant];
  const { mobile, desktop, ink, collection } = universe;
  return {
    clear: { paper: [mobile.tone, desktop.tone], rule: desktop.rule, ink: ink.text },
    dark: { paper: [ink.title, ink.title], rule: ink.quill, ink: ink.buttonText },
    darkAfter: UNIVERSE_DARK_AFTER[collection],
  };
}

export function MemorialEnding({ after, reportHref, language, skin, skinVariant, identity }: {
  /** La dernière rubrique dessinée : son papier se prolonge. */
  after: SectionId;
  /** Le formulaire de signalement ; absent d'un hommage sans musique publique. */
  reportHref?: string;
  language: Language;
  skin: Skin | null;
  skinVariant: SkinVariant;
  /** L'univers, absent des compositions universelles. */
  identity?: ArtisticIdentityId;
}) {
  const { clear, dark, darkAfter } = endsOf(skin, skinVariant, identity);
  const { paper, rule, ink } = darkAfter.includes(after) ? dark : clear;
  return (
    <footer
      className={`${styles.ending} ${playfairDisplay.variable} ${ebGaramondItalic.variable}`}
      style={{ "--paper-mobile": paper[0], "--paper-desktop": paper[1], "--rule": rule, "--ink": ink } as CSSProperties}
      data-memorial-ending=""
    >
      <span className={styles.rule} aria-hidden="true" />
      <p className={styles.signature}>
        <span className={styles.wordmark}>HERITAGE</span>
        <span className={styles.sub}>Hommage</span>
      </p>
      {reportHref === undefined ? null : (
        <a className={styles.report} href={reportHref} rel="nofollow" data-music-report-link="">{translate(language, "memorialMusic.report")}</a>
      )}
    </footer>
  );
}
