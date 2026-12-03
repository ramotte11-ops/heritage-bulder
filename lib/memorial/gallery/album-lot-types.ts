import { ALBUM_VARIANT_MAX_SIDE } from "@/config/media";

/**
 * 10-B3-B — the shape of one Album lot, shared by the server signers
 * (public and owner) and the browser hook. Types only, no I/O.
 */
export const ALBUM_LOT_SIZE = 60;
/** A signed URL is re-requested past this age (TTL 300 s). */
export const ALBUM_LOT_REFRESH_AFTER_MS = 240_000;

export interface AlbumLotItem {
  mediaId: string;
  /** Signed URL of the main photograph (the Viewer always uses it). */
  src: string;
  /** Signed URL of the validated `album-960.webp`, or `null` (fallback on `src`). */
  variantSrc: string | null;
}

export type AlbumLotResult =
  | { status: "ok"; items: AlbumLotItem[] }
  /** The public copy changed: reload the page's metadata, never mix two copies. */
  | { status: "stale" }
  /** Rights closed (withdrawn, deleted, expired, not the owner…): nothing is returned. */
  | { status: "closed" };

export type AlbumLotLoader = (mediaIds: string[]) => Promise<AlbumLotResult>;

/**
 * 10-B3-B — the variant a print may use: its signed URL and its natural
 * width (the original fitted within 960 px, never enlarged). `null` when
 * there is no validated variant or the original is not larger.
 */
export function familyMediaVariant(media: { src: string; variantSrc?: string | null; width: number; height: number }): { src: string; width: number } | null {
  if (!media.variantSrc || media.src === "") return null;
  const longest = Math.max(media.width, media.height);
  if (!(longest > ALBUM_VARIANT_MAX_SIDE)) return null;
  return { src: media.variantSrc, width: Math.max(1, Math.round(media.width * (ALBUM_VARIANT_MAX_SIDE / longest))) };
}
