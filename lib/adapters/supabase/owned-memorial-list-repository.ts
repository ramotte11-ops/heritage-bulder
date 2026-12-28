import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  OwnedMemorialListRepository,
  OwnedMemorialSummary,
} from "@/lib/adapters/owned-memorial-list-repository";
import { isPublicSlugShape } from "@/lib/memorial/public/read-public-memorial";
import { isMemorialPublicationEntitled, isMemorialPubliclyVisible } from "@/lib/memorial/public/public-visibility";
import { isLanguage } from "@/config/languages";
import { isMissingPremiumColumn } from "./premium-schema";
import { isMissingDeletionColumn } from "./deletion-schema";

interface MemorialListRow {
  id: string;
  created_at: string;
  language: unknown;
  status: unknown;
  slug: unknown;
  access_level: unknown;
  free_public_until: unknown;
  complete_until?: unknown;
  complete_pending_publication?: unknown;
  voluntarily_withdrawn_at?: unknown;
  publication_visibility_revision?: unknown;
  conversion_kept_private_at?: unknown;
  first_published_at?: unknown;
  free_publish_until?: unknown;
  free_draft_until?: unknown;
  free_draft_recovery_until?: unknown;
  free_private_until?: unknown;
  permanently_deleted_at?: unknown;
}

/** QG 016 / M4 — `memorials` columns this list reads. The last ones are
 * existing columns of the Owner's OWN rows, already readable by
 * `authenticated` (table-level SELECT, 20260905160000_builder_owner_access.sql)
 * under `memorials_select_own`: no new grant, policy or function.
 * QG 004-B adds the free deadlines (same table, same rows). */
const MEMORIAL_LIST_COLUMNS =
  "id, created_at, language, status, slug, access_level, free_public_until, first_published_at, free_publish_until, free_draft_until";

function storedInstant(value: unknown): string | null {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** QG 017 — the real stored deadlines, including an already-passed one. */
function freeDeadlinesOf(row: MemorialListRow): OwnedMemorialSummary["freeDeadlines"] {
  if (row.access_level !== "avis" || row.first_published_at != null) return null;
  const publishUntil = storedInstant(row.free_publish_until);
  const draftUntil = storedInstant(row.free_draft_until);
  return publishUntil === null && draftUntil === null ? null : { publishUntil, draftUntil };
}

/** T2-UX (UX-05) — display only: Premium, and when its ten years end or begin. */
function premiumOf(row: MemorialListRow): OwnedMemorialSummary["premium"] {
  if (row.access_level !== "complet") return null;
  if (row.complete_pending_publication === true) return { startsAtPublication: true, until: null };
  return { startsAtPublication: false, until: storedInstant(row.complete_until) };
}

interface DraftNameRow {
  memorial_id: string;
  display_name: unknown;
}

/** Long enough for any real name; a label, never a layout risk. */
const MAX_LABEL_LENGTH = 120;

function toLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  return trimmed.length > MAX_LABEL_LENGTH ? `${trimmed.slice(0, MAX_LABEL_LENGTH)}…` : trimmed;
}

/**
 * The owner list applies the same publication terms as the public reader.
 */
function visibilityColumns(row: MemorialListRow) {
  return {
    status: row.status,
    accessLevel: row.access_level,
    freePublicUntil: row.free_public_until,
    completeUntil: row.complete_until,
    completePendingPublication: row.complete_pending_publication,
    voluntarilyWithdrawnAt: row.voluntarily_withdrawn_at,
    conversionKeptPrivateAt: row.conversion_kept_private_at,
  };
}

function isMissingWithdrawalSchema(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "42703" &&
    /\b(?:voluntarily_withdrawn_at|publication_visibility_revision)\b/u.test(error.message ?? "");
}

/** 14-T2 — the F1 column is absent until its migration is installed. */
function isMissingConversionPrivateColumn(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "42703" && /\bconversion_kept_private_at\b/u.test(error.message ?? "");
}

function ownerVisibilityOf(row: MemorialListRow, now: Date): OwnedMemorialSummary["visibility"] {
  const revision = row.publication_visibility_revision;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 ||
      row.voluntarily_withdrawn_at === undefined || row.status !== "published" ||
      storedInstant(row.first_published_at) === null || !isPublicSlugShape(row.slug)) return undefined;
  return {
    withdrawn: row.voluntarily_withdrawn_at !== null,
    keptPrivate: row.conversion_kept_private_at != null,
    revision,
    entitled: isMemorialPublicationEntitled(visibilityColumns(row), now),
  };
}

/** 09-Q — null until the first publication has given the tribute its address. */
function sharingOf(row: MemorialListRow, now: Date): OwnedMemorialSummary["sharing"] {
  if (storedInstant(row.first_published_at) === null || !isPublicSlugShape(row.slug) || row.status === "archived") return undefined;
  const premium = row.access_level === "complet";
  const columns = visibilityColumns(row);
  return {
    publicSlug: row.slug,
    state: isMemorialPubliclyVisible(columns, now) ? "online" : isMemorialPublicationEntitled(columns, now) ? "private" : "ended",
    until: storedInstant(premium ? row.complete_until : row.free_public_until),
    premium,
  };
}

function deletionKindOf(row: MemorialListRow, now: Date): OwnedMemorialSummary["deletion"] {
  if (row.permanently_deleted_at !== null) return undefined;
  if (row.first_published_at === null) {
    const until = storedInstant(row.free_draft_recovery_until);
    if ((row.status === "draft" || row.status === "ready") && (until === null || Date.parse(until) > now.getTime())) return "draft";
  }
  if (storedInstant(row.first_published_at) !== null) {
    const until = storedInstant(row.free_private_until);
    if (row.access_level !== "avis" || until === null || Date.parse(until) > now.getTime()) return "published";
  }
  return undefined;
}

/**
 * Builder continuity mission. Must be constructed with the SESSION-scoped
 * client (lib/supabase/server-client.ts's `createServerSupabaseClient()`),
 * never the service-role one — exactly like `SupabaseDraftRepository`.
 *
 * Two reads, both already covered by the privileges and policies the
 * Builder itself relies on (supabase/migrations/20260905160000_builder_owner_access.sql:
 * `SELECT memorials`, `SELECT memorial_drafts` for `authenticated`;
 * `memorials_select_own` / `memorial_drafts_select_own`, Mission 002).
 * No new grant, no new policy, no migration:
 *
 *   1. `memorials` — `id, created_at`, plus (QG 016 / M4) `status, slug,
 *      access_level, free_public_until` and the visibility revision to decide
 *      the public link and owner actions. Filtered by the server-resolved
 *      `owner_id` and by RLS (`owner_id = current_owner_id()`).
 *   2. `memorial_drafts` — the Hero's `displayName` only, extracted
 *      server-side by PostgREST (`content->hero->>displayName`), never
 *      the draft content itself.
 *
 * The name is a convenience label. If that second read fails, the list
 * is still returned (names `null`) and the failure is logged: the family
 * must still be able to reach their memorial. The first read failing
 * rejects — see the port.
 */
export class SupabaseOwnedMemorialListRepository implements OwnedMemorialListRepository {
  /** `now` is injectable for tests only; the owner space uses the real clock. */
  constructor(
    private readonly client: SupabaseClient,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async listOwnedMemorials(ownerId: string): Promise<OwnedMemorialSummary[]> {
    const readMemorials = (columns: string) => this.client
      .from("memorials")
      .select(columns)
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: true })
      .returns<MemorialListRow[]>();
    const premiumColumns = `${MEMORIAL_LIST_COLUMNS}, complete_until, complete_pending_publication`;
    const withdrawalColumns = `${premiumColumns}, voluntarily_withdrawn_at, publication_visibility_revision`;
    const deletionColumns = `${withdrawalColumns}, permanently_deleted_at, free_private_until, free_draft_recovery_until`;
    const conversion = await readMemorials(`${deletionColumns}, conversion_kept_private_at`);
    const current = isMissingConversionPrivateColumn(conversion.error) ? await readMemorials(deletionColumns) : conversion;
    const checked = isMissingDeletionColumn(current.error) ? await readMemorials(withdrawalColumns) : current;
    const compatible = isMissingWithdrawalSchema(checked.error) ? await readMemorials(premiumColumns) : checked;
    const { data, error } = isMissingPremiumColumn(compatible.error, "complete_until")
      ? await readMemorials(MEMORIAL_LIST_COLUMNS)
      : compatible;

    if (error) throw error;
    const rows = (data ?? []).filter((row) => row.permanently_deleted_at == null);
    if (rows.length === 0) return [];

    const names = new Map<string, string | null>();
    const { data: drafts, error: draftError } = await this.client
      .from("memorial_drafts")
      .select("memorial_id, display_name:content->hero->>displayName")
      .in(
        "memorial_id",
        rows.map((row) => row.id),
      )
      .returns<DraftNameRow[]>();

    if (draftError) {
      console.error(
        "Owned memorial names unavailable:",
        draftError instanceof Error ? draftError.message : draftError,
      );
    } else {
      for (const draft of drafts ?? []) {
        names.set(draft.memorial_id, toLabel(draft.display_name));
      }
    }

    const now = this.now();
    return rows.map((row) => {
      const visibility = ownerVisibilityOf(row, now);
      const deletion = deletionKindOf(row, now);
      const premium = premiumOf(row);
      const sharing = sharingOf(row, now);
      return {
        id: row.id,
        displayName: names.get(row.id) ?? null,
        createdAt: row.created_at,
        language: typeof row.language === "string" && isLanguage(row.language) ? row.language : null,
        publicSlug: isMemorialPubliclyVisible(visibilityColumns(row), now) && isPublicSlugShape(row.slug) ? row.slug : null,
        freeDeadlines: freeDeadlinesOf(row),
        ...(premium === null ? {} : { premium }),
        ...(visibility === undefined ? {} : { visibility }),
        ...(deletion === undefined ? {} : { deletion }),
        ...(sharing === undefined ? {} : { sharing }),
      };
    });
  }
}
