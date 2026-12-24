import type { SupabaseClient } from "@supabase/supabase-js";
import type { DashboardCounters, DashboardEvent } from "@/lib/admin/dashboard";
import { memorialCondition, type MemorialFilter } from "./memorial-filters";
import { BUCKET_COLUMNS, readWithOptionalColumns } from "./memorial-lifecycle";

/** `deleted` embeds the right's memorial; the read below narrows it to a deleted one. */
const ACTIVATION_COLUMNS: string =
  "id, at:redeemed_at, deleted:memorials!memorials_entitlement_id_fkey(id)";

/**
 * SERVER ONLY. Mission 12-C.1 — the reads behind the dashboard, with the
 * `SELECT` that `service_role` already holds on `memorials` and
 * `entitlements`. The database counts: what comes back is a number, or an
 * id and a date. No content, no owner, no email, no slug, no activation
 * key. There is no write method.
 */
export class SupabaseAdminDashboardRepository {
  constructor(private readonly client: SupabaseClient) {}

  async findCount(filter: MemorialFilter, now: Date): Promise<number> {
    // One row rather than a HEAD request, whose errors carry no message and
    // would hide which column is absent.
    const { count } = await readWithOptionalColumns("id", BUCKET_COLUMNS, (_, present) =>
      this.client
        .from("memorials")
        .select("id", { count: "exact" })
        .or(memorialCondition(filter, now, present))
        .limit(1),
    );
    if (count === null) throw new Error("The database returned no count");
    return count;
  }

  async findCounters(now: Date): Promise<DashboardCounters> {
    const count = (filter: MemorialFilter) => this.findCount(filter, now);
    const [total, free, premium, online, inPreparation, offline, intemporel, epure] = await Promise.all([
      count({}),
      count({ level: "free" }),
      count({ level: "premium" }),
      count({ publication: "online" }),
      count({ publication: "inPreparation" }),
      count({ publication: "offline" }),
      count({ collection: "intemporel" }),
      count({ collection: "epure" }),
    ]);
    // What no bucket names. A memorial created between two of these counts
    // must not read as a negative remainder.
    const rest = (...counted: number[]) => Math.max(0, counted.reduce((left, value) => left - value, total));
    return {
      total,
      level: { free, premium, unknown: rest(free, premium) },
      publication: { online, inPreparation, offline, unknown: rest(online, inPreparation, offline) },
      collection: { intemporel, epure, other: rest(intemporel, epure) },
    };
  }

  /** The latest creations or first publications, most recent first. */
  async findRecentMemorialEvents(type: "created" | "published", limit: number, now: Date): Promise<DashboardEvent[]> {
    const column = type === "created" ? "created_at" : "first_published_at";
    const { data } = await readWithOptionalColumns("id", BUCKET_COLUMNS, (_, present) =>
      this.client
        .from("memorials")
        .select(`id, at:${column}`)
        .or(memorialCondition({}, now, present))
        .not(column, "is", null)
        .order(column, { ascending: false })
        .limit(limit)
        .returns<{ id: string; at: string }[]>(),
    );
    return (data ?? []).map(({ id, at }) => ({ type, at, reference: { kind: "memorialId", id } }));
  }

  /** The latest Premium rights activated, except those of deleted memorials. */
  async findRecentActivations(limit: number): Promise<DashboardEvent[]> {
    const { data } = await readWithOptionalColumns("id", ["permanently_deleted_at"], (_, present) => {
      let rights = this.client
        .from("entitlements")
        .select<string, { id: string; at: string }>(ACTIVATION_COLUMNS)
        .eq("status", "redeemed")
        .eq("access_level", "complet")
        .not("redeemed_at", "is", null);
      // Keeps the rights for which no deleted memorial is embedded.
      if (present.length > 0) {
        rights = rights
          .or("permanently_deleted_at.not.is.null", { referencedTable: "deleted" })
          .is("deleted", null);
      }
      return rights.order("redeemed_at", { ascending: false }).limit(limit);
    });
    return (data ?? []).map(({ id, at }) => ({
      type: "activated",
      at,
      reference: { kind: "entitlementId", id },
    }));
  }
}
