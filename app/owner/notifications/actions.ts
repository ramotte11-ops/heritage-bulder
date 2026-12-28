"use server";

import { getHeritageActor } from "@/lib/auth/heritage-session";
import { isNotificationRhythm } from "@/lib/owner/notification-rhythm";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

/** The family is the one of the session: the browser only sends the rhythm. */
export async function saveNotificationRhythmAction(rhythm: unknown): Promise<"saved" | "failed"> {
  if (!isNotificationRhythm(rhythm)) return "failed";
  try {
    const actor = await getHeritageActor();
    if (actor.audience !== "owner") return "failed";
    const { data, error } = await createServiceRoleSupabaseClient().rpc("set_family_digest_rhythm_v1", {
      p_owner_id: actor.owner.id,
      p_rhythm: rhythm,
    });
    return error === null && data === rhythm ? "saved" : "failed";
  } catch {
    return "failed";
  }
}
