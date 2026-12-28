"use client";

import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Language } from "@/config/languages";
import { HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX } from "@/config/hero-intemporel-tokens";
import { PreviewOverlayContext } from "@/lib/builder/preview-overlay";
import { translate } from "@/lib/i18n/translate";
import styles from "./HeroGlance.module.css";

/** The widest Studio Master: a Hero is never drawn larger. */
const MASTER_WIDTH_PX = 1672;

/**
 * UX-H — the real Hero, seen whole at a glance: as large as the room its screen
 * leaves it, never cropped, never distorted. Shared by « Son portrait » and by
 * the trial of a creation; the renderers are the public page's, untouched.
 *
 * The Hero is first laid out at the room's full width, as on the public page,
 * then reduced as one piece:
 *   - below the Desktop breakpoint every measure of a Hero follows its width,
 *     so a narrower Hero IS the same Hero, drawn sharp by its own engines;
 *   - Desktop keeps some fixed text sizes, so that layout is scaled instead.
 */
export function HeroGlance({ children }: { children: ReactNode }) {
  const room = useRef<HTMLDivElement | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const slot = room.current;
    const hero = frame.current;
    if (slot === null || hero === null) return;
    let drawn = "";

    function fit() {
      if (slot === null || hero === null) return;
      const full = Math.min(slot.clientWidth, MASTER_WIDTH_PX);
      const kept = hero.style.cssText;
      hero.style.transform = "";
      hero.style.width = `${full}px`;
      const natural = hero.offsetHeight;
      // Not laid out (hidden screen): the next observation decides.
      if (full === 0 || natural === 0) {
        hero.style.cssText = kept;
        return;
      }
      const scale = Math.min(1, slot.clientHeight / natural);
      const desktop = window.innerWidth >= HERO_INTEMPOREL_BREAKPOINT_DESKTOP_PX;
      const width = full * scale;
      hero.style.width = `${desktop ? full : width}px`;
      hero.style.transform = desktop && scale < 1 ? `scale(${scale})` : "";
      hero.style.left = `${Math.round((slot.clientWidth - width) / 2)}px`;
      hero.style.top = `${Math.max(0, Math.round((slot.clientHeight - natural * scale) / 2))}px`;
      slot.dataset.heroGlance = "ready";

      // The Hero's own name engine measures again only on a window resize.
      const now = `${desktop}/${hero.style.width}`;
      if (now !== drawn) {
        drawn = now;
        window.dispatchEvent(new Event("resize"));
      }
    }

    fit();
    if (typeof ResizeObserver === "undefined") return;
    // The room changes (rotation, a message), or the Hero does (its fonts, another one).
    const observer = new ResizeObserver(fit);
    observer.observe(slot);
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={room} className={styles.room} data-hero-glance="">
      <div ref={frame} className={styles.frame}>
        {children}
      </div>
    </div>
  );
}

/**
 * « Agrandir »: the same Hero at the full width of the screen, free to scroll;
 * « Voir en entier », Escape or the browser's Back return at once to what was
 * there, untouched. A native modal dialog: everything underneath is inert, and
 * the keyboard comes back to this command.
 */
export function HeroEnlarge({
  language,
  disabled = false,
  className,
  children,
}: {
  language: Language;
  disabled?: boolean;
  className: string;
  /** The Hero, exactly as given to `HeroGlance`. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement | null>(null);

  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" disabled={disabled} onClick={() => setOpen(true)} data-hero-enlarge="">
        <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M14.5 4.5h5v5M19 5l-6 6M9.5 19.5h-5v-5M5 19l6-6" />
        </svg>
        {translate(language, "hero.enlarge")}
      </button>
      {open && (
        <dialog
          ref={dialog}
          className={styles.enlarged}
          aria-label={translate(language, "hero.enlargedLabel")}
          onClose={() => setOpen(false)}
          // The screen underneath may keep the keyboard for itself: not here.
          onKeyDown={(event) => event.stopPropagation()}
          data-hero-enlarged=""
        >
          <OpenedDialog dialog={dialog} />
          <div className={styles.enlargedBar}>
            <button type="button" className={className} onClick={() => dialog.current?.close()} data-hero-whole="">
              <svg className={styles.icon} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M19.5 10h-5.5V4.5M14 10l5.5-5.5M4.5 14H10v5.5M10 14l-5.5 5.5" />
              </svg>
              {translate(language, "hero.wholeView")}
            </button>
          </div>
          <div className={styles.enlargedHero}>{children}</div>
        </dialog>
      )}
    </>
  );
}

/** Mounted with the dialog: opens it, and lends it the browser's Back. */
function OpenedDialog({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
  const overlay = useContext(PreviewOverlayContext);
  useEffect(() => {
    if (dialog.current?.open === false) dialog.current.showModal();
  }, [dialog]);
  useEffect(() => overlay?.opened(() => dialog.current?.close()), [dialog, overlay]);
  return null;
}
