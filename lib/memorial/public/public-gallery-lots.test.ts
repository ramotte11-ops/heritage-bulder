import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { loadPublicGalleryLot, signPublicPathsGrouped, variantPathFor } = await import("./public-gallery-lots");

/**
 * 10-B3-B — public Album lots (courrier Chef 11, Q5): every lot re-checks
 * visibility, version and term; ONE grouped signature between two reads of
 * the public state; nothing is returned once rights closed, and an old
 * cursor never yields new links.
 */

const SLUG = "95bd2601eac8";
const MEMORIAL = "d64ad8ab-0c21-4e16-a0cb-e2e48b28d129";
const V1 = "2026-12-01T10:00:00.123456+00:00";
const V2 = "2026-12-01T10:00:00.123457+00:00";
const ids = (n: number) => Array.from({ length: n }, (_, i) => `b0000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
const NOW = Date.parse("2026-12-02T12:00:00Z");
const TERM = "2036-12-02T00:00:00+00:00";

const jwtUrl = (path: string, exp: number) =>
  `https://storage.test/object/sign/memorial-media/${path}?token=${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;

function fakeClient(options: {
  states?: ({ version: string; complete_until: string | null } | null)[];
  lot?: { status: string; items: unknown[] } | null;
  ttlOverride?: number;
} = {}) {
  const states = [...(options.states ?? [{ version: V1, complete_until: TERM }, { version: V1, complete_until: TERM }])];
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown>) => {
    if (fn === "read_public_gallery_state_v1") {
      const next = states.shift();
      return { data: next ? [next] : [], error: null };
    }
    if (fn === "read_public_gallery_lot_v1") {
      const lot = options.lot === undefined
        ? { status: args.p_version === V1 ? "ok" : "stale", items: (args.p_media_ids as string[]).map((id, i) => ({ index: i, media_id: id, storage_path: `${MEMORIAL}/${id}/original.webp`, width: 1600, height: 1067, album_variant_bytes: i % 2 === 0 ? 120000 : null })) }
        : options.lot;
      return { data: lot ? [lot] : [], error: null };
    }
    return { data: null, error: { code: "PGRST202" } };
  });
  const createSignedUrls = vi.fn(async (paths: string[], ttl: number) => ({
    data: paths.map((path) => ({ path, error: null, signedUrl: jwtUrl(path, Math.floor(NOW / 1000) + (options.ttlOverride ?? ttl)) })),
    error: null,
  }));
  return { rpc, storage: { from: () => ({ createSignedUrls }) }, createSignedUrls };
}

describe("loadPublicGalleryLot", () => {
  it("one lot = two state reads + ONE grouped signature; variants signed with their photograph", async () => {
    vi.useFakeTimers({ now: NOW });
    const client = fakeClient();
    const result = await loadPublicGalleryLot(client as never, { slug: SLUG, version: V1, mediaIds: ids(60) });
    vi.useRealTimers();
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.items).toHaveLength(60);
    expect(client.createSignedUrls).toHaveBeenCalledTimes(1);
    expect(client.createSignedUrls.mock.calls[0][0]).toHaveLength(90); // 60 originals + 30 variants
    expect(client.createSignedUrls.mock.calls[0][1]).toBe(300);
    expect(client.rpc.mock.calls.map(([fn]) => fn)).toEqual(["read_public_gallery_lot_v1", "read_public_gallery_state_v1", "read_public_gallery_state_v1"]);
    expect(result.items[0].variantSrc).toContain("album-960.webp");
    expect(result.items[1].variantSrc).toBeNull();
  });

  it("an old cursor (republication meanwhile) is stale and never yields a link", async () => {
    const client = fakeClient();
    await expect(loadPublicGalleryLot(client as never, { slug: SLUG, version: V2, mediaIds: ids(3) })).resolves.toEqual({ status: "stale" });
    expect(client.createSignedUrls).not.toHaveBeenCalled();
  });

  it("withdrawal or deletion DURING the grouped signature: nothing is returned", async () => {
    vi.useFakeTimers({ now: NOW });
    const client = fakeClient({ states: [{ version: V1, complete_until: TERM }, null] });
    await expect(loadPublicGalleryLot(client as never, { slug: SLUG, version: V1, mediaIds: ids(5) })).resolves.toEqual({ status: "closed" });
    vi.useRealTimers();
  });

  it("republication DURING the signature (version changed between the two reads): nothing is returned", async () => {
    vi.useFakeTimers({ now: NOW });
    const client = fakeClient({ states: [{ version: V1, complete_until: TERM }, { version: V2, complete_until: TERM }] });
    await expect(loadPublicGalleryLot(client as never, { slug: SLUG, version: V1, mediaIds: ids(5) })).resolves.toEqual({ status: "closed" });
    vi.useRealTimers();
  });

  it("expiry during a visit: no link past the term, and none once expired", async () => {
    vi.useFakeTimers({ now: NOW });
    const soon = new Date(NOW + 60_000).toISOString();
    const client = fakeClient({ states: [{ version: V1, complete_until: soon }, { version: V1, complete_until: soon }] });
    await loadPublicGalleryLot(client as never, { slug: SLUG, version: V1, mediaIds: ids(2) });
    expect(client.createSignedUrls.mock.calls[0][1]).toBeLessThanOrEqual(60);
    const expired = new Date(NOW - 1000).toISOString();
    const closed = fakeClient({ states: [{ version: V1, complete_until: expired }, { version: V1, complete_until: expired }] });
    await expect(loadPublicGalleryLot(closed as never, { slug: SLUG, version: V1, mediaIds: ids(2) })).resolves.toEqual({ status: "closed" });
    expect(closed.createSignedUrls).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("a token issued beyond the term is refused (whole lot)", async () => {
    vi.useFakeTimers({ now: NOW });
    const soon = new Date(NOW + 60_000).toISOString();
    const client = fakeClient({ states: [{ version: V1, complete_until: soon }, { version: V1, complete_until: soon }], ttlOverride: 3600 });
    await expect(loadPublicGalleryLot(client as never, { slug: SLUG, version: V1, mediaIds: ids(2) })).resolves.toEqual({ status: "closed" });
    vi.useRealTimers();
  });

  it("ids the public copy does not reference (private, another memorial) get nothing", async () => {
    vi.useFakeTimers({ now: NOW });
    const client = fakeClient({ lot: { status: "ok", items: [] } });
    await expect(loadPublicGalleryLot(client as never, { slug: SLUG, version: V1, mediaIds: ids(3) })).resolves.toEqual({ status: "ok", items: [] });
    vi.useRealTimers();
  });

  it.each([
    ["a malformed slug", { slug: "../x", version: V1, mediaIds: ids(1) }],
    ["a malformed version", { slug: SLUG, version: "tomorrow", mediaIds: ids(1) }],
    ["no ids", { slug: SLUG, version: V1, mediaIds: [] }],
    ["more than 100 ids", { slug: SLUG, version: V1, mediaIds: ids(101) }],
    ["a non-uuid id", { slug: SLUG, version: V1, mediaIds: ["1 or 1=1"] }],
  ])("refuses %s without touching the database", async (_label, input) => {
    const client = fakeClient();
    await expect(loadPublicGalleryLot(client as never, input)).resolves.toEqual({ status: "closed" });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe("signPublicPathsGrouped / variantPathFor", () => {
  it("signs nothing and reads nothing for an empty group", async () => {
    const client = fakeClient();
    await expect(signPublicPathsGrouped({ client: client as never, slug: SLUG, version: V1, paths: [] })).resolves.toEqual(new Map());
    expect(client.rpc).not.toHaveBeenCalled();
  });
  it("the variant is the sibling album-960.webp in the same prefix", () => {
    expect(variantPathFor(`${MEMORIAL}/m/original.webp`)).toBe(`${MEMORIAL}/m/album-960.webp`);
  });
});
