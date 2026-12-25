"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CreateGiftOutcome } from "@/lib/admin/premium-gifts";
import { formatDay } from "../_components/format-date";
import { offerPremiumGiftAction } from "./actions";
import { GiftConfirm, GiftKey } from "./GiftSteps";
import styles from "./page.module.css";

type Created = Extract<CreateGiftOutcome, { rawKey: string }>;
type Step =
  | { name: "idle" }
  /** One request, one identifier: a second click or a retry repeats the same one. */
  | { name: "confirm"; operationId: string }
  | { name: "done"; gift: Created };

/** Mission 12-C.5 — one gift at a time, after an explicit confirmation. */
export function OfferGift({ open, months }: { open: boolean; months: number }) {
  const router = useRouter();
  const [step, setStep] = useState<Step>({ name: "idle" });

  const close = () => {
    setStep({ name: "idle" });
    router.refresh();
  };

  if (step.name === "done") {
    return (
      <GiftKey
        title="Cadeau créé"
        rawKey={step.gift.rawKey}
        note={`Utilisable une seule fois, jusqu’au ${formatDay(step.gift.expiresAt)}. La personne la saisit dans la page d’activation de HERITAGE.`}
        onClose={close}
      />
    );
  }

  if (step.name === "confirm") {
    return (
      <GiftConfirm<Created>
        title="Confirmer ce cadeau"
        terms={[
          "Un hommage Premium offert, sans paiement et sans vente enregistrée.",
          `Une clé utilisable une seule fois, pendant ${months} mois.`,
          "Tant qu’il n’est pas utilisé, vous pourrez remplacer sa clé ou le révoquer depuis l’historique.",
        ]}
        fields={{ operationId: step.operationId }}
        label="Créer le cadeau"
        pendingLabel="Création en cours…"
        action={offerPremiumGiftAction}
        onDone={(gift) => setStep({ name: "done", gift })}
        onClose={close}
      />
    );
  }

  return (
    <div className={styles.offer}>
      <h2>Offrir un hommage</h2>
      {open ? (
        <>
          <p>Créez une clé qui donne un hommage Premium, sans paiement. Vous la remettez vous-même à la personne de votre choix.</p>
          <div className={styles.actions}>
            <button type="button" onClick={() => setStep({ name: "confirm", operationId: crypto.randomUUID() })}>Offrir un hommage</button>
          </div>
        </>
      ) : (
        <>
          <p><strong>La création de cadeaux est momentanément indisponible.</strong></p>
          <p className={styles.muted}>
            Le registre qui protège les clés n’est pas accessible en ce moment. Sans lui, aucune clé n’est créée ni modifiée. L’historique reste consultable.
          </p>
        </>
      )}
    </div>
  );
}
