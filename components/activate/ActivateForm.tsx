"use client";

import { useActionState } from "react";
import { activateHeritageAccessAction } from "@/app/activate/actions";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import type { Language } from "@/config/languages";
import { INITIAL_ACTIVATE_STATE } from "@/lib/entitlement/activate-form-state";
import { activateText } from "@/lib/entitlement/activate-texts";
import defaultStyles from "./ActivateForm.module.css";

/** T2-UX (UX-04) — the page's own look for the form; same elements, same behaviour. */
export interface ActivateFormAppearance {
  form?: string;
  field?: string;
  submit?: string;
  success?: string;
  error?: string;
}

/**
 * Mission 019C — the activation key form for an already-authenticated
 * visitor. No password, no purchase channel, no listing/order reference
 * anywhere in this component — it knows only the one thing `/activate`
 * is generically about: a HERITAGE activation key.
 *
 * Loading/success/error states come from activateHeritageAccessAction via
 * React's useActionState, same pattern as components/auth/LoginForm.tsx.
 * On success the form is replaced by a simple confirmation — never a
 * redirect into the Builder, which still runs on demo fixtures today
 * (Mission 021 wires the real one).
 */
export function ActivateForm({
  language = "fr",
  appearance = {},
}: { language?: Language; appearance?: ActivateFormAppearance } = {}) {
  const [state, formAction, isPending] = useActionState(
    activateHeritageAccessAction,
    INITIAL_ACTIVATE_STATE,
  );
  const styles = { ...defaultStyles, ...appearance };
  const t = (key: Parameters<typeof activateText>[1]) => activateText(language, key);
  // A known refusal is said in the page's language; anything else keeps the server's own words.
  const errorText =
    state.code === "missing"
      ? t("activate.error.missing")
      : state.code === "rateLimited"
        ? t("activate.error.rateLimited")
        : state.code === "failed"
          ? t("activate.error.failed")
          : state.message;

  if (state.status === "success") {
    return (
      <p role="status" className={styles.success}>
        {state.message}
      </p>
    );
  }

  return (
    <form action={formAction} className={styles.form}>
      <label className={styles.field}>
        <span>{t("activate.keyLabel")}</span>
        <input
          type="text"
          name="activationKey"
          required
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={isPending}
          placeholder="HH1-XXXXXXXX-XXXXXXXX-…"
        />
      </label>

      <button type="submit" disabled={isPending} aria-busy={isPending || undefined} className={styles.submit}>
        <PendingActionLabel pending={isPending} pendingLabel={t("activate.keyPending")}>{t("activate.keySubmit")}</PendingActionLabel>
      </button>

      {state.status === "error" && (
        <p role="alert" className={styles.error}>
          {errorText}
        </p>
      )}
    </form>
  );
}
