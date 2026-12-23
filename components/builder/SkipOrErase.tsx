"use client";

import { useEffect, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { PendingActionLabel } from "./PendingActionLabel";
import styles from "./SkipOrErase.module.css";

/**
 * UX-B — the second way out of an optional question.
 *
 * - nothing entered → « Passer cette étape »;
 * - something entered → never « Passer » (it would leave the answer in the
 *   tribute while saying the step was passed). « Effacer cette réponse »
 *   takes its place, asks once, then empties the fields: the step's own
 *   autosave stores it, and « Passer » is back.
 *
 * Without `onErase` (lists whose items each have their own « Supprimer »),
 * a filled step only offers « Continuer ». A question locked since
 * publication is never shown at all, so nothing is erased there.
 */
export function SkipOrErase({
  language,
  filled,
  disabled,
  pending,
  skipKey,
  pendingKey = "autosave.saving",
  className,
  onSkip,
  onErase,
}: {
  language: Language;
  filled: boolean;
  disabled: boolean;
  /** « Passer » is being saved. */
  pending: boolean;
  skipKey: TranslationKey;
  pendingKey?: TranslationKey;
  /** The step's own discreet link style. */
  className: string;
  onSkip: () => void;
  onErase?: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const keepRef = useRef<HTMLButtonElement | null>(null);
  const skipRef = useRef<HTMLButtonElement | null>(null);
  const eraseRef = useRef<HTMLButtonElement | null>(null);
  // Which control takes the focus once the row has changed.
  const focusNext = useRef<"keep" | "skip" | "erase" | null>(null);
  useEffect(() => {
    const next = focusNext.current;
    focusNext.current = null;
    if (next === "keep") keepRef.current?.focus();
    if (next === "skip") skipRef.current?.focus();
    if (next === "erase") eraseRef.current?.focus();
  });

  if (!filled) {
    return (
      <button
        ref={skipRef}
        type="button"
        className={className}
        disabled={disabled}
        aria-busy={pending || undefined}
        onClick={onSkip}
      >
        <PendingActionLabel pending={pending} pendingLabel={translate(language, pendingKey)}>
          {translate(language, skipKey)}
        </PendingActionLabel>
      </button>
    );
  }
  if (onErase === undefined) return null;
  if (!asking) {
    return (
      <button
        ref={eraseRef}
        type="button"
        className={className}
        disabled={disabled}
        onClick={() => {
          focusNext.current = "keep";
          setAsking(true);
        }}
      >
        {translate(language, "answer.erase")}
      </button>
    );
  }
  return (
    <div role="group" aria-label={translate(language, "answer.erase")} className={styles.confirm}>
      <p className={styles.text}>{translate(language, "answer.eraseConfirm")}</p>
      <div className={styles.actions}>
        <button
          ref={keepRef}
          type="button"
          className={className}
          disabled={disabled}
          onClick={() => {
            focusNext.current = "erase";
            setAsking(false);
          }}
        >
          {translate(language, "answer.eraseKeep")}
        </button>
        <button
          type="button"
          className={className}
          disabled={disabled}
          onClick={() => {
            focusNext.current = "skip";
            setAsking(false);
            onErase();
          }}
        >
          {translate(language, "answer.eraseNow")}
        </button>
      </div>
    </div>
  );
}
