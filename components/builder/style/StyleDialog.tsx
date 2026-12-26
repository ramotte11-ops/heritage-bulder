"use client";

import { useEffect, useEffectEvent, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { inter } from "../fonts";
import styles from "./style.module.css";

const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), [tabindex='0']";

/**
 * UX-H — the frame of every style view: a dialog over the screen, which stays
 * mounted and untouched underneath. Escape goes one step back, as the
 * browser's Back does; the cross leaves everything as it was.
 */
export function StyleDialog({
  language,
  title,
  sheet = false,
  locked = false,
  onBack,
  onClose,
  children,
}: {
  language: Language;
  title: string;
  /** « Mon style »: a panel; the other views take the whole screen. */
  sheet?: boolean;
  /** An answer is awaited: nothing closes until it comes. */
  locked?: boolean;
  /** Absent on a first view: there is nowhere to go back to. */
  onBack?: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDivElement | null>(null);
  const back = useEffectEvent(() => {
    if (!locked) (onBack ?? onClose)();
  });

  useEffect(() => {
    dialog.current?.focus({ preventScroll: true });
    const { overflow, paddingRight } = document.body.style;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = "hidden";
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    const onKey = (event: globalThis.KeyboardEvent) => {
      // A dialog of its own above (the enlarged Hero) answers first.
      if (event.key !== "Escape" || dialog.current?.querySelector("dialog[open]")) return;
      event.stopPropagation();
      back();
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
    };
  }, []);

  // A command that has just gone away (the other creation, an error) never
  // leaves the keyboard outside the dialog.
  useEffect(() => {
    if (dialog.current !== null && !dialog.current.contains(document.activeElement)) dialog.current.focus({ preventScroll: true });
  });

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
    <div className={`${sheet ? styles.sheetOverlay : styles.pageOverlay} ${inter.variable}`} lang={language}>
      {sheet && <div className={styles.veil} onClick={() => !locked && onClose()} data-style-veil="" />}
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={locked || undefined}
        tabIndex={-1}
        className={sheet ? styles.sheet : styles.page}
        onKeyDown={keepFocus}
        data-style-dialog=""
      >
        <div className={styles.bar}>
          {onBack === undefined ? (
            <span className={styles.barMark} aria-hidden="true" />
          ) : (
            <button type="button" className={styles.barButton} disabled={locked} onClick={onBack} data-style-back="">
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M14.5 5.5 8 12l6.5 6.5" />
              </svg>
              <span className={styles.barLabel}>{translate(language, "preview.back")}</span>
            </button>
          )}
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <button
            type="button"
            className={styles.barButton}
            aria-label={translate(language, "style.close")}
            title={translate(language, "style.close")}
            disabled={locked}
            onClick={onClose}
            data-style-close=""
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
