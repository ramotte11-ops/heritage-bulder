"use client";

import { useContext } from "react";
import { translate } from "@/lib/i18n/translate";
import { PendingActionLabel } from "../PendingActionLabel";
import { WaitingLink } from "../WaitingLink";
import { PreviewEntryContext } from "./BuilderPreviewHost";
import styles from "./PreviewPublicationPanel.module.css";
import { usePublishAction } from "./use-publish-action";

/**
 * QG 008 Lot 3 — the end of the authenticated Builder's Guided Flow leads
 * to the private Preview, through the surrounding BuilderPreviewHost (same
 * three steps as « Voir l'aperçu »: drain the autosave, read the saved
 * draft server-side, assemble).
 *
 * UX-F — and straight to « Publier », first, whenever there is something to
 * publish: rereading the whole tribute is never a condition. The guest is
 * led to sign in instead. Renders nothing outside a host or while the
 * Preview is not available.
 */
export function PausePreviewCta({ preview }: { preview: boolean }) {
  const entry = useContext(PreviewEntryContext);
  const publish = usePublishAction();
  if (entry === null) return null;
  const { language, busy, open } = entry;
  const opening = busy && entry.opening !== "publish";
  return (
    <>
      {publish?.kind === "signIn" && (
        <WaitingLink className={styles.primary} href={publish.href} pendingLabel={translate(language, "common.pleaseWait")} data-pause-publish="">
          {translate(language, publish.label)}
        </WaitingLink>
      )}
      {publish?.kind === "publish" && (
        <button type="button" className={styles.primary} aria-busy={publish.pending} disabled={busy} onClick={publish.start} data-pause-publish="">
          <PendingActionLabel pending={publish.pending} pendingLabel={translate(language, "common.pleaseWait")}>
            {translate(language, publish.label)}
          </PendingActionLabel>
        </button>
      )}
      {preview && (
        <button
          type="button"
          className={publish === null ? styles.primary : styles.beside}
          aria-busy={opening}
          disabled={busy}
          onClick={open}
          data-pause-preview=""
        >
          <PendingActionLabel pending={opening} pendingLabel={translate(language, "preview.loading")}>
            {translate(language, "flowPause.openPreview")}
          </PendingActionLabel>
        </button>
      )}
    </>
  );
}
