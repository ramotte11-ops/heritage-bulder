"use client";

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import styles from "./LeaveMessageAction.module.css";

/**
 * 13-L6 (arbitrage PO du 17/12/2026) — dans l'APERÇU PRIVÉ (démonstration du
 * Builder ou contributions réelles vues par le propriétaire), aucun dépôt
 * n'est possible : « Laisser un message » n'y est plus présenté comme un
 * bouton inactif. À sa place, dans le même cadre du Master, une indication
 * discrète, fournie par l'hôte de l'aperçu. Hors aperçu (page publique,
 * pilotes), le contexte est vide : le bouton des Masters, inchangé.
 */
const PreviewLeaveNoteContext = createContext<string | null>(null);

export const PreviewLeaveNoteProvider = PreviewLeaveNoteContext.Provider;

export function usePreviewLeaveNote(): string | null {
  return useContext(PreviewLeaveNoteContext);
}

export function LeaveMessageAction({ className, style, children }: { className: string; style: CSSProperties; children: ReactNode }) {
  const note = usePreviewLeaveNote();
  if (note !== null) {
    return (
      <p className={styles.note} style={style} data-leave-message-note="">
        <span className={styles.noteText}>{note}</span>
      </p>
    );
  }
  return (
    <button type="button" className={className} style={style} data-action="leave-message">
      {children}
    </button>
  );
}
