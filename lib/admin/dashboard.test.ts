import { describe, expect, it } from "vitest";
import { bucketsOf, recentActivity, type DashboardEvent, type DashboardMemorial } from "./dashboard";

const NOW = new Date("2026-12-24T12:00:00Z");
const PAST = "2026-12-01T00:00:00Z";

function buckets(overrides: Partial<DashboardMemorial>) {
  return bucketsOf({
    id: "m", entitlementId: "e", accessLevel: "avis", skin: "intemporel", publicationState: "draft",
    freeDraftRecoveryUntil: null, createdAt: PAST, firstPublishedAt: null, visibleUntil: null, ...overrides,
  }, NOW);
}

describe("bucketsOf", () => {
  it("names a level, a publication and a collection", () => {
    expect(buckets({ publicationState: "online", accessLevel: "complet", skin: "epure" })).toEqual({
      level: "premium", publication: "online", collection: "epure",
    });
  });

  it("reads everything published but not visible, or put aside, as offline", () => {
    for (const publicationState of ["withdrawn", "keptPrivate", "expired", "editing", "archived"] as const) {
      expect(buckets({ publicationState }).publication).toBe("offline");
    }
  });

  it("stops counting a free draft as in preparation once its recovery period is over", () => {
    expect(buckets({ publicationState: "ready" }).publication).toBe("inPreparation");
    expect(buckets({ freeDraftRecoveryUntil: PAST }).publication).toBe("offline");
    // Converted while a draft: its old free deadline no longer applies.
    expect(buckets({ freeDraftRecoveryUntil: PAST, accessLevel: "complet" }).publication).toBe("inPreparation");
  });

  it("never folds what it cannot name into a neighbour", () => {
    expect(buckets({ publicationState: "unknown", accessLevel: null, skin: "musulman" })).toEqual({
      level: "unknown", publication: "unknown", collection: "other",
    });
  });
});

describe("recentActivity", () => {
  const event = (id: string, at: string): DashboardEvent => ({ type: "created", at, reference: { kind: "memorialId", id } });

  it("sorts by instant rather than by text, and stops at the limit", () => {
    const sources = [[event("earlier", "2026-12-10T12:00:00+02:00")], [event("later", "2026-12-10T11:00:00+00:00")]];

    expect(recentActivity(sources).map(({ reference }) => reference.id)).toEqual(["later", "earlier"]);
    expect(recentActivity(sources, 1)).toHaveLength(1);
  });
});
