"use client";

import { useActionState } from "react";
import type { PartnerSignInError, PartnerSignInState } from "@/app/partenaire/session-state";
import styles from "./partner-space.module.css";

const ERRORS: Record<PartnerSignInError, string> = {
  invalid_email: "Vérifiez l’adresse saisie.",
  invalid_code: "Ce code n’est pas reconnu, ou il a expiré. Vérifiez-le, ou demandez-en un nouveau.",
  rate_limited: "Trop de demandes en peu de temps. Patientez quelques minutes, puis réessayez.",
  failed: "La demande n’a pas abouti. Réessayez dans un instant.",
  invitation_closed: "Cette invitation n’est plus utilisable. Demandez-en une nouvelle à HERITAGE.",
  account_in_use: "Ce compte est déjà rattaché à un autre partenariat. Contactez HERITAGE.",
};

/** Connexion par code à six chiffres : `knownEmail` (invitation) dispense de saisir l'adresse. */
export function PartnerSignIn({ action, knownEmail }: {
  action: (state: PartnerSignInState, form: FormData) => Promise<PartnerSignInState>;
  knownEmail?: string;
}) {
  const [state, submit, pending] = useActionState(action, { step: "email", email: "" });
  const error = state.error ? <p id="connexion-erreur" className={styles.error} role="alert">{ERRORS[state.error]}</p> : null;
  const described = state.error ? "connexion-erreur" : undefined;
  if (state.step === "email") {
    return (
      <form action={submit} className={styles.form} noValidate>
        {knownEmail ? <p>Un code à six chiffres sera envoyé à <b>{knownEmail}</b>.</p> : (
          <>
            <label htmlFor="partner-email">Votre adresse e-mail</label>
            <input id="partner-email" name="email" type="email" autoComplete="email" defaultValue={state.email} required aria-invalid={state.error === "invalid_email" || undefined} aria-describedby={described} />
          </>
        )}
        {error}
        <button type="submit" name="intent" value="send" disabled={pending || state.error === "invitation_closed"} className={styles.primary}>{pending ? "Envoi en cours…" : "Recevoir mon code"}</button>
      </form>
    );
  }
  return (
    <form action={submit} className={styles.form} noValidate>
      <input type="hidden" name="email" value={state.email} />
      <p role="status">{knownEmail ? "Un code vient d’être envoyé." : "Si cette adresse est celle d’un partenaire, un code vient d’y être envoyé."} Saisissez-le ici, sans fermer cette page.</p>
      <label htmlFor="partner-code">Code à six chiffres</label>
      <input key={state.sentAt} id="partner-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} autoFocus aria-invalid={state.error === "invalid_code" || undefined} aria-describedby={described} />
      {error}
      <button type="submit" name="intent" value="verify" disabled={pending} className={styles.primary}>{pending ? "Vérification…" : "Ouvrir mon espace"}</button>
      <button type="submit" name="intent" value="send" disabled={pending} className={styles.quiet}>Recevoir un nouveau code</button>
    </form>
  );
}
