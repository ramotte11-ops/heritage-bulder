import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemorialVersion } from "@/types/memorial";
import { throughA02, throughA03 } from "@/lib/memorial/assembly/test-fixtures";
import type { FamilyTribute } from "./family-space";

const { hasUnpublishedChanges } = vi.hoisted(() => ({
  hasUnpublishedChanges: vi.fn<(memorialId: string, ownerId: string) => Promise<boolean | null>>(),
}));
vi.mock("@/lib/memorial/unpublished-changes", () => ({ hasUnpublishedChanges }));
const { loadTributeStages } = await import("./load-tribute-stages");

const tribute = (id: string, state: FamilyTribute["state"]) => ({ id, state }) as FamilyTribute;
const draftOf = (content: unknown) => ({ content }) as MemorialVersion;
const finished = (() => {
  const base = throughA03() as unknown as { guidedFlow: Record<string, unknown> };
  const passed = ["A09", "A10", "A11", "A12", "A13", "A15", "A16", "A17"].map((id) => [id, { status: "skipped" }]);
  return { ...base, guidedFlow: { ...base.guidedFlow, A04: { status: "completed", answer: "no" }, ...Object.fromEntries(passed) } };
})();

beforeEach(() => hasUnpublishedChanges.mockReset());

describe("loadTributeStages", () => {
  it("tells a finished preparation and a published tribute with changes apart; the others add nothing", async () => {
    hasUnpublishedChanges.mockImplementation(async (id) => id === "changed");
    const getDraftContent = vi.fn(async (id: string) => draftOf(id === "done" ? finished : throughA02()));
    const stages = await loadTributeStages({ getDraftContent }, "owner-1", [
      tribute("done", "in_preparation"), tribute("started", "in_preparation"),
      tribute("changed", "published"), tribute("same", "published"), tribute("private", "voluntarily_withdrawn"),
    ]);
    expect([...stages]).toEqual([["done", "finished"], ["changed", "publishedWithChanges"]]);
    expect(getDraftContent).toHaveBeenCalledTimes(2);
    expect(hasUnpublishedChanges).toHaveBeenCalledWith("changed", "owner-1");
  });

  it("a read that fails, or cannot tell, leaves that card alone", async () => {
    hasUnpublishedChanges.mockResolvedValue(null);
    const getDraftContent = vi.fn(async (id: string) => {
      if (id === "broken") throw new Error("read");
      return draftOf(finished);
    });
    const stages = await loadTributeStages({ getDraftContent }, "owner-1", [
      tribute("broken", "in_preparation"), tribute("done", "in_preparation"), tribute("unknown", "published"),
    ]);
    expect([...stages]).toEqual([["done", "finished"]]);
  });
});
