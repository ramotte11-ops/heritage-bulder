"use client";

import { useEffect, useState } from "react";
import styles from "./ComposingNotice.module.css";

/** Une composition arrive d'ordinaire bien avant : rien n'est montré pour une attente imperceptible. */
export const COMPOSING_NOTICE_MS = 600;

/** 13-B.14 — trois points discrets, dans l'encre du titre, à la place des cartes qui arrivent. */
export function ComposingNotice({ color, label, below = false }: { color?: string; label: string; below?: boolean }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), COMPOSING_NOTICE_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!late) return null;
  return (
    <p role="status" className={below ? styles.below : styles.over} style={{ color }} data-composing-notice="">
      <span className={styles.label}>{label}</span>
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
    </p>
  );
}
