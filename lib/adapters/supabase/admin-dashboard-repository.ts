import type { SupabaseClient } from "@supabase/supabase-js";
import type { DashboardActivation, DashboardMemorial } from "@/lib/admin/dashboard";
import {
  LIFECYCLE_COLUMNS,
  publicationStateOf,
  readWithOptionalColumns,
  visibleUntilOf,
  type MemorialLifecycleRow,
} from "./memorial-lifecycle";

/**
 * SERVER ONLY. Mission 12-C.1 — the two reads behind the dashboard, with
 * the `SELECT` that `service_role` already holds on `memorials` and
 * `entitlements`. Columns are named one by one: no content, no owner, no
 * email, no slug, no activation key. There is no write method.
 */

const MEMORIAL_COLUMNS =
  "id, entitlement_id, skin_id, status, access_level, free_public_until, first_published_at, created_at";

const PAGE_SIZE = 1000;

interface DashboardMemorialRow extends MemorialLifecycleRow {
  id: string;
  entitlement_id: string;
  skin_id: string;
  first_published_at: string | null;
  created_at: string;
  free_draft_recovery_until?: string | null;
}

export class SupabaseAdminDashboardRepository {
  constructor(private readonly client: SupabaseClient) {}

  /** Every memorial, deleted ones included and marked as such. */
  async findMemorials(now: Date): Promise<DashboardMemorial[]> {
    const memorials: DashboardMemorial[] = [];
    let optional: readonly string[] = [...LIFECYCLE_COLUMNS, "free_draft_recovery_until"];
    let after: string | null = null;

    // Until an EMPTY page, not a short one: the API may cap a page below
    // PAGE_SIZE, and a silent cap would become a wrong total.
    for (;;) {
      const cursor: string | null = after;
      const { data, columns } = await readWithOptionalColumns(MEMORIAL_COLUMNS, optional, (columns) => {
        const query = this.client.from("memorials").select(columns);
        return (cursor === null ? query : query.gt("id", cursor))
          .order("id", { ascending: true })
          .limit(PAGE_SIZE)
          .returns<DashboardMemorialRow[]>();
      });
      const rows: DashboardMemorialRow[] = data ?? [];
      if (rows.length === 0) return memorials;

      optional = optional.filter((column) => columns.includes(column));
      after = rows[rows.length - 1].id;
      for (const row of rows) {
        memorials.push({
          id: row.id,
          entitlementId: row.entitlement_id,
          accessLevel: row.access_level,
          skin: row.skin_id,
          publicationState: publicationStateOf(row, now),
          freeDraftRecoveryUntil: row.free_draft_recovery_until ?? null,
          createdAt: row.created_at,
          firstPublishedAt: row.first_published_at,
          visibleUntil: visibleUntilOf(row),
        });
      }
    }
  }

  /** The latest Premium rights activated, most recent first. */
  async findRecentActivations(limit: number): Promise<DashboardActivation[]> {
    const { data, error } = await this.client
      .from("entitlements")
      .select("id, redeemed_at")
      .eq("status", "redeemed")
      .eq("access_level", "complet")
      .not("redeemed_at", "is", null)
      .order("redeemed_at", { ascending: false })
      .limit(limit)
      .returns<{ id: string; redeemed_at: string }[]>();

    if (error) throw error;
    return (data ?? []).map((row) => ({ entitlementId: row.id, activatedAt: row.redeemed_at }));
  }
}
