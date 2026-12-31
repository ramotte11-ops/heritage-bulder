"use client";

import { useState } from "react";
import { day, instant, money, rate, SALE_STATUS } from "@/lib/partners/display";
import type { PartnerSaleAdmin } from "@/lib/partners/types";
import { PartnerForm, type PartnerAction } from "./PartnerForm";
import styles from "./page.module.css";

/** INFLUENCE-01 — les ventes d'un partenaire, et la décision sur celles qui l'attendent. */
export function SalesDecisions({ partnerId, sales, action }: { partnerId: string; sales: PartnerSaleAdmin[]; action: PartnerAction }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string, on: boolean) => setSelected((current) => {
    const next = new Set(current);
    if (on) next.add(id); else next.delete(id);
    return next;
  });
  const chosen = sales.filter(({ sale_id }) => selected.has(sale_id));
  const rejectable = chosen.some(({ rejected, status }) => !rejected && status !== "cancelled");
  const waiting = sales.filter((sale) => sale.status === "pending" && !sale.on_hold);
  return (
    <PartnerForm action={action} hidden={{ partnerId }} onDone={() => setSelected(new Set())}
      buttons={[
        { label: "Valider la sélection", field: ["decision", "validate"], disabled: !chosen.some(({ status }) => status === "pending") },
        ...(chosen.some(({ rejected }) => rejected) ? [{ label: "Rétablir", field: ["decision", "restore"], tone: "secondary" } as const] : []),
        ...(rejectable ? [{ label: "Écarter", field: ["decision", "reject"], tone: "danger" } as const] : []),
      ]}>
      {waiting.length > 1 ? (
        <button type="button" className={styles.manage} onClick={() => setSelected(new Set(waiting.map(({ sale_id }) => sale_id)))}>Sélectionner les {waiting.length} ventes à valider</button>
      ) : null}
      <table className={styles.table} role="table">
        <thead role="rowgroup"><tr role="row">{["Vente", "Date", "Encaissé TTC", "Retenu HT", "Commission", "Statut"].map((title) => <th key={title} role="columnheader" scope="col">{title}</th>)}</tr></thead>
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
              <td role="cell" data-label="Encaissé TTC"><span>{money(sale.collected_cents)}<small>remise {money(sale.discount_cents)}</small>
                {sale.refunded_cents > 0 ? <small>remboursé {money(sale.refunded_cents)}</small> : null}
                {sale.dispute_lost_cents > 0 ? <small>litige perdu {money(sale.dispute_lost_cents)}</small> : null}</span></td>
              <td role="cell" data-label="Retenu HT"><span>{money(sale.eligible_cents)}<small>{sale.vat_source === "observed" ? "TVA relevée" : `régime ${rate(sale.vat_basis_points ?? 0)}`}</small></span></td>
              <td role="cell" data-label="Commission"><span><b>{money(sale.commission_cents)}</b><small>{rate(sale.commission_basis_points)}</small></span></td>
              <td role="cell" className={styles.state}>
                <span className={styles.badge} data-sale={sale.status}>{sale.rejected ? "Écartée" : SALE_STATUS[sale.status]}</span>
                {sale.status === "regularisation" ? <small>{money(-sale.due_cents)} à déduire du prochain versement</small> : null}
                {sale.on_hold ? <small>Remboursement ou contestation en cours</small> : null}
                {sale.self_purchase ? <small>Achat effectué par le partenaire lui-même</small> : null}
                {sale.reject_reason ? <small>Motif : {sale.reject_reason}</small> : null}
                {sale.entries.length > 1 || sale.entries.some(({ payout }) => payout) ? (
                  <details><summary>Mouvements</summary><ul>
                    {sale.entries.map((entry, index) => (
                      <li key={index}>{instant(entry.at)} : {entry.kind === "commission" ? "commission" : "régularisation"} {money(entry.amount_cents)}
                        {entry.payout ? `, réglée le ${day(entry.payout.paid_on)} (${entry.payout.reference})` : ", à régler"}</li>
                    ))}
                  </ul></details>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rejectable ? (
        <label className={styles.field}>Motif, seulement pour écarter une vente<input name="reason" maxLength={300} autoComplete="off" /></label>
      ) : null}
    </PartnerForm>
  );
}
