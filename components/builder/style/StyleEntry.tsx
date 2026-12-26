"use client";

import { translate } from "@/lib/i18n/translate";
import { useJourney } from "../journey/journey-context";
import { useStyleStudio } from "./style-studio-context";
import styles from "./style.module.css";

/** UX-H04 — « Mon style », in the navigation row of every screen once the
 * first reveal is confirmed. */
export function StyleEntry() {
  const studio = useStyleStudio();
  const journey = useJourney();
  if (studio === null || studio.openMenu === null || journey === null) return null;
  return (
    <button type="button" className={styles.entry} aria-haspopup="dialog" onClick={studio.openMenu} data-style-entry="">
      <PaletteIcon />
      <span className={styles.entryLabel}>{translate(journey.language, "style.menu")}</span>
      <svg className={styles.chevron} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d="M4 6l4 4 4-4" />
      </svg>
    </button>
  );
}

export function PaletteIcon() {
  return (
    <svg className={styles.palette} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.4 0 2.1-.9 2.1-1.9 0-1.2-1-1.6-1-2.7 0-.9.7-1.6 1.7-1.6h2.1c2 0 3.6-1.6 3.6-3.7 0-4-3.8-7.1-8.5-7.1Z" />
      <circle cx="7.6" cy="12" r="1" />
      <circle cx="10" cy="7.9" r="1" />
      <circle cx="14.6" cy="7.9" r="1" />
    </svg>
  );
}
