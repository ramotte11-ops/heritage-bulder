"use client";

import { useContext } from "react";
import { translate } from "@/lib/i18n/translate";
import { WaitingDots } from "@/components/feedback/WaitingDots";
import { WaitingLink } from "../WaitingLink";
import { PreviewEntryContext } from "./BuilderPreviewHost";
import styles from "./BuilderPreviewHost.module.css";

/**
 * Étape 3 — "Voir l'aperçu", rendered by `BuilderScreen` under the
 * progress/autosave zone (QG Q4). Renders nothing at all — no reserved
 * space — outside a `BuilderPreviewHost`, before T08, for a skin with no
 * Hero renderer, and on the Reveal screens (the host decides all of
 * that; this control only reads it). Why it did not open is said by
 * `PreviewEntryMessages`, under the navigation row.
 */
export function PreviewEntry() {
  const entry = useContext(PreviewEntryContext);
  if (entry === null) return null;
  const { language, busy, open, registerButton } = entry;

  return (
    <button
      ref={registerButton}
      type="button"
      className={styles.entryButton}
      aria-label={busy ? translate(language, "preview.loading") : undefined}
      aria-busy={busy}
      disabled={busy}
      onClick={open}
    >
      {/* UX-D2 — the wait takes the eye's place: on a phone, the words are not shown. */}
      {busy ? (
        <span className={styles.pictoWait}>
          <WaitingDots />
        </span>
      ) : (
        <svg className={styles.picto} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9.25a2.75 2.75 0 1 1 0 5.5 2.75 2.75 0 0 1 0-5.5Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      )}
      <span className={styles.entryLabel} aria-hidden={busy || undefined}>
        {translate(language, busy ? "preview.loading" : "preview.view")}
      </span>
    </button>
  );
}

/** Why the Preview did not open — under the navigation row and in the return welcome. */
export function PreviewEntryMessages() {
  const entry = useContext(PreviewEntryContext);
  if (entry === null) return null;
  const { language, unavailable, heroPhotoRequired, heroPhotoPath } = entry;
  return (
    <>
      {unavailable && (
        <p role="alert" className={styles.entryError}>
          {translate(language, "preview.unavailable")}
        </p>
      )}
      {heroPhotoRequired && (
        <p role="alert" className={styles.entryError} data-preview-hero-photo-required="">
          {translate(language, "publish.heroPhotoRequired")}
          {heroPhotoPath !== null && heroPhotoPath !== undefined && (
            <>
              {" "}
              <WaitingLink href={heroPhotoPath} pendingLabel={translate(language, "common.pleaseWait")}>
                {translate(language, "publish.addHeroPhoto")}
              </WaitingLink>
            </>
          )}
        </p>
      )}
    </>
  );
}
