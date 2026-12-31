import type { PartnerSaleAdmin, PartnerSettings, PartnerSheet, PartnersOverview, PartnerSpace, PartnerTotals } from "@/lib/partners/types";

/**
 * INFLUENCE-01 — jeu de DÉMONSTRATION, entièrement fictif, cohérent au centime :
 * 119 € moins 10 % font 107,10 € encaissés ; en franchise en base, 20 % de
 * commission font 21,42 €. Validation à trente jours, versement dès 50 €.
 */
const COMMISSION = 2_142;
const plusDays = (iso: string, count: number) => new Date(Date.parse(iso) + count * 86_400_000).toISOString();
const sale = (index: number, on: string, over: Partial<PartnerSaleAdmin> = {}): PartnerSaleAdmin => {
  const sold_at = `${on}T14:20:00.000Z`;
  const validated = over.status !== undefined && over.status !== "pending";
  return {
    sale_id: `00000000-0000-4000-8000-00000000000${index}`, order_id: `00000000-0000-4000-8000-00000000001${index}`,
    reference: `HP-DEMO-000${index}`, sold_at, list_cents: 11_900, discount_cents: 1_190, collected_cents: 10_710, refunded_cents: 0, dispute_lost_cents: 0, eligible_cents: 10_710,
    commission_basis_points: 2000, vat_source: "declared", vat_basis_points: 0, commission_cents: COMMISSION, due_cents: COMMISSION, status: "pending", hold: null,
    validates_at: plusDays(sold_at, 30), validated_at: validated ? plusDays(sold_at, 30) : null, validation_kind: validated ? "delay" : null, validation_reason: null,
    self_purchase: false, rejected: false, reject_reason: null,
    entries: [{ at: sold_at, kind: "commission", amount_cents: COMMISSION, payout: null }], ...over,
  };
};
const settled = { reference: "VIR-2026-11", paid_on: "2026-11-30" };
const paid = (index: number, on: string) => sale(index, on, { status: "paid", due_cents: 0, entries: [{ at: `${on}T14:20:00Z`, kind: "commission", amount_cents: COMMISSION, payout: settled }] });

const SALES: PartnerSaleAdmin[] = [
  sale(1, "2026-12-26"),
  sale(2, "2026-12-22", { hold: "refund" }),
  sale(3, "2026-11-28", { status: "validated" }),
  sale(4, "2026-11-24", { status: "validated" }),
  sale(5, "2026-11-21", { status: "validated" }),
  sale(6, "2026-11-18", { status: "validated", refunded_cents: 3_570, eligible_cents: 7_140, commission_cents: 1_428, due_cents: 1_428,
    entries: [{ at: "2026-11-18T14:20:00Z", kind: "commission", amount_cents: COMMISSION, payout: null }, { at: "2026-12-05T10:00:00Z", kind: "regularisation", amount_cents: -714, payout: null }] }),
  sale(7, "2026-10-20", { status: "regularisation", refunded_cents: 10_710, eligible_cents: 0, commission_cents: 0, due_cents: -COMMISSION,
    entries: [{ at: "2026-10-20T10:00:00Z", kind: "commission", amount_cents: COMMISSION, payout: settled }, { at: "2026-12-15T10:00:00Z", kind: "regularisation", amount_cents: -COMMISSION, payout: null }] }),
  paid(8, "2026-10-12"),
  paid(9, "2026-10-08"),
];

const ZERO: PartnerTotals = { sales: 0, cancelled_sales: 0, revenue_cents: 0, discount_cents: 0, pending_cents: 0, validated_cents: 0, deduction_cents: 0, balance_cents: 0, paid_cents: 0, waived_cents: 0, repaid_cents: 0 };
const TOTALS: PartnerTotals = { ...ZERO, sales: 9, revenue_cents: 82_110, discount_cents: 10_710, pending_cents: 4_284, validated_cents: 7_854, deduction_cents: 2_142, balance_cents: 5_712, paid_cents: 6_426 };
const PAYOUT = { paid_on: "2026-11-30", amount_cents: 6_426, reference: "VIR-2026-11" };

const spaceSale = (item: PartnerSaleAdmin): PartnerSpace["sales"][number] => ({
  reference: item.reference, sold_on: item.sold_at.slice(0, 10), eligible_cents: item.eligible_cents, commission_basis_points: 2000,
  commission_cents: item.commission_cents, status: item.status, hold: item.hold, due_cents: item.due_cents, vat_free: true,
  validates_on: item.status === "pending" ? item.validates_at!.slice(0, 10) : null,
  regularisations: item.entries.filter(({ kind }) => kind === "regularisation").map(({ at, amount_cents }) => ({ on: at.slice(0, 10), amount_cents })),
});

export const DEMO_SPACE: PartnerSpace = {
  partner: { display_name: "Camille Exemple", status: "active" },
  terms: { code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, since: "2026-10-01" },
  rules: { payout_threshold_cents: 5_000, validation_delay_days: 30, vat_basis_points: 0 },
  totals: TOTALS,
  sales: SALES.map(spaceSale),
  payouts: [{ ...PAYOUT, cancelled: false }],
  settlements: [],
};

/** Solde validé sous le seuil : reporté. */
export const DEMO_CARRIED_SPACE: PartnerSpace = {
  ...DEMO_SPACE,
  totals: { ...ZERO, sales: 3, pending_cents: COMMISSION, validated_cents: 2 * COMMISSION, balance_cents: 2 * COMMISSION },
  sales: [SALES[0]!, SALES[2]!, SALES[3]!].map(spaceSale),
  payouts: [],
};

export const DEMO_EMPTY_SPACE: PartnerSpace = {
  partner: { display_name: "Camille Exemple", status: "active" }, terms: DEMO_SPACE.terms, rules: DEMO_SPACE.rules, totals: ZERO, sales: [], payouts: [], settlements: [],
};

export const DEMO_SETTINGS: PartnerSettings = {
  default_discount_basis_points: 1000, default_commission_basis_points: 2000, validation_delay_days: 30, payout_threshold_cents: 5_000, referral_days: 90, max_discount_basis_points: 3000,
  planned_vat_basis_points: 0, payouts_open: true,
  vat_regimes: [{ rate_basis_points: 0, effective_from: "2026-10-01T09:00:00Z", confirmed_on: "2026-09-28", evidence: "Exemple de démonstration, aucune confirmation réelle" }],
};
/** L'état réel au moment de la recette : rien n'est confirmé, rien n'est ouvert. */
export const DEMO_UNCONFIRMED_SETTINGS: PartnerSettings = { ...DEMO_SETTINGS, payouts_open: false, vat_regimes: [] };

const ID = "00000000-0000-4000-8000-000000000101";
const row = (index: number, display_name: string, status: PartnersOverview["partners"][number]["status"], code: string, totals: PartnerTotals, over: Partial<PartnersOverview["partners"][number]> = {}) =>
  ({ id: ID.replace(/1$/, String(index)), display_name, status, code, has_access: true, business_verified: true, last_paid_on: null, totals, ...over });
const PARTNERS: PartnersOverview["partners"] = [
  row(1, "Camille Exemple", "active", "CAMILLE10", TOTALS, { last_paid_on: PAYOUT.paid_on }),
  row(2, "Atelier Démonstration", "draft", "ATELIER15", ZERO, { has_access: false, business_verified: false }),
  row(3, "Louis Fictif", "active", "LOUIS10", { ...ZERO, sales: 2, revenue_cents: 21_420, discount_cents: 2_380, validated_cents: 4_284, balance_cents: 4_284 }),
  row(4, "Inès Fictive", "active", "INES10", { ...ZERO, sales: 3, revenue_cents: 21_420, discount_cents: 3_570, deduction_cents: 2_142, balance_cents: -2_142, paid_cents: 6_426 }, { last_paid_on: "2026-10-31" }),
  row(5, "Noé Fictif", "closed", "NOE10", { ...ZERO, sales: 1, revenue_cents: 10_710, discount_cents: 1_190, validated_cents: 2_142, balance_cents: 2_142 }),
];
export const DEMO_OVERVIEW: PartnersOverview = {
  totals: { ...PARTNERS.reduce((sum, { totals }) => Object.fromEntries(Object.entries(sum).map(([name, value]) => [name, value + totals[name as keyof PartnerTotals]])) as unknown as PartnerTotals, ZERO), active_partners: 3 },
  to_reconcile: 0, codes_to_close: 0, partners: PARTNERS,
};

export const DEMO_SHEET: PartnerSheet = {
  partner: {
    id: ID, display_name: "Camille Exemple", contact_email: "camille@exemple.fr", legal_name: "Camille Exemple EI", established_in_france: true, business_id: "00000000000000",
    business_verified_at: "2026-09-30T09:00:00Z", business_evidence: "Annuaire des Entreprises (démonstration)", billing_address: "1 rue de l’Exemple, 75000 Paris", profile_url: null, internal_note: null,
    status: "active", code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, has_access: true, access_linked_at: "2026-10-02T09:00:00Z", created_at: "2026-09-29T09:00:00Z",
  },
  invitation: null,
  terms: [{ id: ID, version: 1, state: "active", code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, activated_at: "2026-10-01T10:00:00Z", retired_at: null, to_close: false }],
  totals: TOTALS,
  payable: [...SALES].reverse().filter(({ status }) => status === "validated" || status === "regularisation").map(({ sale_id, reference, sold_at, due_cents }) => ({ sale_id, reference, sold_on: sold_at.slice(0, 10), due_cents })),
  unsettled: [],
  settlements: [],
  sales: SALES,
  payouts: [{ id: ID, ...PAYOUT, note: null, recorded_at: "2026-11-30T17:00:00Z", cancelled_at: null, cancel_reason: null, recovered: false, sales: 3 }],
};

const DEBT: PartnerTotals = { ...ZERO, sales: 3, revenue_cents: 21_420, discount_cents: 3_570, deduction_cents: 2_142, balance_cents: -2_142, paid_cents: 6_426 };
/** Après un remboursement postérieur au versement : solde négatif. */
export const DEMO_DEBT_SHEET: PartnerSheet = { ...DEMO_SHEET, totals: DEBT, payable: DEMO_SHEET.payable.filter(({ due_cents }) => due_cents < 0), sales: SALES.slice(6) };
/** Fiche complète, pas encore vérifiée : activation verrouillée. */
export const DEMO_DRAFT_SHEET: PartnerSheet = {
  ...DEMO_SHEET, terms: [], totals: ZERO, payable: [], sales: [], payouts: [],
  partner: { ...DEMO_SHEET.partner, status: "draft", has_access: false, access_linked_at: null, business_verified_at: null, business_evidence: null },
};
