import type { CSSProperties } from "react";
import { ebGaramondItalic, playfairDisplay } from "@/components/builder/fonts";
import { artisticIdentity, contributionsCompositionOf, type ArtisticIdentityId } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import { translate } from "@/lib/i18n/translate";
import styles from "./MemorialEnding.module.css";

/**
 * 07-MUSIQUE-C (COR-MUS-05) — la fin de composition d'un hommage qui porte une
 * chanson : le papier de la dernière rubrique se prolonge, un filet s'efface
 * vers les bords, la marque signe, et le signalement de la musique se lit en
 * dernier. Ni menu, ni nouveau logo : la signature est celle de HERITAGE
 * (`BuilderBrand`), dans son propre lettrage.
 *
 * Hors de tout Master. Les univers donnent leurs couleurs, déjà validées pour
 * « Contributions des proches » (papier, filet, encre) ; les compositions
 * universelles ont les leurs, relevées au bas de la même rubrique.
 */
type Tones = { paper: readonly [mobile: string, desktop: string]; rule: string; ink: string };

const UNIVERSAL: Record<"light" | "dark" | "epure", Tones> = {
  light: { paper: ["#faddbf", "#fde6cc"], rule: "#a8835a", ink: "#4a3a2b" },
  dark: { paper: ["#231810", "#1a110a"], rule: "#9a7b52", ink: "#dccbae" },
  epure: { paper: ["#f9f5f6", "#f9f6f7"], rule: "#b88474", ink: "#23404a" },
};

function tonesOf(skin: Skin | null, skinVariant: SkinVariant, identity: ArtisticIdentityId | undefined): Tones {
  const universe = identity === undefined ? null : contributionsCompositionOf(artisticIdentity(identity));
  if (universe === null) return UNIVERSAL[skin === "epure" ? "epure" : skinVariant];
  return { paper: [universe.mobile.tone, universe.desktop.tone], rule: universe.desktop.rule, ink: universe.ink.text };
}

export function MemorialEnding({ reportHref, language, skin, skinVariant, identity }: {
  reportHref: string;
  language: Language;
  skin: Skin | null;
  skinVariant: SkinVariant;
  /** L'univers, absent des compositions universelles. */
  identity?: ArtisticIdentityId;
}) {
  const { paper, rule, ink } = tonesOf(skin, skinVariant, identity);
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
      <a className={styles.report} href={reportHref} rel="nofollow" data-music-report-link="">{translate(language, "memorialMusic.report")}</a>
    </footer>
  );
}
