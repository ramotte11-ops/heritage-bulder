"use server";

import { createClient } from "@supabase/supabase-js";
import { isLanguage } from "@/config/languages";
import { ACCOUNT_CODE_PATTERN } from "@/lib/auth/account-state";
import { getHeritageActor } from "@/lib/auth/heritage-session";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { matchesDeletionWord, type DeletionReply, type FamilyDeletionResult } from "@/lib/owner/memorial-deletion";
import { resumeNextMemorialDeletion } from "@/lib/owner/server-deletion-register";
import { deletionRegisterConfiguration } from "@/lib/owner/deletion-register-configuration";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { getSupabasePublicEnv } from "@/lib/supabase/env";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

type NoticeActor = { owner: { id: string }; identity: { id: string } };

async function claimNotice(actor: NoticeActor, intent?: string): Promise<boolean> {
  const { data, error } = await createServiceRoleSupabaseClient().rpc("claim_memorial_deletion_family_notice_v1", {
    p_owner: actor.owner.id, p_auth: actor.identity.id, p_id: intent ?? null,
  });
  if (error) throw new Error("Deletion notice unavailable");
  return data === true;
}

export async function claimFamilyDeletionNotice(): Promise<boolean> {
  if (process.env.HERITAGE_MEMORIAL_DELETION !== "enabled" || !heritageTrafficAllowed()) return false;
  try {
    const actor = await getHeritageActor();
    return actor.audience === "owner" && await claimNotice(actor);
  } catch {
    return false;
  }
}

export async function readFamilyDeletionResults(operationId?: unknown): Promise<FamilyDeletionResult[] | null> {
  if (!heritageTrafficAllowed() || (operationId !== undefined && !isMediaIdentifier(operationId))) return null;
  try {
    const actor = await getHeritageActor();
    if (actor.audience !== "owner") return null;
    const { data, error } = await createServiceRoleSupabaseClient().rpc("read_memorial_deletion_results_v1", {
      p_owner: actor.owner.id, p_auth: actor.identity.id, p_id: operationId ?? null,
    });
    if (error || !Array.isArray(data)) return null;
    return data.map((row) => ({ operationId: row.operation_id, requestedAt: row.prepared_at, finalizedAt: row.finalized_at }));
  } catch {
    return null;
  }
}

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
  if (process.env.HERITAGE_MEMORIAL_DELETION !== "enabled" || !heritageTrafficAllowed()) return unavailable;
  if (!isMediaIdentifier(memorialId) || (kind !== "draft" && kind !== "published")
    || typeof language !== "string" || !isLanguage(language)
    || (operation !== "open" && operation !== "send" && operation !== "verify" && operation !== "confirm" && operation !== "cancel")
    || (operation !== "open" && !isMediaIdentifier(intent))) return refused;
  if (operation === "send" && (kind !== "published" || typeof value !== "string" || !matchesDeletionWord(language, value))) return refused;
  if (operation === "verify" && (kind !== "published" || typeof value !== "string" || !ACCOUNT_CODE_PATTERN.test(value))) return refused;

  try {
    const actor = await getHeritageActor();
    if (actor.audience !== "owner") return refused;
    const noticeActor: NoticeActor = actor;
    const email = actor.identity.email ?? null;
    if (kind === "published" && email === null) return refused;
    const db = createServiceRoleSupabaseClient();
    const identity = { p_owner_id: actor.owner.id, p_auth_user_id: actor.identity.id };
    const configuration = operation === "confirm" ? deletionRegisterConfiguration() : null;
    if (operation === "confirm" && !configuration) return unavailable;
    async function run(step: string, attempt: number | null = null) {
      const request = { p_memorial_id: memorialId, ...identity, p_kind: kind, p_intent: intent ?? null, p_email: email };
      const { data, error } = step === "prepare" && configuration
        ? await db.rpc("prepare_memorial_deletion_v2", {
          ...request, p_epoch: configuration.epoch, p_configuration: configuration.digest,
        })
        : await db.rpc("owner_memorial_deletion_v1", { ...request, p_operation: step, p_attempt: attempt });
      if (error || !data || typeof data !== "object") throw new Error("Deletion request unavailable");
      return data as { outcome: string; intent?: unknown; attempt?: unknown };
    }

    async function closedReply(): Promise<DeletionReply> {
      try {
        return { outcome: await claimNotice(noticeActor, typeof intent === "string" ? intent : undefined) ? "closed" : "alreadyConfirmed" };
      } catch {
        return { outcome: "pending" };
      }
    }

    const result = await run(operation === "verify" ? "check" : operation === "confirm" ? "prepare" : operation);
    if (operation === "confirm" && result.outcome === "closed") return closedReply();
    if (operation === "confirm" && result.outcome === "pending") {
      try {
        await resumeNextMemorialDeletion();
        if ((await run("prepare")).outcome === "closed") return closedReply();
      } catch {
        // The authorized request remains durable and the scheduled sweep retries it.
      }
      return { outcome: "pending" };
    }
    if (result.outcome === "refused" || result.outcome === "limited" ||
      result.outcome === "cancelled") return { outcome: result.outcome };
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
