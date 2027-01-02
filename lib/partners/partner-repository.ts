import type { SupabaseClient } from "@supabase/supabase-js";
import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";
import type { PartnerExport, PartnerInput, PartnerSettings, PartnerSettingsInput, PartnerSettlementKind, PartnerSheet, PartnerSpace, PartnersOverview } from "./types";

/**
 * SERVER ONLY. INFLUENCE-01 — l'unique passage vers les fonctions SQL du
 * programme de partenariats (service_role). Il n'autorise rien : l'appelant
 * a déjà établi qui demande (administration, famille ou partenaire).
 */
type Json = Record<string, unknown>;
export type Refused<R extends string = string> = { outcome: "refused"; reason: R };

export class PartnerRepositoryError extends Error {
  readonly code: "invalid" | "environment" | "unavailable";
  constructor(code: PartnerRepositoryError["code"], operation: string) {
    super(`partner repository ${operation} failed: ${code}`);
    this.code = code;
    this.name = "PartnerRepositoryError";
  }
}

export interface PreparedTerms {
  outcome: "prepared";
  terms_id: string;
  partner_id: string;
  coupon_id: string;
  code: string;
  discount_basis_points: number;
  commission_basis_points: number;
  replaces: { terms_id: string; promotion_code_id: string } | null;
}

export interface PromotionToClose {
  terms_id: string;
  coupon_id: string;
  promotion_code_id: string | null;
}

export interface PartnerOffer {
  code: string;
  source: "link" | "code";
  discount_basis_points: number;
  display_name: string;
}

export type SaleDecision = "validate" | "reject" | "restore";
export type PayoutResult =
  | { outcome: "recorded"; payout_id: string; replayed: boolean }
  | { outcome: "refused"; reason: string; expected_cents?: number };

export interface PayoutInput {
  requestId: string;
  partnerId: string;
  saleIds: string[];
  amountCents: number;
  paidOn: string;
  reference: string;
  note: string | null;
  /** Ancien virement, ressaisi depuis un relevé après une restauration. */
  recovered: boolean;
}

/** `recoveryRef` : reprise en cours, connue HORS de la base (runtime.ts). Une base restaurée ne peut donc pas rouvrir les versements d'elle-même. */
export function createPartnerRepository(client: Pick<SupabaseClient, "rpc">, environment: CommerceEnvironment, recoveryRef: string | null = null) {
  async function call<T>(name: string, args: Json, scoped = true): Promise<T> {
    const { data, error } = await client.rpc(name, scoped ? { p_environment: environment, ...args } : args);
    if (error) {
      throw new PartnerRepositoryError(error.code === "22023" || error.code === "23514" ? "invalid" : error.code === "HC403" ? "environment" : "unavailable", name);
    }
    if (data === null || typeof data !== "object") throw new PartnerRepositoryError("unavailable", name);
    return data as T;
  }

  return {
    environment,
    // --- administration ---------------------------------------------------
    overview: () => call<PartnersOverview>("read_partners_admin_v1", {}),
    settings: () => call<PartnerSettings>("read_partner_settings_v1", { p_recovery_ref: recoveryRef }),
    sheet: (partnerId: string, offset = 0, limit = 50) =>
      call<({ outcome: "found" } & PartnerSheet) | { outcome: "not_found" }>("read_partner_admin_v1", { p_partner_id: partnerId, p_offset: offset, p_limit: limit }),
    exportAccounting: (from: string, to: string, partnerId: string | null) =>
      call<PartnerExport>("export_partner_accounting_v1", { p_from: from, p_to: to, p_partner_id: partnerId }),
    saveSettings: (actor: string, settings: PartnerSettingsInput) =>
      call<{ outcome: "saved" }>("set_partner_settings_v1", { p_actor: actor, p_settings: settings }),
    confirmVat: (actor: string, rate: number, confirmedOn: string, evidence: string) =>
      call<{ outcome: "confirmed" }>("confirm_partner_vat_regime_v1", { p_actor: actor, p_rate: rate, p_confirmed_on: confirmedOn, p_evidence: evidence }),
    save: (actor: string, partnerId: string | null, partner: PartnerInput) =>
      call<{ outcome: "saved"; partner_id: string; verification_lost: boolean } | Refused>("save_partner_v1", { p_actor: actor, p_partner_id: partnerId, p_partner: partner }),
    verifyBusiness: (actor: string, partnerId: string, evidence: string) =>
      call<{ outcome: "verified" } | Refused>("verify_partner_business_v1", { p_actor: actor, p_partner_id: partnerId, p_evidence: evidence }, false),
    prepareTerms: (actor: string, partnerId: string) =>
      call<PreparedTerms | { outcome: "unchanged"; promotion_code_id: string } | Refused>("prepare_partner_terms_v1", { p_actor: actor, p_partner_id: partnerId }),
    activateTerms: (actor: string, termsId: string, promotionCodeId: string) =>
      call<{ outcome: "active" } | Refused>("activate_partner_terms_v1", { p_actor: actor, p_terms_id: termsId, p_promotion_code_id: promotionCodeId }),
    stop: (actor: string, partnerId: string, status: "suspended" | "closed", reason: string) =>
      call<{ outcome: string; reason?: string }>("stop_partner_v1", { p_actor: actor, p_partner_id: partnerId, p_status: status, p_reason: reason }),
    promotionsToClose: () => call<PromotionToClose[]>("list_partner_promotions_to_close_v1", {}),
    confirmPromotionClosed: (termsId: string) => call<{ outcome: string }>("confirm_partner_promotion_closed_v1", { p_terms_id: termsId }),
    decide: (actor: string, partnerId: string, saleIds: string[], decision: SaleDecision, reason: string) =>
      call<{ outcome: "decided"; done: number; skipped: number }>("decide_partner_sales_v1", { p_actor: actor, p_partner_id: partnerId, p_sale_ids: saleIds, p_decision: decision, p_reason: reason }),
    /** Atteste le rapprochement de la reprise en cours. Sans identifiant de reprise, rien ne s'ouvre. */
    openPayouts: async (actor: string, evidence: string): Promise<{ outcome: "opened" | "unchanged" } | Refused> =>
      recoveryRef === null ? { outcome: "refused", reason: "payouts_suspended" }
        : call("open_partner_payouts_v1", { p_actor: actor, p_recovery_ref: recoveryRef, p_evidence: evidence }),
    settleDebt: (actor: string, partnerId: string, kind: PartnerSettlementKind, amountCents: number, reason: string) =>
      call<{ outcome: "settled"; amount_cents: number } | (Refused & { expected_cents?: number })>("settle_partner_debt_v1", { p_actor: actor, p_partner_id: partnerId, p_kind: kind, p_amount_cents: amountCents, p_reason: reason }),
    recordPayout: (actor: string, input: PayoutInput) =>
      call<PayoutResult>("record_partner_payout_v1", { p_actor: actor, p_request_id: input.requestId, p_partner_id: input.partnerId, p_sale_ids: input.saleIds,
        p_amount_cents: input.amountCents, p_paid_on: input.paidOn, p_reference: input.reference, p_note: input.note, p_recovery_ref: recoveryRef, p_recovered: input.recovered }),
    cancelPayout: (actor: string, payoutId: string, reason: string) =>
      call<{ outcome: string; reason?: string }>("cancel_partner_payout_v1", { p_actor: actor, p_payout_id: payoutId, p_reason: reason }),
    createInvitation: (actor: string, partnerId: string, tokenHash: string, days: number) =>
      call<{ outcome: "created"; expires_at: string } | Refused>("create_partner_invitation_v1", { p_actor: actor, p_partner_id: partnerId, p_token_hash: tokenHash, p_days: days }, false),
    revokeAccess: (actor: string, partnerId: string) =>
      call<{ outcome: string; reason?: string }>("revoke_partner_access_v1", { p_actor: actor, p_partner_id: partnerId }, false),
    // --- rapprochement ----------------------------------------------------
    /** « due » : ce qui attend seulement (tâche planifiée) ; « all » : tout recalculer (administration, reprise). */
    reconcile: (after: string | null, limit: number, scope: "all" | "due") =>
      call<{ examined: number; recorded: number; failed: number; validated: number; next: string | null }>("reconcile_partner_sales_v1", { p_after: after, p_limit: limit, p_scope: scope }),
    // --- partenaire -------------------------------------------------------
    invitation: (tokenHash: string) =>
      call<{ outcome: "open"; display_name: string; email: string; expires_at: string } | { outcome: "used" | "expired" | "unknown" }>("read_partner_invitation_v1", { p_token_hash: tokenHash }, false),
    acceptInvitation: (tokenHash: string, authUserId: string, email: string) =>
      call<{ outcome: "linked" | "used" | "expired" | "unknown" | "wrong_account" | "account_in_use" }>("accept_partner_invitation_v1", { p_token_hash: tokenHash, p_auth_user_id: authUserId, p_email: email }, false),
    space: (authUserId: string, offset = 0, limit = 50) =>
      call<({ outcome: "found" } & PartnerSpace) | { outcome: "none" }>("read_partner_space_v1", { p_auth_user_id: authUserId, p_offset: offset, p_limit: limit }),
    // --- famille ----------------------------------------------------------
    code: (code: string) =>
      call<{ outcome: "valid"; code: string; discount_basis_points: number; display_name: string; referral_days: number } | { outcome: "unavailable" }>("read_partner_code_v1", { p_code: code }),
    /** `until` : dernier jour du lien suivi. Le rattacher à un hommage ne prolonge jamais son délai. */
    keepCode: (ownerId: string, memorialId: string, code: string, source: "link" | "code", until: string | null = null) =>
      call<{ outcome: "kept" | "kept_confirmed_code" | "unavailable" | "refused" }>("keep_partner_code_v1", { p_owner_id: ownerId, p_memorial_id: memorialId, p_code: code, p_source: source, p_until: until }),
    forgetCode: (ownerId: string, memorialId: string) =>
      call<{ outcome: "forgotten" }>("forget_partner_code_v1", { p_owner_id: ownerId, p_memorial_id: memorialId }, false),
    offer: (ownerId: string, memorialId: string) =>
      call<({ outcome: "offer" } & PartnerOffer) | { outcome: "none" | "expired" }>("read_partner_offer_v1", { p_owner_id: ownerId, p_memorial_id: memorialId }),
  };
}

export type PartnerRepository = ReturnType<typeof createPartnerRepository>;
