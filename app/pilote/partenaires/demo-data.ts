import type { PartnerSaleAdmin, PartnerSettings, PartnerSheet, PartnersOverview, PartnerSpace, PartnerTotals } from "@/lib/partners/types";

/** INFLUENCE-01 — jeu de DÉMONSTRATION, entièrement fictif, cohérent au centime (119 €, −10 %, 20 % du HT). */
const sale = (index: number, over: Partial<PartnerSaleAdmin>): PartnerSaleAdmin => ({
  sale_id: `00000000-0000-4000-8000-00000000000${index}`, order_id: `00000000-0000-4000-8000-00000000001${index}`,
  reference: `HP-DEMO-000${index}`, sold_at: `2026-12-${String(30 - index * 4).padStart(2, "0")}T14:20:00Z`,
  list_cents: 11_900, discount_cents: 1_190, collected_cents: 10_710, refunded_cents: 0, dispute_lost_cents: 0, eligible_cents: 8_925,
  commission_basis_points: 2000, vat_source: "observed", vat_basis_points: null, commission_cents: 1_785, due_cents: 1_785, status: "pending",
  on_hold: false, validated_at: null, self_purchase: false, rejected: false, reject_reason: null,
  entries: [{ at: "2026-12-26T14:20:00Z", kind: "commission", amount_cents: 1_785, payout: null }], ...over,
});
const settled = { reference: "VIR-2026-11", paid_on: "2026-11-30" };

const SALES: PartnerSaleAdmin[] = [
  sale(1, {}),
  sale(2, { on_hold: true }),
  sale(3, { status: "validated", validated_at: "2026-12-28T09:00:00Z" }),
  sale(4, { status: "validated", validated_at: "2026-12-28T09:00:00Z", collected_cents: 10_710, refunded_cents: 3_570, eligible_cents: 5_950, commission_cents: 1_190, due_cents: 1_190,
    entries: [{ at: "2026-12-14T14:20:00Z", kind: "commission", amount_cents: 1_785, payout: null }, { at: "2026-12-20T10:00:00Z", kind: "regularisation", amount_cents: -595, payout: null }] }),
  sale(5, { sold_at: "2026-11-18T10:00:00Z", status: "regularisation", refunded_cents: 10_710, eligible_cents: 0, commission_cents: 0, due_cents: -1_785,
    entries: [{ at: "2026-11-18T10:00:00Z", kind: "commission", amount_cents: 1_785, payout: settled }, { at: "2026-12-15T10:00:00Z", kind: "regularisation", amount_cents: -1_785, payout: null }] }),
  sale(6, { sold_at: "2026-11-09T10:00:00Z", status: "paid", due_cents: 0, entries: [{ at: "2026-11-09T10:00:00Z", kind: "commission", amount_cents: 1_785, payout: settled }] }),
];

const TOTALS: PartnerTotals = {
  sales: 6, cancelled_sales: 0, revenue_cents: 49_980, discount_cents: 7_140, pending_cents: 3_570, validated_cents: 2_975,
  deduction_cents: 1_785, balance_cents: 1_190, paid_cents: 3_570,
};
const ZERO: PartnerTotals = { sales: 0, cancelled_sales: 0, revenue_cents: 0, discount_cents: 0, pending_cents: 0, validated_cents: 0, deduction_cents: 0, balance_cents: 0, paid_cents: 0 };
const PAYOUT = { paid_on: "2026-11-30", amount_cents: 3_570, reference: "VIR-2026-11" };

export const DEMO_SPACE: PartnerSpace = {
  partner: { display_name: "Camille Exemple", status: "active" },
  terms: { code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, since: "2026-11-01" },
  totals: TOTALS,
  sales: SALES.map((item) => ({
    reference: item.reference, sold_on: item.sold_at.slice(0, 10), eligible_cents: item.eligible_cents, commission_basis_points: 2000,
    commission_cents: item.commission_cents, status: item.status, on_hold: item.on_hold, due_cents: item.due_cents,
    regularisations: item.entries.filter(({ kind }) => kind === "regularisation").map(({ at, amount_cents }) => ({ on: at.slice(0, 10), amount_cents })),
  })),
  payouts: [{ ...PAYOUT, cancelled: false }],
};

export const DEMO_EMPTY_SPACE: PartnerSpace = {
  partner: { display_name: "Camille Exemple", status: "active" }, terms: DEMO_SPACE.terms, totals: ZERO, sales: [], payouts: [],
};

export const DEMO_SETTINGS: PartnerSettings = {
  default_discount_basis_points: 1000, default_commission_basis_points: 2000, validation_delay_days: null, referral_days: 90, max_discount_basis_points: 3000,
  vat_regimes: [{ rate_basis_points: 2000, effective_from: "2026-11-01T09:00:00Z", note: "Exemple de démonstration" }],
};

const ID = "00000000-0000-4000-8000-000000000101";
export const DEMO_OVERVIEW: PartnersOverview = {
  totals: { ...TOTALS, active_partners: 1 }, to_reconcile: 0, codes_to_close: 0,
  partners: [
    { id: ID, display_name: "Camille Exemple", status: "active", code: "CAMILLE10", has_access: true, totals: TOTALS },
    { id: ID.replace(/1$/, "2"), display_name: "Atelier Démonstration", status: "draft", code: "ATELIER15", has_access: false, totals: ZERO },
    { id: ID.replace(/1$/, "3"), display_name: "Louis Fictif", status: "suspended", code: "LOUIS10", has_access: true, totals: ZERO },
  ],
};

export const DEMO_SHEET: PartnerSheet = {
  partner: {
    id: ID, display_name: "Camille Exemple", contact_email: "camille@exemple.fr", legal_name: null, business_id: null, billing_address: null, profile_url: null, internal_note: null,
    status: "active", code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, has_access: true, access_linked_at: "2026-11-02T09:00:00Z", created_at: "2026-11-01T09:00:00Z",
  },
  invitation: null,
  terms: [{ id: ID, version: 1, state: "active", code: "CAMILLE10", discount_basis_points: 1000, commission_basis_points: 2000, activated_at: "2026-11-01T10:00:00Z", retired_at: null, to_close: false }],
  totals: TOTALS,
  payable: SALES.filter(({ status }) => status === "validated" || status === "regularisation").map(({ sale_id, reference, sold_at, due_cents }) => ({ sale_id, reference, sold_on: sold_at.slice(0, 10), due_cents })),
  sales: SALES,
  payouts: [{ id: ID, ...PAYOUT, note: null, recorded_at: "2026-11-30T17:00:00Z", cancelled_at: null, cancel_reason: null, sales: 2 }],
};
