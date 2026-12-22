"use client";

import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_LANGUAGE, type Language } from "@/config/languages";
import { translate } from "@/lib/i18n/translate";
import { recoveryLanguage, useDocumentLanguage } from "./BuilderDocument";
import { inter, playfairDisplay } from "./fonts";
import { PrimaryButton } from "./PrimaryButton";
import screenStyles from "./BuilderScreen.module.css";
import styles from "./guest/GuestRecoveryScreen.module.css";
import linkStyles from "./DeathNoticePreviewStep.module.css";

const noSubscription = () => () => {};

/** Browser-only knowledge: the server render uses the default language. */
export function useRecoveryLanguage(): Language {
  return useSyncExternalStore(noSubscription, recoveryLanguage, () => DEFAULT_LANGUAGE);
}

/**
 * L7-B — what a family sees when a screen could not be displayed, in place
 * of the framework's own page (English, black in dark mode): the Builder's
 * chrome, a calm sentence and two ways forward. Neither writes nor erases
 * anything: « Réessayer » asks for the same screen again, the reload is for
 * an error that comes back. Only the error's digest is ever reported.
 */
export function BuilderErrorScreen({ error, retry, builder = true }: {
  error: unknown;
  retry: () => void;
  /** `false` outside the Builder: nothing is said about saved answers. */
  builder?: boolean;
}) {
  const language = useRecoveryLanguage();
  useDocumentLanguage(language);

  useEffect(() => {
    const digest = typeof error === "object" && error !== null && "digest" in error ? String(error.digest) : "client";
    console.warn("[HERITAGE] screen recovery:", digest);
  }, [error]);

  // When the opening veil's own removal is what failed, React has already let
  // go of that node: it would stay on top of both ways forward, for good.
  useEffect(() => {
    for (const veil of document.querySelectorAll<HTMLElement>("[data-preview-loading]")) veil.style.display = "none";
  }, []);

  return (
    <main className={`${screenStyles.page} ${playfairDisplay.variable} ${inter.variable}`} lang={language} data-builder-error="">
      <div className={screenStyles.frame}>
        <header className={screenStyles.brand}>
          <p className={screenStyles.wordmark}>HERITAGE</p>
          <p className={screenStyles.wordmarkSub}>Hommage</p>
        </header>
        <section className={styles.copy} role="alert">
          <h1 className={styles.title}>{translate(language, "guestRecovery.title")}</h1>
          <p className={styles.body}>{translate(language, "screenError.body")}</p>
          {builder && <p className={styles.kept}>{translate(language, "screenError.kept")}</p>}
        </section>
        <form
          className={screenStyles.ctaWrap}
          onSubmit={(event) => {
            event.preventDefault();
            retry();
          }}
        >
          <PrimaryButton type="submit">{translate(language, "guestRecovery.retry")}</PrimaryButton>
        </form>
        <div className={linkStyles.editLinks}>
          <button type="button" className={linkStyles.editLink} onClick={() => window.location.reload()}>
            {translate(language, "screenError.reload")}
          </button>
        </div>
      </div>
    </main>
  );
}
