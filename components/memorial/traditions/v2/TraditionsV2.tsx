"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { TraditionsContent } from "@/types/traditions";
import { translate } from "@/lib/i18n/translate";
import {
  TRADITIONS_V2_TOKENS,
  type TraditionsV2DesktopTokens,
  type TraditionsV2MobileTokens,
} from "@/config/traditions-v2-tokens";
import type { TraditionsComposition } from "@/config/traditions-compositions";
import { SkinScope } from "@/components/memorial/SkinScope";
import { avisNameSerif, ebGaramond, ebGaramondItalic, laBelleAurore, playfairDisplay } from "@/components/builder/fonts";
import { decorLayers } from "@/lib/memorial/decor/decor-layers";
import { TraditionsCultural } from "../cultural/TraditionsCultural";
import { TRADITIONS_V2_SHEET_DRESS } from "../traditions-sheet-dress";
import { TraditionText } from "../TraditionText";
import { DeckleFilter, HandHeart, LineHeart, LineSprig, OliveSprig } from "./TraditionsV2Ornaments";
import styles from "./TraditionsV2.module.css";

/**
 * Traditions & repères V2 — pilotes Mobile Light (P1) et Mobile Dark (P2),
 * GO QG. Un seul composant pour les deux variantes : leurs différences de
 * composition (filets du surtitre, ornement du pied, mention manuscrite du
 * coin) sont des réglages (`config/traditions-v2-tokens.ts`), leurs
 * couleurs et matières des variables du module CSS. Non branché sur le
 * registre de production : page pilote seulement.
 *
 * Données : les repères de la famille (`content.traditions.entries`),
 * rendus tels quels — titre facultatif, texte libre, un feuillet par
 * repère, dans l'ordre saisi. 13-B.08 (décision PO) : au-delà de 240
 * caractères, l'extrait et « Lire la suite » (`TraditionText`). Aucun repère n'est imposé : les quatre
 * exemples du Master ne sont qu'une référence visuelle.
 *
 * Textes HERITAGE (décision PO) : surtitre, titre, introduction, phrase
 * manuscrite finale et, sur le Dark, mention « Des gestes qui ont du
 * sens » sont des textes système traduits (FR/EN/ES), jamais des données
 * de la famille.
 *
 * Desktop (P3, Desktop Light) : à partir de 1024 px de largeur RÉELLE du
 * conteneur (requête de conteneur, jamais le viewport), et seulement pour
 * une variante qui a des réglages Desktop, la feuille de style bascule sur
 * le Master Desktop (plafond 1448 px) : même DOM, mêmes données ;
 * feuillets en deux colonnes. Le décor Desktop s'étend par deux zones
 * (gauche, droite), chacune avec sa coupe : la seconde pile de décor n'est
 * rendue que pour une telle variante, et masquée sous 1024 px.
 *
 * Moteur du Récit de vie V2 : le Master entier à son ratio, le bas
 * authentique ancré en bas de section, et, quand le contenu dépasse la
 * hauteur du Master, une surface de papier CSS ouverte à la ligne de
 * coupe, de la hauteur exacte de l'excédent (mesurée par un
 * ResizeObserver — la seule mesure JavaScript, purement décorative).
 */

export interface TraditionsV2Props {
  traditions: TraditionsContent;
  language: Language;
  skinVariant: SkinVariant;
  /** `"page"` → titre `<h1>`, repères `<h2>` ; `"section"` → `<h2>`, `<h3>`. */
  headingLevel?: "page" | "section";
  /** 13-B.07 — the cultural declination of the memorial's identity; absent:
   * the universal rubrique, exactly as before. */
  composition?: TraditionsComposition | null;
}

const COARSE_NOISE =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='900' height='900'><filter id='n' x='0' y='0'><feTurbulence type='fractalNoise' baseFrequency='0.006' numOctaves='3' stitchTiles='stitch' seed='11'/><feColorMatrix type='saturate' values='0'/><feComponentTransfer><feFuncA type='linear' slope='0' intercept='.22'/></feComponentTransfer></filter><rect width='100%25' height='100%25' filter='url(%23n)'/></svg>\")";

type PaperGrains = TraditionsV2MobileTokens["paperGrains"];

/** Couches de la surface de papier : grains, bruit grossier, teinte. */
function paperLayers(grains: PaperGrains, noiseBlend: string, tone: string) {
  return {
    images: [...grains.map((g) => `url(${g.src})`), COARSE_NOISE, `url(${tone})`].join(", "),
    sizes: [...grains.map((g) => `calc(var(--px) * ${g.tileWidth}) auto`), "calc(var(--px) * 900) auto", "100% 100%"].join(", "),
    repeat: [...grains.map(() => "repeat"), "repeat", "no-repeat"].join(", "),
    blend: [...grains.map((g) => g.blend), noiseBlend, "normal"].join(", "),
  };
}

function mobileVars(T: TraditionsV2MobileTokens): CSSProperties {
  const paper = paperLayers(T.paperGrains, T.noiseBlend, T.paperTone);
  return {
    ...decorLayers({ "--m-src": `url(${T.masterSrc})`, "--paper-images": paper.images, "--edges-src": `url(${T.edgeStrip.src})` }),
    "--paper-sizes": paper.sizes,
    "--paper-repeat": paper.repeat,
    "--paper-blend": paper.blend,
    "--edges-h": T.edgeStrip.heightCanvas,
    "--canvas-w": T.canvas.width,
    "--canvas-h": T.canvas.height,
    "--cut": T.cutY,
    "--fade": T.fadePx,
    "--text-top": T.textTopCanvas,
    "--foot": T.footCanvas,
    "--text-left": T.textLeftCanvas,
    "--text-right": T.textRightCanvas,
    "--axis": T.axisCanvas,
    "--ink": T.ink,
    "--ink-soft": T.inkSoft,
    "--label": T.label,
    "--rule": T.rule,
    ...(T.cornerNote !== null && {
      "--corner-left": T.cornerNote.leftCanvas,
      "--corner-top": T.cornerNote.topCanvas,
      "--corner-width": T.cornerNote.widthCanvas,
      "--corner-rotate": `${T.cornerNote.rotateDeg}deg`,
    }),
  } as CSSProperties;
}

/** Bande des bords d'une zone Desktop ; sans bande, aucune image. */
function edgeVars(zone: "left" | "right", strip: TraditionsV2DesktopTokens["zones"]["left"]["edgeStrip"]) {
  return {
    ...decorLayers({ [`--d-edges-src-${zone}`]: strip !== null ? `url(${strip.src})` : "none" }),
    [`--d-edges-h-${zone}`]: strip !== null ? strip.heightCanvas : 1,
  };
}

/** Réglages Desktop, préfixés `--d-`, posés sur la section : la feuille
 * de style ne les active qu'à partir de 1024 px ; sous ce seuil, ils n'ont
 * aucun effet et le Mobile reste strictement inchangé. Les tailles de
 * grain y sont résolues avec le `--px` Desktop de la section. */
function desktopVars(D: TraditionsV2DesktopTokens): CSSProperties {
  const left = paperLayers(D.paperGrains, D.noiseBlend, D.zones.left.paperTone);
  const right = paperLayers(D.paperGrains, D.noiseBlend, D.zones.right.paperTone);
  return {
    ...decorLayers({ "--d-m-src": `url(${D.masterSrc})`, "--d-paper-images-left": left.images, "--d-paper-images-right": right.images }),
    "--d-paper-sizes": left.sizes,
    "--d-paper-repeat": left.repeat,
    "--d-paper-blend": left.blend,
    ...edgeVars("left", D.zones.left.edgeStrip),
    ...edgeVars("right", D.zones.right.edgeStrip),
    "--d-canvas-w": D.canvas.width,
    "--d-canvas-h": D.canvas.height,
    "--d-cut-left": D.zones.left.cutY,
    "--d-fade-left": D.zones.left.fadePx,
    "--d-cut-right": D.zones.right.cutY,
    "--d-fade-right": D.zones.right.fadePx,
    "--d-zone-split": D.zoneSplitCanvas,
    "--d-zone-blend": D.zoneBlendCanvas,
    "--d-text-top": D.textTopCanvas,
    "--d-foot": D.footCanvas,
    "--d-text-left": D.textLeftCanvas,
    "--d-text-right": D.textRightCanvas,
    "--d-axis": D.axisCanvas,
    ...(D.cornerNote !== null && {
      "--d-corner-left": D.cornerNote.leftCanvas,
      "--d-corner-top": D.cornerNote.topCanvas,
      "--d-corner-width": D.cornerNote.widthCanvas,
      "--d-corner-rotate": `${D.cornerNote.rotateDeg}deg`,
    }),
  } as CSSProperties;
}

export function TraditionsV2({ composition, ...props }: TraditionsV2Props) {
  if (composition) return <TraditionsCultural {...props} composition={composition} />;
  return <TraditionsV2Universal {...props} />;
}

function TraditionsV2Universal({ skinVariant, ...props }: Omit<TraditionsV2Props, "composition">) {
  const tokens = TRADITIONS_V2_TOKENS[skinVariant];
  // Une variante sans réglages ne se rabat jamais sur une autre.
  if (tokens === null) return null;
  return (
    <SkinScope skin="intemporel" skinVariant={skinVariant}>
      <TraditionsV2Layout {...props} variant={skinVariant} tokens={tokens.mobile} desktop={tokens.desktop} />
    </SkinScope>
  );
}

function TraditionsV2Layout({
  traditions,
  language,
  headingLevel = "page",
  variant,
  tokens: T,
  desktop: D,
}: Omit<TraditionsV2Props, "composition" | "skinVariant"> & {
  variant: SkinVariant;
  tokens: TraditionsV2MobileTokens;
  desktop: TraditionsV2DesktopTokens | null;
}) {
  const TitleTag = headingLevel === "section" ? "h2" : "h1";
  const EntryTitleTag = headingLevel === "section" ? "h3" : "h2";
  const deckleId = `traditions-deckle-${useId().replace(/:/g, "")}`;

  const sectionRef = useRef<HTMLElement | null>(null);
  const [extension, setExtension] = useState(0);

  useEffect(() => {
    const section = sectionRef.current;
    if (section === null) return;
    const measure = () => {
      const { width, height } = section.getBoundingClientRect();
      // Le canevas actif (Mobile ou Desktop) est celui que la feuille de
      // style a retenu pour cette largeur de conteneur.
      const style = getComputedStyle(section);
      const canvasW = parseFloat(style.getPropertyValue("--canvas-w")) || T.canvas.width;
      const canvasH = parseFloat(style.getPropertyValue("--canvas-h")) || T.canvas.height;
      const masterHeight = (width * canvasH) / canvasW;
      setExtension(Math.max(0, Math.round((height - masterHeight) * 10) / 10));
    };
    measure();
    // Sans ResizeObserver (tests), une mesure unique suffit : le décor
    // n'est jamais nécessaire à la lecture.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(section);
    return () => observer.disconnect();
  }, [T]);

  // La mention du coin existe sur le Master Mobile de la variante (Dark),
  // ou seulement sur son Master Desktop (Light) : rendue alors pour le
  // Desktop seul.
  const cornerNoteDesktopOnly = T.cornerNote === null && D !== null && D.cornerNote !== null;
  const hasCornerNote = T.cornerNote !== null || cornerNoteDesktopOnly;

  return (
    <div
      className={`${styles.wrap} ${ebGaramond.variable} ${ebGaramondItalic.variable} ${avisNameSerif.variable} ${playfairDisplay.variable} ${laBelleAurore.variable}`}
      style={mobileVars(T)}
      data-variant={variant}
      data-desktop={D !== null ? "" : undefined}
      lang={language}
    >
      <section
        ref={sectionRef}
        className={styles.section}
        data-testid="traditions-v2"
        data-extended={extension > 0.5}
        style={
          {
            ...(D !== null ? desktopVars(D) : {}),
            "--ext": `${extension}px`,
            "--deckle": `url(#${deckleId})`,
          } as CSSProperties
        }
      >
        <DeckleFilter id={deckleId} />
        <div className={styles.master} aria-hidden="true" />
        <div className={styles.bottom} aria-hidden="true" />
        {extension > 0.5 && (
          <>
            <div className={styles.paper} aria-hidden="true" />
            <div className={styles.edges} aria-hidden="true" />
          </>
        )}
        {/* Desktop : pile de la zone droite (sa propre coupe), fondue sur la
            pile principale dans le papier nu du centre. Masquée en Mobile. */}
        {D !== null && (
          <div className={styles.zoneRight} data-zone="right" aria-hidden="true">
            <div className={styles.master} />
            <div className={styles.bottom} />
            {extension > 0.5 && (
              <>
                <div className={styles.paper} />
                <div className={styles.edges} />
              </>
            )}
          </div>
        )}

        <div className={styles.content}>
          <header className={styles.header}>
            {T.surtitleRules === "flanked" ? (
              <div className={styles.surtitleRow}>
                <span className={styles.surtitleSideRule} aria-hidden="true" />
                <p className={styles.surtitle}>{translate(language, "traditions.v2.surtitle")}</p>
                <span className={styles.surtitleSideRule} aria-hidden="true" />
              </div>
            ) : (
              <>
                <p className={styles.surtitle}>{translate(language, "traditions.v2.surtitle")}</p>
                <span className={styles.surtitleRule} aria-hidden="true" />
              </>
            )}
            <TitleTag className={styles.title}>{translate(language, "traditions.v2.title")}</TitleTag>
            <OliveSprig className={styles.sprig} tone={T.sprigTone} />
            <p className={styles.intro}>{translate(language, "traditions.v2.intro")}</p>
          </header>

          {/* Mention manuscrite du coin haut droit (Dark) : placée hors du
              flux, lue après l'en-tête. */}
          {hasCornerNote && (
            <div className={styles.cornerNote} data-desktop-only={cornerNoteDesktopOnly ? "" : undefined}>
              <p className={styles.cornerText}>{translate(language, "traditions.v2.cornerNote")}</p>
              <HandHeart className={styles.cornerHeart} />
            </div>
          )}

          {traditions.entries.length > 0 && (
            <ul className={styles.entries} data-count={traditions.entries.length}>
              {traditions.entries.map((entry) => (
                <li key={entry.id} className={styles.entry} data-entry={entry.id} data-titled={entry.title !== null}>
                  <span className={styles.entryPaper} aria-hidden="true" />
                  <span className={styles.medallion} aria-hidden="true" data-ornament="medaillon">
                    <LineSprig className={styles.medallionIcon} />
                  </span>
                  <span className={styles.entryDivider} aria-hidden="true" />
                  <div className={styles.entryText}>
                    {entry.title !== null && (
                      <>
                        <EntryTitleTag className={styles.entryTitle}>{entry.title}</EntryTitleTag>
                        <span className={styles.entryRule} aria-hidden="true" />
                      </>
                    )}
                    <TraditionText entry={entry} heading={translate(language, "traditions.v2.title")} language={language} dress={TRADITIONS_V2_SHEET_DRESS[variant]} className={styles.entryBody} />
                  </div>
                </li>
              ))}
            </ul>
          )}

          <footer className={styles.footer}>
            <div className={styles.footerOrnament} aria-hidden="true">
              <span className={styles.footerRule} />
              {T.footerOrnament === "heart" ? (
                <LineHeart className={styles.footerHeart} />
              ) : (
                <OliveSprig className={styles.footerSprig} tone={T.sprigTone} />
              )}
              <span className={styles.footerRule} />
            </div>
            <p className={styles.closing}>{translate(language, "traditions.v2.closing")}</p>
          </footer>
        </div>
      </section>
    </div>
  );
}
