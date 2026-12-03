import { describe, expect, it, vi } from "vitest";
import { MEMORIAL_A, MEMORIAL_B, OWNER_A, OWNER_B, createTestEngine, ownerActor } from "@/lib/media/test-fixtures";
import type { Media } from "@/types/media";
import type { MemorialContent } from "@/types/memorial";
import { fullAnnouncementWithTraditions } from "@/lib/memorial/assembly/test-fixtures";
import { updateGallery } from "@/lib/memorial/gallery-content";
import { createOwnerDraftMediaResolver } from "@/lib/memorial/assembly/owner-draft-media-resolver";
import { createOwnerDraftBatchResolver } from "@/lib/memorial/assembly/owner-draft-batch-resolver";
import { computePublicationPreview } from "./publication-preview";
import { authorizeAndPublishFromPreview } from "./server-publication";

/**
 * 10-B3-A+B-R1 — publication with ONE grouped signature instead of one
 * authorization, one read and one signature per photograph. The grouped
 * resolver is a VALIDATION only: every scenario must give exactly the same
 * outcome, and commit exactly the same publication, as the historical
 * per-photograph resolver. The transactional commit (08-C, 11-B, 11-C,
 * 11-D, terms) is untouched and stays the only authority.
 */

const HERO = "cc775d61-4412-4e24-a9c3-726fec0995c6";
const gid = (i: number) => `b0000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

function media(engine: ReturnType<typeof createTestEngine>, id: string, purpose: "hero" | "gallery", o: Partial<Media> = {}) {
  const now = new Date().toISOString();
  const row: Media = {
    id, memorialId: MEMORIAL_A, ownerId: OWNER_A, storagePath: `${MEMORIAL_A}/${id}/original.webp`, mediaType: "photo", purpose,
    status: "ready", mimeType: "image/webp", originalFilename: null, sizeBytes: 300000, width: 1600, height: 1067, createdAt: now, updatedAt: now, ...o,
  };
  engine.mediaRepository.rows.set(id, row);
  if (o.memorialId === undefined || o.memorialId === MEMORIAL_A) engine.objectStore.put(row.storagePath, new Uint8Array([1]));
  return row;
}

function content(n: number): MemorialContent {
  const base = fullAnnouncementWithTraditions() as Record<string, unknown>;
  const hero = base.hero as Record<string, unknown>;
  const withHero = { ...base, hero: { ...hero, photo: { ...(hero.photo as Record<string, unknown>), mediaId: HERO } } } as MemorialContent;
  const g = updateGallery(withHero, { items: Array.from({ length: n }, (_, i) => ({ mediaId: gid(i), caption: null })) });
  if (!g.ok) throw new Error(g.reason);
  return g.content;
}

/**
 * Storage refuses to sign an object that does not exist: the individual
 * signature throws, the grouped one reports that path in error (omitted).
 */
function missingInStorage(e: ReturnType<typeof createTestEngine>, path: string) {
  const one = e.objectStore.createReadUrl.bind(e.objectStore);
  e.objectStore.createReadUrl = async (input) => {
    if (input.path === path) throw Object.assign(new Error("Object not found"), { statusCode: "404" });
    return one(input);
  };
  const group = e.objectStore.createReadUrls.bind(e.objectStore);
  e.objectStore.createReadUrls = async (input) => {
    const out = await group(input);
    out.delete(path);
    return out;
  };
}

type Mode = "per-photo" | "grouped";

async function publish(mode: Mode, setup: { n: number; level?: "avis" | "complet"; tweak?: (engine: ReturnType<typeof createTestEngine>) => void; repo?: Partial<{ revision: number; status: string; commitError: unknown }>; actorOwner?: string }) {
  const engine = createTestEngine();
  media(engine, HERO, "hero");
  for (let i = 0; i < setup.n; i += 1) media(engine, gid(i), "gallery");
  setup.tweak?.(engine);
  const level = setup.level ?? "complet";
  const draft = content(setup.n);
  const preview = computePublicationPreview({ draft, accessLevel: level, skin: "intemporel" });
  if (!preview.ok) throw new Error("preview");
  const commitFirstPublication = vi.fn(async () => {
    if (setup.repo?.commitError) throw setup.repo.commitError;
    return { outcome: "published" as const, publishedAt: "p", firstPublishedAt: "p", revision: 2, slug: "b3ab00000001" };
  });
  const actor = ownerActor(setup.actorOwner ?? OWNER_A);
  const resolveMedia = mode === "per-photo" ? createOwnerDraftMediaResolver(engine, actor, MEMORIAL_A) : createOwnerDraftBatchResolver(engine, actor, MEMORIAL_A);
  const result = await authorizeAndPublishFromPreview(
    {
      memorialOwnershipRepository: engine.memorialOwnershipRepository,
      publicationRepository: {
        load: async () => ({
          status: (setup.repo?.status ?? "draft") as never, firstPublishedAt: null, language: "fr", skin: "intemporel", skinVariant: "light",
          slug: null, accessLevel: level, draft: { content: draft, updatedAt: "u", revision: setup.repo?.revision ?? 1 },
        }),
        commitFirstPublication,
      },
      resolveMedia,
      isOwnerEmailVerified: async () => true,
    },
    actor,
    { memorialId: MEMORIAL_A, expectedRevision: 1, expectedDigest: preview.digest },
  );
  return { result, commits: commitFirstPublication.mock.calls.map((c) => JSON.stringify(c)), engine };
}

async function both(setup: Parameters<typeof publish>[1]) {
  const before = await publish("per-photo", setup);
  const after = await publish("grouped", setup);
  expect(after.result).toEqual(before.result);
  expect(after.commits).toEqual(before.commits);
  return { before, after };
}

describe("R1 — grouped signature at publication: same outcome, same commit, as per-photograph", () => {
  it("first FREE publication (6 photographs)", async () => {
    const { after } = await both({ n: 6, level: "avis" });
    expect(after.result).toMatchObject({ ok: true });
  });

  it("first COMPLETE publication (50 photographs)", async () => {
    const { after } = await both({ n: 50 });
    expect(after.result).toMatchObject({ ok: true });
  });

  it("500 photographs: committed identically, with 2 grouped signatures instead of 501 individual ones", async () => {
    const { before, after } = await both({ n: 500 });
    expect(after.result).toMatchObject({ ok: true });
    expect(after.engine.objectStore.groupedSignatures.length).toBe(2);
    expect(after.engine.objectStore.groupedSignatures.flat().length).toBe(501);
    expect(before.engine.objectStore.groupedSignatures.length).toBe(0);
  });

  it("partial failure of the grouped signature (a gallery object missing in Storage): same handling as before", async () => {
    await both({ n: 50, tweak: (e) => missingInStorage(e, `${MEMORIAL_A}/${gid(7)}/original.webp`) });
  });

  it("partial failure on the Hero (object missing): no publication, hero_photo_required — as before", async () => {
    const { after } = await both({ n: 50, tweak: (e) => missingInStorage(e, `${MEMORIAL_A}/${HERO}/original.webp`) });
    expect(after.result).toEqual({ ok: false, code: "hero_photo_required" });
    expect(after.commits).toHaveLength(0);
  });

  it.each([
    ["not ready", (e: ReturnType<typeof createTestEngine>) => { e.mediaRepository.rows.get(gid(3))!.status = "pending"; }],
    ["absent", (e: ReturnType<typeof createTestEngine>) => { e.mediaRepository.rows.delete(gid(3)); }],
    ["foreign (another memorial)", (e: ReturnType<typeof createTestEngine>) => { const r = e.mediaRepository.rows.get(gid(3))!; r.memorialId = MEMORIAL_B; r.ownerId = OWNER_B; }],
    ["of another purpose", (e: ReturnType<typeof createTestEngine>) => { e.mediaRepository.rows.get(gid(3))!.purpose = "hero"; }],
  ])("a gallery media %s: same outcome as before", async (_label, tweak) => {
    await both({ n: 10, tweak });
  });

  it.each([
    ["not ready", (e: ReturnType<typeof createTestEngine>) => { e.mediaRepository.rows.get(HERO)!.status = "pending"; }],
    ["foreign", (e: ReturnType<typeof createTestEngine>) => { const r = e.mediaRepository.rows.get(HERO)!; r.memorialId = MEMORIAL_B; r.ownerId = OWNER_B; }],
  ])("a Hero %s: hero_photo_required, nothing committed — as before", async (_label, tweak) => {
    const { after } = await both({ n: 10, tweak });
    expect(after.result).toEqual({ ok: false, code: "hero_photo_required" });
  });

  it("concurrent draft modification (revision moved): revision_conflict, nothing signed, nothing committed", async () => {
    const { after } = await both({ n: 50, repo: { revision: 2 } });
    expect(after.result).toEqual({ ok: false, code: "revision_conflict" });
    expect(after.engine.objectStore.groupedSignatures).toHaveLength(0);
  });

  it("double request / concurrent publication decided by the database (conflict): same refusal", async () => {
    const { after } = await both({ n: 50, repo: { commitError: { code: "MEMORIAL_PUBLICATION_CONFLICT" } } });
    expect(after.result).toEqual({ ok: false, code: "publication_conflict" });
  });

  it("withdrawal or deletion while signing (ownership lost): nothing committed — as before", async () => {
    const lose = (e: ReturnType<typeof createTestEngine>) => {
      const sign = e.objectStore.createReadUrls.bind(e.objectStore);
      e.objectStore.createReadUrls = async (input) => {
        const out = await sign(input);
        e.memorialOwnershipRepository = { findOwnerIdForMemorial: async () => null } as never;
        return out;
      };
      const one = e.objectStore.createReadUrl.bind(e.objectStore);
      e.objectStore.createReadUrl = async (input) => {
        const out = await one(input);
        e.memorialOwnershipRepository = { findOwnerIdForMemorial: async () => null } as never;
        return out;
      };
    };
    const { after } = await both({ n: 50, tweak: lose });
    expect(after.result).toMatchObject({ ok: false });
    expect(after.commits).toHaveLength(0);
  });

  it("not the owner: refused before any signature", async () => {
    const { after } = await both({ n: 50, actorOwner: OWNER_B });
    expect(after.result).toEqual({ ok: false, code: "not_found_or_forbidden" });
    expect(after.engine.objectStore.groupedSignatures).toHaveLength(0);
  });
});
