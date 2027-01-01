import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isLanguage } from "@/config/languages";
import { AVIS_SNAPSHOT_KEYS } from "@/lib/memorial/publication-policy";
import { resolveSkinVariantRuntime } from "@/lib/memorial/skin-runtime";
import { assembleMemorial, type AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import type { MemorialContent } from "@/types/memorial";
import { readSongReference } from "@/lib/memorial/music/song-content";
import { readPublicMemorial, type PublicMemorialMedia, type PublicMemorialRecord } from "./read-public-memorial";
import { GALLERY_LOT_SIZE, signPublicPathsGrouped, variantPathFor } from "./public-gallery-lots";
import { inspectGallery } from "@/lib/memorial/gallery-content";
import type { MediaResolver } from "@/lib/memorial/assembly/media-resolver";
import { signPublicStorageRead } from "./public-media-term";
import { createPublicSnapshotMediaResolver, type SignStoragePath } from "./public-snapshot-media-resolver";

/**
 * QG 016 / M2 — everything the public page `/hommage/[slug]` needs, in one
 * server-side step: read the published memorial (./read-public-memorial.ts),
 * then assemble its PUBLISHED SNAPSHOT through the one existing assembler
 * (`assembleMemorial` → `MemorialAssembly`) with the public media resolver.
 * No second rendering system, no renderer touched, no new section.
 *
 * Every outcome other than a fully assembled memorial is `unavailable`, and
 * the page answers all of them with the SAME neutral 404: unknown slug,
 * not published, withdrawn, expired, malformed row, unresolvable variant
 * or language, or a Hero that cannot be assembled (QG D1). Nothing tells a
 * visitor which case it was.
 *
 * Defence in depth on the offer: an `avis` snapshot can only hold
 * `AVIS_SNAPSHOT_KEYS` (the database refuses any other key — HD403); the
 * same allow-list is applied again here before assembly, so a premium key
 * (video, testimonials, memoryMessage…) could not reach a renderer even if
 * a snapshot ever carried one. An unknown access level is `unavailable`.
 */

export type PublicMemorialView =
  | {
      status: "ready";
      memorialId: string;
      assembled: AssembledMemorial;
      /** 10-B3-B — the public copy's version: the Album's lot cursor (never an authorization). */
      albumVersion: string;
      /** 07-MUSIQUE — la copie publiée porte une chanson. Ce n'est pas une autorisation de l'entendre. */
      hasSong: boolean;
    }
  | { status: "unavailable" };

export interface LoadPublicMemorialDeps {
  /** The service-role client (rpc for the read, storage for the signatures). */
  client: Pick<SupabaseClient, "rpc" | "storage" | "from">;
  /** Test seam; defaults to the private bucket signer. */
  sign?: SignStoragePath;
}

const AVIS_KEYS: ReadonlySet<string> = new Set(AVIS_SNAPSHOT_KEYS);

/** The snapshot content a public page may render for this access level, or `null`. */
export function publicContentFor(content: MemorialContent, accessLevel: unknown): MemorialContent | null {
  if (accessLevel === "complet") return content;
  if (accessLevel !== "avis") return null;
  const kept: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(content)) {
    if (AVIS_KEYS.has(key)) kept[key] = value;
  }
  return kept as MemorialContent;
}

export async function loadPublicMemorial(slug: unknown, deps: LoadPublicMemorialDeps): Promise<PublicMemorialView> {
  const read = await readPublicMemorial(deps.client, slug);
  if (read.status !== "found") return { status: "unavailable" };
  const memorial = read.memorial;

  const variant = resolveSkinVariantRuntime(memorial.skinVariant);
  if (variant.status !== "resolved") return { status: "unavailable" };
  if (typeof memorial.language !== "string" || !isLanguage(memorial.language)) return { status: "unavailable" };
  const content = publicContentFor(memorial.content, memorial.accessLevel);
  if (content === null) return { status: "unavailable" };

  let resolveMedia: MediaResolver;
  if (deps.sign === undefined) {
    // 10-B3-B — production: the Hero and the FIRST Album lot signed as one
    // group between two reads of the public state; later lots deferred.
    resolveMedia = await createGroupedPublicResolver(deps.client, memorial, content);
  } else {
    const sign = deps.sign;
    resolveMedia = createPublicSnapshotMediaResolver(
      memorial.media,
      (path) => signPublicStorageRead({
        client: deps.client,
        slug: memorial.slug,
        sign: (ttl) => ttl === undefined ? sign(path) : sign(path, ttl),
      }),
    );
  }
  const assembled = await assembleMemorial(
    { skin: memorial.skin, artisticUniverse: memorial.artisticUniverse, skinVariant: variant.variant, language: memorial.language, content },
    { resolveMedia },
  );
  if (assembled.status !== "assembled") return { status: "unavailable" };
  // Kept server-side: the route uses this validated id only to prove that
  // the current session owns the published memorial. It is never handed to
  // a public renderer or serialized for visitors.
  return { status: "ready", memorialId: memorial.memorialId, assembled, albumVersion: memorial.publishedAt, hasSong: readSongReference(content) !== null };
}

/**
 * 10-B3-B — the public resolver of the grouped path. Only media the
 * published snapshot references (the database's allow-list,
 * `read_public_memorial_v1`) can resolve, each with its exact purpose.
 * The Hero and the first GALLERY_LOT_SIZE gallery photographs (family
 * order) are signed together; the others resolve as `deferred` (no URL),
 * their place fixed by their measured dimensions.
 */
async function createGroupedPublicResolver(
  client: LoadPublicMemorialDeps["client"],
  memorial: PublicMemorialRecord,
  content: MemorialContent,
): Promise<MediaResolver> {
  const byId = new Map(memorial.media.map((media) => [media.mediaId, media] as const));
  const gallery = inspectGallery(content);
  const order = gallery.status === "valid"
    ? gallery.gallery.items.map((item) => byId.get(item.mediaId)).filter((m): m is PublicMemorialMedia => m !== undefined && m.purpose === "gallery")
    : [];
  const firstLot = new Set(order.slice(0, GALLERY_LOT_SIZE).map((m) => m.mediaId));

  let variants = new Map<string, number>();
  if (firstLot.size > 0) {
    const { data, error } = await client.rpc("read_public_gallery_variants_v1", { p_slug: memorial.slug });
    if (!error && Array.isArray(data)) {
      variants = new Map(
        (data as { media_id?: unknown; album_variant_bytes?: unknown }[])
          .filter((r) => typeof r.media_id === "string" && typeof r.album_variant_bytes === "number")
          .map((r) => [r.media_id as string, r.album_variant_bytes as number]),
      );
    }
  }

  const paths: string[] = [];
  for (const media of memorial.media) {
    if (media.purpose === "hero" || firstLot.has(media.mediaId)) {
      paths.push(media.storagePath);
      const variant = variants.has(media.mediaId) ? variantPathFor(media.storagePath) : null;
      if (media.purpose === "gallery" && variant !== null) paths.push(variant);
    }
  }
  const signed = await signPublicPathsGrouped({ client, slug: memorial.slug, version: memorial.publishedAt, paths });

  return async (request) => {
    const media = byId.get(request.mediaId);
    if (media === undefined || media.purpose !== request.purpose) return null;
    if (media.purpose === "gallery" && !firstLot.has(media.mediaId)) {
      return { mediaId: media.mediaId, readUrl: "", deferred: true, width: media.width, height: media.height };
    }
    const readUrl = signed?.get(media.storagePath);
    if (readUrl === undefined) return null;
    const variant = variants.has(media.mediaId) ? variantPathFor(media.storagePath) : null;
    return {
      mediaId: media.mediaId,
      readUrl,
      width: media.width,
      height: media.height,
      variantUrl: variant === null ? null : signed?.get(variant) ?? null,
    };
  };
}
