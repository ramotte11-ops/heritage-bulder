import { MEDIA_BUCKET } from "@/config/media";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { createMuxApi } from "@/lib/memorial/video/hosting/mux-api";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { isFlatStorageName } from "@/lib/media/scheduled-media-prefix";
import { clearDeletedMemorialVideos } from "./memorial-deletion-mux";
import { runMemorialDeletionPurge, type DeletionPurgeClaim, type DeletionPurgeDeps } from "./memorial-deletion-purge";

const storageObjectLimit = 100;
// Previous upper envelope: twelve child inventories, two root reads and one removal.
const storageRequestLimit = 15;
const claimLimit = 12;
const admissionBudgetMs = 15_000;

export async function runScheduledMemorialDeletionPurge() {
  const client = createServiceRoleSupabaseClient();
  const bucket = client.storage.from(MEDIA_BUCKET);
  const deadline = performance.now() + admissionBudgetMs;
  const seen: string[] = [];
  let objectBudget = storageObjectLimit;
  let requestBudget = storageRequestLimit;
  let muxUsed = false;

  const deps: DeletionPurgeDeps = {
    async claim() {
      const { data, error } = await client.rpc("claim_memorial_deletion_purge_pass_v1", { p_seen: seen.slice() });
      if (error) throw new Error("Deletion claim failed");
      const claim = data as DeletionPurgeClaim | null;
      if (claim) seen.push(claim.memorial_id);
      return claim;
    },
    async clearStorage(memorialId, claim) {
      const prefix = `${memorialId}/`;
      const list = async (limit: number) => {
        const remainingMs = Math.floor(deadline - performance.now());
        if (requestBudget < 1 || remainingMs < 1) throw new Error("Storage pass exhausted");
        requestBudget -= 1;
        const { data, error } = await bucket.listV2({ prefix, limit, with_delimiter: false }, {
          signal: AbortSignal.timeout(remainingMs),
        });
        if (error || !data || !Array.isArray(data.objects) || data.objects.length > limit ||
            !Array.isArray(data.folders) || data.folders.length !== 0 || typeof data.hasNext !== "boolean" ||
            (data.hasNext && (!data.nextCursor || data.objects.length === 0))) throw new Error("Storage listing failed");
        return data;
      };
      const page = await list(objectBudget);
      const files = new Set<string>();
      for (const file of page.objects) {
        const key = file.key ?? file.name;
        if (typeof key !== "string" || !key.startsWith(prefix) || typeof file.id !== "string" || !file.id) return "unsafe";
        const [folder, name, extra] = key.slice(prefix.length).split("/");
        if (!isMediaIdentifier(folder) || !isFlatStorageName(name) || extra !== undefined || files.has(key)) return "unsafe";
        files.add(key);
      }
      if (files.size > 0) {
        const scope = await client.rpc("check_memorial_deletion_storage_claim_v1", {
          p_memorial_id: memorialId, p_claim: claim.claim, p_revision: claim.revision,
        });
        if (scope.error) throw new Error("Storage scope check failed");
        if (scope.data !== true) return "unsafe";
        if (requestBudget < 2 || performance.now() >= deadline) return "pending";
        requestBudget -= 1;
        objectBudget -= files.size;
        const { error } = await bucket.remove([...files]);
        if (error) throw new Error("Storage removal failed");
      }
      // Re-read from the beginning. A cursor from before the deletion cannot
      // prove that no partial failure or late arrival remains at the front.
      const verification = await list(1);
      return verification.objects.length === 0 && !verification.hasNext ? "empty" : "pending";
    },
    async clearVideos(references, claim) {
      if (references.length === 0) return "clear";
      if (performance.now() >= deadline) return "mux_pending";
      muxUsed = true;
      const tokenId = process.env.MUX_TOKEN_ID;
      const tokenSecret = process.env.MUX_TOKEN_SECRET;
      if (!tokenId || !tokenSecret) throw new Error("Mux unavailable for deletion");
      const request = { p_memorial_id: claim.memorial_id, p_claim: claim.claim, p_revision: claim.revision };
      const { data: scan, error } = await client.rpc("read_memorial_deletion_mux_scan_v1", request);
      if (error || !scan || typeof scan !== "object" || !("checkpoint" in scan)) {
        throw new Error("Unverified Mux deletion claim");
      }
      const { result, checkpoint } = await clearDeletedMemorialVideos(
        createMuxApi({ tokenId, tokenSecret }), references, {
          checkpoint: scan.checkpoint,
          async checkIdentity(videoId, uploadId, assetId) {
            const check = await client.rpc("verify_memorial_deletion_mux_identity_v1", {
              ...request, p_video_id: videoId, p_upload_id: uploadId, p_asset_id: assetId,
            });
            if (check.error) throw new Error("Mux identity check failed");
            return check.data === true;
          },
        },
      );
      if (checkpoint !== null || scan.checkpoint !== null) {
        const saved = await client.rpc("save_memorial_deletion_mux_scan_v1", { ...request, p_checkpoint: checkpoint });
        if (saved.error || saved.data !== true) throw new Error("Mux checkpoint was superseded");
      }
      return result;
    },
    async finish(claim, result) {
      const { data, error } = await client.rpc("finish_memorial_deletion_purge_v1", {
        p_memorial_id: claim.memorial_id, p_claim: claim.claim, p_revision: claim.revision, p_result: result,
      });
      if (error) throw new Error("Deletion finish failed");
      return data === true;
    },
  };
  let last: Awaited<ReturnType<typeof runMemorialDeletionPurge>> = "idle";
  while (seen.length < claimLimit && objectBudget > 0 && requestBudget >= 3 && !muxUsed && performance.now() < deadline) {
    const result = await runMemorialDeletionPurge(deps);
    if (result === "idle") break;
    last = result;
  }
  return last;
}
