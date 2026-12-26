"use client";

import { useEffect, useState } from "react";
import { useStepDone } from "./journey/journey-context";
import type { Language } from "@/config/languages";
import type { MemorialContent } from "@/types/memorial";
import { translate, translateWith } from "@/lib/i18n/translate";
import {
  acceptsLifeStoryChapter,
  formatCount,
  LIFE_STORY_CHAPTER_MAX,
  lifeStoryChapterLength,
  type LifeStoryChapterKey,
} from "@/lib/memorial/life-story-limit";
import { applyBeforeUnloadGuard, useAutosave } from "@/lib/builder/use-autosave";
import { useRevisionedDraftPersist, type DraftSaveTransport } from "@/lib/builder/draft-revision";
import {
  commitPersonSheet,
  personSheetProgress,
  readPersonSheetForEditing,
  skipPersonSheet,
  writeLegacyFieldText,
  writeLovedThingsFieldText,
  writePersonWordsFieldText,
} from "@/lib/builder/guided-flow/person-sheet-step";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { BuilderScreen } from "./BuilderScreen";
import { SkipOrErase } from "./SkipOrErase";
import { PrimaryButton } from "./PrimaryButton";
import screenStyles from "./BuilderScreen.module.css";
import styles from "./PersonSheetStep.module.css";

interface PersonSheetStepProps {
  language: Language;
  /** The memorial's current draft content — A09 is already guaranteed
   * resolved by the time this renders. */
  content: MemorialContent;
  persist: DraftSaveTransport;
  /** Guest drafts own Hero completion without a server media reference. */
  progress?: number;
}

/**
 * Mission 044 — the single "Quelques mots sur la personne" sheet: A10
 * ("Comment aimeriez-vous présenter la personne qu'elle était ?"), A11
 * ("Qu'est-ce qu'elle aimait particulièrement ?") and A12 ("Qu'est-ce
 * qu'elle laisse derrière elle ?") as ONE screen, three open, entirely
 * facultative invitations — replacing `PersonWordsStep` (Mission 043's
 * own A10-only screen). No sub-fields, no biography form (mission brief
 * doctrine: "la famille raconte ; HERITAGE met en forme" — no génération
 * automatique, no inference from Hero/culture/skin/Ceremony/Traditions).
 *
 * "Continuer" stays disabled while all three fields are empty (mission
 * brief section 4's "ou aucune" is exactly what "Passer cette étape"
 * covers instead — the same A08/A10 "must have something to confirm, or
 * use Skip" convention, generalized from one field to three); it becomes
 * available the moment ANY one of the three holds text, and commits each
 * matière independently (`commitPersonSheet`: text present ->
 * `"completed"`, empty -> `"skipped"`, per matière). "Passer cette
 * étape" is always available and resolves the whole sheet as `"skipped"`
 * for all three without discarding any already-typed draft.
 */
interface LifeStoryFieldProps {
  id: string;
  language: Language;
  label: string;
  helper: string;
  initialValue: string;
  disabled: boolean;
  /** The text on screen is too long to be saved. */
  tooLong: boolean;
  onChange: (value: string) => void;
}

/** One chapter (A10/A11/A12), 3 000 characters at most (13-B.06). Nothing
 * typed or pasted is ever cut: a longer text stays in the field, unsaved,
 * and the family is told by how much to shorten it. */
function LifeStoryField({
  id,
  language,
  label,
  helper,
  initialValue,
  disabled,
  tooLong,
  onChange,
}: LifeStoryFieldProps) {
  const [length, setLength] = useState(() => lifeStoryChapterLength(initialValue));
  const max = formatCount(LIFE_STORY_CHAPTER_MAX, language);
  return (
    <div className={styles.field}>
      <label htmlFor={id} className={styles.fieldLabel}>
        {label}
      </label>
      <p id={`${id}-helper`} className={styles.helper}>
        {helper}
      </p>
      <textarea
        id={id}
        className={styles.textarea}
        defaultValue={initialValue}
        disabled={disabled}
        aria-describedby={`${id}-helper ${id}-count`}
        aria-invalid={tooLong || undefined}
        onChange={(event) => {
          setLength(lifeStoryChapterLength(event.target.value.trim()));
          onChange(event.target.value);
        }}
      />
      <p id={`${id}-count`} className={styles.count}>
        {translateWith(language, "personSheet.count", { count: formatCount(length, language), max })}
      </p>
      {tooLong && (
        <p role="alert" className={styles.error}>
          {translateWith(language, "personSheet.tooLong", {
            max,
            extra: formatCount(length - LIFE_STORY_CHAPTER_MAX, language),
          })}
        </p>
      )}
    </div>
  );
}

const WRITE_CHAPTER = {
  personWords: writePersonWordsFieldText,
  lovedThings: writeLovedThingsFieldText,
  legacy: writeLegacyFieldText,
} as const satisfies Record<LifeStoryChapterKey, unknown>;

export function PersonSheetStep({
  language,
  content: initialContent,
  persist,
  progress: progressOverride,
}: PersonSheetStepProps) {
  const saveDraft = useRevisionedDraftPersist(persist);
  const stepDone = useStepDone();
  const [content, setContent] = useState(initialContent);
  // The fields are uncontrolled: an erasure mounts them again, empty.
  const [erasures, setErasures] = useState(0);
  const [tooLong, setTooLong] = useState<readonly LifeStoryChapterKey[]>([]);
  const [submitError, setSubmitError] = useState(false);
  const [pendingAction, setPendingAction] = useState<"continue" | "skip" | null>(null);

  const { flush, state: autosaveState, retry: retryAutosave } = useAutosave({ content, persist: saveDraft });

  const read = readPersonSheetForEditing(content);
  const controlsDisabled = pendingAction !== null;
  const anyTooLong = tooLong.length > 0;

  // A text too long to be saved lives on this screen only.
  useEffect(() => {
    if (!anyTooLong) return;
    window.addEventListener("beforeunload", applyBeforeUnloadGuard);
    return () => window.removeEventListener("beforeunload", applyBeforeUnloadGuard);
  }, [anyTooLong]);

  function handleChange(key: LifeStoryChapterKey, value: string) {
    if (read.status !== "ready") return;
    const accepted = acceptsLifeStoryChapter(read[key].text, value.trim());
    setTooLong((keys) => [...keys.filter((other) => other !== key), ...(accepted ? [] : [key])]);
    if (!accepted) return;
    const result = WRITE_CHAPTER[key](content, value);
    if (result.ok) setContent(result.content);
  }

  async function drainAutosave(): Promise<boolean> {
    try {
      await flush();
      return true;
    } catch {
      setSubmitError(true);
      setPendingAction(null);
      return false;
    }
  }

  async function handleContinue(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (read.status !== "ready" || anyTooLong) return;

    setSubmitError(false);
    setPendingAction("continue");
    if (!(await drainAutosave())) return;

    const committed = commitPersonSheet(content);
    if (!committed.ok) {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    try {
      await saveDraft(committed.content);
    } catch {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    stepDone();
  }

  /** UX-B — « Effacer cette réponse », once confirmed: empties the fields;
   * the autosave stores it. */
  function handleErase() {
    let next = content;
    for (const write of Object.values(WRITE_CHAPTER)) {
      const result = write(next, null);
      if (!result.ok) return;
      next = result.content;
    }
    setContent(next);
    setTooLong([]);
    setErasures((count) => count + 1);
  }

  async function handleSkip() {
    if (read.status !== "ready" || controlsDisabled) return;

    setSubmitError(false);
    setPendingAction("skip");
    if (!(await drainAutosave())) return;

    const skipped = skipPersonSheet(content);
    if (!skipped.ok) {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    try {
      await saveDraft(skipped.content);
    } catch {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    stepDone();
  }

  if (read.status !== "ready") {
    return (
      <BuilderScreen progress={0}>
        <p role="alert" className={styles.error}>
          {translate(language, "hero.dataUnavailable")}
        </p>
      </BuilderScreen>
    );
  }

  const progress = progressOverride ?? personSheetProgress(content);
  const nothingEntered = read.personWords.text === null && read.lovedThings.text === null && read.legacy.text === null;

  return (
    <BuilderScreen
      progress={progress}
      status={
        anyTooLong ? undefined : (
          <AutosaveIndicator language={language} state={autosaveState} onRetry={retryAutosave} />
        )
      }
    >
      <div className={styles.copy}>
        <h1 className={styles.title}>{translate(language, "personSheet.title")}</h1>
        <p className={styles.helper}>{translate(language, "personSheet.longTexts")}</p>
      </div>

      <form className={styles.form} onSubmit={handleContinue}>
        <LifeStoryField
          key={`a10-${erasures}`}
          id="person-sheet-a10"
          language={language}
          label={translate(language, "personSheet.a10Question")}
          helper={translate(language, "personSheet.a10Helper")}
          initialValue={read.personWords.text ?? ""}
          disabled={controlsDisabled}
          tooLong={tooLong.includes("personWords")}
          onChange={(value) => handleChange("personWords", value)}
        />

        <LifeStoryField
          key={`a11-${erasures}`}
          id="person-sheet-a11"
          language={language}
          label={translate(language, "personSheet.a11Question")}
          helper={translate(language, "personSheet.a11Helper")}
          initialValue={read.lovedThings.text ?? ""}
          disabled={controlsDisabled}
          tooLong={tooLong.includes("lovedThings")}
          onChange={(value) => handleChange("lovedThings", value)}
        />

        <LifeStoryField
          key={`a12-${erasures}`}
          id="person-sheet-a12"
          language={language}
          label={translate(language, "personSheet.a12Question")}
          helper={translate(language, "personSheet.a12Helper")}
          initialValue={read.legacy.text ?? ""}
          disabled={controlsDisabled}
          tooLong={tooLong.includes("legacy")}
          onChange={(value) => handleChange("legacy", value)}
        />

        <div className={styles.actions}>
          <div className={screenStyles.ctaWrap}>
            <PrimaryButton
              type="submit"
              disabled={controlsDisabled || nothingEntered || anyTooLong}
              pending={pendingAction === "continue"}
              pendingLabel={translate(language, "autosave.saving")}
            >
              {translate(language, "common.continue")}
            </PrimaryButton>
          </div>

          <SkipOrErase
            language={language}
            filled={!nothingEntered || anyTooLong}
            disabled={controlsDisabled}
            pending={pendingAction === "skip"}
            skipKey="personSheet.skip"
            className={styles.skipLink}
            onSkip={() => void handleSkip()}
            onErase={handleErase}
          />
        </div>

        {submitError && (
          <p role="alert" className={styles.error}>
            {translate(language, "errors.generic")}
          </p>
        )}
      </form>
    </BuilderScreen>
  );
}
