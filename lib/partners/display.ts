import type { PartnerSaleHold, PartnerSaleStatus, PartnerStatus } from "./types";

/** INFLUENCE-01 — mise en forme FR partagée par l'espace partenaire et l'administration. Pur. */
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const days = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const instants = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });

export const money = (cents: number): string => euros.format(cents / 100);
/** « 2026-12-31 » → « 31 déc. 2026 » : une date de calendrier, sans fuseau. */
export const day = (iso: string): string => days.format(new Date(`${iso}T00:00:00Z`));
/** « 2026-12-31 » → « 31/12/2026 » : export comptable. */
export const shortDay = (iso: string): string => iso.split("-").reverse().join("/");
export const instant = (iso: string): string => instants.format(new Date(iso));
export const rate = (basisPoints: number): string => `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(basisPoints / 100)} %`;

export const SALE_STATUS: Readonly<Record<PartnerSaleStatus, string>> = {
  pending: "En attente",
  validated: "Validée",
  paid: "Versée",
  regularisation: "À régulariser",
  cancelled: "Annulée",
};

/** Ce qui retient une commission, dit de la même façon des deux côtés. */
export const SALE_HOLD: Readonly<Record<PartnerSaleHold, string>> = {
  dispute: "Paiement contesté : décision de la banque attendue",
  refund: "Remboursement en cours de traitement",
  anomaly: "Vérification du paiement en cours par HERITAGE",
};

export const PARTNER_STATUS: Readonly<Record<PartnerStatus, string>> = {
  draft: "En préparation",
  active: "Actif",
  suspended: "Suspendu",
  closed: "Terminé",
};
