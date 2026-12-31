"use client";

import { useState } from "react";
import { day, money } from "@/lib/partners/display";
import type { PartnerSheet } from "@/lib/partners/types";
import { PartnerForm, type PartnerAction } from "./PartnerForm";
import styles from "./page.module.css";

/**
 * INFLUENCE-01 — enregistrer un virement DÉJÀ effectué par la fondatrice.
 * L'application ne verse rien. `requestId` identifie cet enregistrement : un
 * double envoi, ou une réponse perdue puis rejouée, n'en crée qu'un.
 */
export function PayoutForm({ partnerId, payable, today, action }: { partnerId: string; payable: PartnerSheet["payable"]; today: string; action: PartnerAction }) {
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const total = payable.filter(({ sale_id }) => !excluded.has(sale_id)).reduce((sum, { due_cents }) => sum + due_cents, 0);
  return (
    <PartnerForm action={action} hidden={{ partnerId, requestId }} onDone={() => { setRequestId(crypto.randomUUID()); setExcluded(new Set()); }}
      buttons={[{ label: "Enregistrer ce versement", disabled: total <= 0 }]}>
      <fieldset className={styles.choices}>
        <legend>Commissions réglées par ce virement</legend>
        {payable.map(({ sale_id, reference, sold_on, due_cents }) => (
          <label key={sale_id} className={styles.check}>
            <input type="checkbox" name="saleIds" value={sale_id} checked={!excluded.has(sale_id)} onChange={(event) => setExcluded((current) => {
              const next = new Set(current);
              if (event.target.checked) next.delete(sale_id); else next.add(sale_id);
              return next;
            })} />
            <span>{reference}, {day(sold_on)}</span><b>{money(due_cents)}</b>
          </label>
        ))}
        <p className={styles.total}><span>Montant dû pour cette sélection</span><b>{money(total)}</b></p>
      </fieldset>
      {total <= 0 ? <p className={styles.muted}>Les déductions dépassent les commissions : il n’y a rien à virer pour cette sélection.</p> : (
        <div className={styles.grid}>
          <label className={styles.field}>Montant viré (€)<input key={total} name="amount" inputMode="decimal" defaultValue={(total / 100).toFixed(2).replace(".", ",")} required /></label>
          <label className={styles.field}>Date du virement<input name="paidOn" type="date" max={today} defaultValue={today} required /></label>
          <label className={styles.field}>Référence ou justificatif<input name="reference" maxLength={120} autoComplete="off" required /></label>
          <label className={styles.field}>Note (facultatif)<input name="note" maxLength={300} autoComplete="off" /></label>
        </div>
      )}
      <p className={styles.muted}>Effectuez d’abord le virement depuis votre banque. N’inscrivez jamais de coordonnées bancaires ici.</p>
    </PartnerForm>
  );
}
