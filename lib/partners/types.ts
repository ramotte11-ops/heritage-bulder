/** INFLUENCE-01 — formes rendues par la base (fonctions `*partner*_v1`). Types purs, aucun import. */

export type PartnerStatus = "draft" | "active" | "suspended" | "closed";
/** Pourquoi une commission attend : contestation, remboursement en cours, anomalie commerciale à examiner. */
export type PartnerSaleHold = "dispute" | "refund" | "anomaly";
export type PartnerSaleStatus = "pending" | "validated" | "paid" | "regularisation" | "cancelled";

export interface PartnerSettings {
  default_discount_basis_points: number;
  default_commission_basis_points: number;
  /** null : validation manuelle seulement. */
  validation_delay_days: number | null;
  /** Solde net à partir duquel un versement est enregistrable ; sans objet en fin de partenariat. */
  payout_threshold_cents: number;
  referral_days: number;
  max_discount_basis_points: number;
  /** Régime ENVISAGÉ (0 : franchise en base). Il n'autorise rien : seule une confirmation enregistrée ouvre l'activation. */
  planned_vat_basis_points: number;
  /** false : reprise à rapprocher avant tout versement. */
  payouts_open: boolean;
  /** Confirmations fiscales enregistrées, la plus récente d'abord. */
  vat_regimes: { rate_basis_points: number; effective_from: string; confirmed_on: string; evidence: string }[];
}
export type PartnerSettingsInput = Pick<PartnerSettings, "default_discount_basis_points" | "default_commission_basis_points" | "validation_delay_days" | "payout_threshold_cents" | "referral_days">;

export interface PartnerTotals {
  sales: number;
  cancelled_sales: number;
  revenue_cents: number;
  discount_cents: number;
  pending_cents: number;
  validated_cents: number;
  deduction_cents: number;
  balance_cents: number;
  paid_cents: number;
  waived_cents: number;
  repaid_cents: number;
}

/** Ce que voit un partenaire : ni famille, ni hommage, ni commande, ni chiffre d'affaires global. */
export interface PartnerSpace {
  partner: { display_name: string; status: PartnerStatus };
  terms: { code: string; discount_basis_points: number; commission_basis_points: number; since: string } | null;
  /** `vat_basis_points` null : aucun régime confirmé. */
  rules: { payout_threshold_cents: number; validation_delay_days: number | null; vat_basis_points: number | null };
  totals: Omit<PartnerTotals, "revenue_cents" | "discount_cents">;
  sales: {
    reference: string;
    sold_on: string;
    eligible_cents: number;
    commission_basis_points: number;
    commission_cents: number;
    status: PartnerSaleStatus;
    hold: PartnerSaleHold | null;
    /** Jour de validation prévu ; null : décision de HERITAGE attendue, ou vente déjà validée. */
    validates_on: string | null;
    /** null : TVA relevée sur le paiement lui-même. */
    vat_free: boolean | null;
    due_cents: number;
    regularisations: { on: string; amount_cents: number }[];
  }[];
  payouts: { paid_on: string; amount_cents: number; reference: string; cancelled: boolean }[];
  settlements: { on: string; kind: PartnerSettlementKind; amount_cents: number }[];
}

/** Extinction d'un solde négatif : renonciation de HERITAGE, ou somme rendue par le partenaire. */
export type PartnerSettlementKind = "waiver" | "repayment";

export interface PartnersOverview {
  totals: PartnerTotals & { active_partners: number };
  to_reconcile: number;
  codes_to_close: number;
  partners: { id: string; display_name: string; status: PartnerStatus; code: string; has_access: boolean; business_verified: boolean; last_paid_on: string | null; totals: PartnerTotals }[];
}

export interface PartnerRecord {
  id: string;
  display_name: string;
  contact_email: string;
  legal_name: string | null;
  established_in_france: boolean;
  business_id: string | null;
  business_verified_at: string | null;
  business_evidence: string | null;
  billing_address: string | null;
  profile_url: string | null;
  internal_note: string | null;
  status: PartnerStatus;
  code: string;
  discount_basis_points: number;
  commission_basis_points: number;
  has_access: boolean;
  access_linked_at: string | null;
  created_at: string;
}

export interface PartnerTermsVersion {
  id: string;
  version: number;
  state: "preparing" | "active" | "retired" | "abandoned";
  code: string;
  discount_basis_points: number;
  commission_basis_points: number;
  activated_at: string | null;
  retired_at: string | null;
  to_close: boolean;
}

export interface PartnerSaleAdmin {
  sale_id: string;
  order_id: string;
  reference: string;
  sold_at: string;
  list_cents: number;
  discount_cents: number;
  collected_cents: number;
  refunded_cents: number;
  dispute_lost_cents: number;
  eligible_cents: number;
  commission_basis_points: number;
  vat_source: "observed" | "declared";
  vat_basis_points: number | null;
  commission_cents: number;
  due_cents: number;
  status: PartnerSaleStatus;
  hold: PartnerSaleHold | null;
  validates_at: string | null;
  validated_at: string | null;
  validation_kind: "delay" | "manual" | null;
  validation_reason: string | null;
  self_purchase: boolean;
  rejected: boolean;
  reject_reason: string | null;
  entries: { at: string; kind: "commission" | "regularisation" | PartnerSettlementKind; amount_cents: number; payout: { reference: string; paid_on: string } | null }[];
}

export interface PartnerPayout {
  id: string;
  paid_on: string;
  amount_cents: number;
  reference: string;
  note: string | null;
  recorded_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
  /** Ancien virement ressaisi après une restauration. */
  recovered: boolean;
  sales: number;
}

export interface PartnerPayable { sale_id: string; reference: string; sold_on: string; due_cents: number }

export interface PartnerSheet {
  partner: PartnerRecord;
  invitation: { expires_at: string; expired: boolean } | null;
  terms: PartnerTermsVersion[];
  totals: PartnerTotals;
  payable: PartnerPayable[];
  unsettled: PartnerPayable[];
  settlements: { recorded_at: string; kind: PartnerSettlementKind; amount_cents: number; reason: string }[];
  sales: PartnerSaleAdmin[];
  payouts: PartnerPayout[];
}

export interface PartnerExport {
  entries: {
    on: string; partner: string; legal_name: string | null; business_id: string | null; reference: string; sold_on: string; kind: string; collected_cents: number;
    net_gross_cents: number; net_excl_tax_cents: number; vat_source: string; vat_basis_points: number | null;
    commission_basis_points: number; amount_cents: number; payout_reference: string | null; paid_on: string | null;
  }[];
  payouts: { paid_on: string; partner: string; legal_name: string | null; business_id: string | null; recovered: boolean; reference: string; amount_cents: number; cancelled_on: string | null; cancel_reason: string | null }[];
}

export interface PartnerInput {
  display_name: string;
  contact_email: string;
  established_in_france: boolean;
  legal_name?: string;
  business_id?: string;
  billing_address?: string;
  profile_url?: string;
  internal_note?: string;
  code: string;
  discount_basis_points: number;
  commission_basis_points: number;
}
