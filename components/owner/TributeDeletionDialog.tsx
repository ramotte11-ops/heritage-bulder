"use client";

import { createContext, useContext, useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import { translate, translateWith } from "@/lib/i18n/translate";
import { ACCOUNT_CODE_PATTERN } from "@/lib/auth/account-state";
import { deletionConfirmationWord, matchesDeletionWord, type DeletionAction, type DeletionKind } from "@/lib/owner/memorial-deletion";
import styles from "./FamilySpace.module.css";

const DeletionNotice = createContext<(visible: boolean) => void>(() => undefined);

export function FamilyDeletionNotice({ language, children }: { language: Language; children: ReactNode }) {
  const [confirmed, setConfirmed] = useState(0);
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (confirmed > 0) notice.current?.focus(); }, [confirmed]);
  return (
    <DeletionNotice.Provider value={(visible) => setConfirmed((count) => visible ? count + 1 : 0)}>
      {confirmed > 0 && <p role="status" tabIndex={-1} ref={notice}>{translate(language, "owner.deleteSuccess")}</p>}
      {children}
    </DeletionNotice.Provider>
  );
}

export interface TributeDeletionControl { kind: DeletionKind; act: DeletionAction }
export interface TributeDeletionDialogHandle { open: () => void }

export function TributeDeletionDialog({ control, name, language, ref, returnFocus }: {
  control: TributeDeletionControl;
  name: string;
  language: Language;
  ref: Ref<TributeDeletionDialogHandle>;
  returnFocus: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const announce = useContext(DeletionNotice);
  const dialog = useRef<HTMLDialogElement>(null);
  const stepFocus = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);
  const deleted = useRef(false);
  const [intent, setIntent] = useState<string>();
  const [step, setStep] = useState<"warning" | "identity" | "final">("warning");
  const [word, setWord] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"limited" | "failed" | null>(null);
  const draft = control.kind === "draft";
  const tr = (key: Parameters<typeof translate>[1]) => translate(language, key);

  useEffect(() => { if (step !== "warning") stepFocus.current?.focus(); }, [step]);

  async function perform(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError(null);
    try { await task(); } catch { setError("failed"); }
    finally { inFlight.current = false; setPending(false); }
  }

  useImperativeHandle(ref, () => ({
    open() {
      if (inFlight.current || !dialog.current || dialog.current.open) return;
      deleted.current = false;
      setIntent(undefined);
      setStep("warning");
      setWord("");
      setCode("");
      announce(false);
      dialog.current.showModal();
      void perform(async () => {
        const answer = await control.act("open");
        if (answer.outcome === "opened") setIntent(answer.intent);
        else setError("failed");
      });
    },
  }));

  async function send() {
    const reply = await control.act("send", intent, word);
    if (reply.outcome === "sent") {
      setCode("");
      setStep("identity");
    } else {
      setError(reply.outcome === "limited" ? "limited" : "failed");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!intent || primaryDisabled) return;
    void perform(async () => {
      if (!draft && step === "warning") return send();
      if (step === "identity") {
        const reply = await control.act("verify", intent, code);
        setCode("");
        if (reply.outcome === "verified") setStep("final");
        else setError(reply.outcome === "limited" ? "limited" : "failed");
        return;
      }
      const reply = await control.act("confirm", intent);
      if (reply.outcome === "closed") {
        deleted.current = true;
        dialog.current?.close();
        announce(true);
        router.refresh();
      } else setError("failed");
    });
  }

  const primaryDisabled = pending || intent === undefined ||
    (!draft && step === "warning" && !matchesDeletionWord(language, word)) ||
    (step === "identity" && !ACCOUNT_CODE_PATTERN.test(code));
  const title = draft ? "owner.deleteDraftTitle" : step === "warning" ? "owner.deleteTitle"
    : step === "identity" ? "owner.deleteCheck" : "owner.deleteFinalTitle";
  const primary = pending ? "owner.deletePending" : draft ? "owner.deleteConfirmDraft"
    : step === "final" ? "owner.deleteAction" : "owner.deleteContinue";

  return (
    <dialog
      ref={dialog}
      className={styles.visibilityDialog}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-warning`}
      onCancel={(event) => { if (inFlight.current) event.preventDefault(); }}
      onClose={() => {
        if (deleted.current) return;
        returnFocus();
        if (intent) void control.act("cancel", intent).catch(() => undefined);
      }}
    >
      <form className={styles.visibilityDialogContent} onSubmit={submit} aria-busy={pending || undefined}>
        <h3 ref={stepFocus} tabIndex={-1} id={`${id}-title`}>{tr(title)}</h3>
        <div id={`${id}-warning`}>
          <p><strong>{name}</strong></p>
          {step === "warning" && <>
            <p>{tr(draft ? "owner.deleteDraftText" : "owner.deleteText")}</p>
            <p>{tr(draft ? "owner.deleteIrreversible" : "owner.deleteNoRefund")}</p>
          </>}
          {step === "final" && <>
            <p><strong>{tr("owner.deleteVerified")}</strong></p>
            <p>{tr("owner.deleteFinalText")}</p>
            <p>{tr("owner.deleteFinalWarning")}</p>
          </>}
        </div>
        {!draft && step === "warning" && (
          <label>
            {translateWith(language, "owner.deleteWord", { word: deletionConfirmationWord(language) })}
            <input autoComplete="off" maxLength={20} value={word} disabled={pending} onChange={(event) => setWord(event.target.value)} />
          </label>
        )}
        {step === "identity" && <>
          <label>
            {tr("owner.deleteCode")}
            <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              disabled={pending} onChange={(event) => setCode(event.target.value)} />
          </label>
          <button type="button" className={styles.textLink} disabled={pending} onClick={() => void perform(send)}>
            {tr("owner.deleteResend")}
          </button>
        </>}
        {error && <p role="alert">{tr(error === "limited" ? "owner.deleteLimited" : "owner.deleteError")}</p>}
        <div className={styles.visibilityDialogButtons}>
          <button type="button" className={styles.pill} autoFocus disabled={pending} onClick={() => dialog.current?.close()}>
            {tr("owner.visibilityCancel")}
          </button>
          <button type="submit" className={`${styles.pill} ${styles.pillPrimary}`} disabled={primaryDisabled}>
            {tr(primary)}
          </button>
        </div>
      </form>
    </dialog>
  );
}
