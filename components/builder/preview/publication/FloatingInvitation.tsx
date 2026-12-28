"use client";

import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import arriving from "@/components/feedback/arriving.module.css";
import { surfaceClass } from "./publication-surface";
import styles from "./FloatingInvitation.module.css";

/** The panel arriving by itself must not catch a gesture meant for the tribute. */
const STRAY_GESTURE_MS = 600;
const LEAVING_MS = 150;
const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";

export type InvitationArrival = "contemplative" | "quick";

/**
 * UX-D3 — « Votre hommage est prêt »: a floating panel over the Preview,
 * outside the tribute, in the workshop's own identity. Closed, it leaves a
 * discreet pill that opens it again. The caller decides what it says, when it
 * arrives and what its action does.
 */
export function FloatingInvitation({
  language,
  ambiance,
  state,
  title,
  pillLabel = title,
  lede,
  children,
  end,
  arrival,
  pill,
  proposes,
  review,
  reviewLabel,
  flat = false,
  locked = false,
  onOpen,
  onClose,
}: {
  language: Language;
  ambiance: "light" | "dark";
  state: string;
  title: string;
  /** What stays once it is closed, when its title should not. */
  pillLabel?: string;
  lede?: string;
  /** Messages and the main action. */
  children?: ReactNode;
  /** Receives the mark set right after the tribute. */
  end: RefObject<HTMLDivElement | null>;
  /** How the open panel arrived; `null`: closed. */
  arrival: InvitationArrival | null;
  /** The pill is shown while the panel is closed. */
  pill: boolean;
  /** « Pas maintenant »: only where something is proposed. */
  proposes: boolean;
  /** « Poursuivre la relecture ». */
  review: boolean;
  /** Its words, where the panel is not about a publication (UX-H01). */
  reviewLabel?: string;
  /** The way back to it is the screen's own: no pill, no ground kept for one. */
  flat?: boolean;
  /** An answer is awaited: the panel stays until it comes. */
  locked?: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const open = arrival !== null;
  const dialog = useRef<HTMLDivElement | null>(null);
  const pillButton = useRef<HTMLButtonElement | null>(null);
  const cameFrom = useRef<HTMLElement | null>(null);
  const arrivedAt = useRef(0);
  const [leaving, setLeaving] = useState(false);
  const [shown, setShown] = useState(open);
  if (shown !== open) {
    setShown(open);
    setLeaving(!open);
  }

  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => setLeaving(false), LEAVING_MS);
    return () => clearTimeout(timer);
  }, [leaving]);

  const close = useEffectEvent(() => {
    if (!locked) onClose();
  });

  useEffect(() => {
    if (!open) return;
    arrivedAt.current = performance.now();
    const active = document.activeElement;
    cameFrom.current = active instanceof HTMLElement && active.closest("[data-heritage-tribute]") !== null ? active : null;

    // The page keeps its width while it no longer scrolls: the tribute does not move.
    const { overflow, paddingRight } = document.body.style;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;

    // Escape closes the panel, never the Preview underneath.
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, [open]);

  // The panel itself takes the focus, never its action: a key pressed at that
  // moment triggers nothing. It takes it again when its content is replaced.
  useEffect(() => {
    if (open && dialog.current !== null && !dialog.current.contains(document.activeElement)) dialog.current.focus({ preventScroll: true });
  });

  // Once closed — or once the publication stage it led to is closed too.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current && pill) {
      wasOpen.current = false;
      (cameFrom.current?.isConnected ? cameFrom.current : pillButton.current)?.focus({ preventScroll: true });
    }
  }, [open, pill]);

  function keepFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab" || dialog.current === null) return;
    const stops = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    if (stops.length === 0) return event.preventDefault();
    const active = document.activeElement;
    const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (active !== edge && !(event.shiftKey && active === dialog.current)) return;
    event.preventDefault();
    (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
  }

  return (
    <div className={surfaceClass(flat ? styles.flat : styles.ground)} data-ambiance={ambiance}>
      <div ref={end} className={styles.end} data-preview-end="" />
      {(open || leaving) && (
        <div
          className={`${styles.overlay} ${open ? "" : arriving.leaving} ${arrival === "contemplative" ? arriving.contemplative : ""}`}
          data-invitation-arrival={arrival ?? "leaving"}
          inert={!open}
          onClickCapture={(event) => {
            if (arrival === "contemplative" && performance.now() - arrivedAt.current < STRAY_GESTURE_MS) {
              event.preventDefault();
              event.stopPropagation();
            }
          }}
        >
          <div className={styles.veil} onClick={() => !locked && onClose()} data-invitation-veil="" />
          <div
            ref={dialog}
            role={open ? "dialog" : undefined}
            aria-modal={open || undefined}
            aria-labelledby="publication-invite-title"
            aria-describedby="publication-invite-body"
            tabIndex={-1}
            className={styles.panel}
            data-publication={state}
            onKeyDown={keepFocus}
          >
            <button type="button" className={styles.cross} aria-label={t("journey.close")} disabled={locked} onClick={onClose} data-invitation-close="">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
            <span className={styles.mark} aria-hidden="true" />
            <h2 id="publication-invite-title" className={styles.title}>
              {title}
            </h2>
            <div id="publication-invite-body" className={styles.body}>
              {lede ? <p className={styles.lede}>{lede}</p> : null}
              {children}
            </div>
            {(review || proposes) && (
              <div className={styles.quiet}>
                {review && (
                  <button type="button" className={styles.review} disabled={locked} onClick={onClose} data-invitation-review="">
                    {reviewLabel ?? t("publish.continueReview")}
                  </button>
                )}
                {proposes && (
                  <button type="button" className={styles.notNow} disabled={locked} onClick={onClose} data-invitation-not-now="">
                    {t("publish.notNow")}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {pill && !open && (
        <button ref={pillButton} type="button" className={styles.pill} aria-haspopup="dialog" onClick={onOpen} data-invitation-pill="">
          <span className={styles.mark} aria-hidden="true" />
          {pillLabel.replace(/\.$/, "")}
          <svg className={styles.up} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 19V5.5M6.5 11 12 5.5l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
    </div>
  );
}
