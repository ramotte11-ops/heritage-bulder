import type { SupabaseClient } from "@supabase/supabase-js";

export type MuxCleanupOperation = "mux-cancel-upload" | "mux-delete-asset";
type CleanupTarget = { memorialId: string; operation: "storage-remove"; resources: string[] }
  | { videoId: string; operation: MuxCleanupOperation; resources: [string] };

/** An adapter may use this only for an explicit rejection before any remote effect. */
export class OrdinaryCleanupRefused extends Error {}

/** Retain the admission whenever the destructive request has an unproven outcome. */
export async function runOrdinaryCleanup(
  client: SupabaseClient, target: CleanupTarget, remove: () => Promise<void>,
): Promise<boolean> {
  const { data: execution, error } = await client.rpc("begin_ordinary_memorial_cleanup_v2", {
    p_memorial_id: "memorialId" in target ? target.memorialId : null,
    p_video_id: "videoId" in target ? target.videoId : null,
    p_operation: target.operation,
    p_resources: target.resources,
  });
  if (error) throw new Error("Ordinary media cleanup admission unavailable");
  if (typeof execution !== "string") return false;
  try {
    await remove();
  } catch (error) {
    if (error instanceof OrdinaryCleanupRefused) await release();
    else {
      try {
        await client.rpc("mark_ordinary_memorial_cleanup_uncertain_v1", { p_execution: execution });
      } catch {
        // The admission itself is already durable and visible, even after a crash.
      }
    }
    throw error;
  }
  await release();
  return true;

  async function release(): Promise<void> {
    const { data, error } = await client.rpc("finish_ordinary_memorial_cleanup_v2", { p_execution: execution });
    if (error || data !== true) throw new Error("Ordinary media cleanup acknowledgement unavailable");
  }
}

/** Storage's SDK discards successful HTTP status codes before returning its parsed payload. */
export function withStorageDeleteAcknowledgement(fetcher: typeof fetch, bucket: string): typeof fetch {
  return async (input, init) => {
    const response = await fetcher(input, init);
    const address = input instanceof Request ? input.url : input;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (method === "DELETE" && response.ok && response.status !== 200 &&
        new URL(address).pathname === `/storage/v1/object/${bucket}`) {
      throw new Error("Storage deletion completion unconfirmed");
    }
    return response;
  };
}
