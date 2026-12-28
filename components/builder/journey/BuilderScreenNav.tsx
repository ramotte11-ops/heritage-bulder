"use client";

import { useContext } from "react";
import { PreviewEntry, PreviewEntryMessages } from "../preview/PreviewEntry";
import { PreviewEntryContext } from "../preview/BuilderPreviewHost";
import { JourneyEntry, JourneyMoves, JourneyRevisingNotice } from "./JourneyEntry";
import { StyleEntry } from "../style/StyleEntry";
import { useJourney } from "./journey-context";
import styles from "./JourneyEntry.module.css";

/**
 * B03 — the Builder chrome's navigation row, under the progress bar. UX-D1:
 * on the left « Précédent » and the rubrique the screen belongs to (UX-C);
 * on the right « Voir l'aperçu » when the Preview is available, « Mon style »
 * (UX-H) once the first reveal is confirmed, « Sommaire » and « Suivant » (UX-B). Then the revision notice when a screen is open for
 * revision. Style and ambiance are also reached from the summary and from
 * the Preview. Renders nothing — no reserved space — when neither applies (T01,
 * the Welcome, a screen outside any host).
 */
export function BuilderScreenNav() {
  const preview = useContext(PreviewEntryContext);
  const journey = useJourney();
  if (preview === null && journey === null) return null;

  return (
    <div className={styles.nav}>
      <JourneyMoves>
        <PreviewEntry />
        <StyleEntry />
        <JourneyEntry
          key={`${journey?.snapshot.revising ?? "list"}-${journey?.snapshot.reviewingSection ?? "normal"}`}
        />
      </JourneyMoves>
      <PreviewEntryMessages />
      <JourneyRevisingNotice />
    </div>
  );
}
