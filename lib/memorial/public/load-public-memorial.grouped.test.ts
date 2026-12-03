import { describe, expect, it, vi } from "vitest";
import type { MemorialContent } from "@/types/memorial";

vi.mock("server-only", () => ({}));
const { loadPublicMemorial } = await import("./load-public-memorial");
const { fullAnnouncementWithTraditions } = await import("@/lib/memorial/assembly/test-fixtures");
const { updateGallery } = await import("@/lib/memorial/gallery-content");

/**
 * 10-B3-B — the PRODUCTION path of the public page (no injected signer):
 * the Hero and the first Album lot signed as ONE group between two reads
 * of the public state; every later photograph deferred (no URL, its
 * measured place kept); the published version returned as the lot cursor.
 */
const SLUG = "95bd2601eac8";
const MEMORIAL = "d64ad8ab-0c21-4e16-a0cb-e2e48b28d129";
const HERO = "cc775d61-4412-4e24-a9c3-726fec0995c6";
const VERSION = "2026-12-01T10:00:00.123456+00:00";
const ids = (n: number) => Array.from({ length: n }, (_, i) => `b0000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
const NOW = Math.floor(Date.now() / 1000);

function snapshot(galleryIds: readonly string[]): MemorialContent {
  const base = fullAnnouncementWithTraditions() as Record<string, unknown>;
  const hero = base.hero as Record<string, unknown>;
  const withHero = { ...base, hero: { ...hero, photo: { ...(hero.photo as Record<string, unknown>), mediaId: HERO } } } as MemorialContent;
  const gallery = updateGallery(withHero, { items: galleryIds.map((mediaId) => ({ mediaId, caption: null })) });
  if (!gallery.ok) throw new Error(gallery.reason);
  return gallery.content;
}

function client(galleryIds: readonly string[], options: { closeAfterSigning?: boolean } = {}) {
  const row = {
    memorial_id: MEMORIAL, slug: SLUG, skin: "intemporel", skin_variant: "light", language: "fr", access_level: "complet",
    first_published_at: VERSION, published_at: VERSION, content: snapshot(galleryIds),
    media: [
      { media_id: HERO, purpose: "hero", storage_path: `${MEMORIAL}/${HERO}/original.webp`, width: 1600, height: 2400 },
      ...galleryIds.map((id) => ({ media_id: id, purpose: "gallery", storage_path: `${MEMORIAL}/${id}/original.webp`, width: 1600, height: 1067 })),
    ],
  };
  let stateReads = 0;
  const rpc = vi.fn(async (fn: string) => {
    if (fn === "read_public_memorial_v1") return { data: [row], error: null };
    if (fn === "read_public_gallery_variants_v1") return { data: [{ media_id: galleryIds[0], album_variant_bytes: 120000 }], error: null };
    if (fn === "read_public_gallery_state_v1") {
      stateReads += 1;
      if (options.closeAfterSigning && stateReads === 2) return { data: [], error: null };
      return { data: [{ version: VERSION, complete_until: "2036-12-01T00:00:00+00:00" }], error: null };
    }
    return { data: [], error: null };
  });
  const tok = (exp: number) => `${Buffer.from("{}").toString("base64url")}.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
  const createSignedUrls = vi.fn(async (paths: string[], ttl: number) => ({
    data: paths.map((path) => ({ path, error: null, signedUrl: `https://s/${path}?token=${tok(NOW + ttl)}` })),
    error: null,
  }));
  return { rpc, from: vi.fn(), storage: { from: () => ({ createSignedUrls }) }, createSignedUrls };
}

describe("loadPublicMemorial — grouped production path (10-B3-B)", () => {
  it("one grouped signature: Hero + first 60 + their variants; the rest deferred, in family order", async () => {
    const gallery = ids(200);
    const c = client(gallery);
    const view = await loadPublicMemorial(SLUG, { client: c as never });
    expect(view.status).toBe("ready");
    if (view.status !== "ready") return;
    expect(view.albumVersion).toBe(VERSION);
    expect(c.createSignedUrls).toHaveBeenCalledTimes(1);
    const signedPaths = c.createSignedUrls.mock.calls[0][0] as string[];
    expect(signedPaths).toHaveLength(1 + 60 + 1);
    const section = view.assembled.sections.find((s) => s.rendererKey === "GalleryIntemporel");
    const media = (section?.props as { media: { mediaId: string; src: string; variantSrc?: string }[] }).media;
    expect(media.map((m) => m.mediaId)).toEqual(gallery);
    expect(media.slice(0, 60).every((m) => m.src.startsWith("https://s/"))).toBe(true);
    expect(media.slice(60).every((m) => m.src === "")).toBe(true);
    expect(media[0].variantSrc).toContain("album-960.webp");
    expect("variantSrc" in media[1]).toBe(false);
    // 4 RPC instead of 2 × 201 + 1 with per-photograph signing.
    expect(c.rpc.mock.calls.map(([fn]) => fn)).toEqual([
      "read_public_memorial_v1", "read_public_gallery_variants_v1", "read_public_gallery_state_v1", "read_public_gallery_state_v1",
    ]);
  });

  it("rights closing during the grouped signature: no URL at all, the page is unavailable (neutral 404)", async () => {
    const view = await loadPublicMemorial(SLUG, { client: client(ids(10), { closeAfterSigning: true }) as never });
    expect(view.status).toBe("unavailable");
  });
});
