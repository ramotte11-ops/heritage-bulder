import type { AccessLevel } from "@/config/access-levels";
import { supportPublicationState, type SupportPublicationState } from "@/lib/admin/support-publication";
import type { MemorialStatus } from "@/types/memorial";

/**
 * Lifecycle columns added to `memorials` by later migrations. As in the
 * owner space, a column PostgreSQL reports absent (42703) is dropped from
 * the read: the state it records cannot exist in that database.
 *
 * Shared by the administrative reads (Support, dashboard) so that both
 * describe one memorial in the same way.
 */
export const LIFECYCLE_COLUMNS = [
  "complete_until",
  "complete_pending_publication",
  "voluntarily_withdrawn_at",
  "permanently_deleted_at",
  "conversion_kept_private_at",
] as const;

export interface MemorialLifecycleRow {
  status: MemorialStatus;
  access_level: AccessLevel;
  free_public_until: string | null;
  complete_until?: string | null;
  complete_pending_publication?: boolean | null;
  voluntarily_withdrawn_at?: string | null;
  permanently_deleted_at?: string | null;
  conversion_kept_private_at?: string | null;
}

export function publicationStateOf(row: MemorialLifecycleRow, now: Date): SupportPublicationState {
  return supportPublicationState(
    {
      status: row.status,
      accessLevel: row.access_level,
      freePublicUntil: row.free_public_until,
      completeUntil: row.complete_until,
      completePendingPublication: row.complete_pending_publication,
      voluntarilyWithdrawnAt: row.voluntarily_withdrawn_at,
      conversionKeptPrivateAt: row.conversion_kept_private_at,
      permanentlyDeletedAt: row.permanently_deleted_at,
    },
    now,
  );
}

/** End of public visibility for the current level, when one is stored. */
export function visibleUntilOf(row: MemorialLifecycleRow): string | null {
  return (row.access_level === "complet" ? row.complete_until : row.free_public_until) ?? null;
}

type ReadError = { code?: string; message?: string };

/**
 * Runs `read` with every optional column, then again without each one the
 * database reports absent. Bounded: a retry always drops one column, and
 * any other error rejects.
 */
export async function readWithOptionalColumns<T>(
  required: string,
  optional: readonly string[],
  read: (columns: string) => PromiseLike<{ data: T; error: ReadError | null }>,
): Promise<{ data: T; columns: string }> {
  let present = [...optional];
  for (;;) {
    const columns = [required, ...present].join(", ");
    const { data, error } = await read(columns);
    if (!error) return { data, columns };

    const missing =
      error.code === "42703"
        ? present.find((column) => new RegExp(`\\b${column}\\b`, "u").test(error.message ?? ""))
        : undefined;
    if (missing === undefined) throw error;
    present = present.filter((column) => column !== missing);
  }
}
