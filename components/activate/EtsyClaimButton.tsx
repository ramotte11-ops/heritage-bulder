"use client";

import { useActionState } from "react";
import { startEtsyClaimAction } from "@/app/activate/actions";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import type { Language } from "@/config/languages";
import { INITIAL_ACTIVATE_STATE } from "@/lib/entitlement/activate-form-state";
import { activateText } from "@/lib/entitlement/activate-texts";
import defaultStyles from "./EtsyClaimButton.module.css";

/**
 * Mission 019B — the nominal action on `/activate`.
 *
 * One button and nothing else. The family types nothing, copies nothing,
 * and is asked for no order number, no key and no technical value: the
 * entire proof of purchase is a round-trip through Etsy that the server
 * arranges on its own.
 *
 * The form carries no field at all, deliberately — see
 * `startEtsyClaimAction`. There is no input here whose value could
 * influence which shop, which account or which redirect is used.
 *
 * Same loading/error grammar as components/auth/LoginForm.tsx and
 * components/activate/ActivateForm.tsx (`useActionState`, a `role=alert`
 * paragraph): Mission 019C's visual language is reused, not redesigned.
 * On success this never renders anything — the action redirects to Etsy.
 */
export function EtsyClaimButton({
  language = "fr",
  appearance = {},
}: { language?: Language; appearance?: { form?: string; submit?: string; error?: string } } = {}) {
  const [state, formAction, isPending] = useActionState(
    startEtsyClaimAction,
    INITIAL_ACTIVATE_STATE,
  );
  const styles = { ...defaultStyles, ...appearance };
  const t = (key: Parameters<typeof activateText>[1]) => activateText(language, key);

  return (
    <form action={formAction} className={styles.form}>
      <button type="submit" disabled={isPending} aria-busy={isPending || undefined} className={styles.submit}>
        <PendingActionLabel pending={isPending} pendingLabel={t("activate.etsyPending")}>{t("activate.etsySubmit")}</PendingActionLabel>
      </button>

      {state.status === "error" && (
        <p role="alert" className={styles.error}>
          {state.code === "etsyUnavailable" ? t("activate.etsyUnavailable") : state.message}
        </p>
      )}
    </form>
  );
}
