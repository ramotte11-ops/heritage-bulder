"use client";

import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import { translate, translateWith } from "@/lib/i18n/translate";
import styles from "./FamilySpace.module.css";

export type TributeVisibilityControl = {
  operation: "withdraw" | "restore";
  submitAction: () => Promise<"confirmed" | "expired" | "refused" | "unavailable">;
};

export function TributeVisibilityMenu({
  language,
  name,
  control,
}: {
  language: Language;
  name: string;
  control: TributeVisibilityControl;
}) {
  const { operation, submitAction } = control;
  const router = useRouter();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef(false);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [error, setError] = useState<"expired" | "unavailable" | null>(null);
  const pending = submitting || refreshing;
  const restore = operation === "restore";
  const action = translate(language, restore ? "owner.restoreAction" : "owner.withdrawAction");
  const confirm = translate(language, restore ? "owner.restoreAction" : "owner.withdrawConfirm");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || pending) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const result = await submitAction();
      if (result === "confirmed") {
        dialog.current?.close();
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
        onClick={() => { if (!pending) setOpen(!open); }}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <circle cx="4" cy="10" r="1.5" />
          <circle cx="10" cy="10" r="1.5" />
          <circle cx="16" cy="10" r="1.5" />
        </svg>
      </button>
      {open && (
        <div className={styles.visibilityActions} id={`${id}-actions`}>
          <button type="button" className={styles.visibilityOption} onClick={() => {
            setOpen(false);
            setError(null);
            dialog.current?.showModal();
          }}>{action}</button>
        </div>
      )}
      <dialog
        ref={dialog}
        className={styles.visibilityDialog}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-text`}
        onCancel={(event) => { if (inFlight.current) event.preventDefault(); }}
        onClose={() => trigger.current?.focus()}
      >
        <form className={styles.visibilityDialogContent} onSubmit={(event) => void submit(event)} aria-busy={pending || undefined}>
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
        </form>
      </dialog>
    </div>
  );
}
