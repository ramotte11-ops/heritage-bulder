import { MEDIA_READ_URL_TTL_SECONDS } from "@/config/media";
import { authorizeMemorialAccess } from "@/lib/auth/memorial-access";
import type { HeritageActor } from "@/lib/auth/heritage-actor";
import { buildAlbumVariantPath } from "@/lib/media/album-variant";
import { isMediaIdentifier, isPathWithinMemorial } from "@/lib/media/media-path";
import type { MediaEngineDeps } from "@/lib/media/media-engine";
import { ALBUM_LOT_SIZE, type AlbumLotResult } from "@/lib/memorial/gallery/album-lot-types";
import type { Media } from "@/types/media";
import type { MediaRequest, MediaResolver, ResolvedMedia } from "./media-resolver";

/**
 * 10-B3-B — the family's own photographs (preview, Builder, publication
 * checks), signed as ONE group instead of one authorization, one read and
 * one signature per photograph.
 *
 *  - one ownership proof (`authorizeMemorialAccess`), one read of the
 *    memorial's ready media, one grouped signature, then ownership proven
 *    AGAIN: if access closed while the URLs were issued, none is returned
 *    (same rule as `createMediaReadUrl`);
 *  - only the memorial's own READY media of the requested purpose, whose
 *    stored path is inside the memorial, can resolve;
 *  - `deferGalleryAfter`: Gallery photographs requested beyond that count
 *    (family order) resolve as `deferred` — the preview's Album signs them
 *    lot by lot (`loadOwnerGalleryLot`).
 */
export function createOwnerDraftBatchResolver(
  deps: MediaEngineDeps,
  actor: HeritageActor,
  memorialId: string,
  options: { deferGalleryAfter?: number } = {},
): MediaResolver {
  type Pending = { request: MediaRequest; resolve: (value: ResolvedMedia | null) => void };
  let queue: Pending[] = [];
  let galleryCount = 0;
  let scheduled = false;
  const context = (async () => {
    const access = await authorizeMemorialAccess(deps, actor, memorialId);
    if (access.status !== "granted") return null;
    const rows = await deps.mediaRepository.listForMemorial({ memorialId: access.memorialId, status: "ready" });
    const variants = deps.albumMediaRepository
      ? await deps.albumMediaRepository.readOwnerGalleryVariants({ memorialId: access.memorialId, ownerId: access.ownerId }).catch(() => new Map<string, number>())
      : new Map<string, number>();
    return { access, byId: new Map(rows.map((row) => [row.id, row] as const)), variants };
  })().catch(() => null);

  async function flush() {
    scheduled = false;
    const batch = queue;
    queue = [];
    const ready = await context;
    if (ready === null) return batch.forEach((p) => p.resolve(null));
    const plan: { pending: Pending; media: Media; deferred: boolean; variantPath: string | null }[] = [];
    for (const pending of batch) {
      const media = ready.byId.get(pending.request.mediaId);
      if (media === undefined || media.purpose !== pending.request.purpose || media.status !== "ready"
        || !isPathWithinMemorial(media.storagePath, ready.access.memorialId)) {
        pending.resolve(null);
        continue;
      }
      let deferred = false;
      if (media.purpose === "gallery") {
        galleryCount += 1;
        deferred = options.deferGalleryAfter !== undefined && galleryCount > options.deferGalleryAfter;
      }
      const variantPath = media.purpose === "gallery" && ready.variants.has(media.id)
        ? buildAlbumVariantPath({ memorialId: media.memorialId, mediaId: media.id })
        : null;
      plan.push({ pending, media, deferred, variantPath });
    }
    const paths = plan.filter((p) => !p.deferred).flatMap((p) => (p.variantPath ? [p.media.storagePath, p.variantPath] : [p.media.storagePath]));
    let signed = new Map<string, string>();
    try {
      if (paths.length > 0) {
        signed = await deps.objectStore.createReadUrls({ paths, expiresInSeconds: MEDIA_READ_URL_TTL_SECONDS });
        const again = await authorizeMemorialAccess(deps, actor, memorialId);
        if (again.status !== "granted") signed = new Map();
      }
    } catch {
      signed = new Map();
    }
    for (const { pending, media, deferred, variantPath } of plan) {
      if (deferred) {
        pending.resolve({ mediaId: media.id, readUrl: "", deferred: true, width: media.width, height: media.height });
        continue;
      }
      const readUrl = signed.get(media.storagePath);
      pending.resolve(readUrl === undefined ? null : {
        mediaId: media.id,
        readUrl,
        width: media.width,
        height: media.height,
        variantUrl: variantPath === null ? null : signed.get(variantPath) ?? null,
      });
    }
  }

  // The same media asked twice within this resolver's life (the
  // publication checks the Hero, then assembles it) is answered once.
  const answered = new Map<string, Promise<ResolvedMedia | null>>();
  return (request) => {
    const key = `${request.purpose}:${request.mediaId}`;
    const known = answered.get(key);
    if (known !== undefined) return known;
    const answer = new Promise<ResolvedMedia | null>((resolve) => {
      queue.push({ request, resolve });
      if (!scheduled) {
        scheduled = true;
        // Every request of one assembly pass is queued synchronously; the
        // group is signed once they are all known.
        setTimeout(() => void flush(), 0);
      }
    });
    answered.set(key, answer);
    return answer;
  };
}

/**
 * 10-B3-B — one lot of the PRIVATE preview's Album: the owner's own ready
 * Gallery media among the requested ids, signed as one group between two
 * ownership proofs. Never more than 100 ids.
 */
export async function loadOwnerGalleryLot(
  deps: MediaEngineDeps,
  actor: HeritageActor,
  memorialId: string,
  mediaIds: unknown,
): Promise<AlbumLotResult> {
  if (!Array.isArray(mediaIds) || mediaIds.length === 0 || mediaIds.length > Math.max(ALBUM_LOT_SIZE, 100) || !mediaIds.every(isMediaIdentifier)) {
    return { status: "closed" };
  }
  const resolver = createOwnerDraftBatchResolver(deps, actor, memorialId);
  const resolved = await Promise.all(mediaIds.map((mediaId) => resolver({ mediaId, purpose: "gallery" })));
  const items = resolved.flatMap((r) => (r === null || r.readUrl === "" ? [] : [{ mediaId: r.mediaId, src: r.readUrl, variantSrc: r.variantUrl ?? null }]));
  if (items.length === 0 && resolved.every((r) => r === null)) {
    const access = await authorizeMemorialAccess(deps, actor, memorialId).catch(() => null);
    if (access === null || access.status !== "granted") return { status: "closed" };
  }
  return { status: "ok", items };
}
