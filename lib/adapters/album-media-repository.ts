/**
 * 10-B3-A+B — the database operations of the photo capacity and album
 * variant contract (migration 20261203090000), behind one port so the
 * media engine stays testable without Supabase. Every method maps to ONE
 * service_role function; none redefines a Chef 11 function.
 */
export interface AlbumMediaRepository {
  /** `declare_gallery_replacement_v1` — a verifiable intent to replace a photograph of the composition. */
  declareGalleryReplacement(input: { memorialId: string; ownerId: string; replacedMediaId: string }): Promise<void>;
  /** `gallery_media_upload_open_v1` — the reservation is still a fresh, unclaimed gallery upload of a live memorial. */
  galleryUploadOpen(input: { memorialId: string; ownerId: string; mediaId: string; maxAgeSeconds: number }): Promise<boolean>;
  /** `record_media_album_variant_v1` — records a server-validated variant; never overwrites. */
  recordAlbumVariant(input: { memorialId: string; ownerId: string; mediaId: string; bytes: number }): Promise<number>;
  /** `album_variant_rejectable_v1` — true only while no variant is recorded for this media. */
  albumVariantRejectable(input: { memorialId: string; ownerId: string; mediaId: string }): Promise<boolean>;
  /** `read_owner_gallery_variants_v1` — recorded variant weights of the owner's ready gallery media. */
  readOwnerGalleryVariants(input: { memorialId: string; ownerId: string }): Promise<Map<string, number>>;
}

/** Raised when the capacity contract is absent from the database (migration not applied). */
export class AlbumContractUnavailableError extends Error {
  constructor() {
    super("The 10-B3 album contract is not available on this database.");
    this.name = "AlbumContractUnavailableError";
  }
}
