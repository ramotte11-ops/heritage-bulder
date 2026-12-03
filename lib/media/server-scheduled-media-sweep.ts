import { SupabaseMediaSecurityRepository } from "@/lib/adapters/supabase/media-security-repository";
import { SupabaseMediaRepository } from "@/lib/adapters/supabase/media-repository";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import type { Media } from "@/types/media";
import { cleanupPendingMedia } from "./cleanup-pending-media";
import type { MediaEngineDeps } from "./media-engine";
import { isMediaIdentifier } from "./media-path";
import { createServerMediaEngineDeps } from "./server-media-engine";

/** Separate the scheduled cleanup implementation from the shared upload adapter. */
export function createServerScheduledMediaSweepDeps() {
  const deps = createServerMediaEngineDeps();
  const client = createServiceRoleSupabaseClient();
  const prePublicationMedia = new SupabaseMediaRepository(client);
  const removeByPrefix = deps.objectStore.removeByPrefix.bind(deps.objectStore);
  type ReserveCleanup = MediaEngineDeps["mediaSecurityRepository"]["reservePendingCleanup"];
  const reserveCleanup = (beforeFirstPublication: boolean): ReserveCleanup =>
    async ({ memorialId, ownerId, mediaId, createdBefore }) => {
      const { data, error } = await client.rpc("reserve_scheduled_media_cleanup_v1", {
        p_memorial_id: memorialId, p_owner_id: ownerId, p_media_id: mediaId,
        p_created_before: createdBefore ?? null, p_before_first_publication: beforeFirstPublication,
      }).single<{ claim_id: string }>();
      if (error || !isMediaIdentifier(data?.claim_id)) throw new Error("Cleanup claim refused");
      return { claimId: data.claim_id };
    };
  const finishPendingCleanup: MediaEngineDeps["mediaSecurityRepository"]["finishPendingCleanup"] =
    async ({ memorialId, ownerId, claimId }) => {
      const { error } = await client.rpc("finish_scheduled_media_cleanup_v1", {
        p_memorial_id: memorialId, p_owner_id: ownerId, p_claim_id: claimId,
      });
      if (error) throw new Error("Cleanup scope changed before completion");
    };
  const objectStore = Object.assign(deps.objectStore, {
    async removeByPrefix({ prefix }: { prefix: string }) {
      const [memorialId, mediaId, extra] = prefix.split("/");
      if (!isMediaIdentifier(memorialId) || !isMediaIdentifier(mediaId) || extra !== undefined) {
        throw new Error("Unrecognized cleanup prefix");
      }
      const { data, error } = await client.rpc("scheduled_media_cleanup_prefix_is_safe_v1", {
        p_memorial_id: memorialId, p_media_id: mediaId,
      });
      if (error || data !== true) throw new Error("Cleanup prefix is unverified");
      await removeByPrefix({ prefix });
    },
  });
  const prePublicationSecurity = Object.assign(new SupabaseMediaSecurityRepository(client), {
    reservePendingCleanup: reserveCleanup(true), finishPendingCleanup,
  });
  return {
    ...deps,
    findPrePublicationCleanup: prePublicationMedia.findPrePublicationCleanup.bind(prePublicationMedia),
    objectStore,
    mediaSecurityRepository: Object.assign(deps.mediaSecurityRepository, {
      reservePendingCleanup: reserveCleanup(false), finishPendingCleanup,
    }),
    cleanupPrePublicationPhoto(media: Media, createdBefore: Date, now: () => Date) {
      return cleanupPendingMedia({ ...deps, objectStore, mediaSecurityRepository: prePublicationSecurity, now }, media, {
        createdBefore,
      });
    },
  };
}
