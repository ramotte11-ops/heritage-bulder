import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { ALBUM_VARIANT_FILE_NAME, MEDIA_BUCKET, MEDIA_READ_URL_TTL_SECONDS } from "@/config/media";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { isPublicSlugShape } from "./read-public-memorial";
import type { AlbumLotItem, AlbumLotResult } from "@/lib/memorial/gallery/album-lot-types";

/**
 * 10-B3-B — the public Album, lot by lot.
 *
 * A lot is at most GALLERY_LOT_MAX media ids the visitor's page asks for.
 * The database (`read_public_gallery_lot_v1`) intersects them with the
 * gallery references of the CURRENT public copy, re-checking visibility
 * on every call: the cursor (version, ids) is never an authorization.
 * A different version answers `stale` with nothing in it, so two
 * published copies are never mixed.
 *
 * Signature (courrier Chef 11, Q5):
 *   1. read the public state (visibility, version, term);
 *   2. ONE grouped signature for the whole lot (Storage `createSignedUrls`),
 *      TTL ≤ 300 s and never beyond the term;
 *   3. read the state AGAIN: any change (withdrawal, deletion, expiry,
 *      republication) and NOTHING is returned for the lot;
 *   4. every token's expiry is checked against the term.
 * Two RPCs and one signature per lot, instead of two RPCs and one
 * signature per photograph. Nothing here is cacheable: callers answer
 * `no-store` and never put a signed URL in a shared cache.
 */

export { ALBUM_LOT_SIZE as GALLERY_LOT_SIZE } from "@/lib/memorial/gallery/album-lot-types";
export const GALLERY_LOT_MAX = 100;
export type GalleryLotItem = AlbumLotItem;
export type GalleryLotResult = AlbumLotResult;

type LotClient = Pick<SupabaseClient, "rpc" | "storage">;

interface PublicState {
  version: string;
  completeUntil: string | null;
}

async function readState(client: LotClient, slug: string): Promise<PublicState | null> {
  const { data, error } = await client.rpc("read_public_gallery_state_v1", { p_slug: slug });
  if (error || !Array.isArray(data) || data.length !== 1) return null;
  const row = data[0] as { version?: unknown; complete_until?: unknown };
  if (typeof row.version !== "string") return null;
  return { version: row.version, completeUntil: typeof row.complete_until === "string" ? row.complete_until : null };
}

/**
 * Both values come from the same timestamptz columns through the same
 * PostgREST serialization (microseconds kept), so the exact text is the
 * comparison: a millisecond parse would merge two republications.
 */
function sameInstant(a: string | null, b: string | null): boolean {
  return a === b;
}

/** The variant sits next to the original, in the same prefix. */
export function variantPathFor(storagePath: string): string | null {
  const slash = storagePath.lastIndexOf("/");
  return slash > 0 ? `${storagePath.slice(0, slash)}/${ALBUM_VARIANT_FILE_NAME}` : null;
}

function tokenExpiry(url: string): number | null {
  try {
    const parts = new URL(url).searchParams.get("token")?.split(".");
    if (parts?.length !== 3) return null;
    const { exp } = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown };
    return typeof exp === "number" && Number.isSafeInteger(exp) ? exp : null;
  } catch {
    return null;
  }
}

/**
 * Signs `paths` as one group, between two reads of the public state that
 * must agree with `version`. `null` = nothing may be returned.
 */
export async function signPublicPathsGrouped(input: {
  client: LotClient;
  slug: string;
  version: string;
  paths: readonly string[];
  now?: () => number;
}): Promise<Map<string, string> | null> {
  const now = input.now ?? Date.now;
  if (input.paths.length === 0) return new Map();
  const before = await readState(input.client, input.slug);
  if (before === null || !sameInstant(before.version, input.version)) return null;
  const deadline = before.completeUntil === null ? null : Date.parse(before.completeUntil);
  if (deadline !== null && !Number.isFinite(deadline)) return null;
  const ttl = deadline === null ? MEDIA_READ_URL_TTL_SECONDS : Math.min(MEDIA_READ_URL_TTL_SECONDS, Math.floor((deadline - now()) / 1000));
  if (ttl <= 0) return null;

  const { data, error } = await input.client.storage.from(MEDIA_BUCKET).createSignedUrls([...input.paths], ttl);
  if (error || !Array.isArray(data)) return null;

  const after = await readState(input.client, input.slug);
  if (after === null || !sameInstant(after.version, before.version) || !sameInstant(after.completeUntil, before.completeUntil)) return null;

  const signed = new Map<string, string>();
  const nowSeconds = Math.floor(now() / 1000);
  for (const entry of data) {
    if (entry.error || typeof entry.path !== "string" || typeof entry.signedUrl !== "string" || entry.signedUrl === "") continue;
    const exp = tokenExpiry(entry.signedUrl);
    if (exp === null || exp <= nowSeconds) return null;
    if (deadline !== null && exp > Math.floor(deadline / 1000)) return null;
    signed.set(entry.path, entry.signedUrl);
  }
  return signed;
}

interface LotRow {
  status?: unknown;
  items?: unknown;
}

interface LotItemRow {
  media_id?: unknown;
  storage_path?: unknown;
  album_variant_bytes?: unknown;
}

/** One lot of the public Album, or why there is none. */
export async function loadPublicGalleryLot(
  client: LotClient,
  input: { slug: unknown; version: unknown; mediaIds: unknown },
): Promise<GalleryLotResult> {
  const { slug, version, mediaIds } = input;
  if (!isPublicSlugShape(slug) || typeof version !== "string" || !Number.isFinite(Date.parse(version))) return { status: "closed" };
  if (!Array.isArray(mediaIds) || mediaIds.length === 0 || mediaIds.length > GALLERY_LOT_MAX) return { status: "closed" };
  if (!mediaIds.every(isMediaIdentifier)) return { status: "closed" };

  const { data, error } = await client.rpc("read_public_gallery_lot_v1", {
    p_slug: slug,
    p_version: version,
    p_media_ids: mediaIds,
  });
  if (error || !Array.isArray(data) || data.length !== 1) return { status: "closed" };
  const row = data[0] as LotRow;
  if (row.status === "stale") return { status: "stale" };
  if (row.status !== "ok" || !Array.isArray(row.items)) return { status: "closed" };

  const wanted: { mediaId: string; path: string; variant: string | null }[] = [];
  for (const raw of row.items as LotItemRow[]) {
    if (typeof raw.media_id !== "string" || typeof raw.storage_path !== "string") continue;
    const variant = typeof raw.album_variant_bytes === "number" && raw.album_variant_bytes > 0 ? variantPathFor(raw.storage_path) : null;
    wanted.push({ mediaId: raw.media_id, path: raw.storage_path, variant });
  }
  const paths = wanted.flatMap((w) => (w.variant === null ? [w.path] : [w.path, w.variant]));
  const signed = await signPublicPathsGrouped({ client, slug, version, paths });
  if (signed === null) return { status: "closed" };
  const items: GalleryLotItem[] = [];
  for (const w of wanted) {
    const src = signed.get(w.path);
    if (src === undefined) continue;
    items.push({ mediaId: w.mediaId, src, variantSrc: w.variant === null ? null : signed.get(w.variant) ?? null });
  }
  return { status: "ok", items };
}
