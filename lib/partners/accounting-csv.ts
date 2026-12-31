import { rate } from "./display";
import type { PartnerExport } from "./types";

/**
 * INFLUENCE-01 — l'export comptable. Pur. Séparateur « ; », virgule décimale
 * et marque UTF-8 : le fichier s'ouvre tel quel dans un tableur français. Une
 * cellule de texte qui ressemble à une formule est neutralisée.
 */
export function csvCell(value: string | number | null): string {
  if (value === null) return "";
  const raw = String(value);
  const safe = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[";\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Un montant est un nombre : jamais protégé par une apostrophe, même négatif. */
const amount = (cents: number | null) => ({ amount: cents === null ? "" : (cents / 100).toFixed(2).replace(".", ",") });
type Cell = string | number | null | { amount: string };
const line = (cells: readonly Cell[]) => cells.map((cell) => (cell !== null && typeof cell === "object" ? cell.amount : csvCell(cell))).join(";");

export function accountingCsv(data: PartnerExport): string {
  const entries = data.entries.map((entry) => line([
    entry.kind === "commission" ? "Commission" : "Régularisation", entry.on, entry.partner, entry.legal_name, entry.reference, entry.sold_on,
    amount(entry.collected_cents), amount(entry.net_gross_cents), amount(entry.net_excl_tax_cents),
    entry.vat_source === "observed" ? "TVA relevée sur le paiement" : `Régime déclaré : ${rate(entry.vat_basis_points ?? 0)}`,
    rate(entry.commission_basis_points), amount(entry.amount_cents), entry.payout_reference, entry.paid_on,
  ]));
  const payouts = data.payouts.map((payout) => line([
    payout.cancelled_on === null ? "Versement" : "Versement annulé", payout.paid_on, payout.partner, payout.legal_name, null, null, null, null, null,
    payout.cancelled_on === null ? null : `Annulé le ${payout.cancelled_on} : ${payout.cancel_reason ?? ""}`, null,
    amount(payout.cancelled_on === null ? -payout.amount_cents : 0), payout.reference, payout.paid_on,
  ]));
  const headings = ["Nature", "Date", "Partenaire", "Raison sociale", "Référence de vente", "Date de vente", "Encaissé TTC", "TTC net retenu", "HT net retenu",
    "TVA", "Taux de commission", "Montant (€)", "Référence du versement", "Date du versement"];
  return `\uFEFF${[line(headings), ...entries, ...payouts].join("\r\n")}\r\n`;
}

