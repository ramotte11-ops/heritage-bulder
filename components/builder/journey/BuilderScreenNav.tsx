"use client";

import { useContext } from "react";
import { PreviewEntry, PreviewEntryMessages } from "../preview/PreviewEntry";
import { PreviewEntryContext } from "../preview/BuilderPreviewHost";
import { JourneyEntry, JourneyMoves, JourneyPlace, JourneyRevisingNotice } from "./JourneyEntry";
import { useJourney } from "./journey-context";
import styles from "./JourneyEntry.module.css";

/**
 * B03 — the Builder chrome's navigation row, under the progress/autosave
 * zone: « Précédent », « Sommaire », « Voir l'aperçu » when the Preview is
 * available, « Suivant » (UX-B), as one compact group; then the rubrique
 * the screen belongs to (UX-C) and the revision notice when a screen is
 * open for revision. Style and ambiance are reached from the summary and
 * from the Preview. Renders nothing — no reserved space —
 * when neither applies (T01, the Welcome, a screen outside any host).
 */
export function BuilderScreenNav() {
  const preview = useContext(PreviewEntryContext);
  const journey = useJourney();
  if (preview === null && journey === null) return null;

  return (
    <div className={styles.nav}>
      <JourneyMoves>
        <JourneyEntry
          key={`${journey?.snapshot.revising ?? "list"}-${journey?.snapshot.reviewingSection ?? "normal"}`}
        />
        <PreviewEntry />
      </JourneyMoves>
      <PreviewEntryMessages />
      <JourneyPlace />
      <JourneyRevisingNotice />
    </div>
  );
}
