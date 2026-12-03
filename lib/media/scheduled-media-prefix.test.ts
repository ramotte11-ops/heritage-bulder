import { describe, expect, it, vi } from "vitest";
import { clearScheduledPhotoPrefix } from "./scheduled-media-prefix";

const memorial = "9dc4284c-262b-4980-a56e-6634af22b31c";
const media = "a02536c2-9fb5-4db8-a50d-bc259abc1a37";
const prefix = `${memorial}/${media}`;

function provider(names: string[]) {
  const objects = new Set(names);
  const bucket = {
    list: vi.fn(async (_prefix: string, { limit }: { limit: number }) => ({
      data: [...objects].sort().slice(0, limit).map((name) => ({ id: name, name })),
    })),
    remove: vi.fn(async (paths: string[]) => {
      for (const path of paths) objects.delete(path.slice(prefix.length + 1));
      return { error: null };
    }),
  };
  return { bucket, objects };
}

describe("scheduled photo cleanup proof", () => {
  it("drains more than one page without skipping after removals and verifies the final empty prefix", async () => {
    const names = ["original.webp", "album-960.webp", ...Array.from({ length: 205 }, (_, i) => `variant-${i}.webp`)];
    const { bucket, objects } = provider(names);
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).rejects.toThrow("still contains");
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).rejects.toThrow("still contains");
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).resolves.toBeUndefined();
    expect(objects.size).toBe(0);
    expect(bucket.remove.mock.calls.map(([paths]) => paths.length)).toEqual([100, 100, 7]);
    expect(bucket.remove.mock.calls.flat(2)).toContain(`${prefix}/album-960.webp`);
    expect(bucket.list).toHaveBeenCalledTimes(6);
  });

  it("refuses completion on partial or late writes and resumes idempotently", async () => {
    const { bucket, objects } = provider(["original.webp", "album-960.webp"]);
    bucket.remove.mockImplementationOnce(async () => {
      objects.delete("original.webp");
      objects.add("late.webp");
      return { error: null };
    });
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).rejects.toThrow("still contains");
    expect([...objects]).toEqual(["album-960.webp", "late.webp"]);
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).resolves.toBeUndefined();
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).resolves.toBeUndefined();
    expect(bucket.remove).toHaveBeenCalledTimes(2);
  });

  it("keeps an uncertain result open after a provider failure, malformed listing or a nested name", async () => {
    const { bucket, objects } = provider(["original.webp"]);
    bucket.remove.mockRejectedValueOnce(new Error("provider interrupted"));
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).rejects.toThrow("provider interrupted");
    bucket.list.mockResolvedValueOnce({ data: [{ id: "injected", name: "../foreign.webp" }] });
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).rejects.toThrow("Unrecognized cleanup object");
    expect(bucket.remove).toHaveBeenCalledTimes(1);
    bucket.list.mockResolvedValueOnce({ data: [{ id: "original", name: "original.webp" }] });
    bucket.list.mockRejectedValueOnce(new Error("final inventory unavailable"));
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).rejects.toThrow("final inventory unavailable");
    expect(objects.size).toBe(0);
    await expect(clearScheduledPhotoPrefix(bucket, prefix)).resolves.toBeUndefined();
  });
});
