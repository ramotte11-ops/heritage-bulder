"use client";

import { useActionState } from "react";
import styles from "../ventes/tarification/tariff-form.module.css";
import type { SecurityFormState } from "./action-state";
import { submitSecurity } from "./actions";
import own from "./page.module.css";

const initialState: SecurityFormState = { mode: "idle" };

function CodeField() {
  return (
    <label className={styles.field}>
      Code à six chiffres
      <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
    </label>
  );
}

export function SecurityForm({ op, label, factor, confirmation, manage }: {
  op: "verify" | "enroll" | "remove";
  label: string;
  factor?: string;
  confirmation?: string;
  manage?: boolean;
}) {
  const [state, action, pending] = useActionState(submitSecurity, initialState);
  const enrolling = state.mode === "enroll";
  return (
    <form action={action} className={styles.form} aria-busy={pending}>
      <div role="status" className={styles.feedback}>{"message" in state && state.message}</div>
      <fieldset disabled={pending}>
        <input type="hidden" name="op" value={enrolling ? "confirm" : op} />
        {(enrolling || factor) && <input type="hidden" name="factor" value={enrolling ? state.factorId : factor} />}
        {manage && <input type="hidden" name="suite" value="gestion" />}
        {enrolling && (
          <div className={own.enroll}>
            <ol>
              <li>Ouvrez votre application d’authentification et ajoutez un compte.</li>
              <li>Scannez ce code avec l’application.</li>
              <li>Saisissez ci-dessous les six chiffres qu’elle affiche.</li>
            </ol>
            {/* eslint-disable-next-line @next/next/no-img-element -- image locale générée par Supabase, jamais optimisée ni mise en cache */}
            <img src={state.qr} alt="Code à scanner avec l’application d’authentification" width={200} height={200} />
            <details>
              <summary>Je ne peux pas scanner</summary>
              <p>Saisissez cette clé dans l’application. Ne la transmettez à personne.</p>
              <code>{state.secret}</code>
            </details>
          </div>
        )}
        {(enrolling || op === "verify") && <CodeField />}
        {confirmation && <label className={styles.check}>
          <input name="ack" type="checkbox" value="yes" required /> {confirmation}
        </label>}
        <button type="submit" className={op === "remove" ? styles.secondary : undefined}>
          {pending ? "En cours…" : enrolling ? "Enregistrer cet appareil" : label}
        </button>
      </fieldset>
    </form>
  );
}
