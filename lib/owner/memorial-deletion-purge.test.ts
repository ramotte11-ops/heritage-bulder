import { describe, expect, it, vi } from "vitest";
import { runMemorialDeletionPurge, type DeletionPurgeClaim } from "./memorial-deletion-purge";
import { clearDeletedMemorialVideos, type MuxPurgeCheckpoint } from "./memorial-deletion-mux";

const claim: DeletionPurgeClaim = {
  memorial_id: "9dc4284c-262b-4980-a56e-6634af22b31c",
  claim: "a02536c2-9fb5-4db8-a50d-bc259abc1a37",
  revision: 3, videos: [], storage_due: true, storage_shared: false,
};

describe("permanent deletion purge", () => {
  it("waits for the late-upload window and preserves shared resources", async () => {
    const deps = {
      claim: vi.fn(async () => claim)
        .mockResolvedValueOnce({ ...claim, storage_due: false })
        .mockResolvedValueOnce({ ...claim, storage_shared: true }),
      clearStorage: vi.fn(async () => "empty" as const),
      clearVideos: vi.fn(async () => "clear" as const),
      finish: vi.fn(async () => true),
    };
    expect(await runMemorialDeletionPurge(deps)).toBe("storage_pending");
    expect(await runMemorialDeletionPurge(deps)).toBe("storage_shared");
    expect(deps.clearStorage).not.toHaveBeenCalled();
    expect(deps.clearVideos).not.toHaveBeenCalled();
  });

  it("keeps a claim retryable after either provider fails and rejects stale completion", async () => {
    const deps = {
      claim: vi.fn(async () => claim),
      clearStorage: vi.fn(async () => "empty" as const).mockRejectedValueOnce(new Error("storage")),
      clearVideos: vi.fn(async () => "clear" as const).mockRejectedValueOnce(new Error("mux")),
      finish: vi.fn(async () => true),
    };
    expect(await runMemorialDeletionPurge(deps)).toBe("storage_unavailable");
    expect(await runMemorialDeletionPurge(deps)).toBe("mux_unavailable");
    deps.finish.mockResolvedValueOnce(false);
    expect(await runMemorialDeletionPurge(deps)).toBe("inventory_changed");
    expect(await runMemorialDeletionPurge(deps)).toBe("finished");
  });
});

describe("permanent Mux cleanup", () => {
  const options = { checkpoint: null, checkIdentity: async () => true };
  const unknown = [{ id: "video", upload_id: null, asset_id: null }];

  it("discovers an upload whose creation response was lost and deletes its late asset", async () => {
    const mux = {
      getDeletionUpload: vi.fn().mockResolvedValueOnce({ status: "waiting", assetId: null, videoId: "video" })
        .mockResolvedValueOnce({ status: "asset_created", assetId: "late", videoId: "video" }),
      cancelUpload: vi.fn(),
      getDeletionAsset: vi.fn().mockResolvedValueOnce({ videoId: "video", uploadId: "lost" }).mockResolvedValueOnce(null),
      deleteAsset: vi.fn(),
      listDirectUploads: vi.fn().mockResolvedValue([{ uploadId: "lost", videoId: "video" }, { uploadId: "unrelated", videoId: "other" }]),
      listAssetsFromUpload: vi.fn().mockResolvedValue(["late"]),
    };
    expect(await clearDeletedMemorialVideos(mux, unknown, options)).toEqual({ result: "clear", checkpoint: null });
    expect(mux.getDeletionUpload.mock.calls).toEqual([["lost"], ["lost"]]);
    expect(mux.deleteAsset).toHaveBeenCalledExactlyOnceWith("late");
    expect(mux.getDeletionAsset).toHaveBeenCalledTimes(2);
  });

  it("does not treat a cancellation acknowledgement as proof when the upload still waits", async () => {
    const mux = {
      getDeletionUpload: vi.fn().mockResolvedValue({ status: "waiting", assetId: null, videoId: "video" }),
      cancelUpload: vi.fn(),
      getDeletionAsset: vi.fn(),
      deleteAsset: vi.fn(),
      listDirectUploads: vi.fn(),
      listAssetsFromUpload: vi.fn().mockResolvedValue([]),
    };
    const outcome = await clearDeletedMemorialVideos(mux, [{ id: "video", upload_id: "upload", asset_id: null }], options);
    expect(outcome.result).toBe("mux_pending");
    expect(mux.cancelUpload).toHaveBeenCalledOnce();
    expect(mux.deleteAsset).not.toHaveBeenCalled();
  });

  it("uses a distinct retry result when the provider inventory exceeds the bounded scan", async () => {
    const mux = {
      getDeletionUpload: vi.fn(),
      cancelUpload: vi.fn(),
      getDeletionAsset: vi.fn(),
      deleteAsset: vi.fn(),
      listDirectUploads: vi.fn().mockResolvedValue(
        Array.from({ length: 100 }, (_, id) => ({ uploadId: String(id), videoId: "other" })),
      ),
      listAssetsFromUpload: vi.fn(),
    };
    const outcome = await clearDeletedMemorialVideos(mux, unknown, options);
    expect(outcome).toMatchObject({ result: "mux_inventory_incomplete", checkpoint: { page: 4 } });
    expect(mux.listDirectUploads).toHaveBeenCalledTimes(4);
    expect(mux.deleteAsset).not.toHaveBeenCalled();
  });

  it("resumes beyond 400 rows, checks both walks and restarts on a moved boundary", async () => {
    const rows = Array.from({ length: 540 }, (_, id) => ({ uploadId: `other-${id}`, videoId: "other" }));
    rows[489] = { uploadId: "lost", videoId: "video" };
    const mux = {
      getDeletionUpload: vi.fn().mockResolvedValue({ status: "asset_created", assetId: "late", videoId: "video" }),
      getDeletionAsset: vi.fn().mockResolvedValueOnce({ videoId: "video", uploadId: "lost" }).mockResolvedValue(null),
      listDirectUploads: vi.fn(async ({ page, limit }) => rows.slice((page - 1) * limit, page * limit)),
      listAssetsFromUpload: vi.fn().mockResolvedValue(["late"]),
      cancelUpload: vi.fn(),
      deleteAsset: vi.fn(),
    };
    let checkpoint: MuxPurgeCheckpoint | null = null;
    const scan = async () => {
      const start = mux.listDirectUploads.mock.calls.length;
      const outcome = await clearDeletedMemorialVideos(mux, unknown, {
        checkpoint: checkpoint ? JSON.parse(JSON.stringify(checkpoint)) : null, checkIdentity: options.checkIdentity,
      });
      checkpoint = outcome.checkpoint;
      expect(mux.listDirectUploads.mock.calls.length - start).toBeLessThanOrEqual(4);
      return outcome.result;
    };
    expect(await scan()).toBe("mux_inventory_incomplete");
    expect(checkpoint).toMatchObject({ page: 4 });
    rows[300] = { uploadId: "new-boundary", videoId: "other" };
    expect(await scan()).toBe("mux_inventory_incomplete");
    expect(checkpoint).toBeNull();
    expect(await scan()).toBe("mux_inventory_incomplete");
    expect(await scan()).toBe("mux_inventory_incomplete");
    expect(checkpoint).toMatchObject({ page: 0 });
    expect(await scan()).toBe("mux_inventory_incomplete");
    expect(mux.cancelUpload).not.toHaveBeenCalled();
    expect(mux.deleteAsset).not.toHaveBeenCalled();
    expect(await scan()).toBe("clear");
    expect(mux.deleteAsset).toHaveBeenCalledExactlyOnceWith("late");
  });

  it("keeps ambiguous or externally owned resources untouched", async () => {
    const mux = {
      getDeletionUpload: vi.fn().mockResolvedValue({ status: "waiting", assetId: null, videoId: "foreign" }),
      getDeletionAsset: vi.fn().mockResolvedValue({ videoId: "video", uploadId: null }),
      listDirectUploads: vi.fn().mockResolvedValue([{ uploadId: "one", videoId: "video" }, { uploadId: "two", videoId: "video" }]),
      listAssetsFromUpload: vi.fn(),
      cancelUpload: vi.fn(),
      deleteAsset: vi.fn(),
    };
    expect((await clearDeletedMemorialVideos(mux, unknown, options)).result).toBe("mux_inventory_incomplete");
    expect((await clearDeletedMemorialVideos(mux, [{ id: "video", upload_id: "one", asset_id: null }], options)).result)
      .toBe("mux_inventory_incomplete");
    const checkIdentity = vi.fn(async () => false);
    expect((await clearDeletedMemorialVideos(mux, [{ id: "video", upload_id: null, asset_id: "asset" }], {
      ...options, checkIdentity,
    })).result).toBe("mux_inventory_incomplete");
    expect(checkIdentity).toHaveBeenCalledExactlyOnceWith("video", null, "asset");
    expect(mux.cancelUpload).not.toHaveBeenCalled();
    expect(mux.deleteAsset).not.toHaveBeenCalled();
  });

  it("does not finalize a multi-page inventory whose order changes between complete walks", async () => {
    const rows = Array.from({ length: 110 }, (_, id) => ({ uploadId: `other-${id}`, videoId: "other" }));
    const mux = {
      getDeletionUpload: vi.fn(),
      getDeletionAsset: vi.fn(),
      listDirectUploads: vi.fn(async ({ page, limit }) => rows.slice((page - 1) * limit, page * limit)),
      listAssetsFromUpload: vi.fn(),
      cancelUpload: vi.fn(),
      deleteAsset: vi.fn(),
    };
    const first = await clearDeletedMemorialVideos(mux, unknown, options);
    expect(first).toMatchObject({ result: "mux_inventory_incomplete", checkpoint: { page: 0 } });
    rows.unshift({ uploadId: "moving", videoId: "other" });
    const changed = await clearDeletedMemorialVideos(mux, unknown, { ...options, checkpoint: first.checkpoint });
    expect(changed).toMatchObject({ result: "mux_inventory_incomplete", checkpoint: { page: 0 } });
    expect(await clearDeletedMemorialVideos(mux, unknown, { ...options, checkpoint: changed.checkpoint }))
      .toEqual({ result: "clear", checkpoint: null });
  });
});
