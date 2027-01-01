"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { translate } from "@/lib/i18n/translate";
import { conductSong, SONG_AT_REST } from "./song-player";
import styles from "./MemorialMusic.module.css";

/**
 * 07-MUSIQUE — « La chanson de sa vie » sur l'hommage publié : aucun lecteur
 * visible, une seule commande, « Écouter sa chanson » / « Couper la musique ».
 *
 * Elle ne touche à aucun Master : hors du flux, au coin bas de l'écran. Tant
 * que la chanson attend le visiteur, en haut de l'hommage, elle dit son nom ;
 * ensuite, une simple note. Elle s'efface pendant une vidéo, qui a ses propres
 * commandes. Rien n'est téléchargé avant la lecture (`preload="none"`).
 *
 * Elle est posée en tête de la page, avant l'hommage : la première atteinte au
 * clavier et par un lecteur d'écran, puisque la chanson peut déjà jouer ; et
 * toujours utilisable quand une page secondaire (Album) rend l'hommage inerte.
 */
interface MemorialMusicProps { src: string; language: Language; skinVariant: SkinVariant }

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

function SongCommand({ src, language, skinVariant }: MemorialMusicProps) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const player = useRef<ReturnType<typeof conductSong> | null>(null);
  const [{ on, held, silenced }, setState] = useState(SONG_AT_REST);
  const [atTop, setAtTop] = useState(true);

  useEffect(() => {
    if (audio.current === null) return;
    const conducted = conductSong(audio.current, setState);
    player.current = conducted;
    return () => conducted.stop();
  }, [src]);

  useEffect(() => {
    const read = () => setAtTop(window.scrollY < 48);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);

  const label = translate(language, on ? "memorialMusic.stop" : "memorialMusic.play");
  return (
    <section className={styles.root} lang={language} aria-label={translate(language, "journey.section.music")} data-memorial-music={held ? "held" : on ? "on" : "off"} data-variant={skinVariant}>
      {/* Aucune parole à sous-titrer : l'enregistrement choisi par la famille. */}
      <audio ref={audio} src={src} loop preload="none" />
      <button
        type="button"
        className={styles.command}
        aria-label={label}
        title={label}
        hidden={held}
        data-music-command=""
        data-spoken={!on && !silenced && atTop ? "" : undefined}
        onClick={() => player.current?.toggle()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true" className={styles.note}>
          <path d="M9.5 17.2V6.4l8.5-1.9v10.6" />
          <ellipse cx="7.3" cy="17.3" rx="2.3" ry="1.9" />
          <ellipse cx="15.8" cy="15.2" rx="2.3" ry="1.9" />
          {on ? null : <path d="M4.5 4.5l15 15" className={styles.silence} />}
        </svg>
        <span className={styles.words} aria-hidden="true">{label}</span>
      </button>
    </section>
  );
}
