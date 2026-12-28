"use server";

import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import { buildFounderAtelierContent, resolveFounderAtelierMedia } from "@/lib/admin/founder-atelier-fixture";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { setSectionVisibility } from "@/lib/memorial/section-visibility";
import { SECTION_IDS, type SectionId } from "@/config/sections";
import type { MemorialContent } from "@/types/memorial";
import type { MemorialPreviewResult } from "@/components/builder/preview/BuilderPreviewHost";
import { commitA15 } from "@/lib/builder/guided-flow/contributions-step";
import { commitA16 } from "@/lib/builder/guided-flow/video-step";
import type { VideoHostingLoad } from "@/lib/memorial/video/hosting/hosted-video-types";
import type { MediaResolver } from "@/lib/memorial/assembly/media-resolver";
import { computePublicationPreview } from "@/lib/memorial/publication-preview";
import { builderPreviewContent, markPreviewOnlySections } from "@/lib/memorial/builder-preview-content";
import type { PreviewPublication, PublishFromPreviewOutcome } from "@/lib/memorial/publication-preview-types";
import { describeOfferChoice } from "@/lib/memorial/offer/offer-choice";

/** VID-08 — vidéos du pilote : deux souvenirs décrits par la famille (A15 et A16 traitées). */
const PILOT_VIDEOS = [
  { id: "v-pilote-1", title: "Son anniversaire", durationSeconds: 12 },
  { id: "v-pilote-2", title: null, durationSeconds: 12 },
];

function withPilotVideos(content: MemorialContent): MemorialContent {
  const a15 = commitA15(content, { condolences: true, stories: true, photos: true });
  const base = a15.ok ? a15.content : content;
  const a16 = commitA16(base, PILOT_VIDEOS);
  return a16.ok ? a16.content : base;
}

/**
 * Pilote de la Preview du Builder (développement seulement) : la même
 * assemblée que `loadMemorialPreviewAction`, sur le jeu de données
 * déterministe de l'Atelier fondateur au lieu d'un brouillon Supabase.
 * Ne lit ni n'écrit rien en base.
 *
 * `hidden` : rubriques masquées appliquées au jeu de données par la vraie
 * règle `setSectionVisibility` — contrôle de fidélité de la Preview, pas
 * une sauvegarde (la persistance réelle est `saveSectionVisibilityAction`).
 */
/** 05-R2-B — la publication simulée du pilote : offre, mise en service 06-F, issue. */
export interface PreviewPilotPublication {
  accessLevel: "avis" | "complet";
  premiumTerm: "active" | "inactive";
  republication?: PreviewPublication["republication"];
  /**
   * Chef 10, 10-B1 — « E · Le choix de l'offre » montrée dans le pilote
   * (`?offer=1`), avec le statut gratuit du compte simulé (`?free=used|expired`).
   */
  /** 10-C.1-C — `checkout` : bouton « choisir l'hommage complet » raccordé (simulé, jamais de Stripe). */
  offerChoice?: { free: "eligible" | "used" | "expired"; checkout?: boolean };
}

/**
 * 10-B1 — tarif FICTIF du pilote sans paiement (99 € TTC, recette 10-B1).
 * 10-C.2 : la source officielle est le registre tarifaire ; le pilote n'en
 * lit aucune (aucune base) et ne lit plus aucune variable d'environnement.
 */
const PILOT_COMPLETE_OFFER_PRICE_CENTS = 9_900;
/** 10-C.1-C — tarif du contrat (119 € TTC), fictif dans le pilote. */
const PILOT_CHECKOUT_PRICE_CENTS = 11_900;

function pilotPrice(amountMinor: number) {
  return { version: `pv:pilot-${amountMinor}`, amountMinor, currency: "EUR", taxIncluded: true, payment: "one_time" } as const;
}

const PILOT_FREE_STATUS = {
  eligible: { status: "window_open", windowUntil: "2999-01-01T00:00:00Z", activeFreeDrafts: 1, maxFreeDrafts: 3 },
  used: { status: "used", renewsAt: null, activeFreeDrafts: 1, maxFreeDrafts: 3 },
  expired: { status: "expired", renewsAt: null, activeFreeDrafts: 1, maxFreeDrafts: 3 },
} as const;

const DEMO = "/assets/contributions/v1/demo";
const DEMO_PHOTOS = [
  { src: `${DEMO}/photo-demo-jardin.webp`, width: 291, height: 270 },
  { src: `${DEMO}/photo-demo-jardin-paysage.webp`, width: 291, height: 218 },
  { src: `${DEMO}/photo-demo-jardin-portrait.webp`, width: 202, height: 270 },
];

/**
 * 05-R2-B — en mode publication seulement : les photographies du pilote
 * (`/pilot/a13-dynamic-polaroid`, jamais versionnées) sont remplacées par les
 * photographies de démonstration HERITAGE du dépôt, pour que la galerie, le
 * choix des six photos et le portrait se voient réellement.
 */
const resolvePublicationPilotMedia: MediaResolver = async (request) => {
  const original = await resolveFounderAtelierMedia(request);
  if (original === null) return null;
  if (request.purpose === "hero") return { mediaId: original.mediaId, readUrl: `${DEMO}/photo-demo-jardin-portrait.webp` };
  const index = Number.parseInt(request.mediaId.slice(0, 8), 10) - 1;
  const photo = DEMO_PHOTOS[(Number.isFinite(index) ? index : 0) % DEMO_PHOTOS.length];
  return { mediaId: original.mediaId, readUrl: photo.src, width: photo.width, height: photo.height };
};

export async function loadPreviewPilotAction(
  skinVariant: SkinVariant,
  language: Language,
  hidden: readonly string[] = [],
  videos = false,
  publication: PreviewPilotPublication | null = null,
  skin: Extract<Skin, "intemporel" | "epure"> = "intemporel",
  artisticUniverse: string | null = null,
  requestedSelection?: unknown,
): Promise<MemorialPreviewResult> {
  if (process.env.NODE_ENV === "production") return { status: "unavailable" };
  let content: MemorialContent = buildFounderAtelierContent();
  if (videos) content = withPilotVideos(content);
  for (const id of hidden) {
    if (!(SECTION_IDS as readonly string[]).includes(id)) continue;
    const next = setSectionVisibility(content, id as SectionId, false, skin);
    if (next.ok) content = next.content;
  }
  if (publication === null) {
    const assembled = await assembleMemorial(
      { skin, skinVariant, language, content, artisticUniverse },
      { resolveMedia: resolveFounderAtelierMedia },
    );
    return assembled.status === "assembled" ? { status: "ready", assembled } : { status: "unavailable" };
  }

  // 05-R2-B — le même calcul que loadMemorialPreviewAction : la projection
  // de publication pour ce niveau, l'aperçu qui en découle (avec la vidéo
  // « aperçu seulement » d'un avis) et la description de la publication.
  let preview = computePublicationPreview({ draft: content, accessLevel: publication.accessLevel, skin, requestedSelection });
  if (!preview.ok && requestedSelection !== undefined) {
    preview = computePublicationPreview({ draft: content, accessLevel: publication.accessLevel, skin });
  }
  if (!preview.ok) return { status: "unavailable" };
  const shown = builderPreviewContent({ draft: content, projection: preview.projection.content, accessLevel: publication.accessLevel });
  const assembled = markPreviewOnlySections(
    await assembleMemorial(
      { skin, skinVariant, language, content: shown.content, artisticUniverse },
      { resolveMedia: resolvePublicationPilotMedia },
    ),
    shown.previewOnlySections,
  );
  if (assembled.status !== "assembled") return { status: "unavailable" };

  const choices =
    preview.gallery.selection === undefined
      ? []
      : await Promise.all(
          preview.gallery.draftIds.map(async (mediaId) => {
            const resolved = await resolvePublicationPilotMedia({ mediaId, purpose: "gallery" });
            return { mediaId, readUrl: resolved?.readUrl ?? null };
          }),
        );
  const description: PreviewPublication = {
    revision: 1,
    accessLevel: publication.accessLevel,
    digest: preview.digest,
    gallery: {
      total: preview.gallery.draftIds.length,
      limit: preview.gallery.limit,
      selection: preview.gallery.selection,
      proposed: preview.gallery.proposed,
      choices,
    },
    premiumSections: preview.premiumSections,
    readiness: publication.republication === undefined ? "publishable" : "published",
    ...(publication.republication === undefined ? {} : { republication: publication.republication }),
    otherActiveFreeDrafts: 0,
    accountEmail: "famille@exemple.fr",
    ...(publication.accessLevel === "complet" ? { premiumTerm: publication.premiumTerm } : {}),
  };
  if (publication.offerChoice !== undefined) {
    const offerChoice = describeOfferChoice({
      enabled: true,
      accessLevel: publication.accessLevel,
      firstPublicationOffered: description.readiness === "publishable",
      freeStatus: PILOT_FREE_STATUS[publication.offerChoice.free],
      price: pilotPrice(publication.offerChoice.checkout === true ? PILOT_CHECKOUT_PRICE_CENTS : PILOT_COMPLETE_OFFER_PRICE_CENTS),
      ...(publication.offerChoice.checkout === true ? { acquisition: "checkout" as const } : {}),
      now: Date.now(),
    });
    if (offerChoice !== undefined) description.offerChoice = offerChoice;
  }
  return { status: "ready", assembled, publication: description };
}

/**
 * 05-R2-B — « Confirmer » du pilote : aucune écriture, l'issue demandée
 * (`email_unverified` montre la vérification de l'adresse, interface B).
 */
export async function publishPilotAction(outcome: PublishFromPreviewOutcome): Promise<PublishFromPreviewOutcome> {
  if (process.env.NODE_ENV === "production") return "failed";
  await new Promise((resolve) => setTimeout(resolve, outcome === "republished" ? 2_500 : 400));
  return outcome;
}

/**
 * VID-08 — l'hôte vidéo du pilote : les deux souvenirs « hébergés », lus
 * depuis un flux HLS LOCAL de test (`hlsBase`, par exemple un serveur
 * statique sur localhost). Aucun appel à Mux : ce n'est pas une validation
 * sur Mux, seulement du lecteur et de l'aperçu.
 */
export async function loadVideoHostingPilotAction(hlsBase: string): Promise<VideoHostingLoad> {
  if (process.env.NODE_ENV === "production") return { status: "unavailable" };
  const base = new URL(hlsBase);
  if (base.hostname !== "localhost" && base.hostname !== "127.0.0.1") return { status: "unavailable" };
  const expiresAt = new Date(Date.now() + 2 * 3_600_000).toISOString();
  return {
    status: "available",
    videos: PILOT_VIDEOS.map((video, index) => ({
      videoId: `00000000-0000-4000-8000-00000000000${index + 1}`,
      draftVideoId: video.id,
      state: "ready" as const,
      durationSeconds: video.durationSeconds,
      durationVerified: true,
      failure: null,
      uploadExpiresAt: null,
      playback: {
        hlsUrl: new URL(`souvenir-${index + 1}/index.m3u8`, base).toString(),
        posterUrl: new URL(`souvenir-${index + 1}/poster.jpg`, base).toString(),
        mp4Url: null,
        expiresAt,
      },
    })),
  };
}
