"use client";

import { useState } from "react";
import { useStepDone } from "./journey/journey-context";
import type { Language } from "@/config/languages";
import type { MemorialContent } from "@/types/memorial";
import { translate } from "@/lib/i18n/translate";
import { useAutosave } from "@/lib/builder/use-autosave";
import { useRevisionedDraftPersist, type DraftSaveTransport } from "@/lib/builder/draft-revision";
import { HERO_SHORT_PHRASE_MAX_CHARS } from "@/lib/memorial/hero";
import {
  commitPageB,
  heroStepProgress,
  readHeroForEditing,
  writeShortPhrase,
} from "@/lib/builder/guided-flow/hero-step";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { BuilderScreen } from "./BuilderScreen";
import { PrimaryButton } from "./PrimaryButton";
import screenStyles from "./BuilderScreen.module.css";
import styles from "./HeroPhraseStep.module.css";

interface HeroPhraseStepProps {
  language: Language;
  /** The memorial's current draft content — PAGE A (T03/T04) is already
   * guaranteed done by the time this renders (see
   * app/builder/[memorialId]/page.tsx). */
  content: MemorialContent;
  /** A bound Server Action — same seam as HeroIdentityStep's `persist`. */
  persist: DraftSaveTransport;
  /** Guest drafts have a local Hero without a server media id. Their
   * canonical progress is injected; authenticated callers keep the
   * existing content-derived calculation by default. */
  progress?: number;
}

/**
 * Mission 032 — PAGE B: T05, a short, entirely optional personal line
 * (`shortPhrase`, Mission 031's canonical model — untouched by this
 * mission). A separate page from PAGE A on purpose (mission brief
 * section 6): identity is a fact, this is an intention, and the two
 * deserve their own moment rather than being crammed onto one screen.
 *
 * ## Never blocks, never fakes a phrase
 *
 * The CTA is enabled unconditionally (besides the in-flight submit
 * itself) — there is no required field on this page at all. On submit,
 * `commitPageB` records T05 as `"completed"` or `"skipped"` from
 * whatever is actually in the stored Hero at that moment; this
 * component never writes a placeholder string to fake completion
 * (mission brief section 9).
 */
export function HeroPhraseStep({
  language,
  content: initialContent,
  persist,
  progress: progressOverride,
}: HeroPhraseStepProps) {
  const saveDraft = useRevisionedDraftPersist(persist);
  const stepDone = useStepDone();
  const [content, setContent] = useState(initialContent);
  const [submitError, setSubmitError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { state: autosaveState, retry: retryAutosave, flush } = useAutosave({ content, persist: saveDraft });

  const read = readHeroForEditing(content);

  function handleChange(value: string) {
    const result = writeShortPhrase(content, value);
    if (result.ok) setContent(result.content);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const committed = commitPageB(content);
    if (!committed.ok) {
      setSubmitError(true);
      return;
    }

    setSubmitError(false);
    setIsSubmitting(true);
    try {
      await flush();
      await saveDraft(committed.content);
    } catch {
      setSubmitError(true);
      setIsSubmitting(false);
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

  const progress = progressOverride ?? heroStepProgress(content, read.hero);

  return (
    <BuilderScreen
      progress={progress}
      status={<AutosaveIndicator language={language} state={autosaveState} onRetry={retryAutosave} />}
    >
      <div className={styles.copy}>
        <h1 className={styles.title}>{translate(language, "hero.phraseTitle")}</h1>
        <p className={styles.subtitle}>{translate(language, "hero.phraseSubtitle")}</p>
      </div>

      <form className={styles.form} onSubmit={handleSubmit}>
        <textarea
          className={styles.textarea}
          defaultValue={read.hero.shortPhrase ?? ""}
          maxLength={HERO_SHORT_PHRASE_MAX_CHARS}
          disabled={isSubmitting}
          aria-label={translate(language, "hero.phraseTitle")}
          aria-describedby="hero-phrase-hint"
          onChange={(event) => handleChange(event.target.value)}
        />
        <p id="hero-phrase-hint" className={styles.hint}>
          <span>{translate(language, "hero.phraseOptional")}</span>
          <span className={styles.srOnly}> · </span>
          <span>
            {read.hero.shortPhrase?.length ?? 0} / {HERO_SHORT_PHRASE_MAX_CHARS}
            <span className={styles.srOnly}> {translate(language, "hero.phraseUnit")}</span>
          </span>
        </p>

        <div className={screenStyles.ctaWrap}>
          <PrimaryButton
            type="submit"
            disabled={isSubmitting}
            pending={isSubmitting}
            pendingLabel={translate(language, "autosave.saving")}
          >
            {translate(language, "common.continue")}
          </PrimaryButton>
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
