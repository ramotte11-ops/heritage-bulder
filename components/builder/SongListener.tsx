"use client";

import { useEffect, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { RELOAD_DELAY_MS } from "@/components/memorial/music/song-player";
import { spokenSongDuration } from "@/lib/memorial/music/song-rules";
import styles from "./MusicStep.module.css";

/**
 * 07-MUSIQUE — écouter la chanson dans l'atelier : un bouton et une position,
 * au clavier comme au doigt. Ne démarre jamais seul ; se tait en quittant
 * l'écran.
 */
export function SongListener({ language, src }: { language: Language; src: string }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [position, setPosition] = useState(0);
  const [length, setLength] = useState(0);
  /** Un appui vaut une seconde tentative : adresse de réécoute expirée, ou lecteur du téléphone qui a trébuché. */
  const retry = useRef(false);
  const reload = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const element = audio.current;
    return () => {
      clearTimeout(reload.current);
      element?.pause();
    };
  }, []);

  function toggle() {
    const element = audio.current;
    if (element === null) return;
    if (playing) {
      element.pause();
      return;
    }
    setFailed(false);
    clearTimeout(reload.current);
    if (element.error !== null) element.load();
    retry.current = true;
    play(element);
  }

  function play(element: HTMLAudioElement) {
    element.play().catch((error: unknown) => {
      // Interrompue par la famille : rien à dire. Fichier en erreur : `onError` s'en charge.
      if (error instanceof DOMException && error.name === "NotAllowedError") setFailed(true);
    });
  }

  function recover(element: HTMLAudioElement) {
    setPlaying(false);
    if (!retry.current) {
      setFailed(true);
      return;
    }
    retry.current = false;
    const from = element.currentTime;
    reload.current = setTimeout(() => {
      element.load();
      if (from > 0) element.currentTime = from;
      play(element);
    }, RELOAD_DELAY_MS);
  }

  return (
    <div className={styles.listener}>
      {/* La chanson n'a pas de paroles à sous-titrer : c'est l'enregistrement choisi par la famille. */}
      <audio
        ref={audio}
        src={src}
        preload="none"
        onPlaying={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={(event) => recover(event.currentTarget)}
        onTimeUpdate={(event) => setPosition(event.currentTarget.currentTime)}
        onDurationChange={(event) => setLength(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
      />
      <button type="button" className={styles.play} onClick={toggle} data-music-listen={playing ? "playing" : "paused"}>
        <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="currentColor">
          {playing ? <path d="M5.5 4h3v12h-3zM11.5 4h3v12h-3z" /> : <path d="M6 3.8v12.4L16.2 10z" />}
        </svg>
        {translate(language, playing ? "musicStep.pause" : "musicStep.listen")}
      </button>
      <input
        type="range"
        className={styles.position}
        min={0}
        max={length || 1}
        step={1}
        value={Math.min(position, length || 1)}
        disabled={length === 0}
        aria-label={translate(language, "musicStep.position")}
        aria-valuetext={spokenSongDuration(position * 1000)}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          if (audio.current !== null) audio.current.currentTime = next;
          setPosition(next);
        }}
      />
      {failed && <p role="alert" className={styles.error}>{translate(language, "musicStep.listenError")}</p>}
    </div>
  );
}
