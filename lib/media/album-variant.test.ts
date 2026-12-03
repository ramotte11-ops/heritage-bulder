import { describe, expect, it, vi } from "vitest";
import { MEDIA_PENDING_TTL_MS } from "@/config/media";
import type { AlbumMediaRepository } from "@/lib/adapters/album-media-repository";
import { albumVariantSize, buildAlbumVariantPath, uploadPermissionIsBounded, validateAlbumVariant, type DecodedVariant } from "./album-variant";
import { finalizeMediaUpload, reserveMediaUpload, settleAlbumVariant } from "./upload-lifecycle";
import { MEMORIAL_A, OWNER_A, OWNER_B, createTestEngine, jpegWithDimensions, ownerActor, webpVp8xWithDimensions } from "./test-fixtures";

/**
 * 10-B3-B — album variant: real permission lifetime, validation of the
 * real bytes, recording without overwrite, removal of an invalid variant
 * only while nothing is recorded, idempotent resume (courrier Chef 11, Q4).
 */

const jwt = (exp: number) =>
  `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.sig`;

const goodDecoder = (width: number, height: number, extra: Partial<DecodedVariant> = {}) =>
  vi.fn(async (): Promise<DecodedVariant> => ({ format: "webp", width, height, hasMetadata: false, ...extra }));

function fakeAlbumRepository(overrides: Partial<AlbumMediaRepository> = {}) {
  const recorded = new Map<string, number>();
  const repo: AlbumMediaRepository & { recorded: Map<string, number> } = {
    recorded,
    declareGalleryReplacement: vi.fn(async () => {}),
    galleryUploadOpen: vi.fn(async () => true),
    recordAlbumVariant: vi.fn(async ({ mediaId, bytes }) => {
      const current = recorded.get(mediaId);
      if (current !== undefined && current !== bytes) throw new Error("already recorded");
      recorded.set(mediaId, bytes);
      return bytes;
    }),
    albumVariantRejectable: vi.fn(async ({ mediaId }) => !recorded.has(mediaId)),
    readOwnerGalleryVariants: vi.fn(async () => new Map(recorded)),
    ...overrides,
  };
  return repo;
}

function engineWithAlbum(options: { decoder?: ReturnType<typeof goodDecoder>; repo?: ReturnType<typeof fakeAlbumRepository>; tokenExp?: (nowMs: number) => number } = {}) {
  const engine = createTestEngine();
  const repo = options.repo ?? fakeAlbumRepository();
  engine.albumMediaRepository = repo;
  engine.decodeAlbumVariant = options.decoder ?? goodDecoder(960, 640);
  const nowMs = engine.now().getTime();
  const exp = options.tokenExp ? options.tokenExp(nowMs) : Math.floor((nowMs + 2 * 3600_000) / 1000);
  const original = engine.objectStore.createUploadPermission.bind(engine.objectStore);
  engine.objectStore.createUploadPermission = async (input) => ({ ...(await original(input)), token: jwt(exp) });
  return { engine, repo };
}

async function reserveGallery(engine: ReturnType<typeof createTestEngine>) {
  const reserved = await reserveMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, purpose: "gallery", declaredMimeType: "image/jpeg" });
  if (!reserved.ok) throw new Error(reserved.code);
  return reserved.value;
}

describe("uploadPermissionIsBounded — the REAL lifetime read in the token", () => {
  const issuedAtMs = Date.parse("2026-12-02T12:00:00Z");
  it("accepts the platform's two hours, which end before the cleanup window (3 h) minus a margin", () => {
    expect(uploadPermissionIsBounded({ token: jwt(issuedAtMs / 1000 + 7200), issuedAtMs, reservationCreatedAtMs: issuedAtMs })).toBe(true);
  });
  it("refuses a token living longer than the platform's documented lifetime or the cleanup window", () => {
    expect(uploadPermissionIsBounded({ token: jwt(issuedAtMs / 1000 + 7200 + 120), issuedAtMs, reservationCreatedAtMs: issuedAtMs })).toBe(false);
    expect(uploadPermissionIsBounded({ token: jwt(issuedAtMs / 1000 + 7000), issuedAtMs, reservationCreatedAtMs: issuedAtMs - MEDIA_PENDING_TTL_MS + 3600_000 })).toBe(false);
  });
  it("refuses an unreadable, expired or non-JWT token (no variant, never a guess)", () => {
    expect(uploadPermissionIsBounded({ token: "token-path", issuedAtMs, reservationCreatedAtMs: issuedAtMs })).toBe(false);
    expect(uploadPermissionIsBounded({ token: jwt(issuedAtMs / 1000 - 1), issuedAtMs, reservationCreatedAtMs: issuedAtMs })).toBe(false);
    expect(uploadPermissionIsBounded({ token: "a.b.c", issuedAtMs, reservationCreatedAtMs: issuedAtMs })).toBe(false);
  });
});

describe("validateAlbumVariant — the real bytes, decoded", () => {
  const original = { width: 1600, height: 1067 };
  const bytes = webpVp8xWithDimensions(960, 640);
  it("accepts a decodable WebP within 960 px, same proportion, no metadata", async () => {
    await expect(validateAlbumVariant(bytes, original, goodDecoder(960, 640))).resolves.toMatchObject({ ok: true, width: 960, height: 640 });
  });
  it.each([
    ["a JPEG", jpegWithDimensions(960, 640), goodDecoder(960, 640), "not_webp"],
    ["an undecodable file", bytes, vi.fn(async () => { throw new Error("corrupt"); }), "undecodable"],
    ["a decoded format that is not WebP", bytes, goodDecoder(960, 640, { format: "png" }), "not_webp"],
    ["a decoded size that disagrees with the header", bytes, goodDecoder(961, 640), "undecodable"],
    ["personal metadata (EXIF / XMP / IPTC)", bytes, goodDecoder(960, 640, { hasMetadata: true }), "metadata"],
    ["an oversized colour profile (could hide data)", bytes, goodDecoder(960, 640, { iccBytes: 4097 }), "metadata"],
  ] as const)("refuses %s", async (_label, input, decoder, reason) => {
    await expect(validateAlbumVariant(input, original, decoder)).resolves.toEqual({ ok: false, reason });
  });
  it("accepts the browser's sRGB colour profile (≈ 456 bytes, present in every canvas WebP, originals included)", async () => {
    await expect(validateAlbumVariant(bytes, original, goodDecoder(960, 640, { iccBytes: 456 }))).resolves.toMatchObject({ ok: true });
  });
  it("refuses dimensions above 960 or above the original, and another orientation or proportion", async () => {
    const big = webpVp8xWithDimensions(1200, 800);
    await expect(validateAlbumVariant(big, original, goodDecoder(1200, 800))).resolves.toEqual({ ok: false, reason: "dimensions" });
    const portrait = webpVp8xWithDimensions(640, 960);
    await expect(validateAlbumVariant(portrait, original, goodDecoder(640, 960))).resolves.toEqual({ ok: false, reason: "orientation" });
    const squashed = webpVp8xWithDimensions(960, 540);
    await expect(validateAlbumVariant(squashed, original, goodDecoder(960, 540))).resolves.toEqual({ ok: false, reason: "orientation" });
  });
  it("refuses an empty file or one above 300 Ko", async () => {
    await expect(validateAlbumVariant(new Uint8Array(0), original, goodDecoder(1, 1))).resolves.toEqual({ ok: false, reason: "too_large" });
    await expect(validateAlbumVariant(new Uint8Array(300 * 1024 + 1), original, goodDecoder(1, 1))).resolves.toEqual({ ok: false, reason: "too_large" });
  });
  it("albumVariantSize fits within 960 px and never enlarges", () => {
    expect(albumVariantSize(1600, 1067)).toEqual({ width: 960, height: 640 });
    expect(albumVariantSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe("reservation — the variant permission", () => {
  it("is issued for the EXACT sibling path, in the same reservation, when bounded and still open", async () => {
    const { engine, repo } = engineWithAlbum();
    const reserved = await reserveGallery(engine);
    expect(reserved.variantUpload?.storagePath).toBe(buildAlbumVariantPath({ memorialId: MEMORIAL_A, mediaId: reserved.mediaId }));
    expect(reserved.variantUpload?.storagePath).toBe(`${MEMORIAL_A}/${reserved.mediaId}/album-960.webp`);
    expect(repo.galleryUploadOpen).toHaveBeenCalledWith(expect.objectContaining({ memorialId: MEMORIAL_A, ownerId: OWNER_A, mediaId: reserved.mediaId }));
  });
  it("is withheld when the token would outlive the cleanup safety window (no variant, photograph unaffected)", async () => {
    const { engine } = engineWithAlbum({ tokenExp: (now) => Math.floor((now + 3 * 3600_000) / 1000) });
    const reserved = await reserveGallery(engine);
    expect(reserved.variantUpload).toBeUndefined();
    expect(reserved.uploadToken).toBeTruthy();
  });
  it("hands out NO permission at all when the upload is no longer open (cleanup claim, deleted memorial)", async () => {
    const repo = fakeAlbumRepository({ galleryUploadOpen: vi.fn(async () => false) });
    const { engine } = engineWithAlbum({ repo });
    await expect(reserveMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, purpose: "gallery", declaredMimeType: "image/jpeg" }))
      .resolves.toEqual({ ok: false, code: "access_denied" });
  });
  it("never concerns the Hero", async () => {
    const { engine, repo } = engineWithAlbum();
    const reserved = await reserveMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, purpose: "hero", declaredMimeType: "image/jpeg" });
    expect(reserved.ok && reserved.value.variantUpload).toBeFalsy();
    expect(repo.galleryUploadOpen).not.toHaveBeenCalled();
  });
});

describe("finalization — validate, record, never overwrite, resume", () => {
  async function uploadWithVariant(engine: ReturnType<typeof createTestEngine>, variantBytes: Uint8Array | null) {
    const reserved = await reserveGallery(engine);
    engine.objectStore.put(reserved.storagePath, jpegWithDimensions(1600, 1067));
    if (variantBytes) engine.objectStore.put(`${MEMORIAL_A}/${reserved.mediaId}/album-960.webp`, variantBytes);
    return reserved;
  }

  it("records a valid variant measured from the stored object", async () => {
    const { engine, repo } = engineWithAlbum();
    const reserved = await uploadWithVariant(engine, webpVp8xWithDimensions(960, 640));
    const result = await finalizeMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, mediaId: reserved.mediaId });
    expect(result.ok).toBe(true);
    expect(repo.recorded.get(reserved.mediaId)).toBe(webpVp8xWithDimensions(960, 640).byteLength);
  });

  it("removes an invalid variant (that one object only) while nothing is recorded; the photograph is still accepted", async () => {
    const { engine, repo } = engineWithAlbum({ decoder: goodDecoder(960, 640, { hasMetadata: true }) });
    const reserved = await uploadWithVariant(engine, webpVp8xWithDimensions(960, 640));
    const result = await finalizeMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, mediaId: reserved.mediaId });
    expect(result.ok).toBe(true);
    expect(repo.recorded.size).toBe(0);
    expect(engine.objectStore.objects.has(`${MEMORIAL_A}/${reserved.mediaId}/album-960.webp`)).toBe(false);
    expect(engine.objectStore.objects.has(reserved.storagePath)).toBe(true);
  });

  it("never deletes a variant once recorded, even if a later (stale) finalization finds it invalid", async () => {
    const decoder = goodDecoder(960, 640);
    const { engine, repo } = engineWithAlbum({ decoder });
    const reserved = await uploadWithVariant(engine, webpVp8xWithDimensions(960, 640));
    await finalizeMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, mediaId: reserved.mediaId });
    decoder.mockImplementation(async () => { throw new Error("transient decoder failure"); });
    await finalizeMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, mediaId: reserved.mediaId });
    expect(repo.recorded.has(reserved.mediaId)).toBe(true);
    expect(engine.objectStore.objects.has(`${MEMORIAL_A}/${reserved.mediaId}/album-960.webp`)).toBe(true);
  });

  it("resumes an interruption between validation and recording on the next finalization (idempotent)", async () => {
    const repo = fakeAlbumRepository();
    const record = repo.recordAlbumVariant as ReturnType<typeof vi.fn>;
    const real = record.getMockImplementation()!;
    record.mockImplementationOnce(async () => { throw new Error("network lost"); });
    const { engine } = engineWithAlbum({ repo });
    const reserved = await uploadWithVariant(engine, webpVp8xWithDimensions(960, 640));
    expect((await finalizeMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, mediaId: reserved.mediaId })).ok).toBe(true);
    expect(repo.recorded.size).toBe(0);
    record.mockImplementation(real);
    expect((await finalizeMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, mediaId: reserved.mediaId })).ok).toBe(true);
    expect(repo.recorded.has(reserved.mediaId)).toBe(true);
  });

  it("without a variant file: nothing recorded, photograph accepted (fallback on the main image)", async () => {
    const { engine, repo } = engineWithAlbum();
    const reserved = await uploadWithVariant(engine, null);
    expect((await finalizeMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, mediaId: reserved.mediaId })).ok).toBe(true);
    expect(repo.recordAlbumVariant).not.toHaveBeenCalled();
  });

  it("settleAlbumVariant never runs for another owner's request path, a Hero, or a non-ready media", async () => {
    const { engine } = engineWithAlbum();
    const skipped = await settleAlbumVariant(engine, {
      id: "cccccccc-cccc-4ccc-8ccc-000000000999", memorialId: MEMORIAL_A, ownerId: OWNER_B, storagePath: `${MEMORIAL_A}/x/original.jpg`,
      mediaType: "photo", purpose: "hero", status: "ready", mimeType: "image/jpeg", originalFilename: null, sizeBytes: 1, width: 10, height: 10,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    expect(skipped).toBe("skipped");
  });
});
