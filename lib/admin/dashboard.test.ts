import { describe, expect, it } from "vitest";
import { countMemorials, recentActivity, type DashboardMemorial } from "./dashboard";

const NOW = new Date("2026-12-24T12:00:00Z");
const PAST = "2026-12-01T00:00:00Z";
const FUTURE = "2027-01-15T00:00:00Z";

let n = 0;
function memorial(overrides: Partial<DashboardMemorial> = {}): DashboardMemorial {
  n += 1;
  return {
    id: `m${n}`, entitlementId: `e${n}`, accessLevel: "avis", skin: "intemporel",
    publicationState: "draft", freeDraftRecoveryUntil: FUTURE,
    createdAt: "2026-11-01T00:00:00Z", firstPublishedAt: null, visibleUntil: null, ...overrides,
  };
}
const sum = (bucket: Record<string, number>) => Object.values(bucket).reduce((a, b) => a + b, 0);

describe("countMemorials", () => {
  const every = [
    memorial(),
    memorial({ publicationState: "ready", freeDraftRecoveryUntil: null }),
    memorial({ freeDraftRecoveryUntil: PAST }),
    // Converted while a draft: its old free deadline no longer applies.
    memorial({ accessLevel: "complet", freeDraftRecoveryUntil: PAST, skin: "epure" }),
    memorial({ publicationState: "online", accessLevel: "complet", skin: "epure" }),
    ...(["withdrawn", "keptPrivate", "expired", "editing", "archived"] as const).map((publicationState) =>
      memorial({ publicationState }),
    ),
    memorial({ publicationState: "unknown", accessLevel: null, skin: "musulman" }),
    memorial({ publicationState: "deleted", accessLevel: "complet", skin: "epure" }),
  ];

  it("places every active memorial once in each breakdown", () => {
    const counters = countMemorials(every, NOW);

    expect(counters).toEqual({
      total: 11,
      level: { free: 8, premium: 2, unknown: 1 },
      publication: { online: 1, inPreparation: 3, offline: 6, unknown: 1 },
      collection: { intemporel: 8, epure: 2, other: 1 },
    });
    for (const breakdown of [counters.level, counters.publication, counters.collection]) {
      expect(sum(breakdown)).toBe(counters.total);
    }
  });

  it("answers real zeros when there is nothing, or nothing left", () => {
    expect(countMemorials([], NOW).total).toBe(0);
    expect(countMemorials([memorial({ publicationState: "deleted" })], NOW).total).toBe(0);
  });
});

describe("recentActivity", () => {
  it("keeps creation, activation and first publication apart, most recent first", () => {
    const premium = memorial({ createdAt: "2026-12-10T10:00:00Z", firstPublishedAt: "2026-12-12T10:00:00Z" });
    const events = recentActivity(
      [premium],
      [{ entitlementId: premium.entitlementId, activatedAt: "2026-12-10T10:00:01+00:00" }],
    );

    expect(events.map((event) => event.type)).toEqual(["published", "activated", "created"]);
    expect(events[1].reference).toEqual({ kind: "entitlementId", id: premium.entitlementId });
  });

  it("leaves out everything about a deleted memorial", () => {
    const deleted = memorial({ publicationState: "deleted", firstPublishedAt: PAST });

    expect(recentActivity([deleted], [{ entitlementId: deleted.entitlementId, activatedAt: PAST }])).toEqual([]);
  });

  it("sorts by instant rather than by text, and stops at the limit", () => {
    const earlier = memorial({ createdAt: "2026-12-10T12:00:00+02:00" });
    const later = memorial({ createdAt: "2026-12-10T11:00:00+00:00" });

    expect(recentActivity([earlier, later], []).map((event) => event.reference.id)).toEqual([later.id, earlier.id]);
    expect(recentActivity([earlier, later], [], 1)).toHaveLength(1);
  });
});
