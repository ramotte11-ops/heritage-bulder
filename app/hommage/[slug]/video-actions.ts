"use server";

import { loadMorePublicVideos } from "@/lib/memorial/video/hosting/public-video-playback";
import type { PublicVideoPlaybackMap } from "@/lib/memorial/video/video-section";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

/**
 * 10-B3-D — « Voir plus de vidéos » : les vidéos supplémentaires d'un
 * hommage public, demandées par le visiteur. Chaque appel relit sur le
 * serveur les droits, la version publiée et l'échéance de lecture
 * (`loadMorePublicVideos`) ; les identifiants envoyés par le navigateur ne
 * sont jamais une autorisation. Aucune vidéo autorisée : `{}`. Les réponses
 * d'une Server Action ne sont jamais placées dans un cache partagé.
 */
export async function loadMorePublicVideosAction(slug: string, ids: string[]): Promise<PublicVideoPlaybackMap> {
  return loadMorePublicVideos({ client: createServiceRoleSupabaseClient(), slug, ids });
}
