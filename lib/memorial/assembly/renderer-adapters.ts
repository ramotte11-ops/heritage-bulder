import type { Language } from "@/config/languages";
import type { CeremonyComposition } from "@/config/ceremony-compositions";
import type { LifeStoryComposition } from "@/config/life-story-compositions";
import type { TraditionsComposition } from "@/config/traditions-compositions";
import type { GalleryComposition } from "@/config/gallery-compositions";
import type { OfferingsCulturalComposition } from "@/config/symbolic-offerings-compositions/types";
import type { VideoComposition } from "@/config/video-compositions/types";
import type { ContributionsComposition } from "@/config/contributions-compositions/types";
import type { DeathNoticeComposition } from "@/config/death-notice-compositions";
import type { HeroComposition } from "@/config/hero-compositions";
import type { SectionId } from "@/config/sections";
import type { Skin, SkinVariant } from "@/config/skins";
import { rendererServesSkin, type RendererKey } from "@/config/memorial-section-renderers";
import type { MemorialContent } from "@/types/memorial";
import { EMPTY_HERO_CONTENT } from "@/types/hero";
import type { HeroIntemporelProps } from "@/components/memorial/hero/HeroIntemporel";
import type { HeroEpureProps } from "@/components/memorial/hero/HeroEpure";
import type { DeathNoticeIntemporelProps } from "@/components/memorial/death-notice/DeathNoticeIntemporel";
import type { DeathNoticeV2Props } from "@/components/memorial/death-notice/v2/DeathNoticeV2";
import type { DeathNoticeEpureProps } from "@/components/memorial/death-notice/epure/DeathNoticeEpure";
import type { CeremonyEpureProps } from "@/components/memorial/ceremony/epure/CeremonyEpure";
import type { RecitDeVieEpureProps } from "@/components/memorial/life-story/epure/RecitDeVieEpure";
import type { TraditionsEpureProps } from "@/components/memorial/traditions/epure/TraditionsEpure";
import type { CeremonyIntemporelProps } from "@/components/memorial/ceremony/CeremonyIntemporel";
import type { CeremonyV2Props } from "@/components/memorial/ceremony/v2/CeremonyV2";
import type { RecitDeVieIntemporelProps } from "@/components/memorial/life-story/RecitDeVieIntemporel";
import type { RecitDeVieV2Props } from "@/components/memorial/life-story/v2/RecitDeVieV2";
import type { TraditionsV2Props } from "@/components/memorial/traditions/v2/TraditionsV2";
import type { GalleryIntemporelProps } from "@/components/memorial/gallery/GalleryIntemporel";
import type { SymbolicOfferingsV1SectionProps } from "@/components/memorial/symbolic-offerings/v1/SymbolicOfferingsV1Section";
import type { ContributionsV1SectionProps } from "@/components/memorial/contributions/ContributionsV1Section";
import type { VideoHommageV1SectionProps } from "@/components/memorial/video/VideoHommageV1Section";
import { inspectVideoContent } from "@/lib/memorial/video/video-content";
import { inspectContributionsSettings } from "@/lib/memorial/contributions/contributions-settings";
import { inspectHero, isHeroContentComplete } from "@/lib/memorial/hero";
import { inspectDeathNotice } from "@/lib/memorial/death-notice";
import { inspectCeremony } from "@/lib/memorial/ceremony";
import { inspectPersonWords } from "@/lib/memorial/person-words";
import { inspectLovedThings } from "@/lib/memorial/loved-things";
import { inspectLegacy } from "@/lib/memorial/legacy";
import { inspectTraditions } from "@/lib/memorial/traditions";
import { inspectGallery } from "@/lib/memorial/gallery-content";
import { translateWith } from "@/lib/i18n/translate";
import { isSectionAvailableInLanguage } from "@/lib/memorial/section-languages";
import type { A13FamilyMedia } from "@/lib/memorial/gallery/gallery-desktop-runtime";
import type { MediaResolver } from "./media-resolver";

/**
 * Étape 2 — Assembleur du Memorial: one adapter per real renderer.
 *
 * An adapter turns the memorial's content into the exact props its
 * renderer expects — or refuses (fail closed). Pure except for the
 * injected `resolveMedia`; no React, no Next, no Supabase: the renderer
 * types are imported as types only.
 *
 * Every adapter re-checks its own invariants through the `inspect*`
 * readers, even though `composeMemorial` already judged the section
 * `renderable`. The `read*` convenience readers the renderers use
 * collapse a corrupted value to an empty one, so without this re-check a
 * corrupted matter would silently render as an empty Ceremony, or as
 * the Récit's HERITAGE fallback standing in for the family's own text —
 * a false rendering. A refusal is never softened: no placeholder, no
 * `photo={null}`, no other skin.
 *
 * Every renderer hard-codes `SkinScope skin="intemporel"`, so each
 * adapter also refuses any other skin. 13-L1: that refusal is now read
 * from the renderer's own declaration (`RENDERER_SKINS` in
 * config/memorial-section-renderers.ts) instead of a literal per adapter;
 * every existing renderer still declares Intemporel only, so the outcome
 * is unchanged.
 */

export interface RendererPropsMap {
  HeroIntemporel: HeroIntemporelProps;
  HeroEpure: HeroEpureProps;
  DeathNoticeIntemporel: DeathNoticeIntemporelProps;
  DeathNoticeV2: DeathNoticeV2Props;
  DeathNoticeEpure: DeathNoticeEpureProps;
  CeremonyEpure: CeremonyEpureProps;
  RecitDeVieEpure: RecitDeVieEpureProps;
  TraditionsEpure: TraditionsEpureProps;
  CeremonyIntemporel: CeremonyIntemporelProps;
  CeremonyV2: CeremonyV2Props;
  RecitDeVieIntemporel: RecitDeVieIntemporelProps;
  RecitDeVieV2: RecitDeVieV2Props;
  TraditionsV2: TraditionsV2Props;
  GalleryIntemporel: GalleryIntemporelProps;
  SymbolicOfferingsV1Section: SymbolicOfferingsV1SectionProps;
  ContributionsV1Section: ContributionsV1SectionProps;
  VideoHommageV1Section: VideoHommageV1SectionProps;
}

/** One assembled section: a renderer key and the props for exactly
 * that renderer (discriminated on `rendererKey`). */
export type AssembledSection = {
  [K in RendererKey]: { sectionId: SectionId; rendererKey: K; props: RendererPropsMap[K] };
}[RendererKey];

export type AssemblyFailureReason =
  /** The composition's skin is not the one this renderer draws. */
  | "skinMismatch"
  /** The matter is corrupted, absent, or breaks the renderer's invariants. */
  | "contentUnreadable"
  /** A required media could not be resolved to a displayable URL. */
  | "mediaUnavailable"
  /** No adapter exists for this renderer key. */
  | "noAdapter"
  /** The adapter threw unexpectedly. */
  | "adapterError"
  /** A HERITAGE text the renderer needs has no validated wording for the memorial's language. */
  | "textUnavailable";

export interface AdapterContext {
  content: MemorialContent;
  skin: Skin | null;
  skinVariant: SkinVariant;
  language: Language;
  resolveMedia: MediaResolver;
  /** 13-B.02 — the Hero composition of a cultural identity; absent or null
   * for a universal Hero, whose props stay exactly the same. */
  heroComposition?: HeroComposition | null;
  /** 13-B.04 — the Avis de décès of the same identity, on the same terms. */
  deathNoticeComposition?: DeathNoticeComposition | null;
  /** 13-B.05 — the Cérémonie of the same identity, same terms. */
  ceremonyComposition?: CeremonyComposition | null;
  /** 13-B.06 — the Récit de vie of the same identity, same terms. */
  lifeStoryComposition?: LifeStoryComposition | null;
  /** 13-B.07 — the Traditions & repères of the same identity, same terms. */
  traditionsComposition?: TraditionsComposition | null;
  /** 13-B.08 — the Gallery of the same identity, same terms. */
  galleryComposition?: GalleryComposition | null;
  /** 13-B.10 — the Symbolic gestures of the same identity, on the same terms. */
  symbolicOfferingsComposition?: OfferingsCulturalComposition | null;
  /** 13-B.11 — the video rubrique of the same identity, on the same terms. */
  videoComposition?: VideoComposition | null;
  /** 13-B.12 — the Contributions of the same identity, on the same terms. */
  contributionsComposition?: ContributionsComposition | null;
}

export type AdapterResult<K extends RendererKey> =
  | { ok: true; props: RendererPropsMap[K] }
  | { ok: false; reason: AssemblyFailureReason };

export type RendererAdapter<K extends RendererKey> = (context: AdapterContext) => Promise<AdapterResult<K>>;

function refuse(reason: AssemblyFailureReason): { ok: false; reason: AssemblyFailureReason } {
  return { ok: false, reason };
}

export const adaptHeroIntemporel: RendererAdapter<"HeroIntemporel"> = async (context) => {
  if (!rendererServesSkin("HeroIntemporel", context.skin)) return refuse("skinMismatch");

  const read = inspectHero(context.content);
  if (read.status !== "valid") return refuse("contentUnreadable");
  const hero = read.hero;
  if (!isHeroContentComplete(hero) || hero.photo === null) return refuse("contentUnreadable");

  const mediaId = hero.photo.mediaId;
  let resolved: Awaited<ReturnType<MediaResolver>>;
  try {
    resolved = await context.resolveMedia({ mediaId, purpose: "hero" });
  } catch {
    return refuse("mediaUnavailable");
  }
  if (resolved === null || resolved.mediaId !== mediaId) return refuse("mediaUnavailable");
  if (typeof resolved.readUrl !== "string" || resolved.readUrl === "") return refuse("mediaUnavailable");

  return {
    ok: true,
    props: {
      hero,
      // Only the URL — never whatever else a resolver might have attached.
      photo: { readUrl: resolved.readUrl },
      skinVariant: context.skinVariant,
      language: context.language,
      ...(context.heroComposition?.collection === "intemporel" ? { composition: context.heroComposition } : {}),
    },
  };
};

/**
 * 13-L2 — Hero Épure: the same reads and refusals as `adaptHeroIntemporel`
 * (complete Hero, resolvable photo); the Épure crop is read by the renderer
 * itself from `hero.photo.cropsBySkin.epure` (prepositioning when absent).
 * Light only: no variant prop.
 */
export const adaptHeroEpure: RendererAdapter<"HeroEpure"> = async (context) => {
  if (!rendererServesSkin("HeroEpure", context.skin)) return refuse("skinMismatch");

  const read = inspectHero(context.content);
  if (read.status !== "valid") return refuse("contentUnreadable");
  const hero = read.hero;
  if (!isHeroContentComplete(hero) || hero.photo === null) return refuse("contentUnreadable");

  const mediaId = hero.photo.mediaId;
  let resolved: Awaited<ReturnType<MediaResolver>>;
  try {
    resolved = await context.resolveMedia({ mediaId, purpose: "hero" });
  } catch {
    return refuse("mediaUnavailable");
  }
  if (resolved === null || resolved.mediaId !== mediaId) return refuse("mediaUnavailable");
  if (typeof resolved.readUrl !== "string" || resolved.readUrl === "") return refuse("mediaUnavailable");

  return {
    ok: true,
    props: {
      hero,
      photo: { readUrl: resolved.readUrl },
      language: context.language,
      ...(context.heroComposition?.collection === "epure" ? { composition: context.heroComposition } : {}),
    },
  };
};

/**
 * The Death Notice read shared by V1 and V2 — same sources of truth
 * (name and dates from the Hero, announcement and the five precisions
 * from the Avis), same refusals: another skin, a corrupted Hero or Avis,
 * no name, no announcement. QG D3: the Hero's name is the Memorial's
 * only <h1>, so the Avis sits at `section` level.
 */
function adaptDeathNotice(
  key: "DeathNoticeIntemporel" | "DeathNoticeV2" | "DeathNoticeEpure",
  context: AdapterContext,
): AdapterResult<"DeathNoticeIntemporel" | "DeathNoticeV2" | "DeathNoticeEpure"> {
  if (!rendererServesSkin(key, context.skin)) return refuse("skinMismatch");

  const hero = inspectHero(context.content);
  if (hero.status !== "valid" || hero.hero.displayName === null) return refuse("contentUnreadable");

  const deathNotice = inspectDeathNotice(context.content);
  if (deathNotice.status !== "valid" || deathNotice.deathNotice.announcementText === null) {
    return refuse("contentUnreadable");
  }

  const collection = key === "DeathNoticeEpure" ? "epure" : key === "DeathNoticeV2" ? "intemporel" : null;
  const composition = context.deathNoticeComposition?.collection === collection ? context.deathNoticeComposition : null;

  return {
    ok: true,
    props: {
      hero: hero.hero,
      deathNotice: deathNotice.deathNotice,
      language: context.language,
      skinVariant: context.skinVariant,
      headingLevel: "section",
      ...(composition ? { composition } : {}),
    },
  };
}

/** V1 — kept registered as the rollback target only. */
export const adaptDeathNoticeIntemporel: RendererAdapter<"DeathNoticeIntemporel"> = async (context) =>
  adaptDeathNotice("DeathNoticeIntemporel", context);

/** Avis de décès V2 — exactly the V1 contract (same matters, same
 * refusals, same props): only the renderer differs. */
export const adaptDeathNoticeV2: RendererAdapter<"DeathNoticeV2"> = async (context) => adaptDeathNotice("DeathNoticeV2", context);

/** 13-L4 — Avis de décès Épure: the same read, the same refusals, the same
 * props as V2 — one data model, two collections; only the renderer differs. */
export const adaptDeathNoticeEpure: RendererAdapter<"DeathNoticeEpure"> = async (context) =>
  adaptDeathNotice("DeathNoticeEpure", context);

export const adaptCeremonyIntemporel: RendererAdapter<"CeremonyIntemporel"> = async (context) => {
  if (!rendererServesSkin("CeremonyIntemporel", context.skin)) return refuse("skinMismatch");
  if (inspectCeremony(context.content).status !== "valid") return refuse("contentUnreadable");

  return {
    ok: true,
    props: { content: context.content, language: context.language, skinVariant: context.skinVariant },
  };
};

/** C5 — the same fail-closed Ceremony read, adapted to V2's direct
 * `ceremony` contract. Desktop Dark remains identifiable as provisional
 * through the renderer's unchanged token status. */
export const adaptCeremonyV2: RendererAdapter<"CeremonyV2"> = async (context) => adaptCeremony("CeremonyV2", context);

/** 13-L4 — Cérémonie Épure: the very read of CeremonyV2, Épure only. */
export const adaptCeremonyEpure: RendererAdapter<"CeremonyEpure"> = async (context) => adaptCeremony("CeremonyEpure", context);

function adaptCeremony(
  key: "CeremonyV2" | "CeremonyEpure",
  context: AdapterContext,
): AdapterResult<"CeremonyV2" | "CeremonyEpure"> {
  if (!rendererServesSkin(key, context.skin)) return refuse("skinMismatch");
  const inspected = inspectCeremony(context.content);
  if (inspected.status !== "valid") return refuse("contentUnreadable");

  const collection = key === "CeremonyEpure" ? "epure" : "intemporel";
  const composition = context.ceremonyComposition?.collection === collection ? context.ceremonyComposition : null;

  return {
    ok: true,
    props: {
      ceremony: inspected.ceremony,
      language: context.language,
      skinVariant: context.skinVariant,
      headingLevel: "section",
      ...(composition ? { composition } : {}),
    },
  };
};

/** The three Récit matters, the only content keys either Récit renderer reads. */
const LIFE_STORY_CONTENT_KEYS = ["personWords", "lovedThings", "legacy"] as const;

/**
 * QG 016 / M2 — correction L1. The Récit renderers (V1 and V2) are client
 * components: whatever `content` they receive is serialized to the
 * browser — on the public page, to every visitor. They only ever read the
 * three matters (`resolveLifeStoryContent`) and, for V2's introduction,
 * the Hero's name (`readHero(content).displayName`). So they receive
 * exactly that, and nothing else: no `guidedFlow`, no gallery (hence no
 * media id), no Hero photo, dates or phrase, no other section.
 *
 * Display-equivalent by construction: each matter is passed as stored
 * (same reader, same fallbacks), and the name as `readHero` reads it —
 * a valid Hero keeps its name inside an otherwise empty, valid Hero; an
 * absent, nameless or corrupted Hero is omitted, which `readHero` reads
 * the same way (empty name). The memorial's content is never mutated.
 */
export function lifeStoryRendererContent(content: MemorialContent): MemorialContent {
  const source = content as Record<string, unknown>;
  const projected: Record<string, unknown> = {};
  for (const key of LIFE_STORY_CONTENT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(source, key)) projected[key] = source[key];
  }
  const hero = inspectHero(content);
  if (hero.status === "valid" && hero.hero.displayName !== null) {
    projected.hero = { ...EMPTY_HERO_CONTENT, displayName: hero.hero.displayName };
  }
  return projected as MemorialContent;
}

/** QG decision: a resolved sheet with all three matters empty stays
 * renderable (the renderer's HERITAGE fallbacks). Only a CORRUPTED
 * matter is refused — its fallback would stand in for the family's own
 * text. */
function adaptLifeStory(
  key: "RecitDeVieIntemporel" | "RecitDeVieV2" | "RecitDeVieEpure",
  context: AdapterContext,
): AdapterResult<"RecitDeVieIntemporel" | "RecitDeVieV2" | "RecitDeVieEpure"> {
  if (!rendererServesSkin(key, context.skin)) return refuse("skinMismatch");
  if (
    inspectPersonWords(context.content).status === "corrupted" ||
    inspectLovedThings(context.content).status === "corrupted" ||
    inspectLegacy(context.content).status === "corrupted"
  ) {
    return refuse("contentUnreadable");
  }

  const collection = key === "RecitDeVieEpure" ? "epure" : key === "RecitDeVieV2" ? "intemporel" : null;
  const composition = context.lifeStoryComposition?.collection === collection ? context.lifeStoryComposition : null;

  return {
    ok: true,
    props: {
      content: lifeStoryRendererContent(context.content),
      language: context.language,
      skinVariant: context.skinVariant,
      ...(composition ? { composition } : {}),
    },
  };
}

export const adaptRecitDeVieIntemporel: RendererAdapter<"RecitDeVieIntemporel"> = async (context) => adaptLifeStory("RecitDeVieIntemporel", context);

/** Récit de vie V2 — exactly the same contract as the V1 adapter (same
 * matters, same refusals, same props): only the renderer differs. */
export const adaptRecitDeVieV2: RendererAdapter<"RecitDeVieV2"> = async (context) => adaptLifeStory("RecitDeVieV2", context);

/** 13-L4 — Récit de vie Épure: the very read of RecitDeVieV2, Épure only. */
export const adaptRecitDeVieEpure: RendererAdapter<"RecitDeVieEpure"> = async (context) =>
  adaptLifeStory("RecitDeVieEpure", context);

/**
 * Traditions & repères V2 (M1) — the family's confirmed repères
 * (`content.traditions`, written at A09), handed to the validated
 * renderer as is: their order, titles and texts are never touched.
 *
 * Re-checked through `inspectTraditions`, never `readTraditions` (which
 * collapses a corrupted value to an empty list): a corrupted value is
 * refused, and so is a list with no repère — the section would then be
 * the HERITAGE header and footer alone, never a validated rendering.
 * The Hero's name is the Memorial's only <h1> (QG D3): `section` level.
 */
export const adaptTraditionsV2: RendererAdapter<"TraditionsV2"> = async (context) => adaptTraditions("TraditionsV2", context);

/** 13-L4 — Traditions Épure: the very read of TraditionsV2, Épure only. */
export const adaptTraditionsEpure: RendererAdapter<"TraditionsEpure"> = async (context) =>
  adaptTraditions("TraditionsEpure", context);

function adaptTraditions(
  key: "TraditionsV2" | "TraditionsEpure",
  context: AdapterContext,
): AdapterResult<"TraditionsV2" | "TraditionsEpure"> {
  if (!rendererServesSkin(key, context.skin)) return refuse("skinMismatch");

  const traditions = inspectTraditions(context.content);
  if (traditions.status !== "valid" || traditions.traditions.entries.length === 0) {
    return refuse("contentUnreadable");
  }

  const collection = key === "TraditionsEpure" ? "epure" : "intemporel";
  const composition = context.traditionsComposition?.collection === collection ? context.traditionsComposition : null;

  return {
    ok: true,
    props: {
      traditions: traditions.traditions,
      language: context.language,
      skinVariant: context.skinVariant,
      headingLevel: "section",
      ...(composition ? { composition } : {}),
    },
  };
};

/**
 * Dettes D2–D4 — the Gallery's HERITAGE title and subtitle, owned by the
 * Gallery adapter (QG decision: HERITAGE text, never family content,
 * never stored in `content.gallery`).
 *
 * FR is the wording the A13 G2–G5 geometry was validated with (the title
 * glyph mask is measured from it — `A13_PILOT_TITLE`, asserted equal in
 * the tests). EN and ES are HERITAGE editorial proposals submitted to the
 * QG, each validated in the REAL geometry before being wired: real glyph
 * mask with the loaded font, the unchanged `solveV2` on G2–G5 (Master
 * self-check + the 96-case fixture matrix, all PASS, no STOP) and the
 * product path `runDesktopGallery` — no engine, constraint or geometry
 * changed to fit them. A language absent from this table gets no Gallery
 * (`textUnavailable`, fail closed) — never an unvalidated translation.
 */
export const GALLERY_HERITAGE_TEXTS: Readonly<Partial<Record<Language, { title: string; subtitle: string }>>> = {
  fr: { title: "Souvenirs de famille", subtitle: "Les instants que nous gardons près de nous" },
  en: { title: "Family Memories", subtitle: "The moments we hold close" },
  es: { title: "Recuerdos de familia", subtitle: "Los instantes que guardamos cerca del corazón" },
};

function isNaturalSide(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

/**
 * The Gallery (A13 Desktop). Reads `content.gallery` (mediaId + caption,
 * the family's order), resolves each media server-side through the
 * injected resolver (`purpose: "gallery"`) and keeps, IN ORDER, only the
 * usable ones: resolved, same id, a signed URL, and natural dimensions
 * measured at finalization. A missing, foreign, wrong-purpose, pending or
 * dimensionless media is simply left out (fail closed per photograph) —
 * never replaced, never re-ordered. Fewer than two usable photographs →
 * no Gallery (`mediaUnavailable`); the state (G2…G6, Signature 7+) is then
 * the A13 runtime's own decision on that count.
 *
 * Alt text (QG decision): the family's caption as is when present,
 * otherwise the validated HERITAGE position label ("Souvenir 3 sur 12",
 * i18n `memory.position`). The caption is never translated.
 *
 * Only `{ mediaId, src, alt, width, height, focal, caption }` reaches the
 * renderer — never a storage path or any other internal column.
 */
/**
 * 13-L5 — the four media rubriques (Galerie, Offrandes, Contributions,
 * Vidéo) keep ONE engine for both collections: the same renderer key, the
 * same rights, the same publication rules. Only their dress follows the
 * collection, passed as `collection: "epure"`; an Intemporel section's
 * props are unchanged (no `collection` key).
 */
function epureDress(skin: Skin | null): { collection?: "epure" } {
  return skin === "epure" ? { collection: "epure" } : {};
}

export const adaptGalleryIntemporel: RendererAdapter<"GalleryIntemporel"> = async (context) => {
  if (!rendererServesSkin("GalleryIntemporel", context.skin)) return refuse("skinMismatch");

  const gallery = inspectGallery(context.content);
  if (gallery.status !== "valid") return refuse("contentUnreadable");

  const texts = GALLERY_HERITAGE_TEXTS[context.language];
  if (texts === undefined) return refuse("textUnavailable");

  const resolved = await Promise.all(
    gallery.gallery.items.map(async (item) => {
      try {
        const media = await context.resolveMedia({ mediaId: item.mediaId, purpose: "gallery" });
        if (media === null || media.mediaId !== item.mediaId) return null;
        // 10-B3-B — a photograph of a later lot is kept (its place in the
        // layout is fixed by its measured dimensions) with no URL yet.
        const deferred = media.deferred === true && media.readUrl === "";
        if (!deferred && (typeof media.readUrl !== "string" || media.readUrl === "")) return null;
        if (!isNaturalSide(media.width) || !isNaturalSide(media.height)) return null;
        const variantSrc = !deferred && typeof media.variantUrl === "string" && media.variantUrl !== "" ? media.variantUrl : null;
        return { item, readUrl: deferred ? "" : media.readUrl, variantSrc, width: media.width, height: media.height };
      } catch {
        return null;
      }
    }),
  );
  const usable = resolved.filter((entry) => entry !== null);
  if (usable.length < 2) return refuse("mediaUnavailable");

  const media: A13FamilyMedia[] = usable.map(({ item, readUrl, variantSrc, width, height }, index) => ({
    mediaId: item.mediaId,
    src: readUrl,
    // 10-B3-B — present only with a validated variant: without one, the
    // runtime receives exactly the historical shape.
    ...(variantSrc ? { variantSrc } : {}),
    alt: item.caption ?? translateWith(context.language, "memory.position", { index: index + 1, total: usable.length }),
    width,
    height,
    focal: null,
    caption: item.caption,
  }));

  const composition = context.galleryComposition?.collection === context.skin ? context.galleryComposition : null;

  return {
    ok: true,
    props: { media, theme: context.skinVariant, title: texts.title, subtitle: texts.subtitle, language: context.language, ...epureDress(context.skin), ...(composition ? { composition } : {}) },
  };
};

/**
 * Offrandes symboliques V1 (M3, textes FR/EN/ES en F1). No family matter:
 * only the skin variant and the memorial's language reach the renderer —
 * its compositions, texts and assets are HERITAGE's own. A language
 * without validated wording (`isSectionAvailableInLanguage`) gets no
 * rubrique (`textUnavailable`, fail closed) — never an unvalidated
 * translation.
 */
export const adaptSymbolicOfferingsV1Section: RendererAdapter<"SymbolicOfferingsV1Section"> = async (context) => {
  if (!rendererServesSkin("SymbolicOfferingsV1Section", context.skin)) return refuse("skinMismatch");
  if (!isSectionAvailableInLanguage("symbolicOfferings", context.language)) return refuse("textUnavailable");
  const composition = context.symbolicOfferingsComposition?.collection === context.skin ? context.symbolicOfferingsComposition : null;
  return { ok: true, props: { skinVariant: context.skinVariant, language: context.language, ...epureDress(context.skin), ...(composition ? { composition } : {}) } };
};

/**
 * M8-E3 — « Contributions des proches ». Seuls les trois choix A15 et le
 * nom de la personne (sous-titre) viennent du contenu ; les contributions
 * elles-mêmes ne passent JAMAIS par ici : l'hôte public les lit pour la
 * visite (catégories EN VIGUEUR, O9), l'hôte du Builder montre la
 * démonstration M7 (O10). Choix illisibles : pas de rubrique.
 */
export const adaptContributionsV1Section: RendererAdapter<"ContributionsV1Section"> = async (context) => {
  if (!rendererServesSkin("ContributionsV1Section", context.skin)) return refuse("skinMismatch");
  if (!isSectionAvailableInLanguage("testimonials", context.language)) return refuse("textUnavailable");
  const settings = inspectContributionsSettings(context.content);
  if (settings.status === "corrupted") return refuse("contentUnreadable");
  const hero = inspectHero(context.content);
  const name = hero.status === "valid" ? (hero.hero.displayName ?? "").trim() : "";
  const displayName = name !== "" ? name : null;
  // 13-L5 — même moteur, habillage de la collection (Épure seulement : Intemporel inchangé).
  // 13-B.12 — la composition culturelle de l'identité, seulement pour sa collection.
  const composition = context.contributionsComposition?.collection === context.skin ? context.contributionsComposition : null;
  return { ok: true, props: { skinVariant: context.skinVariant, language: context.language, displayName, features: settings.features, ...epureDress(context.skin), ...(composition ? { composition } : {}) } };
};

/**
 * VID-08 — « Des instants pour se souvenir ». Seules les descriptions des
 * vidéos (identifiant, titre, durée, ordre) viennent du contenu ; les
 * lectures réelles ne passent JAMAIS par ici : la page publique ajoute
 * celles que le serveur a signées pour la visite, l'aperçu les demande à
 * son hôte. Contenu illisible ou vide : pas de rubrique.
 */
export const adaptVideoHommageV1Section: RendererAdapter<"VideoHommageV1Section"> = async (context) => {
  if (!rendererServesSkin("VideoHommageV1Section", context.skin)) return refuse("skinMismatch");
  if (!isSectionAvailableInLanguage("video", context.language)) return refuse("textUnavailable");
  const video = inspectVideoContent(context.content);
  if (video.status !== "valid" || video.items.length === 0) return refuse("contentUnreadable");
  const composition = context.videoComposition?.collection === context.skin ? context.videoComposition : null;
  return {
    ok: true,
    props: {
      skinVariant: context.skinVariant,
      language: context.language,
      items: video.items.map((item) => ({ id: item.id, title: item.title, durationSeconds: item.durationSeconds })),
      // 13-L5 — même moteur, habillage de la collection (Épure seulement : Intemporel inchangé).
      ...epureDress(context.skin),
      ...(composition ? { composition } : {}),
    },
  };
};

/** Exhaustive over `RendererKey`: a key added to `RENDERER_KEYS` without
 * an adapter fails to typecheck. */
export const RENDERER_ADAPTERS: { readonly [K in RendererKey]: RendererAdapter<K> } = {
  HeroIntemporel: adaptHeroIntemporel,
  HeroEpure: adaptHeroEpure,
  DeathNoticeIntemporel: adaptDeathNoticeIntemporel,
  DeathNoticeV2: adaptDeathNoticeV2,
  DeathNoticeEpure: adaptDeathNoticeEpure,
  CeremonyEpure: adaptCeremonyEpure,
  RecitDeVieEpure: adaptRecitDeVieEpure,
  TraditionsEpure: adaptTraditionsEpure,
  CeremonyIntemporel: adaptCeremonyIntemporel,
  CeremonyV2: adaptCeremonyV2,
  RecitDeVieIntemporel: adaptRecitDeVieIntemporel,
  RecitDeVieV2: adaptRecitDeVieV2,
  TraditionsV2: adaptTraditionsV2,
  GalleryIntemporel: adaptGalleryIntemporel,
  SymbolicOfferingsV1Section: adaptSymbolicOfferingsV1Section,
  ContributionsV1Section: adaptContributionsV1Section,
  VideoHommageV1Section: adaptVideoHommageV1Section,
};
