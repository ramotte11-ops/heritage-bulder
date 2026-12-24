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

/** Everything `bucketsOf` may need beyond the columns of the first schema. */
export const BUCKET_COLUMNS = [...LIFECYCLE_COLUMNS, "free_draft_recovery_until"] as const;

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
 * any other error rejects. `present` lets a read condition its filters too.
 */
export async function readWithOptionalColumns<R extends { error: ReadError | null }>(
  required: string,
  optional: readonly string[],
  read: (columns: string, present: readonly string[]) => PromiseLike<R>,
): Promise<R> {
  let present = [...optional];
  for (;;) {
    const result = await read([required, ...present].join(", "), present);
    const { error } = result;
    if (!error) return result;

    const missing =
      error.code === "42703"
        ? present.find((column) => new RegExp(`\\b${column}\\b`, "u").test(error.message ?? ""))
        : undefined;
    if (missing === undefined) throw error;
    present = present.filter((column) => column !== missing);
  }
}
