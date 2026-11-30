import { describe, expect, it } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import { FIXTURE_HERO_MEDIA_ID, fullAnnouncement, recordingResolver } from "@/lib/memorial/assembly/test-fixtures";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { readGuidedFlowState, writeGuidedFlowState } from "@/lib/builder/guided-flow/flow-state";
import { commitA16 } from "@/lib/builder/guided-flow/video-step";
import { setSectionVisibility } from "@/lib/memorial/section-visibility";
import { computePublicationPreview } from "./publication-preview";
import { projectMemorialPublication } from "./publication-policy";
import { builderPreviewContent, markPreviewOnlySections } from "./builder-preview-content";
import { planRepublication } from "./republication";

/**
 * VID-15 — l'aperçu du Builder assemble une projection DISTINCTE de celle que
 * « Publier » publie. Ces tests suivent le chemin exact de
 * `loadMemorialPreviewAction` : brouillon → computePublicationPreview →
 * builderPreviewContent → assembleMemorial → markPreviewOnlySections.
 */

const VIDEO = { id: "v-vid15-1", title: null, durationSeconds: 10 };
const galleryId = (n: number) => `5e0c2a4b-1f3d-4e6a-8b7c-${String(n).padStart(12, "0")}`;

/** Hommage en préparation : une vidéo ajoutée, puis « Continuer » (A16 = completed). */
function draftWithVideo(base: MemorialContent = fullAnnouncement()): MemorialContent {
  const throughA15 = writeGuidedFlowState(base, { ...readGuidedFlowState(base), A15: { status: "skipped" } });
  const committed = commitA16(throughA15, [VIDEO]);
  if (!committed.ok) throw new Error("fixture refused");
  return committed.content;
}

function withGallery(count: number, base: MemorialContent): MemorialContent {
  return { ...base, gallery: { items: Array.from({ length: count }, (_, i) => ({ mediaId: galleryId(i + 1), caption: null })) } } as MemorialContent;
}

async function builderPreview(draft: MemorialContent, accessLevel: "avis" | "complet") {
  const preview = computePublicationPreview({ draft, accessLevel, skin: "intemporel" });
  if (!preview.ok) throw new Error("preview refused");
  const shown = builderPreviewContent({ draft, projection: preview.projection.content, accessLevel });
  const assembled = await assembleMemorial(
    { skin: "intemporel", skinVariant: "light", language: "fr", content: shown.content },
    { resolveMedia: recordingResolver().resolve },
  );
  if (assembled.status !== "assembled") throw new Error("assembly failed");
  return { preview, shown, assembled: markPreviewOnlySections(assembled, shown.previewOnlySections) };
}

const galleryIdsOf = (content: MemorialContent) =>
  (content as { gallery?: { items: { mediaId: string }[] } }).gallery?.items.map((item) => item.mediaId);

/** Natural sizes, as the Owner/draft resolver returns them for finalized photographs. */
const sizedResolver = () =>
  recordingResolver((request) => ({ mediaId: request.mediaId, readUrl: `https://storage.test/signed/${request.mediaId}`, width: 1200, height: 1600 }));

const videoSection = (sections: readonly { rendererKey: string; props: unknown }[]) =>
  sections.find((section) => section.rendererKey === "VideoHommageV1Section") as { props: { items: { id: string }[]; requiresCompleteOffer?: boolean } } | undefined;

describe("VID-15 — aperçu d'un hommage GRATUIT", () => {
  it("vidéo préparée puis « Continuer » : la rubrique est dans l'aperçu, marquée « aperçu seulement »", async () => {
    const { assembled, shown } = await builderPreview(draftWithVideo(), "avis");
    expect(shown.previewOnlySections).toEqual(["video"]);
    const section = videoSection(assembled.sections);
    expect(section?.props.items.map((item) => item.id)).toEqual([VIDEO.id]);
    expect(section?.props.requiresCompleteOffer).toBe(true);
    // Le Hero reste la première rubrique de l'aperçu.
    expect(assembled.sections[0]?.sectionId).toBe("hero");
  });

  it("la publication est INCHANGÉE : la projection ne contient pas la vidéo, et son empreinte est celle de la publication", async () => {
    const draft = draftWithVideo();
    const { preview } = await builderPreview(draft, "avis");
    expect(preview.projection.content.video).toBeUndefined();
    expect(preview.premiumSections).toContain("video");
    const direct = computePublicationPreview({ draft, accessLevel: "avis", skin: "intemporel" });
    expect(direct.ok && direct.digest).toBe(preview.digest);
    const published = projectMemorialPublication({ draft, accessLevel: "avis", skin: "intemporel" });
    expect(published.ok && (published.projection.content as Record<string, unknown>).video).toBeUndefined();
  });

  it("la vidéo masquée par la famille n'est pas réintroduite", async () => {
    const hidden = setSectionVisibility(draftWithVideo(), "video", false, "intemporel");
    if (!hidden.ok) throw new Error("not hideable");
    const { assembled, shown } = await builderPreview(hidden.content, "avis");
    expect(shown.previewOnlySections).toEqual([]);
    expect(videoSection(assembled.sections)).toBeUndefined();
  });

  it("aucune vidéo, ou un contenu vidéo illisible : rien n'est réintroduit, jamais de rubrique vide", async () => {
    const empty = await builderPreview(fullAnnouncement(), "avis");
    expect(empty.shown.previewOnlySections).toEqual([]);
    expect(videoSection(empty.assembled.sections)).toBeUndefined();
    const corrupted = { ...draftWithVideo(), video: { items: "illisible" } } as unknown as MemorialContent;
    const unreadable = await builderPreview(corrupted, "avis");
    expect(unreadable.shown.previewOnlySections).toEqual([]);
    expect(videoSection(unreadable.assembled.sections)).toBeUndefined();
  });

  it("7 photos (10-A) : l'aperçu montre les 7 photographies préparées ; la publication garde la sélection provisoire des six premières", async () => {
    const draft = withGallery(7, draftWithVideo());
    const { preview, shown } = await builderPreview(draft, "avis");
    expect(preview.gallery).toMatchObject({ limit: 6, proposed: true, selection: [1, 2, 3, 4, 5, 6].map(galleryId) });
    expect(galleryIdsOf(preview.projection.content)).toEqual([1, 2, 3, 4, 5, 6].map(galleryId));
    expect(galleryIdsOf(shown.content)).toEqual([1, 2, 3, 4, 5, 6, 7].map(galleryId));
    // La vidéo VID-15 reste réintroduite et marquée, à côté de la galerie entière.
    expect(shown.previewOnlySections).toEqual(["video"]);
    expect((draft as { gallery: { items: unknown[] } }).gallery.items).toHaveLength(7);
  });
});

describe("VID-15 — aperçu d'un hommage COMPLET : inchangé", () => {
  it("la rubrique vidéo vient de la projection de publication, sans mention « aperçu seulement »", async () => {
    const { assembled, shown, preview } = await builderPreview(draftWithVideo(), "complet");
    expect(shown.previewOnlySections).toEqual([]);
    expect(shown.content).toBe(preview.projection.content);
    const section = videoSection(assembled.sections);
    expect(section?.props.items.map((item) => item.id)).toEqual([VIDEO.id]);
    expect(section?.props.requiresCompleteOffer).toBeUndefined();
  });

  it("aucune restriction gratuite : 7 photos, aucune sélection, les 7 publiées et montrées", async () => {
    const { preview } = await builderPreview(withGallery(7, draftWithVideo()), "complet");
    expect(preview.gallery.selection).toBeUndefined();
    const ids = (preview.projection.content as { gallery?: { items: { mediaId: string }[] } }).gallery?.items.map((item) => item.mediaId);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 7].map(galleryId));
  });
});

/**
 * Chef 10, lot 10-A — doctrine PO : la préparation et l'aperçu sont
 * indépendants des restrictions commerciales de publication. Un hommage
 * gratuit de plus de six photographies montre, dans l'aperçu, la galerie
 * préparée ENTIÈRE (les six premières sur la scène, toutes dans l'album).
 * Invariant : la projection, la sélection et l'empreinte de publication sont
 * exactement celles que la publication recalcule, avant comme après.
 */
describe("10-A — aperçu intégral de la galerie d'un hommage GRATUIT", () => {
  const ids = (count: number) => Array.from({ length: count }, (_, i) => galleryId(i + 1));
  const gallerySection = (sections: readonly { rendererKey: string; props: unknown }[]) =>
    sections.find((section) => section.rendererKey === "GalleryIntemporel") as { props: { media: { mediaId: string; caption: string | null }[] } } | undefined;

  async function assembledPreview(draft: MemorialContent, accessLevel: "avis" | "complet", requestedSelection?: string[]) {
    const preview = computePublicationPreview({ draft, accessLevel, skin: "intemporel", requestedSelection });
    if (!preview.ok) throw new Error("preview refused");
    const projectionBefore = structuredClone(preview.projection.content);
    const shown = builderPreviewContent({ draft, projection: preview.projection.content, accessLevel });
    const assembled = await assembleMemorial(
      { skin: "intemporel", skinVariant: "light", language: "fr", content: shown.content },
      { resolveMedia: sizedResolver().resolve },
    );
    if (assembled.status !== "assembled") throw new Error("assembly failed");
    return { preview, projectionBefore, shown, assembled };
  }

  for (const count of [7, 8, 30, 50]) {
    it(`${count} photos : toutes dans l'aperçu, dans l'ordre du Builder ; projection, sélection et empreinte inchangées`, async () => {
      const draft = withGallery(count, fullAnnouncement());
      const { preview, projectionBefore, shown, assembled } = await assembledPreview(draft, "avis");
      // L'aperçu : la galerie préparée entière, transmise telle quelle à la Galerie A13.
      expect(galleryIdsOf(shown.content)).toEqual(ids(count));
      expect(gallerySection(assembled.sections)?.props.media.map((m) => m.mediaId)).toEqual(ids(count));
      // Aucune mention : la galerie n'est pas « aperçu seulement ».
      expect(shown.previewOnlySections).toEqual([]);
      // La publication : six photographies proposées, projection jamais touchée.
      expect(preview.gallery).toMatchObject({ limit: 6, proposed: true, selection: ids(6) });
      expect(preview.gallery.draftIds).toEqual(ids(count));
      expect(galleryIdsOf(preview.projection.content)).toEqual(ids(6));
      expect(preview.projection.content).toEqual(projectionBefore);
      expect(shown.content).not.toBe(preview.projection.content);
      const recomputed = computePublicationPreview({ draft, accessLevel: "avis", skin: "intemporel" });
      expect(recomputed.ok && recomputed.digest).toBe(preview.digest);
      expect(recomputed.ok && recomputed.projection.content).toEqual(preview.projection.content);
    });
  }

  it("le choix de la famille décide de la publication, jamais de l'aperçu : la scène suit l'ordre du Builder", async () => {
    const draft = withGallery(8, fullAnnouncement());
    const chosen = [galleryId(8), galleryId(3)];
    const { preview, shown } = await assembledPreview(draft, "avis", chosen);
    expect(preview.gallery).toMatchObject({ proposed: false, selection: [galleryId(3), galleryId(8)] });
    expect(galleryIdsOf(preview.projection.content)).toEqual([galleryId(3), galleryId(8)]);
    expect(galleryIdsOf(shown.content)).toEqual(ids(8));
    const recomputed = computePublicationPreview({ draft, accessLevel: "avis", skin: "intemporel", requestedSelection: chosen });
    expect(recomputed.ok && recomputed.digest).toBe(preview.digest);
  });

  it("les légendes et l'ordre de la famille sont conservés, sans aucune copie partagée avec le brouillon", async () => {
    const draft = { ...fullAnnouncement(), gallery: { items: ids(9).map((mediaId, i) => ({ mediaId, caption: i % 2 === 0 ? `Été ${1980 + i}` : null })) } } as MemorialContent;
    const { shown, assembled } = await assembledPreview(draft, "avis");
    const media = gallerySection(assembled.sections)?.props.media ?? [];
    expect(media.map((m) => m.caption)).toEqual(ids(9).map((_, i) => (i % 2 === 0 ? `Été ${1980 + i}` : null)));
    expect((shown.content as { gallery: unknown }).gallery).not.toBe((draft as { gallery: unknown }).gallery);
  });

  it("invariant galleryCount : dès que l'aperçu montre plus que la publication, la sélection existe (le récapitulatif C annonce la sélection)", () => {
    for (const accessLevel of ["avis", "complet"] as const) {
      for (let count = 0; count <= 14; count += 1) {
        const draft = count === 0 ? fullAnnouncement() : withGallery(count, fullAnnouncement());
        const preview = computePublicationPreview({ draft, accessLevel, skin: "intemporel" });
        if (!preview.ok) throw new Error("preview refused");
        const shown = builderPreviewContent({ draft, projection: preview.projection.content, accessLevel });
        const enriched = (galleryIdsOf(shown.content) ?? []).length !== (galleryIdsOf(preview.projection.content) ?? []).length;
        expect(enriched).toBe(accessLevel === "avis" && count > 6);
        if (enriched) expect(preview.gallery.selection).toBeDefined();
        else expect(shown.content).toBe(preview.projection.content);
      }
    }
  });

  it("6 photos ou moins : l'aperçu EST la projection (aucun enrichissement)", async () => {
    for (const count of [2, 6]) {
      const { preview, shown } = await assembledPreview(withGallery(count, fullAnnouncement()), "avis");
      expect(preview.gallery.selection).toBeUndefined();
      expect(shown.content).toBe(preview.projection.content);
    }
  });

  it("offre complète : inchangée, l'aperçu EST la projection, déjà entière", async () => {
    const { preview, shown } = await assembledPreview(withGallery(8, fullAnnouncement()), "complet");
    expect(shown.content).toBe(preview.projection.content);
    expect(galleryIdsOf(shown.content)).toEqual(ids(8));
  });

  it("une galerie masquée par la famille n'est jamais réintroduite", async () => {
    const hidden = setSectionVisibility(withGallery(8, fullAnnouncement()), "gallery", false, "intemporel");
    if (!hidden.ok) throw new Error("not hideable");
    const { preview, shown } = await assembledPreview(hidden.content, "avis");
    expect(galleryIdsOf(preview.projection.content)).toBeUndefined();
    expect(galleryIdsOf(shown.content)).toBeUndefined();
  });

  it("un niveau inattendu n'enrichit rien (même condition que la sélection : `avis` strictement)", () => {
    const draft = withGallery(8, fullAnnouncement());
    const projection = { ...draft, gallery: { items: [] } } as MemorialContent;
    for (const level of [undefined, null, "AVIS", "premium"]) {
      expect(builderPreviewContent({ draft, projection, accessLevel: level }).content).toBe(projection);
    }
  });

  it("républication 08-C : l'aperçu montre toute la galerie, la sélection publique précédente est conservée", () => {
    const items = ids(8).map((mediaId) => ({ mediaId, caption: null as string | null }));
    const draft = { ...fullAnnouncement(), gallery: { items } } as MemorialContent;
    const first = computePublicationPreview({ draft, accessLevel: "avis", skin: "intemporel", requestedSelection: ids(8).slice(2) });
    if (!first.ok) throw new Error(first.error.code);
    const plan = planRepublication({
      open: true, accessLevel: "avis", language: "fr", skin: "intemporel", skinVariant: "light",
      slug: "hommage-test", firstPublishedAt: "2026-11-01", publishedAt: "2026-11-01", revision: 3,
      draft, published: first.projection.content,
      photos: Object.fromEntries([[FIXTURE_HERO_MEDIA_ID, "hero"], ...ids(8).map((id) => [id, "gallery"])]),
      latestVideos: {}, publicVideos: {},
    });
    if (plan === null) throw new Error("no plan");
    const digestBefore = plan.digest;
    const contentBefore = structuredClone(plan.content);
    expect(plan.preview.gallery.selection).toEqual(ids(8).slice(2));
    const shown = builderPreviewContent({ draft, projection: plan.content, accessLevel: "avis" });
    expect(galleryIdsOf(shown.content)).toEqual(ids(8));
    expect(galleryIdsOf(plan.content)).toEqual(ids(8).slice(2));
    expect(plan.content).toEqual(contentBefore);
    expect(plan.digest).toBe(digestBefore);
  });
});
