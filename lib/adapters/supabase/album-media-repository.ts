import type { SupabaseClient } from "@supabase/supabase-js";
import { AlbumContractUnavailableError, type AlbumMediaRepository } from "@/lib/adapters/album-media-repository";
import {
  MediaSecurityConflictError,
  MediaSecurityDeniedError,
} from "@/lib/adapters/media-security-repository";
import { isConflictCode } from "@/lib/adapters/supabase/conflict-code";

/**
 * SERVER ONLY — service-role implementation of AlbumMediaRepository.
 * Never import from a Client Component (the client holds service_role).
 */
function rethrow(error: { code?: string; message?: string }): never {
  if (error.code === "PGRST202") throw new AlbumContractUnavailableError();
  if (error.code === "42501" || error.code === "23514") throw new MediaSecurityDeniedError();
  if (isConflictCode(error.code)) throw new MediaSecurityConflictError();
  throw new Error(`Album media operation failed${error.code ? ` (${error.code})` : ""}.`);
}

export class SupabaseAlbumMediaRepository implements AlbumMediaRepository {
  constructor(private readonly client: Pick<SupabaseClient, "rpc">) {}

  async declareGalleryReplacement(input: { memorialId: string; ownerId: string; replacedMediaId: string }): Promise<void> {
    const { error } = await this.client.rpc("declare_gallery_replacement_v1", {
      p_memorial_id: input.memorialId,
      p_owner_id: input.ownerId,
      p_replaced_media_id: input.replacedMediaId,
    });
    if (error) rethrow(error);
  }

  async galleryUploadOpen(input: { memorialId: string; ownerId: string; mediaId: string; maxAgeSeconds: number }): Promise<boolean> {
    const { data, error } = await this.client.rpc("gallery_media_upload_open_v1", {
      p_memorial_id: input.memorialId,
      p_owner_id: input.ownerId,
      p_media_id: input.mediaId,
      p_max_age: `${Math.max(1, Math.floor(input.maxAgeSeconds))} seconds`,
    });
    if (error) rethrow(error);
    return data === true;
  }

  async recordAlbumVariant(input: { memorialId: string; ownerId: string; mediaId: string; bytes: number }): Promise<number> {
    const { data, error } = await this.client.rpc("record_media_album_variant_v1", {
      p_memorial_id: input.memorialId,
      p_owner_id: input.ownerId,
      p_media_id: input.mediaId,
      p_bytes: input.bytes,
    });
    if (error) rethrow(error);
    if (typeof data !== "number") throw new Error("Invalid album variant record.");
    return data;
  }

  async albumVariantRejectable(input: { memorialId: string; ownerId: string; mediaId: string }): Promise<boolean> {
    const { data, error } = await this.client.rpc("album_variant_rejectable_v1", {
      p_memorial_id: input.memorialId,
      p_owner_id: input.ownerId,
      p_media_id: input.mediaId,
    });
    if (error) rethrow(error);
    return data === true;
  }

  async readOwnerGalleryVariants(input: { memorialId: string; ownerId: string }): Promise<Map<string, number>> {
    const { data, error } = await this.client.rpc("read_owner_gallery_variants_v1", {
      p_memorial_id: input.memorialId,
      p_owner_id: input.ownerId,
    });
    if (error?.code === "PGRST202") return new Map();
    if (error) rethrow(error);
    const out = new Map<string, number>();
    for (const row of Array.isArray(data) ? data : []) {
      const r = row as { media_id?: unknown; album_variant_bytes?: unknown };
      if (typeof r.media_id === "string" && typeof r.album_variant_bytes === "number") out.set(r.media_id, r.album_variant_bytes);
    }
    return out;
  }
}
