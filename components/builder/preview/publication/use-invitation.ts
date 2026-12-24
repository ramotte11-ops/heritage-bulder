"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import type { InvitationArrival } from "./FloatingInvitation";

/** The breath between the tribute's last page and the panel. */
const INVITATION_PAUSE_MS = 800;

/** Something already has the family's attention: a photograph, a window, a field being filled. */
function attentionElsewhere(): boolean {
  if (document.querySelector('[aria-modal="true"], dialog[open]') !== null) return true;
  const active = document.activeElement;
  return active !== null && active.matches("input, textarea, select, [contenteditable='true']");
}

function videoPlaying(): boolean {
  return [...document.querySelectorAll<HTMLVideoElement>("[data-memorial-preview] video")].some((video) => !video.paused && !video.ended);
}

/**
 * UX-D3 — the effective end of the Preview, and nothing sooner.
 *
 * `end` marks the point right after the tribute. Reached and kept for
 * `INVITATION_PAUSE_MS`, it calls `onSettled("open")`, once in the life of
 * the caller. Going back up cancels; the next arrival counts afresh. A video
 * being played, or started meanwhile, uses up that one time: its end never
 * opens anything (`onSettled("quiet")`), nor does any later arrival.
 */
function useEndOfPreview({
  end,
  watching,
  mayOpen,
  onSettled,
}: {
  end: RefObject<HTMLElement | null>;
  /** `false` while a panel is open or the tribute is not the family's own. */
  watching: boolean;
  /** There is really something to propose. */
  mayOpen: boolean;
  onSettled: (how: "open" | "quiet") => void;
}): { playing: boolean } {
  const [playing, setPlaying] = useState(false);
  const spent = useRef(false);
  const settle = useEffectEvent((how: "open" | "quiet") => {
    if (how === "quiet" && !mayOpen) return onSettled("quiet");
    spent.current = true;
    onSettled(how);
  });
  const opens = useEffectEvent(() => mayOpen && !spent.current);

  useEffect(() => {
    if (!watching || end.current === null || typeof IntersectionObserver === "undefined") return;
    let pause: ReturnType<typeof setTimeout> | null = null;
    const cancel = () => {
      if (pause !== null) clearTimeout(pause);
      pause = null;
    };
    const observer = new IntersectionObserver((entries) => {
      if (!entries[entries.length - 1].isIntersecting) return cancel();
      if (pause !== null) return;
      if (!opens() || videoPlaying()) return settle("quiet");
      pause = setTimeout(() => {
        pause = null;
        settle(videoPlaying() || attentionElsewhere() ? "quiet" : "open");
      }, INVITATION_PAUSE_MS);
    });
    observer.observe(end.current);
    // Media events do not bubble: they are heard on their way down.
    const onPlay = () => {
      if (pause === null) return;
      cancel();
      settle("quiet");
    };
    document.addEventListener("play", onPlay, true);
    return () => {
      cancel();
      observer.disconnect();
      document.removeEventListener("play", onPlay, true);
    };
  }, [end, watching]);

  useEffect(() => {
    const read = () => setPlaying(videoPlaying());
    const events = ["play", "pause", "ended", "emptied"];
    for (const name of events) document.addEventListener(name, read, true);
    return () => {
      for (const name of events) document.removeEventListener(name, read, true);
    };
  }, []);

  return { playing };
}

/**
 * The invitation's own life: `arrival` while its panel is open, `pill` once
 * the family has met it (or reached the end without it). Where the end of the
 * page cannot be observed, the pill is there from the start: the way to
 * publish never depends on the choreography.
 */
export function useInvitation({
  watching,
  proposes,
  shownAtOnce = false,
}: {
  watching: boolean;
  proposes: boolean;
  /** UX-F — the family has just asked for it: no end of page to wait for. */
  shownAtOnce?: boolean;
}) {
  const end = useRef<HTMLDivElement | null>(null);
  const [arrival, setArrival] = useState<InvitationArrival | null>(shownAtOnce ? "quick" : null);
  const [met, setMet] = useState(() => shownAtOnce || typeof IntersectionObserver === "undefined");
  const { playing } = useEndOfPreview({
    end,
    watching: watching && arrival === null,
    mayOpen: proposes,
    onSettled: (how) => {
      setMet(true);
      if (how === "open") setArrival("contemplative");
    },
  });
  const show = useCallback(() => {
    setMet(true);
    setArrival("quick");
  }, []);
  const dismiss = useCallback(() => setArrival(null), []);
  return { end, arrival, pill: met && !playing, show, dismiss };
}
