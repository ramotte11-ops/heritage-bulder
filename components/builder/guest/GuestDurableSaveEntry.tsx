"use client";

import { useContext, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";
import { PendingActionLabel } from "../PendingActionLabel";
import styles from "./GuestDurableSaveEntry.module.css";

/**
 * QG 008 Lot 2 — « Enregistrer mon hommage » in the guest Builder.
 *
 * Deliberately a plain navigation: the guest Builder loads no Supabase
 * module and no server action (guest-import-graph.test.ts). The e-mail
 * form and the transfer live on their own routes (/brouillon/sauvegarder,
 * /brouillon/reprise).
 *
 * Before leaving, it drains the current screen's local autosave through
 * the same registry the Preview uses, so what the family just typed is in
 * the local draft the transfer will read. Nothing is sent anywhere here:
 * the 45 days of preparation start only at the durable save, after the
 * address is verified.
 */
export const DURABLE_SAVE_PATH = "/brouillon/sauvegarder";

/** `fromSpace`: the draft to save is one of the signed-in account's. */
export function durableSaveHref(language: Language, fromSpace = false): string {
  return `${DURABLE_SAVE_PATH}?langue=${language}${fromSpace ? "&espace=1" : ""}`;
}

export function GuestDurableSaveEntry({
  language,
  fromSpace = false,
  navigate = (href: string) => window.location.assign(href),
}: {
  language: Language;
  /** UX-F — the family already has its account. */
  fromSpace?: boolean;
  navigate?: (href: string) => void;
}) {
  const registry = useContext(PreviewFlushRegistryContext);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);

  async function leave() {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    try {
      await registry?.flushAll();
    } catch {
      // A failed local flush keeps the family here: the last saved step
      // is safe, the screen shows its own save state.
      leavingRef.current = false;
      setLeaving(false);
      return;
    }
    navigate(durableSaveHref(language, fromSpace));
  }

  return (
    <aside className={styles.entry} data-guest-durable-save="">
      <button
        type="button"
        className={styles.button}
        onClick={leave}
        disabled={leaving}
        aria-busy={leaving || undefined}
      >
        <PendingActionLabel
          pending={leaving}
          pendingLabel={translate(language, "common.pleaseWait")}
        >
          {translate(language, "durableSave.entry")}
        </PendingActionLabel>
      </button>
      <p className={styles.hint}>{translate(language, fromSpace ? "durableSave.entryHintSpace" : "durableSave.entryHint")}</p>
    </aside>
  );
}
