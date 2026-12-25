"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ChangeGiftOutcome } from "@/lib/admin/premium-gifts";
import { formatDate, formatDay } from "../_components/format-date";
import { changePremiumGiftAction } from "./actions";
import { GiftConfirm, GiftKey } from "./GiftSteps";
import styles from "./page.module.css";

type Changed = Extract<ChangeGiftOutcome, { status: "replaced" | "revoked" }>;
type Step = { name: "closed" | "choice" | "replace" | "revoke" | "revoked" } | { name: "key"; rawKey: string };

/** A lost key, or a gift taken back: only while the gift is unused. */
export function ManageGift({ giftId, createdAt, expiresAt }: { giftId: string; createdAt: string; expiresAt: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<Step>({ name: "closed" });
  const [pending, setPending] = useState(false);

  const close = () => dialog.current?.close();
  const closed = () => {
    setStep({ name: "closed" });
    if (step.name !== "choice") router.refresh();
  };

  return (
    <>
      <button
        type="button"
        className={styles.manage}
        aria-label={`Gérer le cadeau créé le ${formatDate(createdAt)}`}
        onClick={() => { setStep({ name: "choice" }); dialog.current?.showModal(); }}
      >
        Gérer
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label="Gérer ce cadeau"
        onClose={closed}
        // Neither a request in progress nor a key on screen disappears with Escape.
        onCancel={(event) => { if (pending || step.name === "key") event.preventDefault(); }}
      >
        {step.name === "choice" ? (
          <div className={styles.offer}>
            <h2>Gérer ce cadeau</h2>
            <p className={styles.muted}>Créé le {formatDate(createdAt)}. Pas encore utilisé.</p>
            <p>La clé est perdue ? Remplacez-la : le cadeau et sa date limite restent les mêmes.</p>
            <p>Vous ne souhaitez plus l’offrir ? Révoquez-le.</p>
            <div className={styles.actions}>
              <button type="button" onClick={() => setStep({ name: "replace" })}>Remplacer la clé</button>
              <button type="button" className={styles.danger} onClick={() => setStep({ name: "revoke" })}>Révoquer le cadeau</button>
              <button type="button" className={styles.secondary} onClick={close}>Fermer</button>
            </div>
          </div>
        ) : null}
        {step.name === "replace" || step.name === "revoke" ? (
          <GiftConfirm<Changed>
            key={step.name}
            title={step.name === "replace" ? "Remplacer la clé" : "Révoquer ce cadeau"}
            terms={step.name === "replace" ? [
              "Une nouvelle clé sera affichée une seule fois.",
              "L’ancienne clé cessera aussitôt de fonctionner.",
              `La date limite ne change pas : ${formatDay(expiresAt)}.`,
            ] : [
              "La clé cessera aussitôt de fonctionner.",
              "Cette décision est définitive. Pour offrir à nouveau, créez un autre cadeau.",
            ]}
            fields={{ giftId, change: step.name }}
            label={step.name === "replace" ? "Remplacer la clé" : "Révoquer définitivement"}
            pendingLabel={step.name === "replace" ? "Remplacement en cours…" : "Révocation en cours…"}
            danger={step.name === "revoke"}
            action={changePremiumGiftAction}
            onDone={(outcome) => setStep(outcome.status === "replaced" ? { name: "key", rawKey: outcome.rawKey } : { name: "revoked" })}
            onClose={close}
            onPending={setPending}
          />
        ) : null}
        {step.name === "key" ? (
          <GiftKey
            title="Clé remplacée"
            rawKey={step.rawKey}
            note={`Utilisable une seule fois, jusqu’au ${formatDay(expiresAt)}. L’ancienne clé ne fonctionne plus.`}
            onClose={close}
          />
        ) : null}
        {step.name === "revoked" ? (
          <div className={styles.offer} role="status">
            <h2>Cadeau révoqué</h2>
            <p>Sa clé ne fonctionne plus.</p>
            <div className={styles.actions}><button type="button" onClick={close}>Fermer</button></div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
