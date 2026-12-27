"use client";

import { formatVideoDuration, videoDisplayTitle, type VideoHommageItem } from "@/lib/memorial/video/video-hommage";
import type { VideoHommageTexts } from "./texts";
import type { VideoDress } from "./video-dress";
import styles from "./VideoHommageV1.module.css";

/**
 * VID-05A — les sélecteurs discrets (2 ou 3 vidéos par scène ; jamais pour une seule).
 * 10-B3-D : réutilisés tels quels pour les vidéos supplémentaires (« Souvenir 4 » à « Souvenir 6 »).
 *
 * Un bouton par vidéo : icône de lecture, titre (ou « Souvenir n » selon la
 * position actuelle), durée. Le bouton de la vidéo affichée porte
 * `aria-pressed="true"`. Un clic est une action explicite du visiteur : la
 * rubrique arrête la vidéo précédente et lance celle choisie (décision PO).
 */
export function VideoHommageSelectors({
  items,
  selectedIndex,
  texts,
  onSelect,
  offset = 0,
  dress,
}: {
  items: readonly VideoHommageItem[];
  selectedIndex: number;
  texts: VideoHommageTexts;
  onSelect(index: number): void;
  /** 10-B3-D — position de la première vidéo (3 pour les vidéos supplémentaires : « Souvenir 4 »). */
  offset?: number;
  /** 13-L5 — habillage Épure (13-B.11 : et compositions culturelles) : vignette, séparateur, titre, caméra et durée, cercle de lecture (même bouton, même nom accessible). */
  dress?: VideoDress;
}) {
  return (
    <ul className={styles.selectors} aria-label={texts.selectorsLabel} data-video-selectors={items.length}>
      {items.map((item, index) => {
        const title = videoDisplayTitle(item, offset + index, texts.defaultTitle);
        const duration = formatVideoDuration(item.durationSeconds);
        const selected = index === selectedIndex;
        return (
          <li key={item.id} className={styles.selectorItem}>
            <button
              type="button"
              className={styles.selector}
              aria-pressed={selected}
              aria-label={texts.selectLabel(title, duration)}
              data-video-selector={offset + index}
              onClick={() => onSelect(index)}
            >
              {dress !== undefined ? (
                <EpureSelectorBody item={item} title={title} duration={duration} />
              ) : (
                <>
                  <span className={styles.selectorIcon} aria-hidden="true">
                    <svg viewBox="0 0 24 24" focusable="false">
                      <path d="M9 7.5v9l7.5-4.5z" />
                    </svg>
                  </span>
                  <span className={styles.selectorTitle}>{title}</span>
                  {duration !== null && (
                    <>
                      <span className={styles.selectorRule} aria-hidden="true" />
                      <span className={styles.selectorDuration}>{duration}</span>
                    </>
                  )}
                </>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * 13-L5 — contenu d'un sélecteur Épure (contrat 13-C09 § 2), repris par les
 * compositions culturelles (13-B.11) : vignette
 * (image `posterUrl` signée du flux ; vidéo locale : sa première image, sans
 * réseau), séparateur vertical, titre (points de suspension CSS), caméra et
 * durée, cercle de lecture. Tout est décoratif : le nom accessible reste
 * celui du bouton.
 */
function EpureSelectorBody({ item, title, duration }: { item: VideoHommageItem; title: string; duration: string | null }) {
  const source = item.status === "ready" ? item.source : undefined;
  return (
    <>
      <span className={styles.epureThumb} aria-hidden="true">
        {source?.kind === "stream" && source.posterUrl !== undefined ? (
          // eslint-disable-next-line @next/next/no-img-element -- adresse signée par le serveur, hors optimiseur d'images
          <img src={source.posterUrl} alt="" loading="lazy" decoding="async" draggable={false} />
        ) : source?.kind === "local" ? (
          <video src={source.url} preload="metadata" muted playsInline tabIndex={-1} />
        ) : null}
      </span>
      <span className={styles.epureRule} aria-hidden="true" />
      <span className={styles.epureText}>
        <span className={styles.epureTitle}>{title}</span>
        {duration !== null && (
          <span className={styles.epureDuration}>
            <svg viewBox="0 0 34 21" aria-hidden="true" focusable="false">
              <rect x="0.8" y="1.8" width="22" height="17.4" rx="3" />
              <path d="M24.4 8.2 33 3.6v13.8l-8.6-4.6z" />
            </svg>
            <span>{duration}</span>
          </span>
        )}
      </span>
      <span className={styles.epurePlay} aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <path d="M9.4 7.2v9.6l7.6-4.8z" />
        </svg>
      </span>
    </>
  );
}
