"use client";

import { createContext, useContext, useEffect, useId, useImperativeHandle, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import { translate, translateWith } from "@/lib/i18n/translate";
import { enFamilyManagement } from "@/lib/i18n/dictionaries/en";
import { esFamilyManagement } from "@/lib/i18n/dictionaries/es";
import { frFamilyManagement } from "@/lib/i18n/dictionaries/fr";
import { ACCOUNT_CODE_PATTERN } from "@/lib/auth/account-state";
import { claimFamilyDeletionNotice, readFamilyDeletionResults } from "@/app/owner/deletion-actions";
import { deletionConfirmationWord, matchesDeletionWord, type DeletionAction, type DeletionKind,
  type FamilyDeletionResult } from "@/lib/owner/memorial-deletion";
import styles from "./FamilySpace.module.css";

const DeletionNotice = createContext<(visible: boolean) => void>(() => undefined);

export function FamilyDeletionNotice({ language, recover = false, children }: {
  language: Language; recover?: boolean; children: ReactNode;
}) {
  const [confirmed, setConfirmed] = useState(0);
  const [results, setResults] = useState<FamilyDeletionResult[] | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const checked = useRef(false);
  useEffect(() => {
    if (!recover || checked.current) return;
    checked.current = true;
    void claimFamilyDeletionNotice().then((visible) => {
      if (visible) setConfirmed((count) => count + 1);
    }).catch(() => undefined);
  }, [recover]);
  useEffect(() => {
    if (!recover) return;
    let active = true;
    void readFamilyDeletionResults().then((rows) => { if (active) setResults(rows); }).catch(() => undefined);
    return () => { active = false; };
  }, [recover, confirmed]);
  useEffect(() => { if (confirmed > 0) notice.current?.focus(); }, [confirmed]);
  return (
    <DeletionNotice.Provider value={(visible) => setConfirmed((count) => visible ? count + 1 : 0)}>
      {confirmed > 0 && <p role="status" tabIndex={-1} ref={notice}>{translate(language, "owner.deleteSuccess")}</p>}
      {recover && results && results.length > 0 && <details>
        <summary>{familyManagementText(language, "owner.deletionResults")}</summary>
        <ul>{results.map((result) => <li key={result.operationId}>
          <time dateTime={result.requestedAt}>{new Date(result.requestedAt).toLocaleString(language)}</time>
          {" — "}{familyManagementText(language, result.finalizedAt ? "owner.deletionResultClosed" : "owner.deletionResultPending")}
        </li>)}</ul>
      </details>}
      {children}
    </DeletionNotice.Provider>
  );
}

export interface TributeDeletionControl { kind: DeletionKind; act: DeletionAction }
export interface TributeDeletionDialogHandle { open: () => void }

type DeletionRequest = "open" | "send" | "verify" | "resend" | "confirm";
type DeletionRequestError = DeletionRequest | "verifyUnavailable" | "limited";

type FamilyManagementKey = keyof typeof enFamilyManagement;
const familyManagementDictionaries = {
  en: enFamilyManagement, es: esFamilyManagement, fr: frFamilyManagement,
} satisfies Record<Language, Record<FamilyManagementKey, string>>;

export function familyManagementText(language: Language, key: FamilyManagementKey): string {
  return familyManagementDictionaries[language][key];
}

const pendingText = {
  open: "owner.deleteOpening",
  send: "owner.deleteSending",
  verify: "owner.deleteVerifying",
  resend: "owner.deleteSending",
} as const;

const errorText = {
  open: "owner.deleteOpenError",
  send: "owner.deleteSendError",
  verify: "owner.deleteVerifyError",
  verifyUnavailable: "owner.deleteVerifyUnavailable",
  resend: "owner.deleteResendError",
  confirm: "owner.deleteConfirmError",
} as const;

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
  const wordInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const restartButton = useRef<HTMLButtonElement>(null);
  const inFlight = useRef(false);
  const deleted = useRef(false);
  const [intent, setIntent] = useState<string>();
  const [step, setStep] = useState<"warning" | "identity" | "final">("warning");
  const [word, setWord] = useState("");
  const [code, setCode] = useState("");
  const [resent, setResent] = useState(false);
  const [request, setRequest] = useState<DeletionRequest | null>(null);
  const [error, setError] = useState<DeletionRequestError | null>(null);
  const [queued, setQueued] = useState(false);
  const pending = request !== null;
  const draft = control.kind === "draft";
  const tr = (key: Parameters<typeof translate>[1]) => translate(language, key);

  useEffect(() => { if (step !== "warning") stepFocus.current?.focus(); }, [step]);

  useEffect(() => {
    if (pending) return;
    if (error === "open" || error === "confirm") restartButton.current?.focus();
    else if (error && step === "identity") codeInput.current?.focus();
    else if (error) wordInput.current?.focus();
    else if (resent) codeInput.current?.focus();
  }, [error, pending, resent, step]);

  async function perform(operation: DeletionRequest, task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setRequest(operation);
    setError(null);
    setResent(false);
    stepFocus.current?.focus();
    try { await task(); }
    catch { setError(operation === "verify" ? "verifyUnavailable" : operation); }
    finally { inFlight.current = false; setRequest(null); }
  }

  function start() {
    if (inFlight.current) return;
    setIntent(undefined);
    setStep("warning");
    setWord("");
    setCode("");
    setQueued(false);
    void perform("open", async () => {
      const answer = await control.act("open");
      if (answer.outcome === "opened") setIntent(answer.intent);
      else setError("open");
    });
  }

  useImperativeHandle(ref, () => ({
    open() {
      if (inFlight.current || !dialog.current || dialog.current.open) return;
      deleted.current = false;
      announce(false);
      dialog.current.showModal();
      start();
    },
  }));

  async function send(operation: "send" | "resend") {
    const reply = await control.act("send", intent, word);
    if (reply.outcome === "sent") {
      setCode("");
      setStep("identity");
      if (operation === "resend") setResent(true);
    } else {
      setError(reply.outcome === "limited" ? "limited" : operation);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!intent || primaryDisabled) return;
    const operation = step === "identity" ? "verify" : !draft && step === "warning" ? "send" : "confirm";
    void perform(operation, async () => {
      if (operation === "send") return send("send");
      if (step === "identity") {
        const reply = await control.act("verify", intent, code);
        if (reply.outcome === "verified") {
          setCode("");
          setStep("final");
        } else if (reply.outcome === "refused") {
          setCode("");
          setError("verify");
        } else {
          setError(reply.outcome === "limited" ? "limited" : "verifyUnavailable");
        }
        return;
      }
      const reply = await control.act("confirm", intent);
      if (reply.outcome === "closed" || reply.outcome === "alreadyConfirmed") {
        deleted.current = true;
        dialog.current?.close();
        if (reply.outcome === "closed") announce(true);
        router.refresh();
      } else if (reply.outcome === "pending") {
        setQueued(true);
      } else if (!queued) setError("confirm");
    });
  }

  const primaryDisabled = pending || intent === undefined || error === "confirm" ||
    (!draft && step === "warning" && !matchesDeletionWord(language, word)) ||
    (step === "identity" && !ACCOUNT_CODE_PATTERN.test(code));
  const title = draft ? "owner.deleteDraftTitle" : step === "warning" ? "owner.deleteTitle"
    : step === "identity" ? "owner.deleteCheck" : "owner.deleteFinalTitle";
  const primary = draft ? "owner.deleteConfirmDraft"
    : step === "final" ? "owner.deleteAction" : "owner.deleteContinue";
  const canRestart = error === "open" || error === "confirm" || step === "identity";
  const errorId = `${id}-error`;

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
        if (queued) router.refresh();
        else if (intent) void control.act("cancel", intent).catch(() => undefined);
      }}
    >
      <form className={styles.visibilityDialogContent} onSubmit={submit} aria-busy={pending || undefined}>
        <h3 className={styles.visibilityDialogTitle} ref={stepFocus} tabIndex={-1} id={`${id}-title`}>{tr(title)}</h3>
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
          <label className={styles.visibilityField}>
            {translateWith(language, "owner.deleteWord", { word: deletionConfirmationWord(language) })}
            <input ref={wordInput} autoComplete="off" maxLength={20} value={word} disabled={pending}
              onChange={(event) => setWord(event.target.value)} />
          </label>
        )}
        {step === "identity" && <>
          <label className={styles.visibilityField}>
            {tr("owner.deleteCode")}
            <input ref={codeInput} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
              aria-invalid={error === "verify" || undefined} aria-describedby={error === "verify" ? errorId : undefined}
              disabled={pending} onChange={(event) => {
                setCode(event.target.value);
                if (error === "verify") setError(null);
              }} />
          </label>
          <button type="button" className={`${styles.textLink} ${styles.visibilityRecovery}`}
            disabled={pending} onClick={() => void perform("resend", () => send("resend"))}>
            {tr("owner.deleteResend")}
          </button>
        </>}
        {queued && <p role="status">{familyManagementText(language, "owner.deleteQueued")}</p>}
        {error && <p className={styles.visibilityError} id={errorId} role="alert">
          {error === "limited" ? tr("owner.deleteLimited") : familyManagementText(language, errorText[error])}
        </p>}
        {canRestart && <button type="button" ref={restartButton} className={`${styles.textLink} ${styles.visibilityRecovery}`}
          disabled={pending} onClick={start}>{familyManagementText(language, "owner.deleteRestart")}</button>}
        <div className={styles.visibilityDialogButtons}>
          <button type="button" className={styles.pill} autoFocus disabled={pending} onClick={() => dialog.current?.close()}>
            {tr("owner.visibilityCancel")}
          </button>
          <button type="submit" className={`${styles.pill} ${styles.pillPrimary}`} disabled={primaryDisabled}>
            {queued ? familyManagementText(language, "owner.deleteCheckStatus") : tr(primary)}
          </button>
        </div>
      </form>
      <p className={request || resent ? styles.visibilityPending : styles.visibilityAnnouncement} role="status">
        {request === "confirm" ? tr("owner.deletePending")
          : request ? familyManagementText(language, pendingText[request])
          : resent ? familyManagementText(language, "owner.deleteResent") : ""}
      </p>
    </dialog>
  );
}
