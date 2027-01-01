"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import styles from "./SecondaryPage.module.css";

/**
 * 13-L6 R03/R04/R05 — la page secondaire d'un hommage (Album de la
 * galerie, Album des contributions).
 *
 * - **Isolation du défilement (R04).** Rendue en portail hors de la pile des
 *   cartes mémorielles (dont les cartes portent un `transform` : un élément
 *   `fixed` y resterait prisonnier), en couche plein écran qui défile seule.
 *   Le document est verrouillé (`overflow` de `<body>`, largeur conservée) : la
 *   position de l'hommage ne bouge pas, l'empilement est figé, aucun
 *   défilement ne peut faire glisser vers une autre rubrique. La fermeture
 *   rend le document tel quel : l'hommage reprend exactement où il était.
 * - **Retour visible (R03).** « Retour à l'hommage », bouton clair posé sur
 *   le haut de l'Album, contrasté dans chaque habillage, toujours atteignable.
 * - **Aucune bande (R05).** Le retour flotte (hauteur nulle) ; le fond de la
 *   couche est celui de l'habillage, jamais celui de la carte (noir).
 *
 * L'arrière-plan devient inerte (clavier, lecteurs d'écran) le temps de la
 * page ; la Visionneuse ouverte depuis l'Album s'empile au-dessus et rend
 * ensuite la main à cette page, intacte.
 */

export type SecondaryPageTone = "light" | "dark" | "epure";

/** Variables de police posées par next/font sur un ancêtre de la rubrique : recopiées, la page sort de l'arbre. */
const INHERITED_VARS = [
  "--font-heritage-ceremony-serif",
  "--font-heritage-contributions-signature",
  "--font-heritage-epure-medium-italic",
  "--font-heritage-hero-script",
  "--font-heritage-hero-serif",
  "--font-heritage-recit-serif-italic",
  "--font-heritage-sans",
  "--font-heritage-serif",
  "--heritage-caption-hand",
  "--gold",
] as const;

const GROUND: Record<SecondaryPageTone, string> = { light: "#f3ece0", dark: "#16120e", epure: "#faf7f7" };

export interface SecondaryPageProps {
  tone: SecondaryPageTone;
  backLabel: string;
  onBack: () => void;
  backRef?: RefObject<HTMLButtonElement | null>;
  /** La rubrique d'origine : ses variables de police sont recopiées sur la page. */
  anchor: RefObject<HTMLElement | null>;
  /** 13-B.08 — fond et encre d'une identité culturelle, à la place de ceux de l'habillage. */
  dress?: { ground: string; ink: string };
  /** Attributs `data-*` de la page (repères de test et d'analyse). */
  data?: Record<`data-${string}`, string>;
  /** Attributs `data-*` du bouton de retour. */
  backData?: Record<`data-${string}`, string>;
  /** Le défileur de la page, pour l'hôte (ramener un souvenir à l'écran). */
  scrollerRef?: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}

export function SecondaryPage({ tone, backLabel, onBack, backRef, anchor, data, backData, scrollerRef, dress, children }: SecondaryPageProps) {
  const pageRef = useRef<HTMLDivElement | null>(null);

  // Ouverture : polices recopiées, document verrouillé à largeur constante, arrière-plan inerte.
  useLayoutEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const source = anchor.current;
    if (source) {
      const cs = getComputedStyle(source);
      for (const v of INHERITED_VARS) {
        const value = cs.getPropertyValue(v);
        if (value) page.style.setProperty(v, value);
      }
    }
    // Verrou posé sur <body> (son `overflow` se propage à la fenêtre), jamais sur le
    // style de <html> que la Visionneuse mémorise et rétablit : les deux verrous ne
    // s'écrasent pas, quel que soit l'ordre de fermeture. `data-secondary-page-open`
    // sur <html> signale la page ouverte.
    const html = document.documentElement;
    const body = document.body;
    const saved = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
    const scrollbar = window.innerWidth - html.clientWidth;
    body.style.overflow = "hidden";
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    html.setAttribute("data-secondary-page-open", "");
    // 07-MUSIQUE — la commande de la musique reste utilisable : on doit pouvoir la couper partout.
    const inerted = [...body.children].filter((el) => el !== page && !el.hasAttribute("inert") && !el.hasAttribute("data-memorial-music-place"));
    for (const el of inerted) el.setAttribute("inert", "");
    page.scrollTop = 0;
    return () => {
      for (const el of inerted) el.removeAttribute("inert");
      html.removeAttribute("data-secondary-page-open");
      body.style.overflow = saved.overflow;
      body.style.paddingRight = saved.paddingRight;
    };
  }, [anchor]);

  const setPage = (el: HTMLDivElement | null) => {
    pageRef.current = el;
    if (scrollerRef) scrollerRef.current = el;
  };

  return createPortal(
    <div
      ref={setPage}
      className={`${styles.page} ${styles[`tone-${tone}`]}`}
      style={{ ["--secondary-page-ground" as string]: dress?.ground ?? GROUND[tone], ...(dress ? { ["--secondary-page-ink" as string]: dress.ink } : {}) }}
      data-secondary-page={tone}
      {...(dress ? { "data-secondary-page-dress": "" } : {})}
      {...data}
    >
      <div className={styles.backDock}>
        <button ref={backRef} type="button" className={styles.back} onClick={onBack} data-secondary-page-back="" {...backData}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M14.5 5.5 8 12l6.5 6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{backLabel}</span>
        </button>
      </div>
      {children}
    </div>,
    document.body,
  );
}
