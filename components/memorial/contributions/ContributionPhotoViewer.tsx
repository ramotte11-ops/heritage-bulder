"use client";

import { useEffect, useId, useRef, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useContributionsLabels } from "./contributions-labels-context";
import styles from "./ContributionPhotoViewer.module.css";

/**
 * A15 — visionneuse des photographies des Contributions des proches
 * (décision PO, option A) : la photographie SEULE, en grand, sans cadre
 * Polaroid, au-dessus de l'hommage sur un fond légèrement assombri.
 *
 * Commune aux trois vues de la rubrique : scène Desktop, scène Mobile P1 et
 * Album (« Voir tous »). Le Polaroid de la scène n'est pas touché : il ouvre
 * cette fenêtre, rien de plus. La Galerie de souvenirs garde sa propre
 * visionneuse (hors de ce composant).
 *
 *  - Fenêtre modale native (`showModal`) : arrière-plan inerte, piège de
 *    focus, Échap (`cancel`). Le focus va sur « Fermer » à l'ouverture ;
 *    l'hôte le rend au Polaroid d'origine à la fermeture.
 *  - Photographie entière, jamais recadrée ni déformée : largeur et hauteur
 *    automatiques sous un plafond de fenêtre, proportions d'origine
 *    (attributs `width` / `height`).
 *  - Fermeture : bouton « Fermer », Échap, ou toucher le fond (hors image).
 *  - Défilement de l'arrière-plan bloqué pendant l'ouverture, sans décalage
 *    de la page (largeur de la barre compensée), état d'origine restauré.
 *  - Lien expiré : `onPhotoError` demande son renouvellement (hôte).
 */

/** Variables de police de la scène, recopiées sur la fenêtre (rendue hors de l'arbre par le portail). */
const INHERITED_VARS = ["--font-heritage-ceremony-serif"] as const;

export interface ContributionPhotoViewerProps {
  photo: { src: string; width: number; height: number };
  author: string;
  caption: string | null;
  /** Le Polaroid touché : source des variables de police (le focus lui est rendu par l'hôte). */
  trigger: HTMLElement;
  onClose: () => void;
  onPhotoError?: () => void;
}

/** Bloque le défilement de la page ; rend une fonction qui restaure exactement l'état d'origine. */
export function lockPageScroll(doc: Document = document): () => void {
  const html = doc.documentElement;
  const body = doc.body;
  const view = doc.defaultView;
  const gap = view ? Math.max(0, view.innerWidth - html.clientWidth) : 0;
  const before = { htmlOverflow: html.style.overflow, bodyPaddingRight: body.style.paddingRight };
  html.style.overflow = "hidden";
  if (gap > 0) {
    const current = view ? parseFloat(view.getComputedStyle(body).paddingRight) || 0 : 0;
    body.style.paddingRight = `${current + gap}px`;
  }
  return () => {
    html.style.overflow = before.htmlOverflow;
    body.style.paddingRight = before.bodyPaddingRight;
  };
}

/** Plafond de la photographie : largeur et hauteur de fenêtre disponibles (le reste : bouton, légende, marges). */
export const PHOTO_MAX_WIDTH = "min(94vw, 1600px)";
export const PHOTO_MAX_HEIGHT = "calc(100dvh - 9rem)";

/**
 * Grand format : la photographie occupe tout le plafond disponible, en largeur
 * OU en hauteur selon son orientation, à ses proportions exactes (jamais
 * recadrée ni déformée). Dimensions inconnues : taille naturelle sous le plafond (CSS).
 */
export function photoSize(photo: { width: number; height: number }): CSSProperties | undefined {
  const { width, height } = photo;
  if (!(Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0)) return undefined;
  const ratio = Math.round((width / height) * 10000) / 10000;
  return { aspectRatio: `${width} / ${height}`, width: `min(${PHOTO_MAX_WIDTH}, calc(${PHOTO_MAX_HEIGHT} * ${ratio}))` };
}

export function ContributionPhotoViewer({ photo, author, caption, trigger, onClose, onPhotoError }: ContributionPhotoViewerProps) {
  const LABELS = useContributionsLabels();
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const heading = LABELS.photoBy(author);
  const sized = photoSize(photo);

  // Montée seulement après un toucher (jamais au rendu serveur) ; fermée en se démontant.
  useEffect(() => {
    const d = ref.current;
    if (d) {
      const cs = getComputedStyle(trigger);
      for (const v of INHERITED_VARS) {
        const value = cs.getPropertyValue(v);
        if (value) d.style.setProperty(v, value);
      }
      if (!d.open) d.showModal?.();
    }
    closeRef.current?.focus({ preventScroll: true });
  }, [trigger]);

  useEffect(() => lockPageScroll(), []);

  return createPortal(
    <dialog
      ref={ref}
      className={styles.viewer}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // Toucher le fond (hors de la photographie et de sa légende) ferme la visionneuse.
        if (e.target === e.currentTarget || e.target === e.currentTarget.firstElementChild) onClose();
      }}
      data-contribution-reading="photo"
      data-contribution-photo-viewer=""
    >
      <div className={styles.stage} data-photo-viewer-stage="">
        <figure className={styles.figure}>
          <h3 id={titleId} className={styles.visuallyHidden}>
            {heading}
          </h3>
          {/* eslint-disable-next-line @next/next/no-img-element -- photographie entière, jamais recadrée (lien signé de courte durée) */}
          <img className={styles.photo} src={photo.src} alt={caption ?? heading} width={photo.width} height={photo.height} style={sized} onError={onPhotoError} data-photo-viewer-image="" />
          <figcaption className={styles.caption}>
            {caption ? <span className={styles.captionText}>{caption}</span> : null}
            <span className={styles.author}>{author}</span>
          </figcaption>
        </figure>
      </div>
      <button ref={closeRef} type="button" className={styles.close} onClick={onClose} data-reading-close="" data-photo-viewer-close="">
        <span aria-hidden="true">×</span>
        <span>{LABELS.close}</span>
      </button>
    </dialog>,
    document.body,
  );
}
