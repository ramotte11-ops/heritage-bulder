"use client";

import { useActionState } from "react";
import type { FormState } from "./action-state";
import { submitTariff } from "./actions";
import styles from "./tariff-form.module.css";

const initialState: FormState = { mode: "idle" };

export function TariffForm({ token, label, amount, confirmation, secondary }: {
  token: string;
  label: string;
  amount?: boolean;
  confirmation?: string;
  secondary?: boolean;
}) {
  const [state, action, pending] = useActionState(submitTariff, initialState);
  const baseForm = state.mode === "idle" || state.mode === "message";
  const mfa = state.mode === "mfa";
  const needsRefresh = mfa && state.interrupted;
  const submitLabel = mfa ? "Vérifier mon identité" : state.mode === "continue" ? "Poursuivre la préparation" : label;

  return (
    <form action={action} className={styles.form} aria-busy={pending}
      data-interrupted={mfa || state.mode === "blocked" || state.mode === "review" || undefined}
      data-refresh-required={needsRefresh || undefined}>
      {needsRefresh && <h2 className={styles.interruptionTitle}>Opération interrompue</h2>}
      <div role="status" className={styles.feedback}>
        {"message" in state && state.message}
        {state.mode === "review" && <a href={state.href}>Consulter l’état du changement</a>}
      </div>
      {(baseForm || mfa || state.mode === "continue") && (
        <fieldset disabled={pending}>
          <input type="hidden" name="intent" value={"token" in state ? state.token : token} />
          {mfa && <label className={styles.field}>
            Code de l’application d’authentification
            <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
          </label>}
          {baseForm && amount && <label className={styles.field}>
            Nouveau montant TTC en euros
            <input name="amount" type="text" inputMode="decimal" maxLength={12} placeholder="129,00" required />
          </label>}
          {baseForm && confirmation && <label className={styles.check}>
            <input name="ack" type="checkbox" value="yes" required /> {confirmation}
          </label>}
          <button type="submit" className={baseForm && secondary ? styles.secondary : undefined}>
            {pending ? "En cours…" : submitLabel}
          </button>
        </fieldset>
      )}
    </form>
  );
}
