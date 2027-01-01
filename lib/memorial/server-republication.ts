import type { SupabaseClient } from "@supabase/supabase-js";
import { isConflictCode } from "@/lib/adapters/supabase/conflict-code";
import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { canPublishArtisticUniverse } from "./artistic-choices";
import { canPublishCollection } from "./collection-access";
import { planRepublication, type RepublicationBasis } from "./republication";
import type { PublishFromPreviewOutcome } from "./publication-preview-types";
import { readMuxHostingConfig } from "./video/hosting/mux-config";
import { readPublicationSong } from "./music/server-songs";

export async function readRepublicationBasis(
  client: Pick<SupabaseClient, "rpc">,
  memorialId: string,
  ownerId: string,
): Promise<RepublicationBasis | null> {
  const { data, error } = await client.rpc("read_memorial_republication_v1", {
    p_memorial_id: memorialId, p_owner_id: ownerId,
  });
  if (error) throw error;
  return data as RepublicationBasis | null;
}

/** The verified actor is resolved before this service-role boundary. */
export async function republishForOwner(
  client: Pick<SupabaseClient, "rpc">,
  input: { memorialId: string; ownerId: string; revision: number; digest: string; gallerySelection?: string[] },
  videoPlaybackAvailable = true,
): Promise<PublishFromPreviewOutcome> {
  const basis = await readRepublicationBasis(client, input.memorialId, input.ownerId);
  if (basis === null) return "access_refused";
  if (!basis.open) return "republication_closed";
  // 13-L1 / D-B4 (Chef 11 § 7): publishing a NEWLY chosen collection rechecks
  // its availability at confirmation time; maintaining the published one
  // never does. Refused before any write.
  const actor = { ownerId: input.ownerId };
  if (
    !canPublishCollection(basis.skin, basis.publishedSkin ?? basis.skin, actor) ||
    !canPublishArtisticUniverse(
      { skin: basis.skin, artisticUniverse: basis.artisticUniverse },
      { skin: basis.publishedSkin ?? basis.skin, artisticUniverse: basis.publishedArtisticUniverse },
      actor,
    )
  ) {
    return "access_refused";
  }
  if (basis.revision !== input.revision) return "preview_outdated";
  const { id: songId } = await readPublicationSong(() => client, { ...input, draft: basis.draft });
  const plan = planRepublication(basis, input.gallerySelection, videoPlaybackAvailable, songId);
  if (plan?.state === "waitingForVideo" || plan?.state === "videoUnavailable") return "preview_outdated";
  if (plan?.state !== "ready" || plan.digest !== input.digest) return "preview_outdated";

  const { error } = await client.rpc("commit_memorial_republication_v1", {
    p_memorial_id: input.memorialId,
    p_owner_id: input.ownerId,
    p_basis: basis,
    p_content: plan.content,
    p_video_versions: plan.videoVersions,
  });
  // HD420 : la chanson a été retirée entre l'aperçu et la confirmation.
  if (isConflictCode(error?.code) || error?.code === "HD420") return "preview_outdated";
  if (error?.code === "HV403") return "email_unverified";
  if (error?.code === "42501") return "access_refused";
  if (error?.code === "23514" && error.message === "memorial republication window closed") return "republication_closed";
  return error ? "failed" : "republished";
}

export async function republishForCurrentOwner(
  memorialId: string, revision: number, digest: string, gallerySelection?: string[],
): Promise<PublishFromPreviewOutcome> {
  const access = await authorizeMemorialForRequest(memorialId);
  if (access.status !== "granted") return "access_refused";
  return republishForOwner(createServiceRoleSupabaseClient(), {
    memorialId: access.memorialId, ownerId: access.ownerId, revision, digest, gallerySelection,
  }, readMuxHostingConfig().status === "configured");
}
