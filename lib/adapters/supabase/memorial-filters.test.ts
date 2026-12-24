import { describe, expect, it } from "vitest";
import { bucketsOf, type MemorialBuckets } from "@/lib/admin/dashboard";
import { memorialCondition } from "./memorial-filters";
import { BUCKET_COLUMNS, publicationStateOf, type MemorialLifecycleRow } from "./memorial-lifecycle";
import { predicate, type Row } from "./postgrest.test-support";

const NOW = new Date("2026-12-24T12:00:00.000Z");
const [PAST, FUTURE] = ["2026-12-01T00:00:00+00:00", "2027-01-15T00:00:00+00:00"];
/** The exact instant is where `<` and `<=` part. */
const DATES = [null, PAST, NOW.toISOString(), FUTURE];

const VALUES: Record<string, readonly unknown[]> = {
  status: ["draft", "ready", "published", "editing", "archived"],
  access_level: ["avis", "complet"],
  skin_id: ["intemporel", "epure", "musulman"],
  free_public_until: DATES,
  complete_until: DATES,
  complete_pending_publication: [false, true],
  voluntarily_withdrawn_at: [null, PAST],
  conversion_kept_private_at: [null, PAST],
  free_draft_recovery_until: DATES,
  permanently_deleted_at: [null, PAST],
};

function everyRow(absent: readonly string[]): Row[] {
  return Object.entries(VALUES)
    .filter(([column]) => !absent.includes(column))
    .reduce<Row[]>((rows, [column, values]) => rows.flatMap((row) => values.map((value) => ({ ...row, [column]: value }))),
      [{ id: "m", entitlement_id: "e" }]);
}

function reference(row: Row): MemorialBuckets | null {
  const publicationState = publicationStateOf(row as unknown as MemorialLifecycleRow, NOW);
  if (publicationState === "deleted") return null;
  return bucketsOf({
    id: "m", entitlementId: "e", accessLevel: row.access_level as "avis", skin: String(row.skin_id), publicationState,
    freeDraftRecoveryUntil: (row.free_draft_recovery_until as string | undefined) ?? null,
    createdAt: PAST, firstPublishedAt: null, visibleUntil: null,
  }, NOW);
}

const BUCKETS = {
  publication: ["online", "inPreparation", "offline", "unknown"],
  level: ["free", "premium", "unknown"],
  collection: ["intemporel", "epure", "other"],
} as const;

describe("memorialCondition", () => {
  // The database applies a mirror of a TypeScript rule: this is what keeps
  // them the same, on databases with and without the later columns.
  it.each([[[]], [["conversion_kept_private_at"]], [["free_draft_recovery_until"]], [[...BUCKET_COLUMNS]]])(
    "selects exactly what the reference rule says, without %j",
    (absent: string[]) => {
      const present = BUCKET_COLUMNS.filter((column) => !absent.includes(column));
      const filters = [
        {},
        ...Object.entries(BUCKETS).flatMap(([dimension, buckets]) => buckets.map((bucket) => ({ [dimension]: bucket }))),
      ].map((filter) => ({ filter, selects: predicate(memorialCondition(filter, NOW, present)) }));

      const differences = everyRow(absent).flatMap((row) => {
        const expected = reference(row);
        return filters
          .filter(({ filter, selects }) => {
            const wanted = expected !== null &&
              Object.entries(filter).every(([dimension, bucket]) => expected[dimension as keyof MemorialBuckets] === bucket);
            return selects(row) !== wanted;
          })
          .map(({ filter }) => ({ filter, row }));
      });

      expect(differences.slice(0, 3)).toEqual([]);
    },
  );
});
