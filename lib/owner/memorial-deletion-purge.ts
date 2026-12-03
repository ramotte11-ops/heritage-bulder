import { isMediaIdentifier } from "@/lib/media/media-path";

export interface DeletionVideoReference {
  id: string;
  upload_id: string | null;
  asset_id: string | null;
}

export interface DeletionPurgeClaim {
  memorial_id: string;
  claim: string;
  revision: number;
  storage_due: boolean;
  storage_shared: boolean;
  videos_more?: boolean;
  videos: DeletionVideoReference[];
}

export type DeletionPurgeResult =
  | "storage_pending" | "storage_unavailable" | "storage_shared"
  | "mux_pending" | "mux_unavailable" | "mux_inventory_incomplete" | "mux_batch" | "finished";

export type DeletionVideoPurgeResult = "clear" | "mux_pending" | "mux_inventory_incomplete";

export interface DeletionPurgeDeps {
  claim(): Promise<DeletionPurgeClaim | null>;
  clearStorage(memorialId: string, claim: DeletionPurgeClaim): Promise<"empty" | "pending" | "unsafe">;
  clearVideos(references: readonly DeletionVideoReference[], claim: DeletionPurgeClaim): Promise<DeletionVideoPurgeResult>;
  finish(claim: DeletionPurgeClaim, result: DeletionPurgeResult): Promise<boolean>;
}

export async function runMemorialDeletionPurge(deps: DeletionPurgeDeps): Promise<"idle" | "inventory_changed" | DeletionPurgeResult> {
  const claim = await deps.claim();
  if (!claim) return "idle";
  if (!isMediaIdentifier(claim.memorial_id) || !isMediaIdentifier(claim.claim) ||
      !Number.isSafeInteger(claim.revision) || claim.revision < 0) throw new Error("Invalid deletion claim");
  const result = await clearClaim(deps, claim);
  return await deps.finish(claim, result) ? result : "inventory_changed";
}

async function clearClaim(deps: DeletionPurgeDeps, claim: DeletionPurgeClaim): Promise<DeletionPurgeResult> {
  if (claim.storage_shared) return "storage_shared";
  if (!claim.storage_due) return "storage_pending";
  try {
    const storage = await deps.clearStorage(claim.memorial_id, claim);
    if (storage !== "empty") return storage === "unsafe" ? "storage_shared" : "storage_pending";
  } catch {
    return "storage_unavailable";
  }
  try {
    const mux = await deps.clearVideos(claim.videos, claim);
    if (mux !== "clear") return mux;
  } catch {
    return "mux_unavailable";
  }
  return claim.videos_more ? "mux_batch" : "finished";
}
