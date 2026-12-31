"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { normalizePartnerCode } from "@/lib/partners/offer";
import { REFERRAL_COOKIE, referralCookieOptions, referralValue } from "@/lib/partners/referral-cookie";
import { partnerRepositoryRuntime } from "@/lib/partners/runtime";

/**
 * INFLUENCE-01 — la personne choisit de commencer avec la remise : c'est le
 * seul instant où le code est déposé dans son navigateur. Un code devenu
 * inutilisable n'empêche rien : la création reste ouverte, sans remise.
 */
export async function followPartnerLinkAction(code: string, target: "create" | "space"): Promise<void> {
  const normalized = normalizePartnerCode(code);
  try {
    const read = normalized === null ? null : await partnerRepositoryRuntime()?.code(normalized);
    if (read?.outcome === "valid") {
      (await cookies()).set(REFERRAL_COOKIE, referralValue(read.code, read.referral_days), referralCookieOptions(process.env.NODE_ENV === "production", read.referral_days));
    }
  } catch {
    console.error("Partner link not kept.");
  }
  redirect(target === "space" ? "/owner" : "/creer");
}
