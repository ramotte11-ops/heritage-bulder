import type { SectionId } from "@/config/sections";
import type { SkinVariant } from "@/config/skins";
import type { HeroCrop, HeroDate } from "@/types/hero";
import { EPURE_DEFAULT_HERO_CROP, NEUTRAL_HERO_CROP } from "@/lib/memorial/hero-crop-geometry";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import type { AssembledSection } from "@/lib/memorial/assembly/renderer-adapters";
import type { PreviewPublication } from "@/lib/memorial/publication-preview-types";
import type { SectionVisibilityEntry } from "@/lib/memorial/visibility-entries";

/**
 * 05-R1 — what the publication confirmation SAYS, derived only from data the
 * server already computed for the Preview: the assembled Preview
 * (`assembled`, built from the publication projection — plus, for a free
 * tribute, the prepared video marked « aperçu seulement », VID-15), the
 * publication description (`publication`) and the visibility rows the
 * Builder route already holds.
 *
 * Display only. Nothing here decides what is published: the projection, its
 * fingerprint and the server checks (lib/memorial/publish-from-preview.ts)
 * are the only authority, and are not read or changed here.
 *
 * Pure, no I/O, type-only imports: safe for the guest Builder's graph.
 */

/**
 * Sections never public in a free tribute. Mirrors `PREMIUM_SECTION_IDS`
 * (lib/memorial/publication-policy.ts, pinned by a test) without importing
 * the policy into the browser. A second, independent guard: the Preview
 * already marks such a section `requiresCompleteOffer`.
 */
export const FREE_NEVER_PUBLIC_SECTIONS: readonly SectionId[] = ["video", "memoryMessage"];

/**
 * 05-R2-B — visibilité publique de l'hommage gratuit, en jours
 * (memorial_access_settings.free_public_duration = 1080 h, jamais modifiée
 * depuis sa création : épinglé par publication-recap.test.ts).
 */
export const FREE_PUBLIC_DAYS = 45;

export interface PublicationRecapSection {
  sectionId: SectionId;
  /** Hidden by the family but still consultable through a discreet link. */
  archived: boolean;
}

/** 05-R2-B — the person the tribute honours, as the Preview shows them. */
export interface PublicationRecapPortrait {
  name: string | null;
  birth: HeroDate | null;
  death: HeroDate | null;
  /** The owner-only URL the Preview already resolved for the main photo. */
  photoUrl: string | null;
  /** The family's framing (`hero.photo.crop` focal point), 0–1. */
  focal: { x: number; y: number } | null;
  /**
   * T2-UX (UX-08) — the collection's whole crop (focal point AND zoom), read
   * where the Hero itself reads it: the stored Hero content. The assembled
   * Hero props carry only the photo URL, so reading the crop there alone
   * always gave a centred photo, never the family's framing.
   */
  crop: HeroCrop;
  /** Which collection's crop window (`HERO_CROP_PROFILES`) frames it. */
  cropProfile: "intemporel" | "epure";
}

export interface PublicationRecap {
  offer: "free" | "complete";
  /** 05-R2-B — the tribute's ambiance: the publication surfaces follow it. */
  ambiance: SkinVariant;
  /** 05-R2-B — from the assembled Hero; `null` when it was not assembled. */
  portrait: PublicationRecapPortrait | null;
  /** Sections that will be public, in the memorial's order (the Hero first). */
  visible: PublicationRecapSection[];
  /** Usable photographs the published gallery will show; `null` without a gallery. */
  galleryCount: number | null;
  /** Videos listed in the published video section (complete only); `null` without one. */
  videoCount: number | null;
  /** Free only: prepared videos shown in the Preview, never published. */
  previewOnlyVideoCount: number;
  /** The contribution choices (A15) published with the memorial; `null` without the section. */
  contributions: { condolences: boolean; stories: boolean; photos: boolean } | null;
  /** Ready sections the family hid that are NOT consultable by a link. */
  hiddenSections: SectionId[];
  /** 07-MUSIQUE — the song: published with the tribute, or prepared only (free). */
  music?: PreviewPublication["music"];
}

export interface PublicationRecapInput {
  assembled: AssembledMemorial;
  publication: Pick<PreviewPublication, "accessLevel" | "music">;
  /** The Builder's « Rubriques visibles » rows, when the route has them. */
  visibility?: readonly SectionVisibilityEntry[] | null;
}

function isPreviewOnly(section: AssembledSection, offer: PublicationRecap["offer"]): boolean {
  if (offer === "free" && FREE_NEVER_PUBLIC_SECTIONS.includes(section.sectionId)) return true;
  const props = section.props as { requiresCompleteOffer?: unknown };
  return props.requiresCompleteOffer === true;
}

export function describePublicationRecap(input: PublicationRecapInput): PublicationRecap {
  const offer = input.publication.accessLevel === "complet" ? "complete" : "free";
  const flow = input.assembled.sections;
  const archived = input.assembled.archivedSections;

  const published = flow.filter((section) => !isPreviewOnly(section, offer));
  const publishedArchived = archived.filter((section) => !isPreviewOnly(section, offer));

  const visible: PublicationRecapSection[] = [
    ...published.map((section) => ({ sectionId: section.sectionId, archived: false })),
    ...publishedArchived.map((section) => ({ sectionId: section.sectionId, archived: true })),
  ];

  let galleryCount: number | null = null;
  let videoCount: number | null = null;
  let contributions: PublicationRecap["contributions"] = null;
  for (const section of published) {
    if (section.rendererKey === "GalleryIntemporel") galleryCount = section.props.media.length;
    if (section.rendererKey === "VideoHommageV1Section") videoCount = section.props.items.length;
    if (section.rendererKey === "ContributionsV1Section") {
      const { condolences, stories, photos } = section.props.features;
      contributions = { condolences, stories, photos };
    }
  }

  let previewOnlyVideoCount = 0;
  for (const section of [...flow, ...archived]) {
    if (isPreviewOnly(section, offer) && section.rendererKey === "VideoHommageV1Section") {
      previewOnlyVideoCount += section.props.items.length;
    }
  }

  const visibleIds = new Set(visible.map((entry) => entry.sectionId));
  const hiddenSections = (input.visibility ?? [])
    .filter((entry) => entry.hidden && entry.ready && !entry.archivable && !visibleIds.has(entry.sectionId))
    .map((entry) => entry.sectionId);

  return {
    offer,
    ambiance: input.assembled.skinVariant === "dark" ? "dark" : "light",
    portrait: portraitOf(flow),
    visible,
    galleryCount,
    videoCount,
    previewOnlyVideoCount,
    contributions,
    hiddenSections,
    ...(input.publication.music === undefined ? {} : { music: input.publication.music }),
  };
}

function unit(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : null;
}

function portraitOf(flow: readonly AssembledSection[]): PublicationRecapPortrait | null {
  const hero = flow.find((section) => section.rendererKey === "HeroIntemporel" || section.rendererKey === "HeroEpure");
  if (hero === undefined || (hero.rendererKey !== "HeroIntemporel" && hero.rendererKey !== "HeroEpure")) return null;
  const { hero: content, photo } = hero.props;
  if (content === undefined || content === null) return null;
  // The same precedence as each Hero renderer (HeroIntemporel / HeroEpure).
  const epure = hero.rendererKey === "HeroEpure";
  const crop: HeroCrop = epure
    ? photo?.crop ?? content.photo?.cropsBySkin?.epure ?? EPURE_DEFAULT_HERO_CROP
    : photo?.crop ?? content.photo?.crop ?? NEUTRAL_HERO_CROP;
  const x = unit(crop.focalX);
  const y = unit(crop.focalY);
  const name = typeof content.displayName === "string" && content.displayName.trim() !== "" ? content.displayName.trim() : null;
  return {
    name,
    birth: content.birth ?? null,
    death: content.death ?? null,
    photoUrl: typeof photo?.readUrl === "string" && photo.readUrl !== "" ? photo.readUrl : null,
    focal: x !== null && y !== null ? { x, y } : null,
    crop,
    cropProfile: epure ? "epure" : "intemporel",
  };
}
