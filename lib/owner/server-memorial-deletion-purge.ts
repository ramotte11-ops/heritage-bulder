import { MEDIA_BUCKET } from "@/config/media";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { createMuxApi } from "@/lib/memorial/video/hosting/mux-api";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { clearDeletedMemorialVideos } from "./memorial-deletion-mux";
import { runMemorialDeletionPurge, type DeletionPurgeClaim } from "./memorial-deletion-purge";

export async function runScheduledMemorialDeletionPurge() {
  const client = createServiceRoleSupabaseClient();
  const bucket = client.storage.from(MEDIA_BUCKET);

  return runMemorialDeletionPurge({
    async claim() {
      const { data, error } = await client.rpc("claim_memorial_deletion_purge_v1");
      if (error) throw new Error("Deletion claim failed");
      return data as DeletionPurgeClaim | null;
    },
    async clearStorage(memorialId) {
      const list = async (path: string) => {
        const { data, error } = await bucket.list(path, { limit: 100, sortBy: { column: "name", order: "asc" } });
        if (error || !data) throw new Error("Storage listing failed");
        return data;
      };
      const folders = await list(memorialId);
      const files: string[] = [];
      for (const entry of folders.slice(0, 12)) {
        if (entry.id !== null || !isMediaIdentifier(entry.name)) return "unsafe";
        const prefix = `${memorialId}/${entry.name}`;
        for (const file of await list(prefix)) {
          if (file.id === null || file.name === "." || file.name === ".." ||
            !/^[a-zA-Z0-9._-]+$/u.test(file.name)) return "unsafe";
          files.push(`${prefix}/${file.name}`);
        }
        if (files.length >= 100) break;
      }
      if (files.length > 0) {
        const { error } = await bucket.remove(files.slice(0, 100));
        if (error) throw new Error("Storage removal failed");
      }
      return (await list(memorialId)).length === 0 ? "empty" : "pending";
    },
    async clearVideos(references) {
      if (references.length === 0) return "clear";
      const tokenId = process.env.MUX_TOKEN_ID;
      const tokenSecret = process.env.MUX_TOKEN_SECRET;
      if (!tokenId || !tokenSecret) throw new Error("Mux unavailable for deletion");
      return clearDeletedMemorialVideos(createMuxApi({ tokenId, tokenSecret }), references);
    },
    async finish(claim, result) {
      const { data, error } = await client.rpc("finish_memorial_deletion_purge_v1", {
        p_memorial_id: claim.memorial_id, p_claim: claim.claim, p_revision: claim.revision, p_result: result,
      });
      if (error) throw new Error("Deletion finish failed");
      return data === true;
    },
  });
}
