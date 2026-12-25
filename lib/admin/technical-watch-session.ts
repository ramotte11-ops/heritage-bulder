import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminForRequest } from "./admin-session";
import { reading, type Reading } from "./dashboard-session";
import type { WatchState } from "./technical-watch";
import { readWatchState } from "./technical-watch-stores";

/** SERVER ONLY. Mission 12-C.4-B — the watch's last state, for the administrators. `null`: it never ran. */
export async function loadTechnicalWatch(): Promise<{ status: "denied" } | Reading<WatchState | null>> {
  if ((await requireAdminForRequest()).status !== "granted") return { status: "denied" };
  return reading("technical watch", () => readWatchState(createServiceRoleSupabaseClient()));
}
