import { describe, expect, it } from "vitest";
import { reopenPageD } from "./hero-step";

/** 13-L2 — T08's « Ajuster la photo »: back to T07, nothing else touched. */
describe("reopenPageD", () => {
  const MEDIA_ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
  const hero = {
    displayName: "Jean Dupont",
    photo: {
      mediaId: MEDIA_ID,
      crop: { focalX: 0.5, focalY: 0.5, zoom: 1 },
      cropsBySkin: { epure: { focalX: 0.4, focalY: 0.1, zoom: 0.9 } },
    },
  };
  const content = {
    hero,
    guidedFlow: {
      T05: { status: "completed" },
      T06: { status: "completed" },
      T07: { status: "completed" },
      T08: { status: "completed" },
      T09: { status: "completed" },
    },
  };

  it("removes only T07 and T08's records; the photo, both crops and later steps stay", () => {
    const result = reopenPageD(content as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const next = result.content as unknown as typeof content;
    expect(next.hero).toEqual(hero);
    expect(next.guidedFlow).toEqual({
      T05: { status: "completed" },
      T06: { status: "completed" },
      T09: { status: "completed" },
    });
  });

  it("refuses a corrupted Hero", () => {
    expect(reopenPageD({ hero: "garbage" } as never)).toEqual({ ok: false, reason: "corrupted" });
  });
});
