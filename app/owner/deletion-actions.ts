"use server";

import { createClient } from "@supabase/supabase-js";
import { isLanguage } from "@/config/languages";
import { ACCOUNT_CODE_PATTERN } from "@/lib/auth/account-state";
import { getHeritageActor } from "@/lib/auth/heritage-session";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { matchesDeletionWord, type DeletionReply } from "@/lib/owner/memorial-deletion";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

export async function changeMemorialDeletionAction(
  memorialId: unknown,
  kind: unknown,
  language: unknown,
  operation: unknown,
  intent?: unknown,
  value?: unknown,
): Promise<DeletionReply> {
  const refused = { outcome: "refused" } as const;
  const unavailable = { outcome: "unavailable" } as const;
  if (process.env.HERITAGE_MEMORIAL_DELETION !== "enabled") return unavailable;
  if (!isMediaIdentifier(memorialId) || (kind !== "draft" && kind !== "published")
    || typeof language !== "string" || !isLanguage(language)
    || (operation !== "open" && operation !== "send" && operation !== "verify" && operation !== "confirm" && operation !== "cancel")
    || (operation !== "open" && !isMediaIdentifier(intent))) return refused;
  if (operation === "send" && (kind !== "published" || typeof value !== "string" || !matchesDeletionWord(language, value))) return refused;
  if (operation === "verify" && (kind !== "published" || typeof value !== "string" || !ACCOUNT_CODE_PATTERN.test(value))) return refused;

  try {
    const actor = await getHeritageActor();
    if (actor.audience !== "owner") return refused;
    const email = actor.identity.email ?? null;
    if (kind === "published" && email === null) return refused;
    const db = createServiceRoleSupabaseClient();
    const identity = { p_owner_id: actor.owner.id, p_auth_user_id: actor.identity.id };
    async function run(step: string, attempt: number | null = null) {
      const { data, error } = await db.rpc("owner_memorial_deletion_v1", {
        p_memorial_id: memorialId,
        ...identity,
        p_kind: kind,
        p_operation: step,
        p_intent: intent ?? null,
        p_email: email,
        p_attempt: attempt,
      });
      if (error || !data || typeof data !== "object") throw new Error("Deletion request unavailable");
      return data as { outcome: string; intent?: unknown; attempt?: unknown };
    }

    const result = await run(operation === "verify" ? "check" : operation);
    if (result.outcome === "refused" || result.outcome === "limited" ||
      result.outcome === "closed" || result.outcome === "cancelled") return { outcome: result.outcome };
    if (result.outcome === "opened" && isMediaIdentifier(result.intent)) return { outcome: "opened", intent: result.intent };

    if (email === null || (result.outcome !== "send" && result.outcome !== "check")) return unavailable;
    const { url, anonKey } = getSupabasePublicEnv();
    // OTP proves control of the address while the current cookie stays bound
    // to the signed-in owner. This client never persists a returned session.
    const otp = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }).auth;
    if (operation === "send" && result.outcome === "send") {
      const { error } = await otp.signInWithOtp({ email, options: { shouldCreateUser: false } });
      return { outcome: error ? "unavailable" : "sent" };
    }
    if (operation === "verify" && result.outcome === "check" &&
      typeof result.attempt === "number" && Number.isSafeInteger(result.attempt) && typeof value === "string") {
      const { data, error } = await otp.verifyOtp({ email, token: value, type: "email" });
      if (error || data.user?.id !== actor.identity.id || data.user.email?.toLowerCase() !== email.toLowerCase()) return refused;
      const current = await getHeritageActor();
      if (current.audience !== "owner" || current.owner.id !== actor.owner.id || current.identity.id !== actor.identity.id ||
        current.identity.email?.toLowerCase() !== email.toLowerCase()) return refused;
      const proof = await run("prove", result.attempt);
      return proof.outcome === "verified" ? { outcome: "verified" } : refused;
    }
    return unavailable;
  } catch {
    return unavailable;
  }
}
