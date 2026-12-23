"use client";

import { useActionState } from "react";
import type { Language } from "@/config/languages";
import type { MemorialContent } from "@/types/memorial";
import { translate } from "@/lib/i18n/translate";
import { commitAuthenticatedWelcome, commitWelcome } from "@/lib/builder/guided-flow/welcome-step";
import { PrimaryButton } from "./PrimaryButton";
import { BuilderChrome } from "./BuilderChrome";
import { playfairDisplay, inter } from "./fonts";
import screenStyles from "./BuilderScreen.module.css";
import styles from "./WelcomeStep.module.css";
import { useRevisionedDraftPersist, type DraftSaveTransport } from "@/lib/builder/draft-revision";
import { useStepDone } from "./journey/journey-context";

type WelcomeStepState = { status: "idle" } | { status: "error" };

const INITIAL_STATE: WelcomeStepState = { status: "idle" };

interface WelcomeStepProps {
  language: Language;
  content: MemorialContent;
  /** Same injected draft transport as every Guided Flow screen. */
  persist: DraftSaveTransport;
  /**
   * What the CTA records (a plain value: a Server Component passes it).
   * `"marker"` (default — guest Builder, demo): `commitWelcome`.
   * `"emptyHero"` (authenticated Builder only): `commitAuthenticatedWelcome`,
   * the authorized durable write (lib/builder/guided-flow/welcome-step.ts).
   */
  record?: "marker" | "emptyHero";
}

/**
 * Builder Welcome — shown once, right after T01, before the Guided Flow
 * (see lib/builder/guided-flow/welcome-step.ts for when).
 *
 * Every word, the logo and the CTA are real, translated markup. No progress
 * bar and no language selector — the language was chosen at T01 and this
 * screen asks for nothing. UX-D1: same words in the same order, in the
 * Builder's common identity (the botanical sprig is no longer shown).
 */
export function WelcomeStep({ language, content, persist, record = "marker" }: WelcomeStepProps) {
  const saveDraft = useRevisionedDraftPersist(persist);
  const stepDone = useStepDone();

  async function submit(): Promise<WelcomeStepState> {
    try {
      await saveDraft(record === "emptyHero" ? commitAuthenticatedWelcome(content) : commitWelcome(content));
    } catch {
      return { status: "error" };
    }
    stepDone();
    return { status: "idle" };
  }

  const [state, formAction, isPending] = useActionState(submit, INITIAL_STATE);

  return (
    <main
      lang={language}
      className={`${screenStyles.page} ${playfairDisplay.variable} ${inter.variable}`}
    >
      <BuilderChrome nav={false} />

      <div className={styles.welcome}>
        <h1 className={styles.title}>{translate(language, "welcome.title")}</h1>

        <p className={styles.intro}>{translate(language, "welcome.intro")}</p>

        <span className={styles.rule} aria-hidden="true" />

        <p className={styles.reassurance}>{translate(language, "welcome.reassurance")}</p>

        <form action={formAction} className={styles.form}>
          <div className={styles.ctaWrap}>
            <PrimaryButton
              type="submit"
              disabled={isPending}
              pending={isPending}
              pendingLabel={translate(language, "autosave.saving")}
            >
              {translate(language, "welcome.cta")}
            </PrimaryButton>
          </div>

          {state.status === "error" && (
            <p role="alert" className={styles.error}>
              {translate(language, "errors.generic")}
            </p>
          )}
        </form>
      </div>
    </main>
  );
}
