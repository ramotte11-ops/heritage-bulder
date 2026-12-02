"use server";

import { getHeritageActor } from "@/lib/auth/heritage-session";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

export async function changeTributeVisibilityAction(
  memorialId: unknown,
  operation: unknown,
  revision: unknown,
): Promise<"confirmed" | "expired" | "refused" | "unavailable"> {
  if (!isMediaIdentifier(memorialId) || (operation !== "withdraw" && operation !== "restore") ||
      typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) return "refused";

  try {
    const actor = await getHeritageActor();
    if (actor.audience !== "owner") return "refused";

    // Both identities come from this request's validated session. The RPC
    // verifies their link to the locked memorial before changing anything.
    const { data, error } = await createServiceRoleSupabaseClient().rpc("set_memorial_withdrawal_v1", {
      p_memorial_id: memorialId,
      p_owner_id: actor.owner.id,
      p_auth_user_id: actor.identity.id,
      p_withdraw: operation === "withdraw",
      p_expected_revision: revision,
    });
    if (error) return "unavailable";
    if (data === "confirmed" || data === "expired" || data === "refused") return data;
    return "unavailable";
  } catch {
    return "unavailable";
  }
}
