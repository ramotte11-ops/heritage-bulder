import { createHash } from "node:crypto";
import type { AccessLevel } from "@/config/access-levels";
import type { Language } from "@/config/languages";
import type { SectionId } from "@/config/sections";
import type { Skin, SkinVariant } from "@/config/skins";
import type { MemorialContent } from "@/types/memorial";
import { composeMemorial } from "./composition/compose-memorial";
import { inspectGallery } from "./gallery-content";
import { inspectHero } from "./hero";
import { canonicalJson, computePublicationPreview } from "./publication-preview";
import type { RepublicationState } from "./publication-preview-types";
import { FREE_PUBLICATION_GALLERY_LIMIT } from "./publication-policy";
import { isSectionAvailableInLanguage } from "./section-languages";
import { inspectVideoContent } from "./video/video-content";
import { readSongReference } from "./music/song-content";

type VideoVersion = { version: string; durationMs: number };

/** Trusted, single-statement read. The write compares this whole basis again under lock. */
export interface RepublicationBasis {
  open: boolean;
  accessLevel: AccessLevel;
  language: Language;
  skin: Skin;
  skinVariant: SkinVariant;
  /** 13-L1 / D-B4 — the collection of the published copy. Absent only for a
   * basis read before the L1 migration; treated as the private one. */
  publishedSkin?: Skin;
  publishedSkinVariant?: SkinVariant;
  /** 13-B.02 — the private and the published universe; null or absent: universal. */
  artisticUniverse?: string | null;
  publishedArtisticUniverse?: string | null;
  slug: string;
  firstPublishedAt: string;
  publishedAt: string;
  revision: number;
  draft: MemorialContent;
  published: MemorialContent;
  photos: Record<string, "hero" | "gallery">;
  latestVideos: Record<string, VideoVersion & { status: string; playable: boolean }>;
  publicVideos: Record<string, VideoVersion>;
}

type ComputedPreview = Extract<ReturnType<typeof computePublicationPreview>, { ok: true }>;

export interface RepublicationPlan {
  state: RepublicationState;
  preview: ComputedPreview;
  content: MemorialContent;
  videoVersions: Record<string, string>;
  digest: string;
}

const SECTION_CONTENT: Partial<Record<SectionId, readonly string[]>> = {
  hero: ["hero"],
  deathNotice: ["deathNotice"],
  ceremony: ["ceremony"],
  story: ["personWords", "lovedThings", "legacy"],
  gallery: ["gallery"],
  traditions: ["traditions"],
};

function copyField(target: Record<string, unknown>, source: Record<string, unknown>, key: string) {
  if (Object.hasOwn(source, key)) target[key] = source[key];
  else delete target[key];
}

function objectFields(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function withPublishedLocks(content: MemorialContent, published: MemorialContent): MemorialContent {
  const result: Record<string, unknown> = { ...content };
  const current = content as Record<string, unknown>;
  const old = published as Record<string, unknown>;
  const hero = { ...objectFields(old.hero) };
  for (const key of ["shortPhrase", "photo"]) copyField(hero, objectFields(current.hero), key);
  result.hero = hero;
  copyField(result, old, "ceremony");
  if (objectFields(objectFields(old.guidedFlow).A04).answer === "yes" &&
      old.ceremony !== null && typeof old.ceremony === "object" && !Array.isArray(old.ceremony)) {
    const ceremony = { ...objectFields(old.ceremony) };
    for (const key of ["date", "time", "venueName", "address", "access", "note"]) {
      copyField(ceremony, objectFields(current.ceremony), key);
    }
    result.ceremony = ceremony;
  }
  if (!Object.hasOwn(old, "deathNotice") || old.deathNotice === null) copyField(result, old, "deathNotice");
  copyField(result, old, "contributions");
  const flow = { ...(current.guidedFlow as Record<string, unknown> | undefined) };
  for (const key of ["T04", "T05", "T06", "T07", "T08", "A00", "A04", "A05", "A06", "A07", "A08", "A14", "A15"]) {
    copyField(flow, (old.guidedFlow as Record<string, unknown> | undefined) ?? {}, key);
  }
  if (Object.keys(flow).length === 0) delete result.guidedFlow;
  else result.guidedFlow = flow;
  return result as MemorialContent;
}

function defaultGallerySelection(basis: RepublicationBasis): string[] | undefined {
  if (basis.accessLevel !== "avis") return undefined;
  const draft = inspectGallery(basis.draft);
  if (draft.status !== "valid" || draft.gallery.items.length <= FREE_PUBLICATION_GALLERY_LIMIT) return undefined;
  const published = inspectGallery(basis.published);
  const oldIds = published.status === "valid" ? published.gallery.items.map((item) => item.mediaId) : [];
  const available = draft.gallery.items.map((item) => item.mediaId);
  const retained = oldIds.filter((id) => available.includes(id));
  // Keep a family's previous selection, including an intentional selection of
  // fewer than six. Propose the default only if nothing remains to retain.
  return retained.length > 0 ? retained.slice(0, FREE_PUBLICATION_GALLERY_LIMIT) : undefined;
}

function videoItems(content: MemorialContent) {
  const video = inspectVideoContent(content);
  return video.status === "valid" ? video.items : [];
}

function effectiveContent(
  basis: RepublicationBasis,
  content: MemorialContent,
  videos: Record<string, VideoVersion>,
  skinVariant = basis.skinVariant,
  skin = basis.skin,
) {
  const { renderable, archived } = composeMemorial({ skin, skinVariant, content });
  const sections = [
    ...renderable.map((id) => ({ id, archived: false })),
    ...archived.map((id) => ({ id, archived: true })),
  ];
  return sections.flatMap(({ id, archived }): { id: SectionId; archived: boolean; data: unknown }[] => {
    if (!isSectionAvailableInLanguage(id, basis.language)) return [];
    if (id === "video") {
      if (basis.accessLevel !== "complet") return [];
      const visible = videoItems(content).flatMap(({ id, title }) => {
        const version = Object.hasOwn(videos, id) ? videos[id] : undefined;
        return version ? [{ id, title, ...version }] : [];
      });
      return visible.length > 0 ? [{ id, archived, data: visible }] : [];
    }
    return [{ id, archived, data: (SECTION_CONTENT[id] ?? []).map((key) => (content as Record<string, unknown>)[key] ?? null) }];
  });
}

export function planRepublication(
  basis: RepublicationBasis, requestedSelection?: unknown, videoPlaybackAvailable = true, publishableSongId?: string | null,
): RepublicationPlan | null {
  const preview = computePublicationPreview({
    draft: withPublishedLocks(basis.draft, basis.published),
    accessLevel: basis.accessLevel,
    skin: basis.skin,
    artisticUniverse: basis.artisticUniverse,
    requestedSelection: requestedSelection ?? defaultGallerySelection(basis),
    publishableSongId,
  });
  if (!preview.ok) return null;
  const content = withPublishedLocks(preview.projection.content, basis.published);
  const { renderable } = composeMemorial({ skin: basis.skin, skinVariant: basis.skinVariant, content });
  if (!renderable.includes("gallery")) delete content.gallery;
  if (!renderable.includes("video")) delete content.video;
  const gallery = inspectGallery(content);
  const hero = inspectHero(content);
  const heroPhoto = hero.status === "valid" ? hero.hero.photo?.mediaId : undefined;
  const photosReady = heroPhoto !== undefined && basis.photos[heroPhoto] === "hero" &&
    (gallery.status !== "valid" || gallery.gallery.items.every(({ mediaId }) => basis.photos[mediaId] === "gallery"));

  const versions: Record<string, VideoVersion> = Object.create(null);
  let videoIssue: "waitingForVideo" | "videoUnavailable" | undefined;
  for (const { id } of videoItems(content)) {
    const entry = Object.hasOwn(basis.latestVideos, id) ? basis.latestVideos[id] : undefined;
    if (entry?.status === "ready" && entry.playable && videoPlaybackAvailable) {
      versions[id] = { version: entry.version, durationMs: entry.durationMs };
    } else if (entry && ["reserved", "uploading", "processing"].includes(entry.status)) {
      videoIssue ??= "waitingForVideo";
    } else {
      videoIssue = "videoUnavailable";
    }
  }
  const videoVersions = Object.fromEntries(Object.entries(versions).map(([id, { version }]) => [id, version]));
  const publishedVariant = basis.publishedSkinVariant ?? basis.skinVariant;
  // 13-L1 / D-B4 (Chef 11 § 3): a collection change is a publishable change
  // even when no editorial content changed.
  const publishedSkin = basis.publishedSkin ?? basis.skin;
  const universe = basis.artisticUniverse ?? null;
  const publishedUniverse = basis.publishedArtisticUniverse ?? null;
  // 07-MUSIQUE — la chanson n'est pas une rubrique : comparée à part. La même,
  // retirée depuis par HERITAGE, n'est pas une modification de la famille.
  const publishedSong = readSongReference(basis.published)?.trackId;
  const songChanged = readSongReference(basis.draft)?.trackId !== publishedSong && readSongReference(content)?.trackId !== publishedSong;
  const changed = songChanged || basis.skin !== publishedSkin || universe !== publishedUniverse || basis.skinVariant !== publishedVariant ||
    canonicalJson(effectiveContent(basis, content, versions)) !==
    canonicalJson(effectiveContent(basis, basis.published, videoPlaybackAvailable ? basis.publicVideos : {}, publishedVariant, publishedSkin));
  let state: RepublicationState = changed ? "ready" : "unchanged";
  if (!photosReady) state = "mediaUnavailable";
  if (videoIssue) state = videoIssue;
  if (!basis.open) state = "closed";
  return {
    state,
    preview,
    content,
    videoVersions,
    digest: createHash("sha256").update(canonicalJson({
      content, videoVersions, revision: basis.revision, publishedAt: basis.publishedAt,
      accessLevel: basis.accessLevel, language: basis.language, skin: basis.skin, skinVariant: basis.skinVariant, publishedVariant,
      // 13-L1: a confirmation shown for another published collection is stale.
      ...(basis.publishedSkin === undefined ? {} : { publishedSkin: basis.publishedSkin }),
      ...(universe === null && publishedUniverse === null ? {} : { universe, publishedUniverse }),
      slug: basis.slug, firstPublishedAt: basis.firstPublishedAt,
    })).digest("hex"),
  };
}
