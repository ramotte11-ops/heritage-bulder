"use client";

import { useState } from "react";
import { day, instant, money, rate, SALE_HOLD, SALE_STATUS } from "@/lib/partners/display";
import type { PartnerSaleAdmin, PartnerSettlementKind } from "@/lib/partners/types";
import { PartnerForm, type PartnerAction } from "./PartnerForm";
import styles from "./page.module.css";

const ENTRY: Readonly<Record<"commission" | "regularisation" | PartnerSettlementKind, string>> = {
  commission: "commission", regularisation: "régularisation", waiver: "renonciation", repayment: "remboursé par le partenaire",
};
const decidable = ({ status, hold }: PartnerSaleAdmin) => hold === "anomaly" || (status === "pending" && hold === null);

/**
 * INFLUENCE-01 — les ventes d'un partenaire. La validation est automatique à
 * l'échéance ; ici, l'exception : avancer, écarter ou rétablir, avec un motif.
 */
export function SalesDecisions({ partnerId, sales, action }: { partnerId: string; sales: PartnerSaleAdmin[]; action: PartnerAction }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string, on: boolean) => setSelected((current) => {
    const next = new Set(current);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const chosen = sales.filter(({ sale_id }) => selected.has(sale_id));
  const rejectable = chosen.some(({ rejected, status }) => !rejected && status !== "cancelled");
  const waiting = sales.filter((sale) => decidable(sale) && sale.validates_at === null);
  return (
    <PartnerForm action={action} hidden={{ partnerId }} onDone={() => setSelected(new Set())}
      buttons={[
        { label: "Valider la sélection", field: ["decision", "validate"], disabled: !chosen.some(decidable) },
        ...(chosen.some(({ rejected }) => rejected) ? [{ label: "Rétablir", field: ["decision", "restore"], tone: "secondary" } as const] : []),
        ...(rejectable ? [{ label: "Écarter", field: ["decision", "reject"], tone: "danger" } as const] : []),
      ]}>
      {waiting.length > 1 ? (
        <button type="button" className={styles.manage} onClick={() => setSelected(new Set(waiting.map(({ sale_id }) => sale_id)))}>Sélectionner les {waiting.length} ventes à valider</button>
      ) : null}
      <table className={styles.table} role="table">
        <thead role="rowgroup"><tr role="row">{["Vente", "Date", "Encaissé", "Base de commission", "Commission", "Statut"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}</tr></thead>
        <tbody role="rowgroup">
          {sales.map((sale) => (
            <tr role="row" key={sale.sale_id}>
              <td role="cell">
                <label className={styles.check}>
                  <input type="checkbox" name="saleIds" value={sale.sale_id} checked={selected.has(sale.sale_id)} onChange={(event) => toggle(sale.sale_id, event.target.checked)} />
                  {sale.reference}
                </label>
              </td>
              <td role="cell" data-label="Date"><span>{instant(sale.sold_at)}</span></td>
              <td role="cell" data-label="Encaissé"><span>{money(sale.collected_cents)}<small>remise {money(sale.discount_cents)}</small>
                {sale.refunded_cents > 0 ? <small>remboursé {money(sale.refunded_cents)}</small> : null}
                {sale.dispute_lost_cents > 0 ? <small>litige perdu {money(sale.dispute_lost_cents)}</small> : null}</span></td>
              <td role="cell" data-label="Base de commission"><span>{money(sale.eligible_cents)}<small>{sale.vat_source === "observed" ? "hors TVA relevée" : sale.vat_basis_points === 0 ? "franchise de TVA" : `hors TVA à ${rate(sale.vat_basis_points ?? 0)}`}</small></span></td>
              <td role="cell" data-label="Commission"><span><b>{money(sale.commission_cents)}</b><small>{rate(sale.commission_basis_points)}</small></span></td>
              <td role="cell" className={styles.state}>
                <span className={styles.badge} data-sale={sale.status}>{sale.rejected ? "Écartée" : SALE_STATUS[sale.status]}</span>
                {sale.status === "regularisation" ? <small>{money(-sale.due_cents)} à déduire du prochain versement</small> : null}
                {sale.hold ? <small>{SALE_HOLD[sale.hold]}</small> : null}
                {sale.status === "pending" && sale.hold === null && !sale.self_purchase && sale.validates_at ? <small>Validation automatique le {day(sale.validates_at.slice(0, 10))}</small> : null}
                {sale.validation_kind === "manual" && sale.validation_reason ? <small>Validée à la main : {sale.validation_reason}</small> : null}
                {sale.self_purchase ? <small>Achat du partenaire lui-même : à examiner, jamais validé seul</small> : null}
                {sale.reject_reason ? <small>Motif : {sale.reject_reason}</small> : null}
                {sale.entries.length > 1 || sale.entries.some(({ payout }) => payout) ? (
                  <details><summary>Mouvements</summary><ul>
                    {sale.entries.map((entry, index) => (
                      <li key={index}>{instant(entry.at)} : {ENTRY[entry.kind]} {money(entry.amount_cents)}
                        {entry.payout ? `, réglée le ${day(entry.payout.paid_on)} (${entry.payout.reference})` : ""}</li>
                    ))}
                  </ul></details>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {chosen.length > 0 ? (
        <label className={styles.field}>Motif de cette décision<input name="reason" maxLength={300} autoComplete="off" required /></label>
      ) : null}
    </PartnerForm>
  );
}
