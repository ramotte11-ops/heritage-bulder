import type { SupabaseClient } from "@supabase/supabase-js";
import type { AdminSupportRepository } from "@/lib/adapters/admin-support-repository";
import type { Owner } from "@/types/owner";
import type {
  EntitlementSupportSummary,
  MemorialSupportSummary,
  OwnerSupportSummary,
} from "@/types/admin-support";
import type { AccessLevel } from "@/config/access-levels";
import type { EntitlementSource, EntitlementStatus } from "@/config/entitlements";
import type { OfferId } from "@/config/offers";
import type { EditorialContext, MemorialType } from "@/config/memorial";
import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import type { MemorialStatus } from "@/types/memorial";
import { supportPublicationState } from "@/lib/admin/support-publication";
import { SupabaseOwnerRepository } from "./owner-repository";
import { ENTITLEMENT_COLUMNS } from "./entitlement-repository";

/**
 * SERVER ONLY. Mission 015A — the reads behind HERITAGE staff support.
 *
 * Uses the service-role client. Since Mission 013C the client roles hold
 * no privilege on these tables, and `service_role` holds exactly
 * `SELECT` on `owners`, `entitlements` and `memorials` — which is all
 * this class needs and all it does. **No privilege model change was
 * required for Mission 015A.**
 *
 * Reading with a role that bypasses RLS is only acceptable because of
 * what this class cannot do:
 *
 *   * every query names its columns explicitly. `select("*")` is never
 *     used, so `entitlements.activation_key_hash` is not merely hidden
 *     from the UI — it never leaves PostgreSQL, and cannot end up in a
 *     log, an error, or a serialised server payload;
 *   * memorials are read as a summary. No draft content, no published
 *     snapshot, no media, no messages;
 *   * there is not one write method in the file.
 *
 * Never import this from a Client Component — lib/entitlement/server-only-boundary.test.ts
 * enforces that.
 */

interface OwnerRow {
  id: string;
  auth_user_id: string | null;
  email: string;
  created_at: string;
  updated_at: string;
}

interface EntitlementRow {
  id: string;
  source: EntitlementSource;
  external_order_id: string | null;
  offer_id: OfferId;
  access_level: AccessLevel | null;
  status: EntitlementStatus;
  owner_id: string | null;
  created_at: string;
  redeemed_at: string | null;
  updated_at: string;
}

interface MemorialSummaryRow {
  id: string;
  owner_id: string;
  entitlement_id: string;
  memorial_type: MemorialType;
  editorial_context: EditorialContext | null;
  skin_id: Skin;
  skin_variant: SkinVariant;
  language: Language | null;
  status: MemorialStatus;
  slug: string | null;
  access_level: AccessLevel;
  first_published_at: string | null;
  free_public_until: string | null;
  created_at: string;
  updated_at: string;
  complete_until?: string | null;
  complete_pending_publication?: boolean | null;
  voluntarily_withdrawn_at?: string | null;
  permanently_deleted_at?: string | null;
  conversion_kept_private_at?: string | null;
}

/**
 * The memorial columns support may see. `content` is absent from both
 * this list and the two content tables it would have to join — a family's
 * words are not support material.
 */
const MEMORIAL_SUMMARY_COLUMNS =
  "id, owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, status, slug, access_level, first_published_at, free_public_until, created_at, updated_at";

/**
 * 12-REC-02-B — lifecycle columns added by later migrations. As in the
 * owner space, a column PostgreSQL reports absent (42703) is dropped from
 * the read: the state it records cannot exist in that database.
 */
const LIFECYCLE_COLUMNS = [
  "complete_until",
  "complete_pending_publication",
  "voluntarily_withdrawn_at",
  "permanently_deleted_at",
  "conversion_kept_private_at",
] as const;

function missingLifecycleColumn(error: { code?: string; message?: string }) {
  if (error.code !== "42703") return undefined;
  return LIFECYCLE_COLUMNS.find((column) => new RegExp(`\\b${column}\\b`, "u").test(error.message ?? ""));
}

const SUPPORT_ENTITLEMENT_COLUMNS = `${ENTITLEMENT_COLUMNS}, access_level`;

const OWNER_COLUMNS = "id, auth_user_id, email, created_at, updated_at";

/**
 * `auth_user_id` is read here (it is what `hasAuthAccount` is derived
 * from) but stops here: the returned shape has no field carrying it, so
 * nothing built on this class can select it, log it, or serialise it
 * further — see the port's own docstring.
 */
function toOwnerSummary(row: OwnerRow): OwnerSupportSummary {
  return {
    id: row.id,
    email: row.email,
    hasAuthAccount: row.auth_user_id !== null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Same narrowing as {@link toOwnerSummary}, for an `Owner` already
 * resolved elsewhere (`findOwnerByEmail` delegates to the shared owner
 * repository, which returns the full domain type). */
function toOwnerSummaryFromOwner(owner: Owner): OwnerSupportSummary {
  return {
    id: owner.id,
    email: owner.email,
    hasAuthAccount: owner.authUserId !== null,
    createdAt: owner.createdAt,
    updatedAt: owner.updatedAt,
  };
}

function toEntitlement(row: EntitlementRow): EntitlementSupportSummary {
  return {
    id: row.id,
    source: row.source,
    externalOrderId: row.external_order_id,
    offerId: row.offer_id,
    accessLevel: row.access_level,
    status: row.status,
    ownerId: row.owner_id,
    createdAt: row.created_at,
    redeemedAt: row.redeemed_at,
    updatedAt: row.updated_at,
  };
}

function toMemorialSummary(row: MemorialSummaryRow, now: Date): MemorialSupportSummary {
  return {
    id: row.id,
    ownerId: row.owner_id,
    entitlementId: row.entitlement_id,
    memorialType: row.memorial_type,
    editorialContext: row.editorial_context,
    skin: row.skin_id,
    skinVariant: row.skin_variant,
    language: row.language,
    status: row.status,
    accessLevel: row.access_level,
    publicationState: supportPublicationState(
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
    ),
    firstPublishedAt: row.first_published_at,
    visibleUntil:
      (row.access_level === "complet" ? row.complete_until : row.free_public_until) ?? null,
    slug: row.slug,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class SupabaseAdminSupportRepository implements AdminSupportRepository {
  /**
   * Email lookup is delegated rather than reimplemented. Mission 011B
   * hardened `SupabaseOwnerRepository.findByEmail` after a real defect
   * (`.ilike` letting `%` act as a wildcard at an identity boundary),
   * including a defence-in-depth exactness re-check. A second
   * implementation here would be a second place for that lesson to be
   * forgotten.
   */
  private readonly owners: SupabaseOwnerRepository;

  /** `now` is injectable for tests only. */
  constructor(
    private readonly client: SupabaseClient,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.owners = new SupabaseOwnerRepository(client);
  }

  async findOwnerById(ownerId: string): Promise<OwnerSupportSummary | null> {
    const { data, error } = await this.client
      .from("owners")
      .select(OWNER_COLUMNS)
      .eq("id", ownerId)
      .maybeSingle<OwnerRow>();

    // Rethrown, never turned into `null`: a failed read is not a proof
    // that the record does not exist, and support acting on "no such
    // owner" when the truth was "the database was unreachable" is how a
    // real account gets treated as a phantom.
    if (error) throw error;
    return data ? toOwnerSummary(data) : null;
  }

  async findOwnerByEmail(email: string): Promise<OwnerSupportSummary | null> {
    const owner = await this.owners.findByEmail(email);
    return owner ? toOwnerSummaryFromOwner(owner) : null;
  }

  async findEntitlementById(entitlementId: string): Promise<EntitlementSupportSummary | null> {
    const { data, error } = await this.client
      .from("entitlements")
      .select(SUPPORT_ENTITLEMENT_COLUMNS)
      .eq("id", entitlementId)
      .maybeSingle<EntitlementRow>();

    if (error) throw error;
    return data ? toEntitlement(data) : null;
  }

  async findEntitlementByExternalOrder(
    source: EntitlementSource,
    externalOrderId: string,
  ): Promise<EntitlementSupportSummary | null> {
    // Exact equality on both halves of
    // `entitlements_external_order_unique`, so at most one row can
    // match. Same named-column discipline as every other read here:
    // `activation_key_hash` is not in ENTITLEMENT_COLUMNS and therefore
    // never leaves PostgreSQL.
    const { data, error } = await this.client
      .from("entitlements")
      .select(SUPPORT_ENTITLEMENT_COLUMNS)
      .eq("source", source)
      .eq("external_order_id", externalOrderId)
      .maybeSingle<EntitlementRow>();

    if (error) throw error;
    return data ? toEntitlement(data) : null;
  }

  async findEntitlementsByOwnerId(ownerId: string): Promise<EntitlementSupportSummary[]> {
    const { data, error } = await this.client
      .from("entitlements")
      .select(SUPPORT_ENTITLEMENT_COLUMNS)
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: true })
      .returns<EntitlementRow[]>();

    if (error) throw error;
    return (data ?? []).map(toEntitlement);
  }

  async findMemorialSummaryById(memorialId: string): Promise<MemorialSupportSummary | null> {
    return this.findMemorialSummary("id", memorialId);
  }

  async findMemorialSummaryByEntitlementId(
    entitlementId: string,
  ): Promise<MemorialSupportSummary | null> {
    // `memorials.entitlement_id` is UNIQUE, so `maybeSingle` is exact
    // rather than a "first match": at most one memorial can ever exist
    // for a right. The association comes from that real relation and
    // nothing else.
    return this.findMemorialSummary("entitlement_id", entitlementId);
  }

  private async findMemorialSummary(
    key: "id" | "entitlement_id",
    value: string,
  ): Promise<MemorialSupportSummary | null> {
    let lifecycle: string[] = [...LIFECYCLE_COLUMNS];

    // Bounded: each retry drops one column, and any other error rejects.
    for (;;) {
      const { data, error } = await this.client
        .from("memorials")
        .select([MEMORIAL_SUMMARY_COLUMNS, ...lifecycle].join(", "))
        .eq(key, value)
        .maybeSingle<MemorialSummaryRow>();

      if (!error) return data ? toMemorialSummary(data, this.now()) : null;

      const missing = missingLifecycleColumn(error);
      if (missing === undefined || !lifecycle.includes(missing)) throw error;
      lifecycle = lifecycle.filter((column) => column !== missing);
    }
  }
}
