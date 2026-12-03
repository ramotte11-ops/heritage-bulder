"use server";

import { getHeritageActor } from "@/lib/auth/heritage-session";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import { loadOwnerGalleryLot } from "@/lib/memorial/assembly/owner-draft-batch-resolver";
import type { AlbumLotResult } from "@/lib/memorial/gallery/album-lot-types";

/**
 * 10-B3-B — one lot of the PRIVATE preview's Album. The actor is resolved
 * from the validated session on every call and ownership is proven before
 * AND after the grouped signature; only the memorial's own ready Gallery
 * media can be signed. The ids are never an authorization.
 */
export async function loadOwnerAlbumLotAction(memorialId: string, mediaIds: string[]): Promise<AlbumLotResult> {
  const actor = await getHeritageActor();
  return loadOwnerGalleryLot(createServerMediaEngineDeps(), actor, memorialId, mediaIds);
}
