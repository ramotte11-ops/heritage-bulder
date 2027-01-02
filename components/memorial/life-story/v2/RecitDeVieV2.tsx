"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { MemorialContent } from "@/types/memorial";
import { translate } from "@/lib/i18n/translate";
import { LIFE_STORY_CHAPTER_TITLE_KEY, lifeStoryIntroduction, resolveLifeStoryContent } from "@/lib/memorial/life-story-content";
import { ebGaramond, playfairDisplay } from "@/components/builder/fonts";
import type { SkinVariant } from "@/config/skins";
import {
  resolveRecitV2MobileArtwork,
  type RecitV2Artwork,
  type RecitV2DesktopArtworkTokens,
  type RecitV2MobileArtworkTokens,
} from "@/config/recit-de-vie-v2-tokens";
import { SkinScope } from "@/components/memorial/SkinScope";
import type { LifeStoryComposition } from "@/config/life-story-compositions";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import { RecitDeVieCultural } from "../cultural/RecitDeVieCultural";
import { LifeStoryChapterText } from "../LifeStoryChapterText";
import { RECIT_V2_SHEET_DRESS } from "../life-story-sheet-dress";
import styles from "./RecitDeVieV2.module.css";

/**
 * Récit de vie V2 — rendu de la section `story` (Mobile et Desktop,
 * architecture « A »), branché via `RecitDeVieV2` dans
 * config/memorial-section-renderers.ts. Un seul moteur de mise en page
 * pour les deux matières : la variante du mémorial choisit la matière par
 * `RECIT_V2_ARTWORK_FOR_VARIANT` (décision PO : LIGHT = bleu pétrole,
 * DARK = ivoire / champagne), et la matière n'apporte que ses réglages
 * (Master, coupe, papier, zones de texte, couleurs) ; aucune variante ne se
 * rabat sur l'autre matière. Voir config/recit-de-vie-v2-tokens.ts.
 *
 * La hauteur vient du texte : surtitre, titre, introduction, puis les
 * trois chapitres (numéro, titre définitif, filet, paragraphe à taille
 * uniforme). Le décor suit : tant que le texte tient dans le Master, on
 * voit le Master exact ; au-delà, le papier central s'ouvre à la ligne
 * de coupe, de la hauteur exacte de l'excédent (mesurée par un
 * ResizeObserver — la seule mesure JavaScript, purement décorative).
 */

const COARSE_NOISE =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='900' height='900'><filter id='n' x='0' y='0'><feTurbulence type='fractalNoise' baseFrequency='0.006' numOctaves='3' stitchTiles='stitch' seed='7'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncA type='linear' slope='0' intercept='.30'/></feComponentTransfer></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>\")";

function artworkVars(T: RecitV2MobileArtworkTokens): CSSProperties {
  return {
    ...decorLayers({
      "--m-src": `url(${T.masterSrc})`,
      "--paper-images": [...T.paperGrains.map((g) => `url(${g.src})`), COARSE_NOISE, T.paperProfile].join(", "),
    }),
    "--paper-sizes": [...T.paperGrains.map((g) => `calc(var(--px) * ${g.tileWidth}) auto`), "calc(var(--px) * 900) auto", "100% 100%"].join(", "),
    "--paper-repeat": [...T.paperGrains.map(() => "repeat"), "repeat", "no-repeat"].join(", "),
    "--paper-blend": [...T.paperGrains.map((g) => g.blend), T.noiseBlend, "normal"].join(", "),
    "--canvas-w": T.canvas.width,
    "--canvas-h": T.canvas.height,
    "--cut": T.cutY,
    "--fade": T.fadePx,
    "--text-top": T.textTop,
    "--foot": T.foot,
    "--text-left": T.textLeft,
    "--text-right": T.textRight,
    "--chapter-right": T.chapterRight,
    "--header-inset-left": T.headerInsetLeft,
    "--header-inset-right": T.headerInsetRight,
    "--number-column": T.numberColumn,
    "--number-inset": T.numberInset,
    "--number-size": `${T.numberSize}px`,
    "--rule-min-gap": `${T.ruleMinGap}px`,
    "--rule-guard": T.ruleMinGap > 0 ? 1 : 0,
    "--ink": T.ink,
    "--halo": T.halo,
    "--rule": T.rule,
    "--accent-rule": T.accentRule,
    "--number-gradient": T.numberGradient,
  } as CSSProperties;
}

/** Réglages Desktop, préfixés `--d-` : la feuille de style ne les active
 * qu'à partir de 1024 px ; sous ce seuil, ils n'ont aucun effet et le Mobile
 * reste strictement inchangé. */
function desktopVars(D: RecitV2DesktopArtworkTokens): CSSProperties {
  return {
    ...decorLayers({
      "--d-m-src": `url(${D.masterSrc})`,
      "--d-paper-images": [...D.paperGrains.map((g) => `url(${g.src})`), COARSE_NOISE, D.paperProfile].join(", "),
    }),
    "--d-paper-sizes": [...D.paperGrains.map((g) => `calc(var(--px) * ${g.tileWidth}) auto`), "calc(var(--px) * 900) auto", "100% 100%"].join(", "),
    "--d-paper-repeat": [...D.paperGrains.map(() => "repeat"), "repeat", "no-repeat"].join(", "),
    "--d-paper-blend": [...D.paperGrains.map((g) => g.blend), D.noiseBlend, "normal"].join(", "),
    "--d-canvas-w": D.canvas.width,
    "--d-canvas-h": D.canvas.height,
    "--d-cut": D.cutY,
    "--d-fade": D.fadePx,
    "--d-text-top": D.textTop,
    "--d-foot": D.foot,
    "--d-text-left": D.textLeft,
    "--d-text-right": D.textRight,
    "--d-header-inset-left": D.headerInsetLeft,
    "--d-header-inset-right": D.headerInsetRight,
    "--d-column-gap": D.columnGap,
    "--d-number-size": D.numberSize,
  } as CSSProperties;
}

export interface RecitDeVieV2Props {
  content: MemorialContent;
  language: Language;
  skinVariant: SkinVariant;
  /** 13-B.06 — a cultural Récit; without one, the universal rendering. */
  composition?: LifeStoryComposition | null;
}

export function RecitDeVieV2({ skinVariant, composition, ...props }: RecitDeVieV2Props) {
  if (composition) return <RecitDeVieCultural {...props} composition={composition} />;
  return <RecitDeVieV2Universal {...props} skinVariant={skinVariant} />;
}

function RecitDeVieV2Universal({ skinVariant, ...props }: Omit<RecitDeVieV2Props, "composition">) {
  const { artwork, tokens } = resolveRecitV2MobileArtwork(skinVariant);
  return (
    <SkinScope skin="intemporel" skinVariant={skinVariant}>
      <RecitDeVieV2Layout {...props} artwork={artwork} tokens={tokens} />
    </SkinScope>
  );
}

function RecitDeVieV2Layout({
  content,
  language,
  artwork,
  tokens: T,
}: Omit<RecitDeVieV2Props, "composition" | "skinVariant"> & { artwork: RecitV2Artwork; tokens: RecitV2MobileArtworkTokens }) {
  const matters = resolveLifeStoryContent(content, language);
  const intro = lifeStoryIntroduction(content, language);

  const sectionRef = useRef<HTMLElement | null>(null);
  const [extension, setExtension] = useState(0);

  useEffect(() => {
    const section = sectionRef.current;
    if (section === null) return;
    const measure = () => {
      const { width, height } = section.getBoundingClientRect();
      // Le canevas actif (Mobile ou Desktop) est celui que la feuille de
      // style a retenu pour cette largeur.
      const style = getComputedStyle(section);
      const canvasW = parseFloat(style.getPropertyValue("--canvas-w")) || T.canvas.width;
      const canvasH = parseFloat(style.getPropertyValue("--canvas-h")) || T.canvas.height;
      const masterHeight = (width * canvasH) / canvasW;
      setExtension(Math.max(0, Math.round((height - masterHeight) * 10) / 10));
    };
    measure();
    // Sans ResizeObserver (environnements anciens ou de test), une mesure
    // unique suffit : le décor n'est jamais nécessaire à la lecture.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    return () => observer.disconnect();
  }, [T]);

  return (
    <div className={`${styles.wrap} ${ebGaramond.variable} ${playfairDisplay.variable}`} style={artworkVars(T)}>
      <section
        ref={sectionRef}
        className={styles.section}
        data-testid="recit-de-vie-v2"
        data-artwork={artwork}
        data-extended={extension > 0.5}
        style={{ ...desktopVars(T.desktop), "--ext": `${extension}px` } as CSSProperties}
      >
        <div className={styles.master} aria-hidden="true" />
        <div className={styles.bottom} aria-hidden="true" />
        {extension > 0.5 && <div className={styles.paper} aria-hidden="true" />}

        <div className={styles.content}>
          <header className={styles.header}>
            <p className={styles.surtitle}>{translate(language, "recit.v2.surtitle")}</p>
            <h2 className={styles.title}>{translate(language, "recit.v2.title")}</h2>
            <p className={styles.intro}>{intro}</p>
            <span className={styles.separator} aria-hidden="true" />
          </header>

          <div className={styles.chapters}>
            {matters.map((matter, index) => (
              <div key={matter.id} className={styles.chapterSlot}>
                {index > 0 && <hr className={styles.divider} />}
                <article className={styles.chapter} data-matter={matter.id} data-fallback={matter.isFallback}>
                  <p className={styles.number} aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </p>
                  <div className={styles.text}>
                    <h3 className={styles.chapterTitle}>{translate(language, LIFE_STORY_CHAPTER_TITLE_KEY[matter.id])}</h3>
                    <span className={styles.rule} aria-hidden="true" />
                    <LifeStoryChapterText
                      matter={matter}
                      title={translate(language, LIFE_STORY_CHAPTER_TITLE_KEY[matter.id])}
                      language={language}
                      dress={RECIT_V2_SHEET_DRESS[artwork]}
                      className={styles.body}
                    />
                  </div>
                </article>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
