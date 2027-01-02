"use client";

import Link from "@/components/navigation/IntentLink";
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import { translate, translateWith } from "@/lib/i18n/translate";
import { familyManagementText, TributeDeletionDialog, type TributeDeletionControl, type TributeDeletionDialogHandle } from "./TributeDeletionDialog";
import { CheckIcon, ShareIcon } from "./FamilyIcons";
import styles from "./FamilySpace.module.css";
import sharing from "./sharing/TributeSharing.module.css";

export type TributeVisibilityControl = {
  operation: "withdraw" | "restore";
  submitAction: () => Promise<"confirmed" | "expired" | "refused" | "unavailable">;
};

export function TributeVisibilityMenu({
  language,
  name,
  control,
  deletion,
  restoredLinks,
}: {
  language: Language;
  name: string;
  control?: TributeVisibilityControl;
  /** 09-Q — where « Voir l'hommage » and « Partager » lead once back online. */
  restoredLinks?: { view: string; share: string };
  deletion?: TributeDeletionControl;
}) {
  const router = useRouter();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const refreshedCard = useRef<HTMLElement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const deletionDialog = useRef<TributeDeletionDialogHandle>(null);
  const inFlight = useRef(false);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [error, setError] = useState<"expired" | "unavailable" | null>(null);
  const pending = submitting || refreshing;
  const restore = control?.operation === "restore";
  // 09-Q — back online: the same window confirms it, and the card reloads once it is closed.
  const [restored, setRestored] = useState(false);
  const restoredTitle = useRef<HTMLHeadingElement>(null);
  const [success, setSuccess] = useState<TributeVisibilityControl["operation"] | null>(null);
  const action = translate(language, restore ? "owner.restoreAction" : "owner.withdrawAction");
  const confirm = translate(language, restore ? "owner.restoreAction" : "owner.withdrawConfirm");

  useLayoutEffect(() => () => {
    const previousTrigger = trigger.current;
    const card = refreshedCard.current;
    if (!previousTrigger || !card || document.activeElement !== previousTrigger) return;
    queueMicrotask(() => {
      if (!previousTrigger.isConnected && document.activeElement === document.body) {
        card.querySelector<HTMLAnchorElement>("a[href]")?.focus();
      }
    });
  }, []);

  useEffect(() => {
    if (restored) restoredTitle.current?.focus();
  }, [restored]);

  function closed() {
    trigger.current?.focus();
    if (!restored) return;
    setRestored(false);
    setSuccess("restore");
    refresh(() => router.refresh());
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!control || inFlight.current || pending) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const result = await control.submitAction();
      if (result === "confirmed") {
        refreshedCard.current = trigger.current?.closest("article") ?? null;
        if (control.operation === "restore" && restoredLinks) {
          setRestored(true);
          return;
        }
        setSuccess(control.operation);
        dialog.current?.close();
        trigger.current?.focus();
        refresh(() => router.refresh());
      } else {
        setError(result === "expired" ? "expired" : "unavailable");
      }
    } catch {
      setError("unavailable");
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div
      className={styles.visibilityControl}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
          event.stopPropagation();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={styles.visibilityTrigger}
        aria-label={translateWith(language, "owner.visibilityMenu", { name })}
        aria-expanded={open}
        aria-controls={open ? `${id}-actions` : undefined}
        aria-disabled={pending || undefined}
        onClick={() => {
          if (pending) return;
          setSuccess(null);
          setOpen(!open);
        }}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <circle cx="4" cy="10" r="1.5" />
          <circle cx="10" cy="10" r="1.5" />
          <circle cx="16" cy="10" r="1.5" />
        </svg>
      </button>
      {(control || success) &&
        <p className={success ? styles.visibilityFeedback : styles.visibilityAnnouncement} role="status">
          {success && familyManagementText(language, success === "restore" ? "owner.restoreSuccess" : "owner.withdrawSuccess")}
        </p>}
      {open && (
        <div className={styles.visibilityActions} id={`${id}-actions`}>
          {control && <button type="button" className={styles.visibilityOption} onClick={() => {
            setOpen(false);
            setError(null);
            dialog.current?.showModal();
          }}>{action}</button>}
          {deletion && <button type="button" className={styles.visibilityOption} onClick={() => {
            setOpen(false);
            deletionDialog.current?.open();
          }}>{translate(language, deletion.kind === "draft" ? "owner.deleteDraftAction" : "owner.deleteAction")}</button>}
        </div>
      )}
      {control && <dialog
        ref={dialog}
        className={styles.visibilityDialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        data-tribute-restored={restored || undefined}
        onCancel={(event) => { if (inFlight.current) event.preventDefault(); }}
        onClose={closed}
      >
        {restored && restoredLinks ? <div className={sharing.restored}>
          <p className={sharing.status}><CheckIcon />{translate(language, "published.status")}</p>
          <h3 id={`${id}-title`} ref={restoredTitle} tabIndex={-1}>{translate(language, "restored.title")}</h3>
          <p id={`${id}-text`} className={sharing.cardText}>{translate(language, "restored.text")}</p>
          <Link href={restoredLinks.view} prefetch={false} className={sharing.primary}>{translate(language, "published.view")}</Link>
          <div className={sharing.pair}>
            <Link href={restoredLinks.share} className={sharing.way}><ShareIcon />{translate(language, "share.native")}</Link>
            <button type="button" className={sharing.way} onClick={() => dialog.current?.close()}>{translate(language, "restored.close")}</button>
          </div>
        </div> : <form className={styles.visibilityDialogContent} onSubmit={(event) => void submit(event)} aria-busy={pending || undefined}>
          <h3 id={`${id}-title`}>{translate(language, restore ? "owner.restoreTitle" : "owner.withdrawTitle")}</h3>
          <div id={`${id}-text`}>
            <p>{translate(language, restore ? "owner.restoreText" : "owner.withdrawText")}</p>
            <p>{translate(language, "owner.visibilityDeadlines")}</p>
          </div>
          {error && <p role="alert">{translate(language, error === "expired" ? "owner.visibilityExpired" : "owner.visibilityError")}</p>}
          <div className={styles.visibilityDialogButtons}>
            <button type="button" className={styles.pill} autoFocus disabled={pending} onClick={() => dialog.current?.close()}>
              {translate(language, "owner.visibilityCancel")}
            </button>
            <button type="submit" className={`${styles.pill} ${styles.pillPrimary}`} disabled={pending}>
              {pending ? translate(language, "owner.visibilityPending") : confirm}
            </button>
          </div>
        </form>}
      </dialog>}
      {deletion && <TributeDeletionDialog control={deletion} name={name} language={language} ref={deletionDialog}
        returnFocus={() => trigger.current?.focus()} />}
    </div>
  );
}
