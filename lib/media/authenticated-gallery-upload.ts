import { MEDIA_BUCKET } from "@/config/media";
import { MediaActionError } from "@/lib/media/media-error-copy";
import type { MediaResult } from "@/lib/media/media-errors";
import type { ReservedUpload } from "@/lib/media/upload-lifecycle";
import { getBrowserSupabaseClient } from "@/lib/supabase/browser-client";
import type { Media } from "@/types/media";

export interface AuthenticatedGalleryUploadOptions {
  /**
   * 10-B3-B — the album variant prepared in the browser
   * (`prepareAlbumVariant`). Uploaded only with the permission the
   * reservation issued for it; any failure leaves the photograph without
   * variant (fallback on the main image), never without photograph.
   */
  variant?: File | null;
  /**
   * 10-B3-A — « aucune réservation orpheline après un échec » : called
   * with the reserved media id when the transfer or the finalization
   * fails, so the reservation is released (cleanup claim) at once
   * instead of holding a commercial place until the sweep.
   */
  releaseAbandoned?: (mediaId: string) => Promise<unknown>;
}

/** Authenticated-only upload path. Guest modules load neither this module nor Supabase. */
export async function uploadAuthenticatedGalleryPhoto(
  file: File,
  reserveUpload: (declaredMimeType: string) => Promise<MediaResult<ReservedUpload>>,
  finalizeUpload: (mediaId: string) => Promise<MediaResult<Media>>,
  options: AuthenticatedGalleryUploadOptions = {},
): Promise<Media> {
  const reserved = await reserveUpload(file.type);
  if (!reserved.ok) throw new MediaActionError(reserved.code);
  const mediaId = reserved.value.mediaId;
  try {
    const bucket = getBrowserSupabaseClient().storage.from(MEDIA_BUCKET);
    const { error } = await bucket.uploadToSignedUrl(reserved.value.storagePath, reserved.value.uploadToken, file, { contentType: file.type });
    if (error) throw new MediaActionError("storage_unavailable");
    const variantUpload = reserved.value.variantUpload;
    if (variantUpload !== undefined && options.variant) {
      // Best effort, BEFORE finalization so the server validates both together.
      await bucket
        .uploadToSignedUrl(variantUpload.storagePath, variantUpload.uploadToken, options.variant, { contentType: "image/webp" })
        .catch(() => undefined);
    }
    const finalized = await finalizeUpload(mediaId);
    if (!finalized.ok) throw new MediaActionError(finalized.code);
    return finalized.value;
  } catch (error) {
    if (options.releaseAbandoned !== undefined) await options.releaseAbandoned(mediaId).catch(() => undefined);
    throw error instanceof MediaActionError ? error : new MediaActionError("storage_unavailable");
  }
}
