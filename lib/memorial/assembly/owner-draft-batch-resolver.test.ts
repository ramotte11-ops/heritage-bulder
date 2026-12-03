import { describe, expect, it, vi } from "vitest";
import { MEMORIAL_A, MEMORIAL_B, OWNER_A, OWNER_B, createTestEngine, ownerActor } from "@/lib/media/test-fixtures";
import type { Media } from "@/types/media";
import { createOwnerDraftBatchResolver, loadOwnerGalleryLot } from "./owner-draft-batch-resolver";

/**
 * 10-B3-B — the family's own photographs signed as ONE group: one
 * ownership proof, one read, one grouped signature, ownership proven again;
 * only the memorial's own ready media of the requested purpose; Album
 * photographs beyond the first lot deferred.
 */

function row(engine: ReturnType<typeof createTestEngine>, memorialId: string, ownerId: string, n: number, purpose: "hero" | "gallery" = "gallery", status: "ready" | "pending" = "ready"): Media {
  const id = `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
  const media: Media = {
    id, memorialId, ownerId, storagePath: `${memorialId}/${id}/original.webp`, mediaType: "photo", purpose, status,
    mimeType: "image/webp", originalFilename: null, sizeBytes: 1000, width: 1600, height: 1067,
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString(), updatedAt: new Date().toISOString(),
  };
  engine.mediaRepository.rows.set(id, media);
  return media;
}

describe("createOwnerDraftBatchResolver", () => {
  it("signs the Hero and the gallery requested in one assembly pass as ONE group, with their variants", async () => {
    const engine = createTestEngine();
    engine.albumMediaRepository = {
      declareGalleryReplacement: vi.fn(), galleryUploadOpen: vi.fn(), recordAlbumVariant: vi.fn(), albumVariantRejectable: vi.fn(),
      readOwnerGalleryVariants: vi.fn(async () => new Map([[`eeeeeeee-eeee-4eee-8eee-${String(2).padStart(12, "0")}`, 120000]])),
    };
    const hero = row(engine, MEMORIAL_A, OWNER_A, 1, "hero");
    const gallery = [2, 3, 4].map((n) => row(engine, MEMORIAL_A, OWNER_A, n));
    const resolve = createOwnerDraftBatchResolver(engine, ownerActor(OWNER_A), MEMORIAL_A);
    const [h, ...g] = await Promise.all([resolve({ mediaId: hero.id, purpose: "hero" }), ...gallery.map((m) => resolve({ mediaId: m.id, purpose: "gallery" }))]);
    expect(h?.readUrl).toContain(hero.storagePath);
    expect(g.map((x) => x?.mediaId)).toEqual(gallery.map((m) => m.id));
    expect(g[0]?.variantUrl).toContain("album-960.webp");
    expect(g[1]?.variantUrl).toBeNull();
    expect(engine.objectStore.groupedSignatures).toHaveLength(1);
  });

  it("defers gallery photographs beyond the first lot (no URL, measured dimensions kept)", async () => {
    const engine = createTestEngine();
    const gallery = [1, 2, 3, 4].map((n) => row(engine, MEMORIAL_A, OWNER_A, n));
    const resolve = createOwnerDraftBatchResolver(engine, ownerActor(OWNER_A), MEMORIAL_A, { deferGalleryAfter: 2 });
    const out = await Promise.all(gallery.map((m) => resolve({ mediaId: m.id, purpose: "gallery" })));
    expect(out.map((x) => x?.deferred === true)).toEqual([false, false, true, true]);
    expect(out[3]).toEqual({ mediaId: gallery[3].id, readUrl: "", deferred: true, width: 1600, height: 1067 });
    expect(engine.objectStore.groupedSignatures[0]).toHaveLength(2);
  });

  it("never resolves another memorial's media, a pending one, or a wrong purpose", async () => {
    const engine = createTestEngine();
    const foreign = row(engine, MEMORIAL_B, OWNER_B, 1);
    const pending = row(engine, MEMORIAL_A, OWNER_A, 2, "gallery", "pending");
    const hero = row(engine, MEMORIAL_A, OWNER_A, 3, "hero");
    const resolve = createOwnerDraftBatchResolver(engine, ownerActor(OWNER_A), MEMORIAL_A);
    const out = await Promise.all([
      resolve({ mediaId: foreign.id, purpose: "gallery" }),
      resolve({ mediaId: pending.id, purpose: "gallery" }),
      resolve({ mediaId: hero.id, purpose: "gallery" }),
    ]);
    expect(out).toEqual([null, null, null]);
  });

  it("a non-owner gets nothing and nothing is signed", async () => {
    const engine = createTestEngine();
    const media = row(engine, MEMORIAL_A, OWNER_A, 1);
    const resolve = createOwnerDraftBatchResolver(engine, ownerActor(OWNER_B), MEMORIAL_A);
    await expect(resolve({ mediaId: media.id, purpose: "gallery" })).resolves.toBeNull();
    expect(engine.objectStore.groupedSignatures).toHaveLength(0);
  });

  it("access closed while the group was being signed: no URL is returned", async () => {
    const engine = createTestEngine();
    const media = row(engine, MEMORIAL_A, OWNER_A, 1);
    const original = engine.objectStore.createReadUrls.bind(engine.objectStore);
    engine.objectStore.createReadUrls = async (input) => {
      const signed = await original(input);
      engine.memorialOwnershipRepository = { findOwnerIdForMemorial: async () => null } as never;
      return signed;
    };
    const resolve = createOwnerDraftBatchResolver(engine, ownerActor(OWNER_A), MEMORIAL_A);
    await expect(resolve({ mediaId: media.id, purpose: "gallery" })).resolves.toBeNull();
  });
});

describe("loadOwnerGalleryLot — the private preview's Album lots", () => {
  it("signs the owner's ready gallery media among the requested ids", async () => {
    const engine = createTestEngine();
    const media = [1, 2].map((n) => row(engine, MEMORIAL_A, OWNER_A, n));
    const result = await loadOwnerGalleryLot(engine, ownerActor(OWNER_A), MEMORIAL_A, media.map((m) => m.id));
    expect(result.status).toBe("ok");
    expect(result.status === "ok" && result.items.map((i) => i.mediaId)).toEqual(media.map((m) => m.id));
  });
  it("is closed for a stranger and for malformed or oversized requests", async () => {
    const engine = createTestEngine();
    const media = row(engine, MEMORIAL_A, OWNER_A, 1);
    await expect(loadOwnerGalleryLot(engine, ownerActor(OWNER_B), MEMORIAL_A, [media.id])).resolves.toEqual({ status: "closed" });
    await expect(loadOwnerGalleryLot(engine, ownerActor(OWNER_A), MEMORIAL_A, ["x"])).resolves.toEqual({ status: "closed" });
    await expect(loadOwnerGalleryLot(engine, ownerActor(OWNER_A), MEMORIAL_A, Array(101).fill(media.id))).resolves.toEqual({ status: "closed" });
  });
});
