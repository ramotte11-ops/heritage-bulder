import { rate, shortDay } from "./display";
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

const NATURE: Readonly<Record<string, string>> = {
  commission: "Commission", regularisation: "Régularisation", waiver: "Renonciation", repayment: "Remboursement du partenaire",
};
/** Le régime figé sur la vente, jamais celui du jour de l'export. */
const vat = (source: string, basisPoints: number | null): string =>
  source === "observed" ? "TVA relevée sur le paiement" : basisPoints === 0 ? "Franchise en base, TVA non applicable" : `TVA au taux de ${rate(basisPoints ?? 0)}`;
const date = (iso: string | null) => (iso === null ? null : shortDay(iso));

export function accountingCsv(data: PartnerExport): string {
  const entries = data.entries.map((entry) => line([
    NATURE[entry.kind] ?? entry.kind, date(entry.on), entry.partner, entry.legal_name, entry.business_id, entry.reference, date(entry.sold_on),
    amount(entry.collected_cents), amount(entry.net_gross_cents), amount(entry.net_excl_tax_cents),
    vat(entry.vat_source, entry.vat_basis_points),
    rate(entry.commission_basis_points), amount(entry.amount_cents), entry.payout_reference, date(entry.paid_on),
  ]));
  const payouts = data.payouts.map((payout) => line([
    payout.cancelled_on !== null ? "Versement annulé" : payout.recovered ? "Versement ressaisi" : "Versement", date(payout.paid_on), payout.partner, payout.legal_name, payout.business_id,
    null, null, null, null, null, payout.cancelled_on === null ? null : `Annulé le ${shortDay(payout.cancelled_on)} : ${payout.cancel_reason ?? ""}`, null,
    amount(payout.cancelled_on === null ? -payout.amount_cents : 0), payout.reference, date(payout.paid_on),
  ]));
  const headings = ["Nature", "Date", "Partenaire", "Raison sociale", "SIRET ou numéro d’entreprise", "Référence de vente", "Date de vente", "Montant encaissé (€)", "Net après remboursements (€)", "Base de commission hors TVA (€)",
    "Régime de TVA", "Taux de commission", "Montant (€)", "Référence du versement", "Date du versement"];
  return `\uFEFF${[line(headings), ...entries, ...payouts].join("\r\n")}\r\n`;
}

