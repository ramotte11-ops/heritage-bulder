import { describe, expect, it, vi } from "vitest";
import { MEDIA_PENDING_TTL_MS } from "@/config/media";
import { reserveMediaUpload } from "./upload-lifecycle";
import { JPEG_BYTES, MEMORIAL_A, OWNER_A, createTestEngine, ownerActor } from "./test-fixtures";
import {
  SWEEP_CLOCK_MARGIN_MS,
  cleanupLifecycleAllows,
  formatMediaSweepReport,
  readMediaSweepMode,
  runScheduledMediaSweep,
} from "./scheduled-media-sweep";

/** M8-E3/E4 — nettoyage préparé, jamais actif sans décision explicite ; revue de sécurité. */

async function abandoned(engine: ReturnType<typeof createTestEngine>, purpose: "gallery" | "contribution" = "contribution") {
  const r = await reserveMediaUpload(engine, ownerActor(OWNER_A), { memorialId: MEMORIAL_A, purpose: "gallery", declaredMimeType: "image/jpeg" });
  if (!r.ok) throw new Error("reservation failed");
  const row = engine.mediaRepository.rows.get(r.value.mediaId)!;
  engine.mediaRepository.rows.set(row.id, { ...row, purpose });
  engine.objectStore.put(r.value.storagePath, JPEG_BYTES);
  return r.value;
}

const PAST_SAFE = MEDIA_PENDING_TTL_MS + SWEEP_CLOCK_MARGIN_MS + 1000;
const ZERO = { examined: 0, reclaimable: 0, blockedLifecycle: 0, skipped: 0, reclaimed: 0 };

describe("M8-E3/E4 — tâche de nettoyage des médias abandonnés (préparée, non activée)", () => {
  it("inerte par défaut : sans HERITAGE_MEDIA_SWEEP_MODE, rien n'est lu ni supprimé", async () => {
    expect(readMediaSweepMode({})).toBe("off");
    expect(readMediaSweepMode({ HERITAGE_MEDIA_SWEEP_MODE: "yes" })).toBe("off");
    const engine = createTestEngine();
    const a = await abandoned(engine);
    engine.advance(PAST_SAFE);
    expect(await runScheduledMediaSweep(engine, { mode: readMediaSweepMode({}) })).toEqual({ mode: "off", ...ZERO });
    expect(engine.objectStore.objects.has(a.storagePath)).toBe(true);
  });

  it("dry-run : classe et compte seulement, ne supprime rien", async () => {
    const engine = createTestEngine();
    const a = await abandoned(engine);
    engine.advance(PAST_SAFE);
    expect(await runScheduledMediaSweep(engine, { mode: "dry-run" })).toEqual({ mode: "dry-run", ...ZERO, examined: 1, reclaimable: 1 });
    expect(engine.mediaRepository.rows.has(a.mediaId)).toBe(true);
    expect(engine.objectStore.objects.has(a.storagePath)).toBe(true);
  });

  it("apply : la primitive existante, au-delà de 3 h + 15 min de marge seulement", async () => {
    const engine = createTestEngine();
    const a = await abandoned(engine);
    // Passé 3 h mais dans la marge d'horloge : une réservation encore possiblement en cours n'est pas touchée.
    engine.advance(MEDIA_PENDING_TTL_MS + SWEEP_CLOCK_MARGIN_MS - 60_000);
    expect(await runScheduledMediaSweep(engine, { mode: "apply" })).toEqual({ mode: "apply", ...ZERO });
    expect(engine.objectStore.objects.has(a.storagePath)).toBe(true);
    engine.advance(120_000);
    expect(await runScheduledMediaSweep(engine, { mode: "apply" })).toEqual({ mode: "apply", ...ZERO, examined: 1, reclaimable: 1, reclaimed: 1 });
    expect(engine.objectStore.objects.has(a.storagePath)).toBe(false);
    expect(engine.mediaRepository.rows.has(a.mediaId)).toBe(false);
  });

  it("hommage archivé : compté à part, JAMAIS nettoyé, même en apply", async () => {
    const engine = createTestEngine();
    const a = await abandoned(engine);
    engine.mediaSecurityRepository.snapshots.set(MEMORIAL_A, { status: "archived", firstPublishedAt: "2026-09-01T00:00:00Z", draftRevision: 3 });
    engine.advance(PAST_SAFE);
    expect(await runScheduledMediaSweep(engine, { mode: "apply" })).toEqual({ mode: "apply", ...ZERO, examined: 1, blockedLifecycle: 1 });
    expect(engine.objectStore.objects.has(a.storagePath)).toBe(true);
    expect(engine.mediaRepository.rows.has(a.mediaId)).toBe(true);
  });

  it("un média prêt (photo publiée ou à examiner) n'est jamais vu", async () => {
    const engine = createTestEngine();
    const a = await abandoned(engine);
    const row = engine.mediaRepository.rows.get(a.mediaId)!;
    engine.mediaRepository.rows.set(a.mediaId, { ...row, status: "ready", sizeBytes: 100 });
    engine.advance(PAST_SAFE);
    expect(await runScheduledMediaSweep(engine, { mode: "apply" })).toEqual({ mode: "apply", ...ZERO });
    expect(engine.objectStore.objects.has(a.storagePath)).toBe(true);
  });

  it("un chemin hors de son hommage est ignoré et compté, jamais supprimé", async () => {
    const engine = createTestEngine();
    const a = await abandoned(engine);
    const row = engine.mediaRepository.rows.get(a.mediaId)!;
    engine.mediaRepository.rows.set(a.mediaId, { ...row, storagePath: `../${row.storagePath}` });
    engine.advance(PAST_SAFE);
    expect(await runScheduledMediaSweep(engine, { mode: "apply" })).toEqual({ mode: "apply", ...ZERO, examined: 1, skipped: 1 });
  });

  it("règle du cycle de vie identique à reserve_pending_media_cleanup_v1", () => {
    const at = "2026-09-01T00:00:00Z";
    expect(cleanupLifecycleAllows({ status: "draft", firstPublishedAt: null, draftRevision: 0 }, "gallery")).toBe(true);
    expect(cleanupLifecycleAllows({ status: "published", firstPublishedAt: at, draftRevision: 0 }, "contribution")).toBe(true);
    expect(cleanupLifecycleAllows({ status: "published", firstPublishedAt: at, draftRevision: 0 }, "hero")).toBe(false);
    expect(cleanupLifecycleAllows({ status: "archived", firstPublishedAt: at, draftRevision: 0 }, "contribution")).toBe(false);
    expect(cleanupLifecycleAllows({ status: "published", firstPublishedAt: null, draftRevision: 0 }, "gallery")).toBe(false);
  });

  it("journal : des nombres seulement", () => {
    expect(formatMediaSweepReport({ mode: "dry-run", examined: 3, reclaimable: 2, blockedLifecycle: 1, skipped: 0, reclaimed: 0 })).toBe(
      "media-sweep mode=dry-run examined=3 reclaimable=2 blocked=1 skipped=0 reclaimed=0",
    );
  });

  it("préserve les autres médias, même si une galerie est plus ancienne que la contribution", async () => {
    const engine = createTestEngine();
    const gallery = await abandoned(engine, "gallery");
    engine.advance(1000);
    const contribution = await abandoned(engine);
    engine.advance(PAST_SAFE);
    expect(await runScheduledMediaSweep(engine, { mode: "apply", limit: 1 })).toEqual({ mode: "apply", ...ZERO, examined: 1, reclaimable: 1, reclaimed: 1 });
    expect(engine.mediaRepository.rows.has(gallery.mediaId)).toBe(true);
    expect(engine.objectStore.objects.has(gallery.storagePath)).toBe(true);
    expect(engine.mediaRepository.rows.has(contribution.mediaId)).toBe(false);
  });

  it("affiche les photos détachées en dry-run et reprend une suppression Storage interrompue en apply", async () => {
    const engine = createTestEngine();
    const photo = await abandoned(engine, "gallery");
    const mediaRepository = Object.assign(engine.mediaRepository, {
      async findPostPublicationCleanup() {
        const row = engine.mediaRepository.rows.get(photo.mediaId);
        return row ? [row] : [];
      },
    });
    const deps = { ...engine, mediaRepository };
    engine.advance(PAST_SAFE);
    expect(await runScheduledMediaSweep(deps, { mode: "dry-run" })).toEqual({
      mode: "dry-run", ...ZERO, examined: 1, reclaimable: 1,
    });
    expect(engine.mediaSecurityRepository.hasPendingCleanupClaim(photo.mediaId)).toBe(false);
    engine.objectStore.failOn.removeByPrefix = new Error("storage unavailable");
    const first = await runScheduledMediaSweep(deps, { mode: "apply" });
    expect(first.reclaimed).toBe(0);
    expect(engine.mediaSecurityRepository.hasPendingCleanupClaim(photo.mediaId)).toBe(true);
    expect(engine.objectStore.objects.has(photo.storagePath)).toBe(true);
    delete engine.objectStore.failOn.removeByPrefix;
    const retry = await runScheduledMediaSweep(deps, { mode: "apply" });
    expect(retry.reclaimed).toBe(1);
    expect(engine.mediaRepository.rows.has(photo.mediaId)).toBe(false);
    expect(engine.objectStore.objects.has(photo.storagePath)).toBe(false);
  });

  it("offre les places photo restantes aux réservations avant publication avec la même fenêtre", async () => {
    const engine = createTestEngine();
    const earlier = await abandoned(engine, "gallery");
    engine.advance(1);
    const neverUploaded = await reserveMediaUpload(engine, ownerActor(OWNER_A), {
      memorialId: MEMORIAL_A, purpose: "hero", declaredMimeType: "image/jpeg",
    });
    expect(neverUploaded.ok).toBe(true);
    const cleanupPrePublicationPhoto = vi.fn(async () => true);
    const deps = { ...engine, cleanupPrePublicationPhoto };
    engine.advance(MEDIA_PENDING_TTL_MS);
    expect(await runScheduledMediaSweep(deps, { mode: "apply", limit: 1 })).toEqual({ mode: "apply", ...ZERO });
    engine.advance(SWEEP_CLOCK_MARGIN_MS + 1000);
    expect(await runScheduledMediaSweep(deps, { mode: "dry-run", limit: 1 })).toMatchObject({ examined: 1, reclaimed: 0 });
    expect(cleanupPrePublicationPhoto).not.toHaveBeenCalled();
    expect(await runScheduledMediaSweep(deps, { mode: "apply", limit: 1 })).toMatchObject({ examined: 1, reclaimed: 1 });
    expect(cleanupPrePublicationPhoto).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: earlier.mediaId }), expect.any(Date), expect.any(Function),
    );
    engine.mediaSecurityRepository.snapshots.set(MEMORIAL_A, {
      status: "editing", firstPublishedAt: "2026-09-01T00:00:00Z", draftRevision: 3,
    });
    expect(await runScheduledMediaSweep(deps, { mode: "apply", limit: 1 })).toEqual({ mode: "apply", ...ZERO });
    expect(cleanupPrePublicationPhoto).toHaveBeenCalledTimes(1);
  });

  it("réserve les places restantes aux retraits persistés et déduplique la file photo", async () => {
    const engine = createTestEngine();
    const detached = await abandoned(engine, "gallery");
    const orphan = await abandoned(engine, "gallery");
    const ready = (id: string) => {
      const row = { ...engine.mediaRepository.rows.get(id)!, status: "ready" as const, sizeBytes: 100 };
      engine.mediaRepository.rows.set(id, row);
      return row;
    };
    const savedRemoval = ready(detached.mediaId);
    ready(orphan.mediaId);
    engine.advance(PAST_SAFE);
    const deps = {
      ...engine, findPrePublicationCleanup: vi.fn(async () => [savedRemoval, savedRemoval]),
      cleanupPrePublicationPhoto: vi.fn(async () => true),
    };
    expect(await runScheduledMediaSweep(deps, { mode: "apply", limit: 2 })).toMatchObject({ examined: 1, reclaimed: 1 });
    expect(deps.cleanupPrePublicationPhoto).toHaveBeenCalledExactlyOnceWith(savedRemoval, expect.any(Date), expect.any(Function));
  });
});
