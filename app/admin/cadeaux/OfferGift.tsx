"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { CreateGiftOutcome } from "@/lib/admin/premium-gifts";
import { formatDay } from "../_components/format-date";
import { offerPremiumGiftAction } from "./actions";
import styles from "./page.module.css";

type Refusal = Exclude<CreateGiftOutcome["status"], "created">;

const MESSAGES: Record<Refusal, string> = {
  code_required: "Pour continuer, saisissez le code affiché par votre application d’authentification.",
  code_refused: "Le code n’a pas été accepté. Saisissez les six chiffres affichés par votre application.",
  too_many_codes: "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
  denied: "Aucun cadeau n’a été créé. Cette action demande une session ouverte avec la double authentification et le droit de gestion commerciale.",
  locked: "Aucun cadeau n’a été créé : une restauration est en cours. Réessayez plus tard.",
  closed: "Aucun cadeau n’a été créé : la création de cadeaux n’est pas ouverte.",
  already_created: "Ce cadeau existe déjà : il n’a pas été créé une seconde fois. Sa clé ne peut plus être affichée.",
  failed: "Aucun cadeau n’a été créé. Réessayez dans quelques instants.",
  unconfirmed: "La réponse n’est pas arrivée. Réessayez ici : si le cadeau existe déjà, il ne sera pas créé une seconde fois.",
};
const NEEDS_CODE: readonly Refusal[] = ["code_required", "code_refused", "too_many_codes"];
const FINAL: readonly Refusal[] = ["already_created", "closed", "denied"];

type Step =
  | { name: "idle" }
  /** One request, one identifier: a second click or a retry repeats the same one. */
  | { name: "confirm"; operationId: string; needsCode: boolean; refusal: Refusal | null }
  | { name: "done"; rawKey: string; expiresAt: string };

function GiftKey({ rawKey, expiresAt, onClose }: { rawKey: string; expiresAt: string; onClose: () => void }) {
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    title.current?.focus();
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
      <h2 ref={title} tabIndex={-1}>Cadeau créé</h2>
      <p>
        Copiez cette clé et remettez-la maintenant. <strong>Elle ne sera plus jamais affichée</strong>, même dans l’historique.
      </p>
      <p className={styles.key} translate="no">{rawKey}</p>
      <p className={styles.muted}>
        Utilisable une seule fois, jusqu’au {formatDay(expiresAt)}. La personne la saisit dans la page d’activation de HERITAGE.
      </p>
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

/** Mission 12-C.5 — one gift at a time, after an explicit confirmation. */
export function OfferGift({ open, months }: { open: boolean; months: number }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: "idle" });
  const [pending, startTransition] = useTransition();
  // State only blocks the button after a render; this blocks the very next click.
  const sending = useRef(false);

  const close = () => {
    setStep({ name: "idle" });
    router.refresh();
  };

  if (step.name === "done") return <GiftKey rawKey={step.rawKey} expiresAt={step.expiresAt} onClose={close} />;

  if (!open) {
    return (
      <div className={styles.offer}>
        <h2>Offrir un hommage</h2>
        <p><strong>La création de cadeaux n’est pas encore ouverte.</strong></p>
        <p className={styles.muted}>Elle le sera après la validation technique de l’émission des clés. L’historique reste consultable.</p>
      </div>
    );
  }

  if (step.name === "idle") {
    return (
      <div className={styles.offer}>
        <h2>Offrir un hommage</h2>
        <p>Créez une clé qui donne un hommage Premium, sans paiement. Vous la remettez vous-même à la personne de votre choix.</p>
        <div className={styles.actions}>
          <button
            type="button"
            onClick={() => setStep({ name: "confirm", operationId: crypto.randomUUID(), needsCode: false, refusal: null })}
          >
            Offrir un hommage
          </button>
        </div>
      </div>
    );
  }

  const { operationId, refusal, needsCode } = step;
  const final = refusal !== null && FINAL.includes(refusal);

  const submit = (form: FormData) => {
    if (sending.current) return;
    sending.current = true;
    startTransition(async () => {
      let outcome: CreateGiftOutcome;
      try {
        outcome = await offerPremiumGiftAction(form);
      } catch {
        outcome = { status: "unconfirmed" };
      }
      sending.current = false;
      startTransition(() => setStep(outcome.status === "created"
        ? { name: "done", rawKey: outcome.rawKey, expiresAt: outcome.expiresAt }
        : { name: "confirm", operationId, refusal: outcome.status, needsCode: needsCode || NEEDS_CODE.includes(outcome.status) }));
    });
  };

  return (
    <form className={styles.offer} action={submit} aria-busy={pending} data-step="confirm">
      <h2>Confirmer ce cadeau</h2>
      <ul className={styles.terms}>
        <li>Un hommage Premium offert, sans paiement et sans vente enregistrée.</li>
        <li>Une clé utilisable une seule fois, pendant {months} mois.</li>
        <li>Une fois créé, ce cadeau ne peut pas être annulé ici.</li>
      </ul>
      <input type="hidden" name="operationId" value={operationId} />
      {needsCode && !final ? (
        <label className={styles.field}>
          <span>Code à six chiffres</span>
          <input name="code" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required autoFocus />
        </label>
      ) : null}
      <div role="alert">{refusal && !pending ? <p className={styles.refusal}>{MESSAGES[refusal]}</p> : null}</div>
      <div className={styles.actions}>
        {final ? null : <button type="submit" disabled={pending}>{pending ? "Création en cours…" : "Créer le cadeau"}</button>}
        <button type="button" className={styles.secondary} disabled={pending} onClick={close}>{final ? "Fermer" : "Annuler"}</button>
      </div>
    </form>
  );
}
