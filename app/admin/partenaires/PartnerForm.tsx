"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import type { PartnerActionResult } from "./action-state";
import styles from "./page.module.css";

export type PartnerAction = (form: FormData) => Promise<PartnerActionResult>;

export interface PartnerButton {
  label: string;
  field?: readonly [name: string, value: string];
  tone?: "secondary" | "danger";
  disabled?: boolean;
}

/** `FormData` d'un formulaire et du bouton qui l'a envoyé. */
export const submitted = (event: React.FormEvent<HTMLFormElement>): FormData =>
  new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter);

/**
 * INFLUENCE-01 — l'unique formulaire de la rubrique : un envoi, une réponse
 * dite en clair. Le code de double authentification n'est demandé que si le
 * serveur l'exige, sans perdre la saisie. Les champs ne sont jamais vidés par
 * un refus.
 */
export function PartnerForm({ action, hidden = {}, buttons, className, onDone, children }: {
  action: PartnerAction;
  hidden?: Readonly<Record<string, string>>;
  /** Un ou plusieurs envois du même formulaire ; `field` accompagne celui qui a servi. */
  buttons: readonly PartnerButton[];
  className?: string;
  onDone?: () => void;
  children?: ReactNode;
}) {
  const router = useRouter();
  const id = useId();
  const [result, setResult] = useState<PartnerActionResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const code = useRef<HTMLInputElement>(null);
  const needsCode = result?.status === "code";
  useEffect(() => {
    if (needsCode) code.current?.focus();
  }, [needsCode, result]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = submitted(event);
    start(async () => {
      const answer = await action(form).catch((): PartnerActionResult => ({ status: "refused", message: "La réponse n’est pas arrivée. Rechargez la page pour voir l’état réel avant de recommencer." }));
      setCopied(null);
      setResult(answer);
      if (answer.status !== "done") return;
      onDone?.();
      if (answer.open) router.push(answer.open);
    });
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Invitation copiée.");
    } catch {
      setCopied("La copie n’a pas fonctionné : sélectionnez le texte.");
    }
  }

  return (
    <form className={`${styles.stack} ${className ?? ""}`} onSubmit={submit}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {children}
      {needsCode ? (
        <label className={styles.field} htmlFor={`${id}-totp`}>
          Code de double authentification
          <input ref={code} id={`${id}-totp`} className={styles.short} name="totp" inputMode="numeric" autoComplete="one-time-code" maxLength={8} />
        </label>
      ) : null}
      {result ? <p className={result.status === "refused" ? styles.refusal : undefined} role={result.status === "refused" ? "alert" : "status"}>{result.message}</p> : null}
      {result?.copy ? (
        <div className={styles.stack}>
          <label className={styles.field} htmlFor={`${id}-copy`}>Message à transmettre<textarea id={`${id}-copy`} readOnly rows={11} value={result.copy} onFocus={(event) => event.currentTarget.select()} /></label>
          <div className={styles.actions}><button type="button" onClick={() => void copy(result.copy!)}>Copier l’invitation</button></div>
          <p role="status">{copied}</p>
        </div>
      ) : null}
      <div className={styles.actions}>
        {buttons.map(({ label, field, tone, disabled }) => (
          <button key={label} type="submit" name={field?.[0]} value={field?.[1]} className={tone && styles[tone]} disabled={pending || disabled} aria-busy={pending || undefined}>{label}</button>
        ))}
      </div>
    </form>
  );
}
