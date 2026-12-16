import type { SectionId } from "./sections";
import type { Skin } from "./skins";

/**
 * Fondation Memorial assemblé — which real Memorial renderer exists for a
 * given section × skin.
 *
 * Pure data, no React: the values are renderer KEYS, not components. The
 * future assembler maps a key to its component; this file only answers
 * "is there a validated renderer for this section in this skin?", so the
 * composition model (lib/memorial/composition/compose-memorial.ts) can
 * tell "ready but no renderer" apart from "renderable" without importing
 * any UI.
 *
 * Every entry names a renderer that already exists on `main` under
 * components/memorial/. A section or skin absent from this table has NO
 * renderer — the composition fails closed on it (`noRenderer`), it never
 * substitutes another skin's renderer.
 *
 *  - `deathNotice` → `DeathNoticeV2`: l'Avis de décès V2, the four
 *    validated variants (Mobile Light/Dark, Desktop Light/Dark 1 + 4),
 *    drawn as is from `components/memorial/death-notice/v2/`. The V1
 *    renderer `DeathNoticeIntemporel` stays registered: switching this
 *    one line back to it is the whole rollback.
 *  - `story` → `RecitDeVieV2`: the Récit de vie V2 (A10/A11/A12, Mobile
 *    and Desktop, LIGHT = bleu pétrole / DARK = ivoire-champagne). The V1
 *    renderer `RecitDeVieIntemporel` stays registered: switching this one
 *    line back to it is the whole rollback.
 *  - `traditions` → `TraditionsV2` (M1): Traditions & repères V2, the four
 *    validated variants (Mobile/Desktop × Light/Dark), drawn as is from
 *    `components/memorial/traditions/v2/`. Whether it applies is still
 *    decided by section-selection (A00, the family's own entries).
 *  - `ceremony` → `CeremonyV2`: the C5 renderer. Mobile Light/Dark and
 *    Desktop Light are validated; the existing Desktop Dark tokens stay
 *    explicitly `provisional` and are used as the transitional continuity
 *    rendering without any new artistic decision. V1 stays registered for
 *    rollback.
 *  - `gallery` → `GalleryIntemporel` (dettes D2–D4): the product host of
 *    the validated A13 Desktop runtime (Gallery, Viewer, Full Album).
 *  - `symbolicOfferings` → `SymbolicOfferingsV1Section` (M3): the twelve
 *    validated compositions and the M2 animations (`SymbolicOfferingsV1`),
 *    drawn as is from `components/memorial/symbolic-offerings/v1/`. It draws
 *    only inside an offerings host: the Builder Preview (simulated, nothing
 *    recorded) or, since QG 016, the public page `/hommage/[slug]` (real
 *    deposits, free AND complete offers — V8 §6).
 *  - `video` → `VideoHommageV1Section` (VID-08): the rubrique « Des instants
 *    pour se souvenir » (VID-05A/05B). It draws only what its host can
 *    really play: on the public page, the videos the SERVER signed for this
 *    visit (published, complete offer, ready at publication); in the
 *    Builder Preview, the files still on the device and the family's
 *    hosted videos. No host, no video: nothing is drawn.
 *  - 13-L5 — Galerie, Offrandes, Contributions et Vidéo keep ONE engine
 *    for both collections: the same renderer key serves `intemporel` and
 *    `epure` (its adapter passes `collection: "epure"` to the Épure
 *    dress), so the rights, the publication policy and the public host
 *    stay the very same code.
 *  - `condolences`, `memoryMessage`: no renderer — deliberately absent
 *    (VID-08: condolences live inside the Contributions des proches).
 *
 * Known duplication, not resolved here: `DeathNoticePreviewStep`'s own
 * internal `A03_BUILT_SKINS` (A03 Reveal) states the same fact as the
 * `deathNotice` row below. Consolidating it would mean touching A03,
 * which is out of scope for this foundation.
 */
export const RENDERER_KEYS = [
  "HeroIntemporel",
  // 13-L2 : Hero Épure Light (ressources V1.1 FINAL validées PO/Chef 13).
  "HeroEpure",
  "DeathNoticeIntemporel",
  "DeathNoticeV2",
  // 13-L4 : Avis de décès Épure Light (paquet 13-C06 validé).
  "DeathNoticeEpure",
  "CeremonyEpure",
  "RecitDeVieEpure",
  "TraditionsEpure",
  "CeremonyIntemporel",
  "CeremonyV2",
  "RecitDeVieIntemporel",
  "RecitDeVieV2",
  "TraditionsV2",
  "GalleryIntemporel",
  "SymbolicOfferingsV1Section",
  // M8-E3 : « Contributions des proches » (scènes M4–M6, état vide M0).
  "ContributionsV1Section",
  // VID-08 : « Des instants pour se souvenir » (VID-05A/05B, Master Light universel).
  "VideoHommageV1Section",
] as const;

export type RendererKey = (typeof RENDERER_KEYS)[number];

export const SECTION_RENDERERS: Readonly<
  Partial<Record<SectionId, Readonly<Partial<Record<Skin, RendererKey>>>>>
> = {
  hero: { intemporel: "HeroIntemporel", epure: "HeroEpure" },
  deathNotice: { intemporel: "DeathNoticeV2", epure: "DeathNoticeEpure" },
  ceremony: { intemporel: "CeremonyV2", epure: "CeremonyEpure" },
  story: { intemporel: "RecitDeVieV2", epure: "RecitDeVieEpure" },
  traditions: { intemporel: "TraditionsV2", epure: "TraditionsEpure" },
  gallery: { intemporel: "GalleryIntemporel", epure: "GalleryIntemporel" },
  symbolicOfferings: { intemporel: "SymbolicOfferingsV1Section", epure: "SymbolicOfferingsV1Section" },
  testimonials: { intemporel: "ContributionsV1Section", epure: "ContributionsV1Section" },
  video: { intemporel: "VideoHommageV1Section", epure: "VideoHommageV1Section" },
};

/**
 * 13-L1 (contrat V1.1 § 3.2) — the skins each renderer actually serves.
 * Every renderer adapter refuses a skin its renderer does not declare here
 * (`skinMismatch`), instead of restating a literal. All existing renderers
 * are Intemporel renderers. An Épure renderer joins this table, and the
 * `epure` column of `SECTION_RENDERERS`, only once its `epure-light` tokens
 * are validated (contrat V1.1 § 3.9) — never before.
 */
export const RENDERER_SKINS: Readonly<Record<RendererKey, readonly Skin[]>> = {
  HeroIntemporel: ["intemporel"],
  HeroEpure: ["epure"],
  DeathNoticeIntemporel: ["intemporel"],
  DeathNoticeV2: ["intemporel"],
  DeathNoticeEpure: ["epure"],
  CeremonyEpure: ["epure"],
  RecitDeVieEpure: ["epure"],
  TraditionsEpure: ["epure"],
  CeremonyIntemporel: ["intemporel"],
  CeremonyV2: ["intemporel"],
  RecitDeVieIntemporel: ["intemporel"],
  RecitDeVieV2: ["intemporel"],
  TraditionsV2: ["intemporel"],
  GalleryIntemporel: ["intemporel", "epure"],
  SymbolicOfferingsV1Section: ["intemporel", "epure"],
  ContributionsV1Section: ["intemporel", "epure"],
  VideoHommageV1Section: ["intemporel", "epure"],
};

/** False for an unresolved skin (`null`): never served, never another skin. */
export function rendererServesSkin(key: RendererKey, skin: Skin | null): boolean {
  return skin !== null && RENDERER_SKINS[key].includes(skin);
}

/** The renderer for this section in this skin, or `null` when none
 * exists (including an unresolved skin). Never falls back to another
 * skin. */
export function resolveSectionRenderer(sectionId: SectionId, skin: Skin | null): RendererKey | null {
  if (skin === null) return null;
  return SECTION_RENDERERS[sectionId]?.[skin] ?? null;
}
