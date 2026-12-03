"use server";

import { loadPublicGalleryLot, type GalleryLotResult } from "@/lib/memorial/public/public-gallery-lots";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";

/**
 * 10-B3-B — one lot of the public Album, requested by the visitor's page
 * as it approaches it. Every call re-checks visibility, version and term
 * on the server (`loadPublicGalleryLot`); the (version, ids) cursor is
 * never an authorization. Server Action responses are never stored in a
 * shared cache.
 */
export async function loadPublicAlbumLotAction(slug: string, version: string, mediaIds: string[]): Promise<GalleryLotResult> {
  return loadPublicGalleryLot(createServiceRoleSupabaseClient(), { slug, version, mediaIds });
}
