import { MuxApiError, type MuxApi, type MuxDeletionInventory } from "@/lib/memorial/video/hosting/mux-api";
import type { DeletionVideoPurgeResult, DeletionVideoReference } from "./memorial-deletion-purge";

type VideoPurgeApi = Pick<MuxApi, "getUpload" | "cancelUpload" | "getAsset" | "deleteAsset"> & MuxDeletionInventory;

/** Recheck the provider after the upload window. Late webhooks still reopen
 * the durable job and invalidate any already issued cleanup claim. */
export async function clearDeletedMemorialVideos(
  mux: VideoPurgeApi, references: readonly DeletionVideoReference[],
): Promise<DeletionVideoPurgeResult> {
  const unknown = new Set(references.filter((ref) => ref.upload_id === null && ref.asset_id === null).map((ref) => ref.id));
  const uploads = new Set(references.flatMap((ref) => ref.upload_id === null ? [] : [ref.upload_id]));
  const assets = new Set(references.flatMap((ref) => ref.asset_id === null ? [] : [ref.asset_id]));
  // An upload create can succeed at Mux while the reply is lost. The
  // reservation id in passthrough is durable before create is called.
  let exhausted = unknown.size === 0;
  if (!exhausted) {
    for (let page = 1; page <= 4 && !exhausted; page += 1) {
      const rows = await mux.listDirectUploads({ page, limit: 100 });
      for (const row of rows) if (row.videoId !== null && unknown.has(row.videoId)) uploads.add(row.uploadId);
      exhausted = rows.length < 100;
    }
  }

  let deliveriesClosed = true;
  for (const id of uploads) {
    let upload;
    try {
      upload = await mux.getUpload(id);
      if (upload.status === "waiting") {
        await mux.cancelUpload(id);
        upload = await mux.getUpload(id);
      }
    } catch (error) {
      if (!(error instanceof MuxApiError) || error.httpStatus !== 404) throw error;
    }
    const relatedAssets = await mux.listAssetsFromUpload(id);
    for (const asset of relatedAssets) assets.add(asset);
    if (upload?.assetId) assets.add(upload.assetId);
    if (upload?.status === "unknown" || upload?.status === "waiting" ||
      (upload?.status === "asset_created" && !upload.assetId && relatedAssets.length === 0)) deliveriesClosed = false;
  }
  let removed = 0;
  for (const id of assets) {
    if (await mux.getAsset(id) === null) continue;
    if (removed >= 8) return "mux_pending";
    await mux.deleteAsset(id);
    removed += 1;
    if (await mux.getAsset(id) !== null) deliveriesClosed = false;
  }
  if (!exhausted) return "mux_inventory_incomplete";
  return deliveriesClosed ? "clear" : "mux_pending";
}
