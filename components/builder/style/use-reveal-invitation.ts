"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { InvitationArrival } from "../preview/publication/FloatingInvitation";

/**
 * UX-H01 — when the invitation may come by itself.
 *
 * The Hero is first really there (its pictures and its fonts), then left alone
 * for `CONTEMPLATION_MS`; and the family must have seen it to its end, for the
 * same breath as the Preview's own invitation (UX-D3, 800 ms). A Hero that is
 * still arriving, or that did not come, invites to nothing.
 */
export const CONTEMPLATION_MS = 3_000;
const PAUSE_MS = 800;

const MET = "heritage.builder.universes-met.";

function alreadyMet(tributeKey: string): boolean {
  try {
    return window.localStorage.getItem(MET + tributeKey) !== null;
  } catch {
    return false;
  }
}

/** Once by itself in the life of a tribute on this device, whatever follows. */
function rememberMet(tributeKey: string): void {
  try {
    window.localStorage.setItem(MET + tributeKey, "1");
  } catch {
    // Full or refused: it may come once more, never twice on the same screen.
  }
}

async function heroIsThere(stage: HTMLElement): Promise<boolean> {
  const shown = [...stage.querySelectorAll("img")].filter((image) => image.getClientRects().length > 0);
  const arrived = await Promise.all(
    shown.map((image) =>
      image.complete
        ? image.naturalWidth > 0
        : new Promise<boolean>((resolve) => {
            image.addEventListener("load", () => resolve(true), { once: true });
            image.addEventListener("error", () => resolve(false), { once: true });
          }),
    ),
  );
  await document.fonts?.ready;
  return shown.length > 0 && arrived.every(Boolean);
}

export function useRevealInvitation({
  stage,
  hero,
  tributeKey,
  active,
}: {
  stage: RefObject<HTMLElement | null>;
  /** The creation shown: another one is contemplated anew. */
  hero: string;
  /** `null`: nothing to propose here. */
  tributeKey: string | null;
  /** The first reveal, and nothing else going on. */
  active: boolean;
}) {
  const end = useRef<HTMLDivElement | null>(null);
  const [arrival, setArrival] = useState<InvitationArrival | null>(null);
  const spent = useRef(false);

  useEffect(() => {
    if (!active || tributeKey === null || arrival !== null || spent.current) return;
    if (stage.current === null || end.current === null || typeof IntersectionObserver === "undefined") return;
    if (alreadyMet(tributeKey)) return;
    const mark = end.current;
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: IntersectionObserver | undefined;

    void heroIsThere(stage.current).then((there) => {
      if (left || !there) return;
      timer = setTimeout(() => {
        observer = new IntersectionObserver((entries) => {
          clearTimeout(timer);
          if (!entries[entries.length - 1].isIntersecting) return;
          timer = setTimeout(() => {
            if (document.querySelector('[aria-modal="true"], dialog[open]') !== null) return;
            spent.current = true;
            rememberMet(tributeKey);
            setArrival("contemplative");
          }, PAUSE_MS);
        });
        observer.observe(mark);
      }, CONTEMPLATION_MS);
    });
    return () => {
      left = true;
      clearTimeout(timer);
      observer?.disconnect();
    };
  }, [active, arrival, hero, stage, tributeKey]);

  const show = useCallback(() => {
    spent.current = true;
    setArrival("quick");
  }, []);
  const dismiss = useCallback(() => setArrival(null), []);
  return { end, arrival, show, dismiss };
}
