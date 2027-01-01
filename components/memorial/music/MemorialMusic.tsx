"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { ArtisticIdentityId } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { translate } from "@/lib/i18n/translate";
import { conductSong, SONG_AT_REST, type SongPhase } from "./song-player";
import styles from "./MemorialMusic.module.css";

/**
 * 07-MUSIQUE — « La chanson de sa vie » pendant la visite : aucun lecteur
 * visible, une seule commande, en haut à droite de l'écran (arbitrage PO).
 *
 * Elle ne touche à aucun Master : hors du flux, un petit haut-parleur. Ondes :
 * la chanson joue ; croix : le visiteur l'a coupée ; seul et sur fond plein :
 * elle attend son geste. Dans ce dernier cas, et à l'arrivée seulement, elle
 * dit « Écouter sa chanson » — une fois par visite, repliée dès qu'on avance.
 * Elle s'efface pendant une vidéo, qui a ses propres commandes. Rien n'est
 * téléchargé avant la lecture (`preload="none"`).
 *
 * Elle est posée en tête de la page, avant l'hommage : la première atteinte au
 * clavier et par un lecteur d'écran, puisque la chanson peut déjà jouer ; et
 * toujours utilisable quand une page secondaire (Album) rend l'hommage inerte.
 *
 * La prévisualisation privée du Builder emploie ce même lecteur, avec
 * l'adresse privée de la famille, sous sa propre barre (`below`), et y garde
 * son propre silence.
 */
export interface MemorialMusicProps {
  src: string;
  language: Language;
  skinVariant: SkinVariant;
  /** Décale la commande là où l'univers place un symbole dans ce coin. */
  identity?: ArtisticIdentityId;
  /** Prévisualisation : hauteur, en pixels, de la barre sous laquelle la commande se pose. */
  below?: number;
}

/** Ce que fait un appui, selon l'état. */
const COMMANDS = {
  playing: "memorialMusic.stop",
  starting: "memorialMusic.stop",
  waiting: "memorialMusic.play",
  silent: "memorialMusic.resume",
} as const satisfies Record<SongPhase, string>;

let place: HTMLElement | null = null;
function takePlace() {
  const taken = document.createElement("div");
  taken.setAttribute("data-memorial-music-place", "");
  document.body.prepend(taken);
  place = taken;
  return () => {
    taken.remove();
    if (place === taken) place = null;
  };
}

export function MemorialMusic(props: MemorialMusicProps) {
  const host = useSyncExternalStore(takePlace, () => place, () => null);
  return host === null ? null : createPortal(<SongCommand {...props} />, host);
}

function SongCommand({ src, language, skinVariant, identity, below }: MemorialMusicProps) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const player = useRef<ReturnType<typeof conductSong> | null>(null);
  const [{ phase, held }, setState] = useState(SONG_AT_REST);
  const preview = below !== undefined;
  /** L'invitation a fait son temps : chanson entendue ou coupée, ou visite commencée. */
  const [invited, setInvited] = useState(false);

  useEffect(() => {
    if (audio.current === null) return;
    const conducted = conductSong(audio.current, preview ? "preview" : "public", (state) => {
      setState(state);
      if (state.phase === "playing" || state.phase === "silent") setInvited(true);
    });
    player.current = conducted;
    return () => conducted.stop();
  }, [src, preview]);

  useEffect(() => {
    if (invited) return;
    const read = () => { if (window.scrollY > 48) setInvited(true); };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, [invited]);

  const label = translate(language, COMMANDS[phase]);
  return (
    <section
      className={styles.root}
      lang={language}
      aria-label={translate(language, "journey.section.music")}
      data-memorial-music={held ? "held" : phase}
      data-variant={skinVariant}
      data-identity={identity}
      data-preview={preview ? "" : undefined}
      style={preview ? { "--below": `${below}px` } as CSSProperties : undefined}
    >
      {/* Aucune parole à sous-titrer : l'enregistrement choisi par la famille. */}
      <audio ref={audio} src={src} loop preload="none" />
      <button
        type="button"
        className={styles.command}
        aria-label={label}
        aria-busy={phase === "starting" || undefined}
        title={label}
        hidden={held}
        data-music-command=""
        data-spoken={phase === "waiting" && !invited ? "" : undefined}
        // Un double appui vaut un seul : il ne coupe pas ce qu'il vient de demander.
        onClick={({ detail }) => { if (detail < 2) player.current?.toggle(); }}
      >
        <span className={styles.face}>
          <svg viewBox={phase === "waiting" ? "0.5 3.5 15 17" : "2 2 20 20"} aria-hidden="true" className={styles.speaker}>
            <path d="M4 9.4h3.1L12 5.3v13.4l-4.9-4.1H4z" className={styles.cone} />
            {phase === "silent" ? <path d="m15.6 9.5 5 5m0-5-5 5" /> : null}
            {phase === "playing" || phase === "starting" ? (
              <g className={styles.waves}>
                <path d="M15.2 9.1a4.2 4.2 0 0 1 0 5.8" />
                <path d="M17.8 6.4a8 8 0 0 1 0 11.2" />
              </g>
            ) : null}
          </svg>
          <span className={styles.words} aria-hidden="true">{label}</span>
        </span>
      </button>
    </section>
  );
}
