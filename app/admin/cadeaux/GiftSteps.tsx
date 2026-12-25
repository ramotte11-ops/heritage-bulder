"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { GiftRefusal } from "@/lib/admin/premium-gifts";
import styles from "./page.module.css";

const MESSAGES: Record<GiftRefusal, string> = {
  code_required: "Pour continuer, saisissez le code affiché par votre application d’authentification.",
  code_refused: "Le code n’a pas été accepté. Saisissez les six chiffres affichés par votre application.",
  too_many_codes: "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
  denied: "Rien n’a été modifié. Cette action demande une session ouverte avec la double authentification et le droit de gestion commerciale.",
  locked: "Rien n’a été modifié : une restauration est en cours. Réessayez plus tard.",
  unavailable: "Rien n’a été modifié : le registre qui protège les clés ne répond pas. Réessayez plus tard.",
  already_created: "Ce cadeau existe déjà : il n’a pas été créé une seconde fois. Sa clé n’a pas été affichée : dans l’historique, choisissez « Gérer », puis « Remplacer la clé » pour en obtenir une.",
  not_available: "Rien n’a été modifié : ce cadeau est déjà utilisé, révoqué ou expiré.",
  failed: "L’action n’a pas abouti et aucune clé n’est remise. Réessayez dans quelques instants.",
  unconfirmed: "La réponse n’est pas arrivée. Vous pouvez réessayer ici sans risque : rien ne sera fait deux fois.",
};
const NEEDS_CODE: readonly GiftRefusal[] = ["code_required", "code_refused", "too_many_codes"];
const FINAL: readonly GiftRefusal[] = ["already_created", "unavailable", "denied", "not_available"];

/** The only place a raw key is ever shown. */
export function GiftKey({ title, rawKey, note, onClose }: { title: string; rawKey: string; note: string; onClose: () => void }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus();
    // The key exists nowhere else: the browser asks before leaving.
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  const copyKey = async () => {
    try {
      await navigator.clipboard.writeText(rawKey);
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  };

  return (
    <div className={styles.offer} data-step="done">
      <h2 ref={heading} tabIndex={-1}>{title}</h2>
      <p>
        Copiez cette clé et remettez-la maintenant. <strong>Elle ne sera plus jamais affichée</strong>, même dans l’historique.
      </p>
      <p className={styles.key} translate="no">{rawKey}</p>
      <p className={styles.muted}>{note}</p>
      <div className={styles.actions}>
        <button type="button" onClick={copyKey}>Copier la clé</button>
        <button type="button" className={styles.secondary} onClick={onClose}>J’ai conservé la clé</button>
      </div>
      <p role="status">
        {copy === "copied" ? "Clé copiée." : copy === "failed" ? "La copie n’a pas fonctionné. Sélectionnez la clé pour la copier." : ""}
      </p>
    </div>
  );
}

/** One explicit confirmation, one request: the code is asked for only when the server needs it. */
export function GiftConfirm<Outcome extends { status: string }>({
  title, terms, fields, label, pendingLabel, danger = false, action, onDone, onClose, onPending,
}: {
  title: string;
  terms: readonly string[];
  fields: Readonly<Record<string, string>>;
  label: string;
  pendingLabel: string;
  danger?: boolean;
  action: (form: FormData) => Promise<Outcome | { status: GiftRefusal }>;
  onDone: (outcome: Outcome) => void;
  onClose: () => void;
  onPending?: (pending: boolean) => void;
}) {
  const [refusal, setRefusal] = useState<GiftRefusal | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [pending, startTransition] = useTransition();
  // State only blocks the button after a render; this blocks the very next click.
  const sending = useRef(false);
  const final = refusal !== null && FINAL.includes(refusal);

  const submit = (form: FormData) => {
    if (sending.current) return;
    sending.current = true;
    onPending?.(true);
    startTransition(async () => {
      let outcome: Outcome | { status: GiftRefusal };
      try {
        outcome = await action(form);
      } catch {
        outcome = { status: "unconfirmed" };
      }
      sending.current = false;
      onPending?.(false);
      startTransition(() => {
        if (!Object.hasOwn(MESSAGES, outcome.status)) return onDone(outcome as Outcome);
        const refused = outcome.status as GiftRefusal;
        setRefusal(refused);
        if (NEEDS_CODE.includes(refused)) setNeedsCode(true);
      });
    });
  };

  return (
    <form className={styles.offer} action={submit} aria-busy={pending} data-step="confirm">
      <h2>{title}</h2>
      <ul className={styles.terms}>{terms.map((term) => <li key={term}>{term}</li>)}</ul>
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {needsCode && !final ? (
        <label className={styles.field}>
          <span>Code à six chiffres</span>
          <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus />
        </label>
      ) : null}
      <div role="alert">{refusal && !pending ? <p className={styles.refusal}>{MESSAGES[refusal]}</p> : null}</div>
      <div className={styles.actions}>
        {final ? null : (
          <button type="submit" className={danger ? styles.danger : undefined} disabled={pending}>{pending ? pendingLabel : label}</button>
        )}
        <button type="button" className={styles.secondary} disabled={pending} onClick={onClose}>{final ? "Fermer" : "Annuler"}</button>
      </div>
    </form>
  );
}
