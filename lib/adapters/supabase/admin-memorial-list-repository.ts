import type { SupabaseClient } from "@supabase/supabase-js";
import { bucketsOf } from "@/lib/admin/dashboard";
import type { MemorialListItem, MemorialPage } from "@/lib/admin/memorial-list";
import { SupabaseAdminDashboardRepository } from "./admin-dashboard-repository";
import { memorialCondition, type MemorialFilter } from "./memorial-filters";
import {
  BUCKET_COLUMNS,
  publicationStateOf,
  readWithOptionalColumns,
  visibleUntilOf,
  type MemorialLifecycleRow,
} from "./memorial-lifecycle";
import { SupabaseOwnerRepository } from "./owner-repository";

/**
 * SERVER ONLY. Mission 12-C.2 — one page of memorials with their owners'
 * addresses. The database filters, sorts, pages and counts: only the rows
 * displayed are transferred. Same `SELECT` already held by `service_role`,
 * named columns, no content, no write method.
 */
const COLUMNS =
  "id, entitlement_id, skin_id, status, access_level, free_public_until, first_published_at, created_at, " +
  "owner:owners!memorials_owner_id_fkey(email)";

/** PostgREST's answer to an offset past the last row. */
const PAST_THE_END = "PGRST103";

interface MemorialRow extends MemorialLifecycleRow {
  id: string;
  entitlement_id: string;
  skin_id: string;
  first_published_at: string | null;
  created_at: string;
  free_draft_recovery_until?: string | null;
  owner: { email: string } | null;
}

function toItem(row: MemorialRow, now: Date): MemorialListItem {
  const memorial = {
    id: row.id,
    entitlementId: row.entitlement_id,
    accessLevel: row.access_level,
    skin: row.skin_id,
    publicationState: publicationStateOf(row, now),
    freeDraftRecoveryUntil: row.free_draft_recovery_until ?? null,
    createdAt: row.created_at,
    firstPublishedAt: row.first_published_at,
    visibleUntil: visibleUntilOf(row),
  };
  return { memorial, ...bucketsOf(memorial, now), ownerEmail: row.owner?.email ?? null };
}

export class SupabaseAdminMemorialListRepository {
  constructor(private readonly client: SupabaseClient) {}

  /** The owner holding exactly this address. */
  async findOwnerId(email: string): Promise<string | null> {
    // Delegated, as Support does: the exact-match rule has a single home.
    return (await new SupabaseOwnerRepository(this.client).findByEmail(email))?.id ?? null;
  }

  async findPage(
    filter: MemorialFilter,
    { page, size, oldestFirst }: { page: number; size: number; oldestFirst: boolean },
    now: Date,
  ): Promise<MemorialPage> {
    const read = async (wanted: number): Promise<MemorialPage> => {
      const { data, count } = await readWithOptionalColumns(COLUMNS, BUCKET_COLUMNS, (columns, present) =>
        this.client
          .from("memorials")
          .select(columns, { count: "exact" })
          .or(memorialCondition(filter, now, present))
          .order("created_at", { ascending: oldestFirst })
          // Settles equal dates, so that no memorial moves between pages.
          .order("id", { ascending: true })
          .range((wanted - 1) * size, wanted * size - 1)
          .returns<MemorialRow[]>(),
      );
      if (count === null) throw new Error("The database returned no count");
      return {
        items: (data ?? []).map((row) => toItem(row, now)),
        count,
        page: wanted,
        pageCount: Math.max(1, Math.ceil(count / size)),
      };
    };

    try {
      return await read(page);
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== PAST_THE_END) throw error;
      // An old link, or a list that got shorter: the last page instead.
      const count = await new SupabaseAdminDashboardRepository(this.client).findCount(filter, now);
      return read(Math.max(1, Math.ceil(count / size)));
    }
  }
}
