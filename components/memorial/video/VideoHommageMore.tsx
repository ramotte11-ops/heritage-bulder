"use client";

import { useEffect, useId, useRef, useState } from "react";
import { videoDisplayTitle, type VideoHommageItem } from "@/lib/memorial/video/video-hommage";
import { VIDEO_SCENE_SIZE } from "@/lib/memorial/video/video-capacity";
import type { VideoHommageTexts } from "./texts";
import { VideoHommagePlayer } from "./VideoHommagePlayer";
import { VideoHommageSelectors } from "./VideoHommageSelectors";
import type { VideoDress } from "./video-dress";
import styles from "./VideoHommageV1.module.css";

/**
 * 10-B3-D — les vidéos au-delà de la présentation principale.
 *
 * `known` : vidéos déjà décrites avec leur source (aperçu du Builder).
 * `load` : page publique, vidéos à demander au serveur (droits, version
 * publiée et échéance revérifiés à chaque demande).
 */
export interface VideoHommageMoreSource {
  /** Nombre de vidéos supplémentaires annoncées. */
  count: number;
  /** Aperçu : les vidéos supplémentaires, déjà décrites. */
  known?: readonly VideoHommageItem[];
  /** Page publique : demande explicite au serveur ; `null` ou vide = indisponible. */
  load?: () => Promise<readonly VideoHommageItem[] | null>;
}

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; items: readonly VideoHommageItem[] }
  | { status: "unavailable" };

/**
 * L'action discrète « Voir plus de vidéos », sous la scène du Master (jamais
 * dans la scène : la composition principale ne grandit pas), puis, à la
 * demande seulement, un lecteur et des sélecteurs sur le papier du Master.
 *
 * Avant la demande : aucune vignette, aucun lecteur monté, aucune adresse de
 * lecture demandée. Après : aucune lecture automatique (le lecteur attend un
 * clic du visiteur, préchargement `none` pour un flux hébergé). Refermer
 * démonte le lecteur (la vidéo s'arrête).
 */
export function VideoHommageMore({ source, texts, onSourcesExpired, dress }: { source: VideoHommageMoreSource; texts: VideoHommageTexts; onSourcesExpired?: () => void; dress?: VideoDress }) {
  const [open, setOpen] = useState(false);
  const [loaded, setState] = useState<LoadState>({ status: "idle" });
  const request = useRef(0);
  const panelId = useId();
  // Aperçu : la liste suit directement le brouillon (ajout, retrait, réordonnancement).
  const state: LoadState = source.known !== undefined ? { status: "ready", items: source.known } : loaded;
  // Démonté : une réponse tardive n'est jamais appliquée.
  useEffect(() => () => void (request.current += 1), []);

  const fetchMore = () => {
    const load = source.load;
    if (load === undefined) return;
    const id = (request.current += 1);
    setState({ status: "loading" });
    load().then(
      (items) => {
        if (request.current !== id) return;
        setState(items === null || items.length === 0 ? { status: "unavailable" } : { status: "ready", items });
      },
      () => {
        if (request.current === id) setState({ status: "unavailable" });
      },
    );
  };

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (state.status === "idle" || state.status === "unavailable") fetchMore();
  };

  // Jeton expiré pendant une longue visite : la page publique redemande ces vidéos (nouvelle vérification).
  const expired = source.load !== undefined ? fetchMore : onSourcesExpired;

  return (
    <div className={styles.more} data-video-more={open ? "open" : "closed"} data-video-more-count={source.count}>
      <div className={styles.moreBar}>
        <button type="button" className={styles.moreToggle} aria-expanded={open} aria-controls={panelId} onClick={toggle} data-video-more-toggle="">
          {open ? texts.showLess : texts.showMore}
        </button>
      </div>
      <div id={panelId} className={styles.morePanel} role="region" aria-label={texts.moreLabel} hidden={!open}>
        {open && state.status === "loading" && (
          <p className={styles.moreMessage} role="status">
            {texts.moreLoading}
          </p>
        )}
        {open && state.status === "unavailable" && (
          <div className={styles.moreMessage} role="status">
            <p className={styles.moreMessageText}>{texts.moreUnavailable}</p>
            <button type="button" className={styles.moreRetry} onClick={fetchMore}>
              {texts.moreRetry}
            </button>
          </div>
        )}
        {open && state.status === "ready" && <MoreStage items={state.items} texts={texts} onExpired={expired} dress={dress} />}
      </div>
    </div>
  );
}

function MoreStage({ items, texts, onExpired, dress }: { items: readonly VideoHommageItem[]; texts: VideoHommageTexts; onExpired?: () => void; dress?: VideoDress }) {
  const [selectedId, setSelectedId] = useState<string | null>(items[0]?.id ?? null);
  const [playRequest, setPlayRequest] = useState(0);
  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item.id === selectedId),
  );
  const current = items[selectedIndex] ?? null;
  const title = current === null ? null : videoDisplayTitle(current, VIDEO_SCENE_SIZE + selectedIndex, texts.defaultTitle);
  const select = (index: number) => {
    const target = items[index];
    if (target === undefined) return;
    setSelectedId(target.id);
    // Action explicite du visiteur : la vidéo choisie démarre.
    setPlayRequest((value) => value + 1);
  };
  return (
    <div className={styles.moreStage} data-layout={items.length > 1 ? "with-selectors" : "player-only"}>
      <div className={styles.morePlayer}>
        <VideoHommagePlayer item={current} title={title} texts={texts} playRequest={playRequest} onExpired={onExpired} />
      </div>
      {items.length > 1 && (
        <div className={styles.moreSelectors}>
          <VideoHommageSelectors items={items} selectedIndex={selectedIndex} texts={texts} onSelect={select} offset={VIDEO_SCENE_SIZE} dress={dress} />
        </div>
      )}
    </div>
  );
}
