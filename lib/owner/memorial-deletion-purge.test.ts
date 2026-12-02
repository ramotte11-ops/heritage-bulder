import { describe, expect, it, vi } from "vitest";
import { runMemorialDeletionPurge, type DeletionPurgeClaim } from "./memorial-deletion-purge";
import { clearDeletedMemorialVideos } from "./memorial-deletion-mux";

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
  it("discovers an upload whose creation response was lost and deletes its late asset", async () => {
    const mux = {
      getUpload: vi.fn().mockResolvedValueOnce({ status: "waiting", assetId: null })
        .mockResolvedValueOnce({ status: "asset_created", assetId: "late" }),
      cancelUpload: vi.fn(),
      getAsset: vi.fn().mockResolvedValueOnce({ status: "ready" }).mockResolvedValueOnce(null),
      deleteAsset: vi.fn(),
      listDirectUploads: vi.fn().mockResolvedValue([{ uploadId: "lost", videoId: "video" }, { uploadId: "unrelated", videoId: "other" }]),
      listAssetsFromUpload: vi.fn().mockResolvedValue(["late"]),
    };
    expect(await clearDeletedMemorialVideos(mux, [{ id: "video", upload_id: null, asset_id: null }])).toBe("clear");
    expect(mux.getUpload.mock.calls).toEqual([["lost"], ["lost"]]);
    expect(mux.deleteAsset).toHaveBeenCalledExactlyOnceWith("late");
    expect(mux.getAsset).toHaveBeenCalledTimes(2);
  });

  it("does not treat a cancellation acknowledgement as proof when the upload still waits", async () => {
    const mux = {
      getUpload: vi.fn().mockResolvedValue({ status: "waiting", assetId: null }),
      cancelUpload: vi.fn(),
      getAsset: vi.fn(),
      deleteAsset: vi.fn(),
      listDirectUploads: vi.fn(),
      listAssetsFromUpload: vi.fn().mockResolvedValue([]),
    };
    expect(await clearDeletedMemorialVideos(mux, [{ id: "video", upload_id: "upload", asset_id: null }])).toBe("mux_pending");
    expect(mux.cancelUpload).toHaveBeenCalledOnce();
    expect(mux.deleteAsset).not.toHaveBeenCalled();
  });

  it("uses a distinct retry result when the provider inventory exceeds the bounded scan", async () => {
    const mux = {
      getUpload: vi.fn(),
      cancelUpload: vi.fn(),
      getAsset: vi.fn(),
      deleteAsset: vi.fn(),
      listDirectUploads: vi.fn().mockResolvedValue(
        Array.from({ length: 100 }, (_, id) => ({ uploadId: String(id), videoId: "other" })),
      ),
      listAssetsFromUpload: vi.fn(),
    };
    expect(await clearDeletedMemorialVideos(mux, [{ id: "video", upload_id: null, asset_id: null }])).toBe("mux_inventory_incomplete");
    expect(mux.listDirectUploads).toHaveBeenCalledTimes(4);
    expect(mux.deleteAsset).not.toHaveBeenCalled();
  });
});
