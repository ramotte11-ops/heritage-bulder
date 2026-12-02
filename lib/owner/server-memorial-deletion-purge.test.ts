import { beforeEach, describe, expect, it, vi } from "vitest";
import { runScheduledMemorialDeletionPurge } from "./server-memorial-deletion-purge";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), list: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/supabase/service-role-client", () => ({
  createServiceRoleSupabaseClient: () => ({ rpc: mocks.rpc, storage: { from: mocks.from } }),
}));

const memorial = "9dc4284c-262b-4980-a56e-6634af22b31c";
const media = "a02536c2-9fb5-4db8-a50d-bc259abc1a37";
const prefix = `${memorial}/${media}`;
const claim = {
  memorial_id: memorial, claim: media, revision: 3, storage_due: true, storage_shared: false, videos: [],
};
const folder = { id: null, name: media };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.from.mockReturnValue({ list: mocks.list, remove: mocks.remove });
  mocks.rpc.mockImplementation(async (name: string) => ({
    data: name === "claim_memorial_deletion_purge_v1" ? claim : true, error: null,
  }));
  mocks.remove.mockResolvedValue({ error: null });
});

describe("Storage purge within the deleted memorial prefix", () => {
  it("deletes variants and rechecks the prefix across a late upload and another run", async () => {
    mocks.list.mockResolvedValueOnce({ data: [folder] })
      .mockResolvedValueOnce({ data: [{ id: "a", name: "original.webp" }, { id: "b", name: "thumb.webp" }] })
      .mockResolvedValueOnce({ data: [folder] })
      .mockResolvedValueOnce({ data: [folder] })
      .mockResolvedValueOnce({ data: [{ id: "c", name: "late.png" }] })
      .mockResolvedValueOnce({ data: [] });
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_pending");
    expect(await runScheduledMemorialDeletionPurge()).toBe("finished");
    expect(mocks.remove.mock.calls).toEqual([
      [[`${prefix}/original.webp`, `${prefix}/thumb.webp`]], [[`${prefix}/late.png`]],
    ]);
    expect(mocks.list.mock.calls.map(([path]) => path)).toEqual([
      memorial, prefix, memorial, memorial, prefix, memorial,
    ]);
    expect(mocks.rpc).toHaveBeenLastCalledWith("finish_memorial_deletion_purge_v1", {
      p_memorial_id: memorial, p_claim: media, p_revision: 3, p_result: "finished",
    });
  });

  it("refuses a nested path outside the allowed inventory shape", async () => {
    mocks.list.mockResolvedValueOnce({ data: [folder] })
      .mockResolvedValueOnce({ data: [{ id: "invalid", name: "../elsewhere.webp" }] });
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_shared");
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("records the provider error without marking the purge complete", async () => {
    mocks.list.mockResolvedValueOnce({ data: [folder] })
      .mockResolvedValueOnce({ data: [{ id: "a", name: "original.webp" }] });
    mocks.remove.mockResolvedValueOnce({ error: { message: "provider refused" } });
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_unavailable");
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });

  it("drains 500 gallery folders and the Hero through successive runs", async () => {
    const remaining = new Set(Array.from({ length: 501 }, (_, index) =>
      `00000000-0000-4000-8000-${(index + 1).toString(16).padStart(12, "0")}`));
    mocks.list.mockImplementation(async (path: string, { limit }: { limit: number }) => ({
      data: path === memorial
        ? Array.from(remaining).slice(0, limit).map((name) => ({ id: null, name }))
        : [{ id: "original", name: "original.webp" }, { id: "variant", name: "thumb.webp" }],
    }));
    mocks.remove.mockImplementation(async (paths: string[]) => {
      for (const path of paths) {
        expect(path.startsWith(`${memorial}/`)).toBe(true);
        remaining.delete(path.split("/")[1]);
      }
      return { error: null };
    });

    let runs = 1;
    while (await runScheduledMemorialDeletionPurge() === "storage_pending" && runs < 100) runs += 1;
    expect(runs).toBe(42);
    expect(remaining.size).toBe(0);
    expect(mocks.remove.mock.calls.flat(2)).toHaveLength(1002);
    expect(mocks.rpc).toHaveBeenLastCalledWith("finish_memorial_deletion_purge_v1", expect.objectContaining({
      p_result: "finished",
    }));
  });
});
