"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { ACCOUNT_CODE_PATTERN } from "@/lib/auth/account-state";
import { takeAuthRequest } from "@/lib/auth/request-limit";
import { isValidEmail } from "@/lib/auth/validate-email";
import { INVITATION_TOKEN, invitationHash } from "@/lib/partners/space-session";
import { partnerRepositoryRuntime } from "@/lib/partners/runtime";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import type { PartnerSignInError, PartnerSignInState } from "./session-state";

/**
 * INFLUENCE-01 — connexion d'un partenaire, par l'authentification existante :
 * un code à six chiffres reçu par courriel et saisi dans le même onglet
 * (même mécanisme que « Confirmez votre adresse », QG 004-B).
 *
 *  - connexion ordinaire : jamais de création de compte, même réponse que
 *    l'adresse soit connue ou non ;
 *  - invitation : l'adresse est celle de la fiche, lue côté serveur ; un
 *    compte n'est créé que derrière une invitation ouverte.
 *
 * Chaque demande passe d'abord par les limites de compte communes à tout
 * HERITAGE (COR-07) : mêmes compteurs que les familles, aucune règle propre.
 */
interface AuthErrorLike { code?: string; status?: number }
const rateLimited = (error: AuthErrorLike) => error.status === 429 || (error.code ?? "").startsWith("over_");

function report(stage: string, error: AuthErrorLike): void {
  console.error(`Partner ${stage} failed:`, error.code ?? "no_code", "status:", error.status ?? "none");
}

async function send(email: string, createAccount: boolean): Promise<PartnerSignInError | null> {
  if (!(await takeAuthRequest("mail", email))) return "rate_limited";
  const supabase = await createServerSupabaseClient();
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: createAccount } });
  if (!error) return null;
  report("code request", error);
  if (rateLimited(error)) return "rate_limited";
  // Connexion ordinaire : la réponse ne dit jamais si l'adresse existe.
  return createAccount ? "failed" : null;
}

const codeOf = (form: FormData) => String(form.get("code") ?? "").replace(/\s+/g, "");

export async function partnerSignInAction(_state: PartnerSignInState, form: FormData): Promise<PartnerSignInState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const verifying = form.get("intent") === "verify";
  const fail = (step: PartnerSignInState["step"], error: PartnerSignInError): PartnerSignInState => ({ step, email, error });
  if (!isValidEmail(email)) return fail("email", "invalid_email");
  let signedIn = false;
  try {
    if (partnerRepositoryRuntime() === null) return fail(verifying ? "code" : "email", "failed");
    if (!verifying) {
      const error = await send(email, false);
      return error === null ? { step: "code", email, sentAt: Date.now() } : fail("email", error);
    }
    if (!ACCOUNT_CODE_PATTERN.test(codeOf(form))) return fail("code", "invalid_code");
    if (!(await takeAuthRequest("attempt", email))) return fail("code", "rate_limited");
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.verifyOtp({ email, token: codeOf(form), type: "email" });
    if (error) {
      report("code check", error);
      return fail("code", rateLimited(error) ? "rate_limited" : "invalid_code");
    }
    signedIn = true;
  } catch (error) {
    unstable_rethrow(error);
    return fail(verifying ? "code" : "email", "failed");
  }
  if (signedIn) redirect("/partenaire");
  return fail("email", "failed");
}

/** `token` vient de l'adresse de la page ; l'adresse de courriel, jamais. */
export async function partnerInvitationAction(token: string, _state: PartnerSignInState, form: FormData): Promise<PartnerSignInState> {
  const verifying = form.get("intent") === "verify";
  const fail = (error: PartnerSignInError): PartnerSignInState => ({ step: verifying ? "code" : "email", email: "", error });
  let linked = false;
  try {
    const repository = partnerRepositoryRuntime();
    if (repository === null || typeof token !== "string" || !INVITATION_TOKEN.test(token)) return fail("invitation_closed");
    const hash = invitationHash(token);
    const invitation = await repository.invitation(hash);
    if (invitation.outcome !== "open") return fail("invitation_closed");
    if (!verifying) {
      const error = await send(invitation.email, true);
      return error === null ? { step: "code", email: "", sentAt: Date.now() } : fail(error);
    }
    if (!ACCOUNT_CODE_PATTERN.test(codeOf(form))) return fail("invalid_code");
    if (!(await takeAuthRequest("attempt", invitation.email))) return fail("rate_limited");
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.verifyOtp({ email: invitation.email, token: codeOf(form), type: "email" });
    if (error || !data.user?.email) {
      if (error) report("invitation code check", error);
      return fail(error && rateLimited(error) ? "rate_limited" : "invalid_code");
    }
    // La boîte vient d'être prouvée : toute autre session de ce compte est fermée.
    const others = await supabase.auth.signOut({ scope: "others" });
    if (others.error) report("session revocation", others.error);
    const accepted = await repository.acceptInvitation(hash, data.user.id, data.user.email);
    if (accepted.outcome === "account_in_use") return fail("account_in_use");
    if (accepted.outcome !== "linked") return fail("invitation_closed");
    linked = true;
  } catch (error) {
    unstable_rethrow(error);
    return fail("failed");
  }
  if (linked) redirect("/partenaire");
  return fail("failed");
}

export async function partnerSignOutAction(): Promise<void> {
  const supabase = await createServerSupabaseClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/partenaire/connexion");
}
