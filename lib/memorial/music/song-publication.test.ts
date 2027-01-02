import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { FIXTURE_HERO_MEDIA_ID, fullAnnouncement, recordingResolver } from "@/lib/memorial/assembly/test-fixtures";
import { buildTransferredContent } from "@/lib/guest-draft/guest-transfer-plan";
import { transferableDraft, HERO_LOCAL_ID, galleryLocalId, serverMediaId } from "@/lib/guest-draft/guest-transfer-test-fixtures";
import { AVIS_SNAPSHOT_KEYS, projectMemorialPublication } from "@/lib/memorial/publication-policy";
import { computePublicationPreview } from "@/lib/memorial/publication-preview";
import { describePublicationRecap } from "@/lib/memorial/publication-recap";
import { publishFromPreview, type MemorialFirstPublicationRepository } from "@/lib/memorial/publish-from-preview";
import { planRepublication, type RepublicationBasis } from "@/lib/memorial/republication";
import { republishForOwner } from "@/lib/memorial/server-republication";
import type { MemorialContent } from "@/types/memorial";
import { readSongReference, writeSongReference } from "./song-content";

/** 07-MUSIQUE — qui publie quoi : la préparation est à tous, la diffusion au Premium. */
const SONG = "0b8f3c1e-5a4d-4c2b-9e7f-112233445566";
const OTHER = "1c8f3c1e-5a4d-4c2b-9e7f-112233445566";
const draft = writeSongReference(fullAnnouncement(), SONG);
const project = (accessLevel: string, publishableSongId?: string | null) =>
  projectMemorialPublication({ draft, accessLevel, skin: "intemporel", publishableSongId });
const songIn = (content: MemorialContent) => readSongReference(content)?.trackId ?? null;

describe("la projection publique", () => {
  it("offre complète : la chanson confirmée par la base, sa seule référence", () => {
    const result = project("complet", SONG);
    expect(result.ok && result.projection.content).toMatchObject({ music: { trackId: SONG } });
  });

  it("offre gratuite : l'hommage se publie sans sa musique, et la préparation reste dans le brouillon", () => {
    for (const confirmed of [SONG, null, undefined]) {
      const result = project("avis", confirmed);
      expect(result.ok && Object.keys(result.projection.content)).not.toContain("music");
    }
    expect(AVIS_SNAPSHOT_KEYS).not.toContain("music");
    expect(songIn(draft)).toBe(SONG);
  });

  it("une chanson retirée ne bloque pas l'hommage ; une chanson non vérifiée n'est jamais omise en silence", () => {
    const withdrawn = project("complet", null);
    expect(withdrawn.ok && songIn(withdrawn.projection.content)).toBeNull();
    const replaced = project("complet", OTHER);
    expect(replaced.ok && songIn(replaced.projection.content)).toBeNull();
    expect(project("complet")).toEqual({ ok: false, error: { code: "song_unverified" } });
    expect(projectMemorialPublication({ draft: fullAnnouncement(), accessLevel: "complet", skin: "intemporel" }).ok).toBe(true);
  });

  it("l'empreinte confirmée change avec la chanson", () => {
    const digest = (publishableSongId: string | null) => {
      const preview = computePublicationPreview({ draft, accessLevel: "complet", skin: "intemporel", publishableSongId });
      return preview.ok ? preview.digest : null;
    };
    expect(digest(SONG)).not.toBe(digest(null));
  });
});

describe("la première publication", () => {
  const publish = async (accessLevel: string, deps: { publishableSong?: (content: MemorialContent) => Promise<string | null> }) => {
    const preview = computePublicationPreview({ draft, accessLevel, skin: "intemporel", publishableSongId: SONG });
    if (!preview.ok) throw new Error(preview.error.code);
    const commitFirstPublication = vi.fn(async () => ({ outcome: "published", publishedAt: "", firstPublishedAt: "", revision: 7, slug: "s" }));
    const repository = {
      load: async () => ({
        status: "draft", firstPublishedAt: null, language: "fr", skin: "intemporel", skinVariant: "light", slug: null, accessLevel,
        draft: { content: draft, updatedAt: "", revision: 7 },
      }),
      commitFirstPublication,
    } as unknown as MemorialFirstPublicationRepository;
    const result = await publishFromPreview({ repository, resolveMedia: recordingResolver().resolve, ...deps },
      { memorialId: "m", ownerId: "o", expectedRevision: 7, expectedDigest: preview.digest });
    return { result, published: (commitFirstPublication.mock.calls as unknown as [{ publishedContent: MemorialContent }][])[0]?.[0].publishedContent };
  };

  it("complète : la chanson part avec l'hommage ; gratuite : jamais", async () => {
    const complete = await publish("complet", { publishableSong: async () => SONG });
    expect(complete.result.ok).toBe(true);
    expect(songIn(complete.published)).toBe(SONG);
    const free = await publish("avis", { publishableSong: async () => SONG });
    expect(free.result.ok).toBe(true);
    expect(free.published).not.toHaveProperty("music");
  });

  it("retirée entre l'aperçu et la confirmation : la famille revoit l'aperçu ; sans vérification : rien ne part", async () => {
    expect((await publish("complet", { publishableSong: async () => null })).result).toMatchObject({ ok: false, code: "preview_outdated" });
    expect((await publish("complet", {})).result).toMatchObject({ ok: false, code: "publication_policy_refused", policy: { code: "song_unverified" } });
  });
});

describe("la republication", () => {
  const plain = fullAnnouncement();
  const published = projectMemorialPublication({ draft: plain, accessLevel: "complet", skin: "intemporel" });
  if (!published.ok) throw new Error(published.error.code);
  const basis: RepublicationBasis = {
    open: true, accessLevel: "complet", language: "fr", skin: "intemporel", skinVariant: "light", slug: "hommage",
    firstPublishedAt: "2026-11-01", publishedAt: "2026-11-01", revision: 8, draft: plain, published: published.projection.content,
    photos: { [FIXTURE_HERO_MEDIA_ID]: "hero" }, latestVideos: {}, publicVideos: {},
  };
  const withPublishedSong = { ...basis, draft, published: writeSongReference(basis.published, SONG) };
  const state = (over: Partial<RepublicationBasis>, song: string | null) => planRepublication({ ...basis, ...over }, undefined, true, song);

  it("ajouter, remplacer ou supprimer la chanson est une modification à publier", () => {
    expect(planRepublication(basis)?.state).toBe("unchanged");
    const added = state({ draft }, SONG);
    expect(added).toMatchObject({ state: "ready", content: { music: { trackId: SONG } } });
    expect(state({ ...withPublishedSong, draft: writeSongReference(draft, OTHER) }, OTHER)).toMatchObject({ state: "ready", content: { music: { trackId: OTHER } } });
    const removed = state({ ...withPublishedSong, draft: plain }, null);
    expect(removed?.state).toBe("ready");
    expect(removed?.content).not.toHaveProperty("music");
    expect(state(withPublishedSong, SONG)?.state).toBe("unchanged");
  });

  it("un retrait par HERITAGE n'est pas une modification de la famille, et ne revient pas avec elle", () => {
    expect(state(withPublishedSong, null)?.state).toBe("unchanged");
    const other = { ...draft, personWords: { text: "Un nouveau récit." } } as MemorialContent;
    const plan = state({ ...withPublishedSong, draft: other }, null);
    expect(plan?.content).not.toHaveProperty("music");
  });

  it("un hommage gratuit publié ne change pas quand sa musique est préparée", () => {
    const free = projectMemorialPublication({ draft: plain, accessLevel: "avis", skin: "intemporel" });
    if (!free.ok) throw new Error(free.error.code);
    expect(state({ accessLevel: "avis", published: free.projection.content, draft }, SONG)?.state).toBe("unchanged");
  });

  it("après le passage au Premium, la chanson préparée part à la publication confirmée, pas avant", async () => {
    // Même hommage, devenu complet : la copie publiée est encore celle du gratuit.
    const free = projectMemorialPublication({ draft: plain, accessLevel: "avis", skin: "intemporel" });
    if (!free.ok) throw new Error(free.error.code);
    const converted = { ...basis, published: free.projection.content, draft };
    const plan = planRepublication(converted, undefined, true, SONG);
    expect(plan).toMatchObject({ state: "ready", content: { music: { trackId: SONG } } });

    const music = { suspended: false, publishedId: null, draft: { id: SONG, title: null, durationMs: 60_000, storagePath: "p", available: true, withdrawn: false } };
    const answers: Record<string, unknown> = { read_memorial_republication_v1: converted, read_memorial_music_v1: music };
    const rpc = vi.fn(async (name: string) => ({ data: answers[name] ?? null, error: null }));
    const input = { memorialId: "m", ownerId: "o", revision: 8, digest: plan!.digest };
    await expect(republishForOwner({ rpc } as unknown as Pick<SupabaseClient, "rpc">, input)).resolves.toBe("republished");
    expect(rpc).toHaveBeenLastCalledWith("commit_memorial_republication_v1", expect.objectContaining({ p_content: expect.objectContaining({ music: { trackId: SONG } }) }));

    // Retirée au même instant : la base refuse (HD420), la famille revoit l'aperçu.
    rpc.mockImplementation(async (name: string) => (name === "commit_memorial_republication_v1" ? { data: null, error: { code: "HD420" } } : { data: answers[name], error: null }) as never);
    await expect(republishForOwner({ rpc } as unknown as Pick<SupabaseClient, "rpc">, input)).resolves.toBe("preview_outdated");
  });
});

describe("ce que la confirmation annonce", () => {
  const assembled = { status: "assembled", sections: [], archivedSections: [], skinVariant: "light" } as never;
  it.each([["published", "complet"], ["reserved", "avis"]] as const)("%s", (music, accessLevel) => {
    expect(describePublicationRecap({ assembled, publication: { accessLevel, music } }).music).toBe(music);
  });
  it("rien sans chanson", () => {
    expect(describePublicationRecap({ assembled, publication: { accessLevel: "complet" } })).not.toHaveProperty("music");
  });
});

it("un brouillon invité n'apporte jamais de musique, et retrouve l'étape remise à plus tard", () => {
  const guest = transferableDraft();
  const flow = (guest.content as unknown as { guidedFlow: object }).guidedFlow;
  const built = buildTransferredContent(
    { ...guest, content: { ...writeSongReference(guest.content, SONG), guidedFlow: { ...flow, A17: { status: "skipped", answer: "later" } } } as unknown as MemorialContent },
    { [HERO_LOCAL_ID]: serverMediaId(0), [galleryLocalId(1)]: serverMediaId(1), [galleryLocalId(2)]: serverMediaId(2), [galleryLocalId(3)]: serverMediaId(3) },
  );
  if (!built.ok) throw new Error("transfer refused");
  expect(built.content).not.toHaveProperty("music");
  expect((built.content as unknown as { guidedFlow: object }).guidedFlow).not.toHaveProperty("A17");
});
