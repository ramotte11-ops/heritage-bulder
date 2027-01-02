"use client";

import { useActionState } from "react";
import { MUSIC_NOTE_MAX, type MusicIntervention as Intervention, type MusicInterventionOutcome } from "@/lib/admin/memorial-music";
import { moderateMusicAction } from "./actions";
import styles from "./page.module.css";

const OUTCOMES: Record<MusicInterventionOutcome, string> = {
  done: "C’est fait. L’hommage reste en ligne ; seule sa musique est concernée.",
  unchanged: "Rien à changer : c’était déjà le cas.",
  not_found: "Cet hommage n’existe plus.",
  denied: "Accès refusé. Reconnectez-vous.",
  failed: "L’intervention n’a pas abouti. Rien n’est confirmé : rechargez la page avant de réessayer.",
};

/** Une intervention, sa note facultative, et sa réponse. Une décision définitive demande d'ouvrir ce volet, puis de confirmer. */
export function MusicIntervention({ memorialId, musicId, action, summary, explanation, confirm, danger = false }: {
  memorialId: string; musicId?: string; action: Intervention; summary: string; explanation: string; confirm: string; danger?: boolean;
}) {
  const [outcome, submit, pending] = useActionState(moderateMusicAction, null);
  return (
    <details className={styles.intervention} data-music-intervention={action}>
      <summary data-danger={danger ? "" : undefined}>{summary}</summary>
      <form action={submit}>
        <input type="hidden" name="memorialId" value={memorialId} />
        <input type="hidden" name="action" value={action} />
        {musicId === undefined ? null : <input type="hidden" name="musicId" value={musicId} />}
        <p>{explanation}</p>
        <label className={styles.field}>
          <span>Note pour le journal (facultatif)</span>
          <input name="note" type="text" maxLength={MUSIC_NOTE_MAX} autoComplete="off" />
        </label>
        <button type="submit" disabled={pending} className={danger ? styles.danger : undefined}>
          {pending ? "En cours…" : confirm}
        </button>
        {outcome === null ? null : <p role={outcome === "done" || outcome === "unchanged" ? "status" : "alert"}>{OUTCOMES[outcome]}</p>}
      </form>
    </details>
  );
}
