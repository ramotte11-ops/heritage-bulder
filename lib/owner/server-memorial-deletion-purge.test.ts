import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runScheduledMemorialDeletionPurge } from "./server-memorial-deletion-purge";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), list: vi.fn(), remove: vi.fn(), mux: vi.fn() }));
vi.mock("@/lib/memorial/video/hosting/mux-api", () => ({ createMuxApi: mocks.mux }));
vi.mock("@/lib/supabase/service-role-client", () => ({
  createServiceRoleSupabaseClient: () => ({ rpc: mocks.rpc, storage: { from: mocks.from } }),
}));

const memorial = "9dc4284c-262b-4980-a56e-6634af22b31c";
const media = "a02536c2-9fb5-4db8-a50d-bc259abc1a37";
const prefix = `${memorial}/${media}`;
const claim = {
  memorial_id: memorial, claim: media, revision: 3, storage_due: true, storage_shared: false, videos: [],
};
function inventory(names: string[], hasNext = false) {
  return {
    data: {
      objects: names.map((name) => ({ id: name, name })),
      folders: [], hasNext, ...(hasNext ? { nextCursor: "opaque" } : {}),
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.from.mockReturnValue({ listV2: mocks.list, remove: mocks.remove });
  mocks.rpc.mockImplementation(async (name: string, args: { p_seen?: string[] }) => ({
    data: name === "claim_memorial_deletion_purge_pass_v1" ? (args.p_seen?.length ? null : claim) : true, error: null,
  }));
  mocks.remove.mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("Storage purge within the deleted memorial prefix", () => {
  it("deletes variants and rechecks the first page after a late upload", async () => {
    mocks.list.mockResolvedValueOnce(inventory([prefix + "/original.webp", prefix + "/album-960.webp"]))
      .mockResolvedValueOnce(inventory([prefix + "/late.png"]))
      .mockResolvedValueOnce(inventory([prefix + "/late.png"]))
      .mockResolvedValueOnce(inventory([]));
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_pending");
    expect(await runScheduledMemorialDeletionPurge()).toBe("finished");
    expect(mocks.remove.mock.calls).toEqual([
      [[prefix + "/original.webp", prefix + "/album-960.webp"]], [[prefix + "/late.png"]],
    ]);
    expect(mocks.list.mock.calls.map(([options]) => options)).toEqual([
      { prefix: memorial + "/", limit: 100, with_delimiter: false },
      { prefix: memorial + "/", limit: 1, with_delimiter: false },
      { prefix: memorial + "/", limit: 100, with_delimiter: false },
      { prefix: memorial + "/", limit: 1, with_delimiter: false },
    ]);
    expect(mocks.rpc).toHaveBeenCalledWith("finish_memorial_deletion_purge_v1", {
      p_memorial_id: memorial, p_claim: media, p_revision: 3, p_result: "finished",
    });
  });

  it.each([prefix + "/nested/elsewhere.webp", "another/" + media + "/original.jpg"])("refuses key %s", async (key) => {
    mocks.list.mockResolvedValueOnce(inventory([key]));
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_shared");
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("refuses a stale or shared Storage claim before physical removal", async () => {
    mocks.list.mockResolvedValueOnce(inventory([prefix + "/original.webp"]));
    mocks.rpc.mockImplementation(async (name: string, args: { p_seen?: string[] }) => ({
      data: name === "claim_memorial_deletion_purge_pass_v1" ? (args.p_seen?.length ? null : claim)
        : name !== "check_memorial_deletion_storage_claim_v1",
    }));
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_shared");
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it("records a removal failure and an uncertain final listing without completing the claim", async () => {
    mocks.list.mockResolvedValueOnce(inventory([prefix + "/original.webp"]))
      .mockResolvedValueOnce(inventory([prefix + "/original.webp"]))
      .mockResolvedValueOnce({ data: null, error: { message: "provider refused" } });
    mocks.remove.mockResolvedValueOnce({ error: { message: "provider refused" } });
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_unavailable");
    expect(await runScheduledMemorialDeletionPurge()).toBe("storage_unavailable");
    expect(mocks.list).toHaveBeenCalledTimes(3);
  });

  it("drains 500 gallery folders and the Hero within the existing 100-object budget", async () => {
    const remaining = new Set(Array.from({ length: 501 }, (_, index) =>
      "00000000-0000-4000-8000-" + (index + 1).toString(16).padStart(12, "0"))
      .flatMap((name) => [memorial + "/" + name + "/original.webp", memorial + "/" + name + "/album-960.webp"]));
    mocks.list.mockImplementation(async ({ limit }: { limit: number }) =>
      inventory(Array.from(remaining).slice(0, limit), remaining.size > limit));
    mocks.remove.mockImplementation(async (paths: string[]) => {
      for (const path of paths) {
        expect(path.startsWith(memorial + "/")).toBe(true);
        remaining.delete(path);
      }
      return { error: null };
    });

    let runs = 1;
    while (await runScheduledMemorialDeletionPurge() === "storage_pending" && runs < 100) runs += 1;
    expect(runs).toBe(11);
    expect(remaining.size).toBe(0);
    expect(mocks.remove.mock.calls.flat(2)).toHaveLength(1002);
    expect(mocks.rpc).toHaveBeenCalledWith("finish_memorial_deletion_purge_v1", expect.objectContaining({
      p_result: "finished",
    }));
  });
});

describe("simulation de capacité de la purge", () => {
  it.each([false, true])("compte le débit avec arrivées continues = %s", async (continuous) => {
    const uuid = (index: number) => `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
    const layouts = [
      { name: "actuel", publicPhotos: 18, privatePhotos: 13, videoMinutes: [2, 2, 2], variant: false, submitted: 0 },
      { name: "cible", publicPhotos: 401, privatePhotos: 100, videoMinutes: [4, 4, 3, 3, 3, 3], variant: true, submitted: 0 },
      { name: "pression", publicPhotos: 501, privatePhotos: 599, videoMinutes: [4, 4, 3, 3, 3, 3], variant: true, submitted: 0 },
      { name: "interrompu", publicPhotos: 12, privatePhotos: 13, videoMinutes: [3], variant: true, submitted: 0 },
      ...Array.from({ length: continuous ? 20 : 0 }, (_, i) => ({
        name: `arrivée-${i + 1}`, publicPhotos: 4, privatePhotos: 4, videoMinutes: [], variant: true, submitted: i + 1,
      })),
    ];
    const assets = new Map<string, { videoId: string; uploadId: null }>();
    const queue = layouts.map((layout, i) => {
      const id = uuid(i + 1);
      const rows = new Map<string, Set<string>>();
      for (let photo = 0; photo < layout.publicPhotos + layout.privatePhotos; photo += 1) {
        rows.set(uuid(100 + photo), new Set(layout.variant ? ["original.webp", "album-960.webp"] : ["original.webp"]));
      }
      const videos = layout.videoMinutes.map((_, video) => {
        const id = uuid(10_000 + i * 10 + video);
        const asset = `asset-${i}-${video}`;
        assets.set(asset, { videoId: id, uploadId: null });
        return { id, upload_id: null, asset_id: asset };
      });
      return { id, layout, rows, videos, first: -1, done: -1, attempts: 0, next: layout.submitted * 60, leaseUntil: 0 };
    });
    const provider = new Map(queue.map((job) => [job.id, job.rows]));
    const foreign = uuid(50);
    provider.set(foreign, new Map([[uuid(90), new Set(["foreign.webp"])]]));
    const getDeletionAsset = vi.fn(async (id: string) => assets.get(id) ?? null);
    const deleteAsset = vi.fn(async (id: string) => { assets.delete(id); });
    mocks.mux.mockReturnValue({ getDeletionAsset, deleteAsset });
    vi.stubEnv("MUX_TOKEN_ID", "simulated");
    vi.stubEnv("MUX_TOKEN_SECRET", "simulated");
    let active: typeof queue[number] | undefined;
    let hour = 0;
    let interrupted = false;
    let partial = false;
    let temporarilyUnavailable = false;
    const outcomes: Record<string, number> = {};

    mocks.rpc.mockImplementation(async (name: string, args?: { p_result?: string; p_seen?: string[] }) => {
      if (name === "claim_memorial_deletion_purge_pass_v1") {
        active = queue.filter((job) => job.done < 0 && job.next <= hour * 60 && job.leaseUntil <= hour * 60 &&
          !args?.p_seen?.includes(job.id))
          .sort((a, b) => a.next - b.next || a.id.localeCompare(b.id))[0];
        if (!active) return { data: null };
        active.attempts += 1;
        if (active.first < 0) active.first = hour;
        active.leaseUntil = hour * 60 + 10;
        if (active.layout.name === "interrompu" && !interrupted) {
          interrupted = true;
          throw new Error("worker stopped after claim");
        }
        return { data: {
          memorial_id: active.id, claim: uuid(30_000 + hour), revision: 0, storage_due: (hour - active.layout.submitted) * 60 >= 195,
          storage_shared: false, videos: active.videos.slice(0, 4), videos_more: active.videos.length > 4,
        } };
      }
      if (name === "read_memorial_deletion_mux_scan_v1") return { data: { checkpoint: null } };
      if (name === "verify_memorial_deletion_mux_identity_v1" || name === "check_memorial_deletion_storage_claim_v1") return { data: true };
      if (name !== "finish_memorial_deletion_purge_v1" || !active || !args?.p_result) throw new Error("unexpected purge RPC");
      const { p_result: result } = args;
      outcomes[result] = (outcomes[result] ?? 0) + 1;
      active.leaseUntil = 0;
      if (result === "finished" || result === "mux_batch") active.videos.splice(0, 4);
      if (result === "finished") active.done = hour;
      active.next = result === "storage_pending" ? Math.max(active.layout.submitted * 60 + 195, hour * 60 + 5)
        : result === "mux_batch" ? hour * 60 : hour * 60 + Math.min(360, 5 * active.attempts);
      return { data: true };
    });
    mocks.list.mockImplementation(async ({ prefix, limit }: { prefix: string; limit: number }) => {
      const rows = provider.get(prefix.slice(0, -1))!;
      const paths = [...rows].flatMap(([folder, names]) => [...names].map((name) => prefix + folder + "/" + name));
      return inventory(paths.slice(0, limit), paths.length > limit);
    });
    mocks.remove.mockImplementation(async (paths: string[]) => {
      const id = paths[0].split("/")[0];
      expect(id).toBe(active?.id);
      if (active?.layout.name === "interrompu" && !temporarilyUnavailable) {
        temporarilyUnavailable = true;
        return { error: { message: "simulated failure" } };
      }
      const isPartial = active?.layout.name === "cible" && !partial;
      const rows = provider.get(id)!;
      for (const path of isPartial ? paths.slice(0, paths.length / 2) : paths) {
        const [, folder, name] = path.split("/");
        const files = rows.get(folder)!;
        files.delete(name);
        if (files.size === 0) rows.delete(folder);
      }
      if (isPartial) {
        partial = true;
        rows.get(paths.at(-1)!.split("/")[1])!.add("late.webp");
      }
      return { error: null };
    });
    const started = performance.now();
    for (hour = 0; hour < 250 && queue.some((job) => job.done < 0); hour += 1) {
      const startRemove = mocks.remove.mock.calls.length;
      const startLists = mocks.list.mock.calls.length;
      const startMux = deleteAsset.mock.calls.length;
      try {
        const result = await runScheduledMemorialDeletionPurge();
        if (result === "idle") outcomes.idle = (outcomes.idle ?? 0) + 1;
      } catch {
        outcomes.interruption = (outcomes.interruption ?? 0) + 1;
      }
      const passRemoves = mocks.remove.mock.calls.slice(startRemove);
      expect(passRemoves.flat(2).length).toBeLessThanOrEqual(100);
      expect(passRemoves.length + mocks.list.mock.calls.length - startLists).toBeLessThanOrEqual(15);
      expect(deleteAsset.mock.calls.length - startMux).toBeLessThanOrEqual(8);
    }

    expect(queue.every((job) => job.done >= 0 && job.rows.size === 0 && job.videos.length === 0)).toBe(true);
    expect(queue.find((job) => job.layout.name === "actuel")!.done).toBeLessThan(queue.find((job) => job.layout.name === "pression")!.done);
    expect(queue.every((job) => job.first >= job.layout.submitted && job.first <= job.layout.submitted + 4)).toBe(true);
    expect(outcomes).toMatchObject({ interruption: 1, storage_unavailable: 1, mux_batch: 2, finished: layouts.length });
    expect(provider.get(foreign)?.size).toBe(1);
    expect(assets.size).toBe(0);
    if (process.env.HERITAGE_PURGE_SIM_METRICS !== "1") return;
    process.stdout.write("11-E.3-A.2 simulation " + JSON.stringify({
      continuous,
      slots: hour, outcomes,
      storageReads: mocks.list.mock.calls.length, storageRemoves: mocks.remove.mock.calls.length,
      objectRemoveRequests: mocks.remove.mock.calls.flat(2).length,
      muxReads: getDeletionAsset.mock.calls.length, muxRemoves: deleteAsset.mock.calls.length,
      jobs: queue.map(({ layout, first, done, attempts }) => ({
        ...layout, first, done, attempts,
      })),
      elapsedMs: Math.round(performance.now() - started),
    }) + "\n");
  });
});
