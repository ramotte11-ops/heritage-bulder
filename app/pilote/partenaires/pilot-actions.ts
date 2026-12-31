"use server";

import type { PartnerActionResult } from "@/app/admin/partenaires/action-state";
import type { PartnerSignInState } from "@/app/partenaire/session-state";
import type { FamilyStartResult, PartnerCodeResult } from "@/lib/commerce/family/family-commerce-types";
import { normalizePartnerCode } from "@/lib/partners/offer";

/** INFLUENCE-01 — actions du PILOTE : aucune session, aucune base, aucun Stripe, aucun courriel. */
export async function pilotPartnerAction(form: FormData): Promise<PartnerActionResult> {
  void form;
  return { status: "refused", message: "Démonstration : rien n’est enregistré." };
}

export async function pilotSignInAction(state: PartnerSignInState, form: FormData): Promise<PartnerSignInState> {
  const email = String(form.get("email") ?? "");
  return form.get("intent") === "verify" ? { ...state, step: "code", email, error: "invalid_code" } : { step: "code", email, sentAt: 1 };
}

export async function pilotApplyCode(code: string): Promise<PartnerCodeResult> {
  return process.env.NODE_ENV !== "production" && normalizePartnerCode(code) === "CAMILLE10"
    ? { kind: "applied", partner: { code: "CAMILLE10", displayName: "Camille Exemple", discountBasisPoints: 1000 } }
    : { kind: "unavailable" };
}

export async function pilotRemoveCode(): Promise<PartnerCodeResult> {
  return { kind: "removed" };
}

export async function pilotCheckout(): Promise<FamilyStartResult> {
  return { kind: "pending" };
}

export async function pilotFollow(): Promise<void> {}
