import type { MemorialBuckets } from "@/lib/admin/dashboard";

/**
 * The administrative buckets (`bucketsOf`, lib/admin/dashboard.ts) as
 * PostgREST conditions, so that the database filters, counts and pages.
 *
 * This is a mirror of a TypeScript rule, kept in this one file and shared
 * by the dashboard counters and the memorial list. memorial-filters.test.ts
 * compares both sides over every combination of states and dates: a change
 * to one without the other fails there.
 */
export interface MemorialFilter extends Partial<MemorialBuckets> {
  ownerId?: string;
  /** A memorial's own id, or its right's. */
  id?: string;
}

type Condition = string | undefined;

/** An `undefined` condition is neutral: true in `all`, false in `any`. */
function group(operator: "and" | "or", conditions: Condition[]): Condition {
  const kept = conditions.filter((condition) => condition !== undefined);
  return kept.length === 0 ? undefined : `${operator}(${kept.join(",")})`;
}
const all = (...conditions: Condition[]) => group("and", conditions);
const any = (...conditions: Condition[]) => group("or", conditions);

/**
 * `present`: the optional columns this database has. A state recorded by an
 * absent column cannot exist there, so its condition is left out.
 */
function publicationCondition(
  bucket: MemorialBuckets["publication"],
  now: Date,
  present: readonly string[],
): Condition {
  const at = `"${now.toISOString()}"`;
  const when = (column: string, condition: string) =>
    present.includes(column) ? `${column}.${condition}` : undefined;

  const FREE = "access_level.eq.avis";
  const PREMIUM = "access_level.eq.complet";
  const premiumAnd = (condition: Condition) => condition && all(PREMIUM, condition);

  switch (bucket) {
    case "online":
      return all(
        "status.eq.published",
        when("voluntarily_withdrawn_at", "is.null"),
        when("conversion_kept_private_at", "is.null"),
        any(
          all(FREE, `free_public_until.gt.${at}`),
          all(
            PREMIUM,
            when("complete_pending_publication", "not.is.true"),
            any(when("complete_until", "is.null"), when("complete_until", `gt.${at}`)),
          ),
        ),
      );
    case "inPreparation":
      return all(
        "status.in.(draft,ready)",
        present.includes("free_draft_recovery_until")
          ? any("access_level.neq.avis", "free_draft_recovery_until.is.null", `free_draft_recovery_until.gt.${at}`)
          : undefined,
      );
    case "offline":
      return any(
        "status.in.(editing,archived)",
        present.includes("free_draft_recovery_until")
          ? all("status.in.(draft,ready)", FREE, `free_draft_recovery_until.lte.${at}`)
          : undefined,
        all(
          "status.eq.published",
          any(
            when("voluntarily_withdrawn_at", "not.is.null"),
            when("conversion_kept_private_at", "not.is.null"),
            all(FREE, any("free_public_until.is.null", `free_public_until.lte.${at}`)),
            premiumAnd(when("complete_pending_publication", "is.true")),
            premiumAnd(when("complete_until", `lte.${at}`)),
          ),
        ),
      );
    case "unknown":
      return "status.not.in.(draft,ready,published,editing,archived)";
  }
}

const LEVELS = { free: "access_level.eq.avis", premium: "access_level.eq.complet", unknown: "access_level.is.null" };

/** For `.or()`. Permanently deleted memorials are always left out. */
export function memorialCondition(filter: MemorialFilter, now: Date, present: readonly string[]): string {
  const { ownerId, id, level, collection, publication } = filter;
  return (
    all(
      // Always true, so that the group is never empty.
      "id.not.is.null",
      present.includes("permanently_deleted_at") ? "permanently_deleted_at.is.null" : undefined,
      ownerId && `owner_id.eq.${ownerId}`,
      id && any(`id.eq.${id}`, `entitlement_id.eq.${id}`),
      level && LEVELS[level],
      collection &&
        (collection === "other" ? "skin_id.not.in.(intemporel,epure)" : `skin_id.eq.${collection}`),
      publication && publicationCondition(publication, now, present),
    ) as string
  );
}
