import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { readMuxHostingConfig } from "./video/hosting/mux-config";
import { planRepublication } from "./republication";
import { readRepublicationBasis } from "./server-republication";
import { readPublicationSong } from "./music/server-songs";

/**
 * UX-B — would republishing this tribute change anything online? The very
 * reading the private Preview makes before offering « Publier mes
 * modifications »: nothing is computed twice, nothing is written.
 *
 * `ownerId` is the Owner resolved from the validated session; the RPC checks
 * it again. `null` when it cannot be told (the read failed, media not
 * ready): the family is then simply told the tribute is published.
 */
export async function hasUnpublishedChanges(memorialId: string, ownerId: string): Promise<boolean | null> {
  try {
    const client = createServiceRoleSupabaseClient();
    const basis = await readRepublicationBasis(client, memorialId, ownerId);
    if (!basis) return null;
    const { id: songId } = await readPublicationSong(() => client, { memorialId, ownerId, draft: basis.draft });
    const state = planRepublication(basis, undefined, readMuxHostingConfig().status === "configured", songId)?.state;
    if (state === "ready" || state === "waitingForVideo") return true;
    return state === "unchanged" ? false : null;
  } catch {
    return null;
  }
}
