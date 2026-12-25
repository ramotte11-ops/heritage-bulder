import { SupabaseAdminDashboardRepository } from "@/lib/adapters/supabase/admin-dashboard-repository";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminForRequest } from "./admin-session";
import {
  recentActivity,
  RECENT_ACTIVITY_LIMIT,
  type DashboardCounters,
  type DashboardEvent,
} from "./dashboard";

/**
 * SERVER ONLY. Mission 12-C.1 — the only way into the dashboard reads. The
 * gate is inside, as for every entry point of ./admin-session.ts.
 */

/**
 * A zero is a `ready` value. `unavailable`: this database does not offer
 * the information (column, table or function absent, or not readable). `error`: the
 * read failed and may succeed later. Neither is ever shown as a number.
 */
export type Reading<T> = { status: "ready"; value: T } | { status: "unavailable" } | { status: "error" };

export type DashboardOutcome =
  | { status: "denied" }
  | {
      status: "completed";
      readAt: string;
      counters: Reading<DashboardCounters>;
      activity: Reading<DashboardEvent[]>;
    };

const UNAVAILABLE_CODES = ["42703", "42P01", "42501", "PGRST202", "PGRST204", "PGRST205"];

export async function reading<T>(name: string, read: () => Promise<T>): Promise<Reading<T>> {
  try {
    return { status: "ready", value: await read() };
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    console.error("Admin read failed:", name, typeof code === "string" ? code : "no code");
    return { status: UNAVAILABLE_CODES.includes(code as string) ? "unavailable" : "error" };
  }
}

export async function loadAdminDashboard(now: Date = new Date()): Promise<DashboardOutcome> {
  const gate = await requireAdminForRequest();
  if (gate.status !== "granted") return { status: "denied" };

  const repository = () => new SupabaseAdminDashboardRepository(createServiceRoleSupabaseClient());
  const [counters, activity] = await Promise.all([
    reading("counters", () => repository().findCounters(now)),
    reading("activity", async () => {
      const source = repository();
      return recentActivity(
        await Promise.all([
          source.findRecentMemorialEvents("published", RECENT_ACTIVITY_LIMIT, now),
          source.findRecentMemorialEvents("created", RECENT_ACTIVITY_LIMIT, now),
          source.findRecentActivations(RECENT_ACTIVITY_LIMIT),
        ]),
      );
    }),
  ]);
  return { status: "completed", readAt: now.toISOString(), counters, activity };
}
