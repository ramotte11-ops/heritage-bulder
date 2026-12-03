import type { SupabaseClient } from "@supabase/supabase-js";

/** Hold the PostgreSQL admission for the duration of a destructive provider request. */
export async function runOrdinaryCleanup(
  client: SupabaseClient, target: { memorialId: string } | { videoId: string }, remove: () => Promise<void>,
): Promise<boolean> {
  const { data: execution, error } = await client.rpc("begin_ordinary_memorial_cleanup_v1", {
    p_memorial_id: "memorialId" in target ? target.memorialId : null,
    p_video_id: "videoId" in target ? target.videoId : null,
  });
  if (error) throw new Error("Ordinary media cleanup admission unavailable");
  if (typeof execution !== "string") return false;
  try {
    await remove();
  } finally {
    const { error: finishError } = await client.rpc("finish_ordinary_memorial_cleanup_v1", { p_execution: execution });
    if (finishError) throw new Error("Ordinary media cleanup acknowledgement unavailable");
  }
  return true;
}
