import type { MessageType } from "@/config/messages";
import {
  resolveSectionRenderer,
  type RendererKey,
} from "@/config/memorial-section-renderers";
import type { SectionId } from "@/config/sections";
import { readGuidedFlowState } from "@/lib/builder/guided-flow/flow-state";
import { A00_ANSWERS, A04_ANSWERS } from "@/lib/builder/guided-flow/human-steps";
import { isTraditionsConfirmed } from "@/lib/builder/guided-flow/traditions-step";
import { inspectCeremony } from "@/lib/memorial/ceremony";
import { inspectDeathNotice } from "@/lib/memorial/death-notice";
import { deathNoticePreviewFingerprint } from "@/lib/builder/guided-flow/death-notice-step";
import { inspectGallery } from "@/lib/memorial/gallery-content";
import { inspectHero } from "@/lib/memorial/hero";
import { inspectLegacy } from "@/lib/memorial/legacy";
import { inspectLovedThings } from "@/lib/memorial/loved-things";
import { inspectPersonWords } from "@/lib/memorial/person-words";
import {
  ARCHIVABLE_SECTIONS,
  readHiddenSections,
} from "@/lib/memorial/section-visibility";
import { resolveSkinRuntime } from "@/lib/memorial/skin-runtime";
import { inspectTraditions } from "@/lib/memorial/traditions";
import type { GalleryContent, GalleryItem } from "@/types/gallery";
import { inspectContributionsSettings } from "@/lib/memorial/contributions/contributions-settings";
import { inspectVideoContent } from "@/lib/memorial/video/video-content";
import { readSongReference } from "@/lib/memorial/music/song-content";
import type { MemorialContent } from "@/types/memorial";

/**
 * M1-B1 — pure publication policy, with no persistence and no UI.
 *
 * M1-A remains the only authority for the `avis | complet` right. This
 * module deliberately accepts an untrusted `unknown` value instead of
 * exporting another access-level type: the future server caller will pass
 * the access level it has re-read from M1-A's authoritative persistence,
 * and this boundary still rejects every other value at runtime.
 *
 * The private draft is never edited. The returned content is a new,
 * allow-listed public projection built through the repository's existing
 * content parsers. Unknown top-level keys and unknown nested keys therefore
 * cannot hitch a ride into a public snapshot.
 *
 * The commercial clocks (10-day free choice, 45-day preparation, 45-day
 * free publication, one free publication per verified address over 12
 * months, one active free draft) remain M1-A responsibilities. There is no
 * second clock or entitlement engine here.
 */

export const FREE_PUBLICATION_GALLERY_LIMIT = 6;

/**
 * QG 008 — every top-level key an `avis` projection may produce. Mirror of
 * `memorial_access_settings.avis_snapshot_keys`
 * (supabase/migrations/20261031120000_qg008_free_offer_v8_alignment.sql):
 * the database refuses a free copy holding any other key, whatever path
 * wrote it. The exact editorial scope of the free offer (litige L09) is
 * decided in that data; narrowing it there without narrowing this policy
 * makes free publication fail closed, never leak.
 */
export const AVIS_SNAPSHOT_KEYS = [
  "hero",
  "deathNotice",
  "ceremony",
  "traditions",
  "personWords",
  "lovedThings",
  "legacy",
  "gallery",
  "guidedFlow",
  "presentation",
  // M8-E1/E3 (D1) : les choix A15 des Contributions des proches, dans les
  // deux offres. Ajouté côté base par 20261119090000_m8_e1_contributions.sql.
  "contributions",
] as const;

type ValidatedAccessLevel = "avis" | "complet";

/**
 * Renderers that are already valid for a public Memorial. QG 016: the
 * symbolic offerings renderer is public now (`/hommage/[slug]`, real
 * deposits) — listing it is also what keeps a family's « désactiver »
 * choice in the PUBLISHED copy (`presentation.hiddenSections`), which both
 * the public page and `record_symbolic_offering_v1` read. Condolences and
 * memoryMessage have no renderer at all and fail closed before this list
 * is consulted. VID-08: the video rubrique is operational, and premium.
 *
 * V1 rollback renderers stay accepted so a renderer-key rollback does not
 * accidentally make a previously operational section commercially absent.
 */
const PUBLIC_RENDERERS: ReadonlySet<RendererKey> = new Set([
  "HeroIntemporel",
  "HeroEpure",
  "DeathNoticeIntemporel",
  "DeathNoticeV2",
  "DeathNoticeEpure",
  "CeremonyIntemporel",
  "CeremonyV2",
  "CeremonyEpure",
  "RecitDeVieIntemporel",
  "RecitDeVieV2",
  "RecitDeVieEpure",
  "TraditionsV2",
  "TraditionsEpure",
  "GalleryIntemporel",
  "SymbolicOfferingsV1Section",
  // M8-E3 : « Contributions des proches », réelles sur la page publique.
  "ContributionsV1Section",
  // VID-08 : rubrique vidéo, offre complète seulement (PREMIUM_SECTION_IDS).
  "VideoHommageV1Section",
]);

/**
 * M8-E3 (décision PO D1) : `testimonials` (« Contributions des proches »)
 * n'est plus réservée à l'offre complète. La Vidéo et le Message de
 * souvenir le restent.
 */
export const PREMIUM_SECTION_IDS: ReadonlySet<SectionId> = new Set([
  "video",
  "memoryMessage",
]);

/** D1 : condoléances, récits et photos dans les deux offres ; memory_message reste complet. */
const FREE_MESSAGE_TYPES: readonly MessageType[] = ["condolence", "testimonial", "photo"];
const COMPLETE_MESSAGE_TYPES: readonly MessageType[] = [
  "condolence",
  "memory_message",
  "testimonial",
  "photo",
];

export interface PublicationProjectionInput {
  /** Complete private source. It is read only and never returned by reference. */
  draft: MemorialContent;
  /** Untrusted at this boundary. A real publication must obtain it server-side. */
  accessLevel: unknown;
  /** Stored skin value, revalidated exactly like Memorial composition does. */
  skin: unknown;
  /** Ordered media ids explicitly chosen by the family for an `avis` gallery. */
  gallerySelection?: unknown;
  /**
   * 07-MUSIQUE — the song the SERVER just confirmed usable (file present,
   * declared, not withdrawn), `null` when there is none. Required as soon as a
   * complete tribute's draft holds one: never dropped without being checked.
   */
  publishableSongId?: string | null;
}

export interface PublicationProjection {
  /** Allow-listed public content. Never the input object and never a mutation of it. */
  content: MemorialContent;
  /** Commercially allowed visitor-message categories, not a claim that their UI exists. */
  allowedMessageTypes: readonly MessageType[];
}

export type PublicationProjectionError =
  | { code: "unsupported_access_level" }
  | { code: "unsupported_skin" }
  | { code: "invalid_gallery" }
  | { code: "gallery_selection_required" }
  | { code: "invalid_gallery_selection" }
  | { code: "too_many_gallery_media"; maximum: number }
  | { code: "duplicate_gallery_media"; mediaId: string }
  | { code: "unknown_gallery_media"; mediaId: string }
  | { code: "invalid_section_content"; sectionId: SectionId }
  | { code: "song_unverified" };

export type PublicationProjectionResult =
  | { ok: true; projection: PublicationProjection }
  | { ok: false; error: PublicationProjectionError };

function validateAccessLevel(value: unknown): ValidatedAccessLevel | null {
  if (value === "avis" || value === "complet") return value;
  return null;
}

function cloneJsonValue<T>(value: T): T {
  return structuredClone(value);
}

function hasOwn(content: MemorialContent, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(content, key);
}

function isCommerciallyAllowed(sectionId: SectionId, accessLevel: ValidatedAccessLevel): boolean {
  return accessLevel === "complet" || !PREMIUM_SECTION_IDS.has(sectionId);
}

function isOperationalForPublication(sectionId: SectionId, skin: Parameters<typeof resolveSectionRenderer>[1]): boolean {
  const renderer = resolveSectionRenderer(sectionId, skin);
  return renderer !== null && PUBLIC_RENDERERS.has(renderer);
}

function sectionMayEnterSnapshot(
  sectionId: SectionId,
  accessLevel: ValidatedAccessLevel,
  skin: Parameters<typeof resolveSectionRenderer>[1],
  hidden: ReadonlySet<SectionId>,
): boolean {
  if (!isCommerciallyAllowed(sectionId, accessLevel)) return false;
  if (!isOperationalForPublication(sectionId, skin)) return false;
  return !hidden.has(sectionId) || ARCHIVABLE_SECTIONS.includes(sectionId);
}

type SelectionResult =
  | { ok: true; items: GalleryItem[] }
  | { ok: false; error: PublicationProjectionError };

function selectFreeGallery(gallery: GalleryContent, rawSelection: unknown): SelectionResult {
  if (rawSelection === undefined) {
    if (gallery.items.length > FREE_PUBLICATION_GALLERY_LIMIT) {
      return { ok: false, error: { code: "gallery_selection_required" } };
    }
    return { ok: true, items: cloneJsonValue(gallery.items) };
  }

  if (!Array.isArray(rawSelection) || !rawSelection.every((value) => typeof value === "string")) {
    return { ok: false, error: { code: "invalid_gallery_selection" } };
  }
  if (rawSelection.length > FREE_PUBLICATION_GALLERY_LIMIT) {
    return {
      ok: false,
      error: {
        code: "too_many_gallery_media",
        maximum: FREE_PUBLICATION_GALLERY_LIMIT,
      },
    };
  }
  if (gallery.items.length > FREE_PUBLICATION_GALLERY_LIMIT && rawSelection.length === 0) {
    return { ok: false, error: { code: "gallery_selection_required" } };
  }

  const seen = new Set<string>();
  for (const mediaId of rawSelection) {
    if (seen.has(mediaId)) {
      return { ok: false, error: { code: "duplicate_gallery_media", mediaId } };
    }
    seen.add(mediaId);
  }

  const byId = new Map(gallery.items.map((item) => [item.mediaId, item]));
  for (const mediaId of rawSelection) {
    if (!byId.has(mediaId)) {
      return { ok: false, error: { code: "unknown_gallery_media", mediaId } };
    }
  }

  // The selection array is the family's explicit publication order.
  return {
    ok: true,
    items: rawSelection.map((mediaId) => cloneJsonValue(byId.get(mediaId)!)),
  };
}

function addGuidedFlowProjection(draft: MemorialContent, target: Record<string, unknown>): void {
  const guidedFlow = readGuidedFlowState(draft);
  const sanitized: Record<string, { status: "completed" | "skipped"; answer?: string }> = {};

  for (const [stepId, record] of Object.entries(guidedFlow)) {
    if (record === undefined) continue;
    if (stepId === "A00") {
      if (
        record.answer !== undefined &&
        (A00_ANSWERS as readonly string[]).includes(record.answer) &&
        ((record.answer === "later" && record.status === "skipped") ||
          (record.answer !== "later" && record.status === "completed"))
      ) {
        sanitized[stepId] = { status: record.status, answer: record.answer };
      }
      continue;
    }
    if (stepId === "A04") {
      if (
        record.status === "completed" &&
        record.answer !== undefined &&
        (A04_ANSWERS as readonly string[]).includes(record.answer)
      ) {
        sanitized[stepId] = { status: record.status, answer: record.answer };
      }
      continue;
    }
    if (stepId === "A09") {
      // Chef 03 / O03 — the explicit « Continuer » confirmation that lets
      // Traditions enter a memorial whatever A00 says. Kept in the
      // snapshot only when its fingerprint matches the repères being
      // published (same rule as A03 below), so a repère changed since the
      // last confirmation never reaches a new publication as confirmed,
      // and the public page composes the same relevance as the Preview.
      sanitized[stepId] = isTraditionsConfirmed(draft)
        ? { status: record.status, answer: record.answer }
        : { status: record.status };
      continue;
    }
    if (stepId === "A03") {
      if (
        record.status === "completed" &&
        record.answer === deathNoticePreviewFingerprint(draft)
      ) {
        sanitized[stepId] = { status: record.status, answer: record.answer };
      }
      continue;
    }

    // Every other current step stores progress only. An opaque `answer`
    // supplied under one of those known ids is not publication data.
    sanitized[stepId] = { status: record.status };
  }

  if (Object.keys(sanitized).length > 0) {
    target.guidedFlow = sanitized;
  }
}

function addPresentationProjection(
  hidden: ReadonlySet<SectionId>,
  accessLevel: ValidatedAccessLevel,
  skin: Parameters<typeof resolveSectionRenderer>[1],
  target: Record<string, unknown>,
): void {
  const hiddenSections = [...hidden].filter(
    (sectionId) =>
      isCommerciallyAllowed(sectionId, accessLevel) &&
      isOperationalForPublication(sectionId, skin),
  );
  if (hiddenSections.length > 0) target.presentation = { hiddenSections };
}

/**
 * Builds the deterministic public projection for one draft.
 *
 * QG 008 — wired: `publishMemorial` calls it with the access level read
 * from the database, and `commit_memorial_publication_v2` persists only
 * `projection.content`, after re-reading that level under lock. For an
 * `avis`, the database independently refuses any key outside
 * `memorial_access_settings.avis_snapshot_keys` (mirrored by
 * `AVIS_SNAPSHOT_KEYS`) and any seventh gallery photograph.
 */
export function projectMemorialPublication(
  input: PublicationProjectionInput,
): PublicationProjectionResult {
  const accessLevel = validateAccessLevel(input.accessLevel);
  if (accessLevel === null) return { ok: false, error: { code: "unsupported_access_level" } };

  const skinResolution = resolveSkinRuntime(input.skin);
  if (skinResolution.status !== "resolved") {
    return { ok: false, error: { code: "unsupported_skin" } };
  }
  const skin = skinResolution.skin;
  const hidden = new Set(readHiddenSections(input.draft));
  const content: Record<string, unknown> = {};

  if (sectionMayEnterSnapshot("hero", accessLevel, skin, hidden) && hasOwn(input.draft, "hero")) {
    const hero = inspectHero(input.draft);
    if (hero.status === "corrupted") {
      return { ok: false, error: { code: "invalid_section_content", sectionId: "hero" } };
    }
    if (hero.status === "valid") content.hero = cloneJsonValue(hero.hero);
  }

  if (
    sectionMayEnterSnapshot("deathNotice", accessLevel, skin, hidden) &&
    hasOwn(input.draft, "deathNotice")
  ) {
    const deathNotice = inspectDeathNotice(input.draft);
    if (deathNotice.status === "corrupted") {
      return {
        ok: false,
        error: { code: "invalid_section_content", sectionId: "deathNotice" },
      };
    }
    if (deathNotice.status === "valid") {
      content.deathNotice = cloneJsonValue(deathNotice.deathNotice);
    }
  }

  if (sectionMayEnterSnapshot("ceremony", accessLevel, skin, hidden) && hasOwn(input.draft, "ceremony")) {
    const ceremony = inspectCeremony(input.draft);
    if (ceremony.status === "corrupted") {
      return { ok: false, error: { code: "invalid_section_content", sectionId: "ceremony" } };
    }
    if (ceremony.status === "valid") content.ceremony = cloneJsonValue(ceremony.ceremony);
  }

  if (
    sectionMayEnterSnapshot("traditions", accessLevel, skin, hidden) &&
    hasOwn(input.draft, "traditions")
  ) {
    const traditions = inspectTraditions(input.draft);
    if (traditions.status === "corrupted") {
      return {
        ok: false,
        error: { code: "invalid_section_content", sectionId: "traditions" },
      };
    }
    if (traditions.status === "valid") {
      content.traditions = cloneJsonValue(traditions.traditions);
    }
  }

  if (sectionMayEnterSnapshot("story", accessLevel, skin, hidden)) {
    const personWords = inspectPersonWords(input.draft);
    const lovedThings = inspectLovedThings(input.draft);
    const legacy = inspectLegacy(input.draft);
    if (
      personWords.status === "corrupted" ||
      lovedThings.status === "corrupted" ||
      legacy.status === "corrupted"
    ) {
      return { ok: false, error: { code: "invalid_section_content", sectionId: "story" } };
    }
    if (personWords.status === "valid") {
      content.personWords = cloneJsonValue(personWords.personWords);
    }
    if (lovedThings.status === "valid") {
      content.lovedThings = cloneJsonValue(lovedThings.lovedThings);
    }
    if (legacy.status === "valid") content.legacy = cloneJsonValue(legacy.legacy);
  }

  if (sectionMayEnterSnapshot("gallery", accessLevel, skin, hidden) && hasOwn(input.draft, "gallery")) {
    const gallery = inspectGallery(input.draft);
    if (gallery.status === "corrupted") {
      return { ok: false, error: { code: "invalid_gallery" } };
    }
    if (gallery.status === "valid") {
      if (accessLevel === "avis") {
        const selection = selectFreeGallery(gallery.gallery, input.gallerySelection);
        if (!selection.ok) return selection;
        content.gallery = { items: selection.items };
      } else {
        content.gallery = cloneJsonValue(gallery.gallery);
      }
    }
  }

  // M8-E3 — les choix A15 (O9) : seulement les trois interrupteurs,
  // jamais une autre clé du brouillon. C'est cette copie que lit le
  // déclencheur de publication M8-E1 pour initialiser les catégories en
  // vigueur. Des choix illisibles refusent la publication, comme toute
  // autre rubrique corrompue (A15 affiche alors son message calme).
  if (sectionMayEnterSnapshot("testimonials", accessLevel, skin, hidden) && hasOwn(input.draft, "contributions")) {
    const contributions = inspectContributionsSettings(input.draft);
    if (contributions.status === "corrupted") {
      return { ok: false, error: { code: "invalid_section_content", sectionId: "testimonials" } };
    }
    const f = contributions.features;
    content.contributions = { features: { condolences: f.condolences, stories: f.stories, photos: f.photos } };
  }

  // VID-08 — la rubrique vidéo (offre complète seulement : jamais dans une
  // copie `avis`, que la base refuse aussi, `video` n'étant pas dans
  // AVIS_SNAPSHOT_KEYS). Seules les descriptions entrent : identifiant,
  // titre, durée, ordre. Aucune adresse ni identifiant d'hébergement : la
  // page publique ne lit que les vidéos que la base déclare prêtes AU
  // MOMENT de cette publication (read_public_memorial_videos_v1).
  // Une clé `video` illisible (format antérieur à VID-06) n'est pas publiée,
  // sans bloquer le reste de l'hommage : aucune vidéo n'en sort.
  if (sectionMayEnterSnapshot("video", accessLevel, skin, hidden) && hasOwn(input.draft, "video")) {
    const video = inspectVideoContent(input.draft);
    if (video.status === "valid" && video.items.length > 0) {
      content.video = { items: video.items.map((item) => ({ id: item.id, title: item.title, durationSeconds: item.durationSeconds })) };
    }
  }

  // 07-MUSIQUE — « La chanson de sa vie » : offre complète seulement (`music`
  // n'est pas dans AVIS_SNAPSHOT_KEYS, la base la refuserait). Une chanson
  // retirée depuis n'entre pas, sans bloquer le reste de l'hommage ; la
  // préparation d'un hommage gratuit reste entière dans son brouillon.
  const song = accessLevel === "complet" ? readSongReference(input.draft) : null;
  if (song !== null) {
    if (input.publishableSongId === undefined) return { ok: false, error: { code: "song_unverified" } };
    if (song.trackId === input.publishableSongId) content.music = song;
  }

  addGuidedFlowProjection(input.draft, content);
  addPresentationProjection(hidden, accessLevel, skin, content);

  return {
    ok: true,
    projection: {
      content: content as MemorialContent,
      allowedMessageTypes:
        accessLevel === "avis" ? [...FREE_MESSAGE_TYPES] : [...COMPLETE_MESSAGE_TYPES],
    },
  };
}
