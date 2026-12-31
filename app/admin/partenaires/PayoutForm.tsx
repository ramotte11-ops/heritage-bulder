"use client";

import { useState } from "react";
import { day, money } from "@/lib/partners/display";
import type { PartnerPayable, PartnerPayout } from "@/lib/partners/types";
import { PartnerForm, type PartnerAction } from "./PartnerForm";
import styles from "./page.module.css";

/**
 * INFLUENCE-01 — enregistrer un virement DÉJÀ effectué par la fondatrice.
 * L'application ne verse rien. `requestId` identifie cet enregistrement : un
 * double envoi, ou une réponse perdue puis rejouée, n'en crée qu'un.
 *
 * `recovered` : ancien virement ressaisi depuis le relevé bancaire après une
 * restauration. Aucune vente n'est cochée d'avance, et le montant est celui du
 * relevé : la base refuse ce que les ventes choisies ne peuvent pas expliquer.
 */
export function PayoutForm({ partnerId, payable, threshold, last, today, recovered = false, action }: {
  partnerId: string;
  payable: readonly PartnerPayable[];
  /** 0 en fin de partenariat : le solde positif est dû quel que soit son montant. */
  threshold: number;
  last: PartnerPayout | null;
  today: string;
  recovered?: boolean;
  action: PartnerAction;
}) {
  // Cases modifiées par rapport au départ : tout est coché pour un versement, rien pour une ressaisie.
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set());
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  // Une déduction ne se décoche pas : la base l'applique toujours au prochain versement.
  const fixed = (due: number) => !recovered && due < 0;
  const taken = ({ sale_id, due_cents }: PartnerPayable) => fixed(due_cents) || flipped.has(sale_id) === recovered;
  const selection = payable.filter(taken);
  const total = selection.reduce((sum, { due_cents }) => sum + due_cents, 0);
  const below = !recovered && total > 0 && total < threshold;
  const open = recovered ? selection.length > 0 : total > 0 && !below;
  return (
    <PartnerForm action={action} hidden={{ partnerId, requestId, ...(recovered ? { recovered: "yes" } : {}) }} onDone={() => { setRequestId(crypto.randomUUID()); setFlipped(new Set()); }}
      buttons={[{ label: recovered ? "Ressaisir ce virement" : "Enregistrer ce versement", disabled: !open }]}>
      <fieldset className={styles.choices}>
        <legend>{recovered ? "Ventes réglées par cet ancien virement" : "Commissions réglées par ce virement"}</legend>
        {payable.map((item) => fixed(item.due_cents) ? (
          <p key={item.sale_id} className={styles.check}><span>{item.reference}, {day(item.sold_on)}, déduction</span><b>{money(item.due_cents)}</b></p>
        ) : (
          <label key={item.sale_id} className={styles.check}>
            <input type="checkbox" name="saleIds" value={item.sale_id} checked={taken(item)} onChange={() => setFlipped((current) => {
              const next = new Set(current);
              if (!next.delete(item.sale_id)) next.add(item.sale_id);
              return next;
            })} />
            <span>{item.reference}, {day(item.sold_on)}</span><b>{money(item.due_cents)}</b>
          </label>
        ))}
        <p className={styles.total}><span>{recovered ? "Commissions actuelles de cette sélection" : "Montant dû pour cette sélection"}</span><b>{money(total)}</b></p>
      </fieldset>
      {!recovered && total <= 0 ? <p className={styles.muted}>Il n’y a rien à virer pour cette sélection.</p> : null}
      {below ? <p className={styles.muted}>Versement possible à partir de {money(threshold)}. Il manque {money(threshold - total)} : le solde est reporté au mois suivant.</p> : null}
      {open ? (
        <>
          <div className={styles.grid}>
            <label className={styles.field}>Montant viré (€)<input key={recovered ? "recovered" : total} name="amount" inputMode="decimal" defaultValue={recovered ? "" : (total / 100).toFixed(2).replace(".", ",")} required /></label>
            <label className={styles.field}>Date du virement<input name="paidOn" type="date" max={today} defaultValue={recovered ? "" : today} required /></label>
            <label className={styles.field}>Référence ou justificatif<input name="reference" maxLength={120} autoComplete="off" required /></label>
            <label className={styles.field}>Note (facultatif)<input name="note" maxLength={300} autoComplete="off" /></label>
          </div>
          <label className={styles.check}><input key={requestId} type="checkbox" name="statement" value="yes" required />
            <span>{recovered ? "Ce virement figure sur mon relevé bancaire, à cette date et pour ce montant."
              : last ? `J’ai comparé avec mon relevé bancaire : avant celui-ci, le dernier virement à ce partenaire est bien celui de ${money(last.amount_cents)} du ${day(last.paid_on)} (${last.reference}).`
                : "J’ai comparé avec mon relevé bancaire : aucun autre virement n’a jamais été fait à ce partenaire."}</span></label>
        </>
      ) : null}
      <p className={styles.muted}>{recovered ? "À utiliser seulement si un virement déjà parti a disparu d’ici après une restauration." : "Effectuez d’abord le virement depuis votre banque. N’inscrivez jamais de coordonnées bancaires ici."}</p>
    </PartnerForm>
  );
}
