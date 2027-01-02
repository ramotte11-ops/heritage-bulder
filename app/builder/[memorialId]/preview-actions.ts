"use server";

import { getHeritageActor, authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import { startPreviewContributions } from "@/lib/memorial/contributions/preview-contributions";
import { loadPublicContributionsInitial } from "@/lib/memorial/contributions/visitor-contributions";
import { createPublicContributionReadDeps } from "@/lib/memorial/contributions/server-contributions";
import { CONTRIBUTIONS_DEPOSIT_PUBLIC_READY } from "@/config/contributions-deposit-readiness";
import { createSupabaseMemorialPublicationRepository } from "@/lib/adapters/supabase/memorial-publication-repository";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import { resolveHeroFlowState } from "@/lib/builder/guided-flow/hero-step";
import { isPreviewUnlocked } from "@/lib/builder/guided-flow/preview-lock";
import { readGuidedFlowState } from "@/lib/builder/guided-flow/flow-state";
import { inspectHero, readHero } from "@/lib/memorial/hero";
import { resolveSkinVariantRuntime } from "@/lib/memorial/skin-runtime";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { builderPreviewContent, markPreviewOnlySections } from "@/lib/memorial/builder-preview-content";
import type { MediaResolver } from "@/lib/memorial/assembly/media-resolver";
import { createOwnerDraftBatchResolver } from "@/lib/memorial/assembly/owner-draft-batch-resolver";
import { ALBUM_LOT_SIZE } from "@/lib/memorial/gallery/album-lot-types";
import {
  computePublicationPreview,
  type PublicationPreviewComputation,
} from "@/lib/memorial/publication-preview";
import type { MemorialPublicationSnapshot } from "@/lib/memorial/publish-memorial";
import { heroPhotoUsable } from "@/lib/memorial/publish-from-preview";
import { isPublicSlugShape } from "@/lib/memorial/public/read-public-memorial";
import type { AccessLevel } from "@/config/access-levels";
import type {
  PreviewGalleryChoice,
  PreviewPublication,
  PublicationReadiness,
} from "@/lib/memorial/publication-preview-types";
import type { MemorialPreviewResult } from "@/components/builder/preview/BuilderPreviewHost";
import { SupabaseOwnerFreePublicationStatusRepository } from "@/lib/adapters/supabase/owner-free-publication-status-repository";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { readPremiumTermActivation, type PremiumTermActivation } from "@/lib/adapters/supabase/premium-term-activation";
import { planRepublication, type RepublicationPlan } from "@/lib/memorial/republication";
import { readRepublicationBasis } from "@/lib/memorial/server-republication";
import { readPublicationSong } from "@/lib/memorial/music/server-songs";
import { readMuxHostingConfig } from "@/lib/memorial/video/hosting/mux-config";
import type { OwnerFreePublicationStatus } from "@/lib/adapters/owner-free-publication-status-repository";
import { describeFreeUnavailable, describeOfferChoice, isOfferChoiceEnabled } from "@/lib/memorial/offer/offer-choice";
import { completeOfferAvailability } from "@/lib/commerce/family/runtime";

/**
 * Étape 3 — the Builder's private Preview, re-read on the server each time
 * it opens.
 *
 * QG 008 Lot 3 — « Publier » publishes the publication projection
 * (lib/memorial/publication-preview.ts) for the access level stored in the
 * database — never the raw draft — read through the same repository the
 * publication uses, so that both compute the same fingerprint from the same
 * inputs. `requestedSelection` is the family's gallery choice for an `avis`
 * with more than six photos: untrusted, revalidated by the publication
 * policy, and replaced by the default proposal (the first six) when it is
 * not acceptable. It decides what is published, never what is previewed.
 *
 * The Preview assembles that projection as `builderPreviewContent` extends it
 * (lib/memorial/builder-preview-content.ts) — the projection, its fingerprint
 * and the selection are computed BEFORE and never changed: for a free
 * tribute, the prepared video (VID-15, « aperçu seulement ») and, beyond six
 * photographs, the WHOLE prepared gallery in the Builder's order (Chef 10,
 * lot 10-A: preparing and previewing never depend on the commercial limits
 * of publication).
 *
 * Read-only: nothing is saved, reconciled or revalidated here. Media are
 * resolved through the Owner/draft resolver (owner-only signed URLs).
 */
export async function loadMemorialPreviewAction(
  memorialId: string,
  requestedSelection?: unknown,
): Promise<MemorialPreviewResult> {
  // 13-L6 R13 — les deux résolutions restent indépendantes (chacune rejoue la
  // session), mais ne s'attendent plus l'une l'autre.
  const [actor, access] = await Promise.all([getHeritageActor(), authorizeMemorialForRequest(memorialId)]);
  if (access.status !== "granted") {
    // Same deliberate opacity as saveDraftAction's refusal.
    throw new Error("Preview refused.");
  }

  const supabase = await createServerSupabaseClient();
  let snapshot: MemorialPublicationSnapshot | null;
  try {
    snapshot = await createSupabaseMemorialPublicationRepository(supabase).load(access.memorialId);
  } catch {
    return { status: "unavailable" };
  }
  if (snapshot === null) return { status: "unavailable" };
  if (snapshot.language === null) return { status: "locked" };

  const content = snapshot.draft.content;
  const firstPublication = snapshot.status === "draft" && snapshot.firstPublishedAt === null;
  if (!isPreviewUnlocked(resolveHeroFlowState(content, readHero(content)))) {
    // QG 008 Lot 3 (E1): a draft whose main photo was removed says why.
    return firstPublication && heroPhotoMissing(content) ? { status: "hero_photo_required" } : { status: "locked" };
  }

  // 13-L6 R11/R13 — un hommage déjà publié montre ses contributions RÉELLES
  // (lecture publique), lues en parallèle de l'assemblage.
  const contributionsRead = startPreviewContributions(snapshot, {
    publicReadReady: CONTRIBUTIONS_DEPOSIT_PUBLIC_READY,
    read: (slug) => loadPublicContributionsInitial(createPublicContributionReadDeps(), slug),
  });

  // `skin_variant` is not re-validated at the repository boundary.
  const variant = resolveSkinVariantRuntime(snapshot.skinVariant);
  if (variant.status !== "resolved") return { status: "unavailable" };

  const alreadyPublished = snapshot.status === "published" && snapshot.firstPublishedAt !== null;
  let republication: RepublicationPlan | null = null;
  // 07-MUSIQUE — la chanson préparée, confirmée par la base : publiée en
  // offre complète, seulement gardée en offre gratuite.
  let song: Awaited<ReturnType<typeof readPublicationSong>>;
  try {
    song = await readPublicationSong(createServiceRoleSupabaseClient, { memorialId: access.memorialId, ownerId: access.ownerId, draft: content });
  } catch {
    return { status: "unavailable" };
  }
  if (alreadyPublished) {
    try {
      const basis = await readRepublicationBasis(createServiceRoleSupabaseClient(), access.memorialId, access.ownerId);
      if (basis && basis.revision === snapshot.draft.revision && basis.accessLevel === snapshot.accessLevel &&
          basis.skin === snapshot.skin &&
          (basis.artisticUniverse ?? null) === (snapshot.artisticUniverse ?? null) && basis.skinVariant === snapshot.skinVariant && basis.language === snapshot.language) {
        const videoPlaybackAvailable = readMuxHostingConfig().status === "configured";
        republication = planRepublication(basis, requestedSelection, videoPlaybackAvailable, song.id) ??
          (requestedSelection === undefined ? null : planRepublication(basis, undefined, videoPlaybackAvailable, song.id));
      }
    } catch {
      // The private preview remains usable before the 08-C migration is present.
    }
  }
  let preview = republication?.preview ?? computePublicationPreview({
    draft: content,
    accessLevel: snapshot.accessLevel,
    skin: snapshot.skin,
    artisticUniverse: snapshot.artisticUniverse,
    requestedSelection,
    publishableSongId: song.id,
  });
  if (!preview.ok && requestedSelection !== undefined) {
    preview = computePublicationPreview({ draft: content, accessLevel: snapshot.accessLevel, skin: snapshot.skin, artisticUniverse: snapshot.artisticUniverse, publishableSongId: song.id });
  }
  if (!preview.ok) return { status: "unavailable" };

  // 10-B3-B — one grouped signature; Album photographs beyond the first lot are signed on approach.
  const resolveMedia = createOwnerDraftBatchResolver(createServerMediaEngineDeps(), actor, access.memorialId, { deferGalleryAfter: ALBUM_LOT_SIZE });
  // VID-15 / 10-A — l'aperçu assemble une projection DISTINCTE de celle
  // publiée : en offre gratuite, la rubrique vidéo préparée y est montrée,
  // marquée « aperçu seulement », et la galerie préparée y est entière (les
  // six premières photographies sur la scène, toutes dans l'album). La
  // projection de publication (`preview`), sa sélection, son empreinte et la
  // publication elle-même restent inchangées.
  const shown = builderPreviewContent({
    draft: content,
    projection: republication?.content ?? preview.projection.content,
    accessLevel: snapshot.accessLevel,
  });
  const assembledForPreview = await assembleMemorial(
    {
      skin: snapshot.skin,
      artisticUniverse: snapshot.artisticUniverse,
      skinVariant: variant.variant,
      language: snapshot.language,
      content: shown.content,
    },
    { resolveMedia },
  );
  const assembled = markPreviewOnlySections(assembledForPreview, shown.previewOnlySections);
  if (assembled.status !== "assembled") {
    // QG 008 Lot 3 (E1): the Hero requires its main photo, resolved READY
    // for this owner. When that is what failed, say so — never a vague
    // « réessayez » for something only the family can fix. Read-only: the
    // draft (which may be saved without a photo) is not touched.
    const heroMediaFailed = assembled.failures.some(
      (failure) => failure.sectionId === "hero" && failure.reason === "mediaUnavailable",
    );
    if (firstPublication && heroMediaFailed && !(await heroPhotoUsable(preview.projection.content, resolveMedia))) {
      return { status: "hero_photo_required" };
    }
    return { status: "unavailable" };
  }

  let otherActiveFreeDrafts = 0;
  let freeStatus: OwnerFreePublicationStatus = { status: "unknown" };
  if (snapshot.accessLevel === "avis" && snapshot.firstPublishedAt === null) {
    try {
      const accountStatus = await new SupabaseOwnerFreePublicationStatusRepository(
        createServiceRoleSupabaseClient(),
      ).read(access.ownerId);
      if (accountStatus.status === "unknown") return { status: "unavailable" };
      otherActiveFreeDrafts = Math.max(0, accountStatus.activeFreeDrafts - 1);
      freeStatus = accountStatus;
    } catch {
      // Do not offer a first free publication without the required account
      // warning when the account-wide read could not be established.
      return { status: "unavailable" };
    }
  }

  // 05-R2-B — display only: the address a verification code would go to,
  // and whether the 06-F term is in service (read-only probe, fail closed).
  const accountEmail = firstPublication || alreadyPublished ? (actor.identity?.email ?? null) : null;
  const premiumTerm: PremiumTermActivation | undefined =
    snapshot.accessLevel === "complet" && firstPublication
      ? await readPremiumTermActivation(supabase, access.memorialId)
      : undefined;

  const described = await describePublication(snapshot, preview, resolveMedia, otherActiveFreeDrafts);
  // Chef 10, 10-B1 — « E · Le choix de l'offre », derrière son activation
  // (désactivée par défaut). Affichage seulement : aucun droit n'en découle.
  // 10-C.1-C — le tarif et la possibilité d'achat viennent d'une seule
  // source serveur, celle du Checkout (lib/commerce/family/runtime.ts).
  // 10-C.2 — depuis le registre tarifaire, pour CETTE famille et CET hommage.
  const availability = await completeOfferAvailability(access.ownerId, access.memorialId);
  const offerChoice = describeOfferChoice({
    enabled: isOfferChoiceEnabled(),
    accessLevel: snapshot.accessLevel,
    firstPublicationOffered: described.readiness === "publishable",
    freeStatus,
    price: availability.price,
    acquisition: availability.acquisition,
    now: Date.now(),
  });

  // UX-G — la famille en est informée avant de confirmer, portes ouvertes ou non.
  const freeUnavailable = describeFreeUnavailable({
    accessLevel: snapshot.accessLevel,
    firstPublicationOffered: described.readiness === "publishable",
    freeStatus,
    now: Date.now(),
  });

  const contributions = await contributionsRead.settle(assembled);
  return {
    status: "ready",
    assembled,
    ...(contributions === undefined ? {} : { contributions }),
    publication: {
      ...described,
      accountEmail,
      ...(republication === null ? {} : { republication: republication.state, digest: republication.digest }),
      ...(premiumTerm === undefined ? {} : { premiumTerm }),
      ...(offerChoice === undefined ? {} : { offerChoice }),
      ...(freeUnavailable === undefined ? {} : { freeUnavailable }),
      ...(song.id === null || song.suspended ? {} : { music: snapshot.accessLevel === "complet" ? "published" as const : "reserved" as const }),
    },
  };
}

async function describePublication(
  snapshot: MemorialPublicationSnapshot,
  preview: Extract<PublicationPreviewComputation, { ok: true }>,
  resolveMedia: MediaResolver,
  otherActiveFreeDrafts: number,
): Promise<PreviewPublication> {
  // The Preview only reaches this point once assembleMemorial assembled the
  // Hero — which requires its main photo, resolved for this owner — so a
  // draft shown here is publishable (« Publier » re-checks it server-side,
  // then the database does: hero_photo_required / HD422).
  let readiness: PublicationReadiness = "unavailable";
  if (snapshot.status === "draft" && snapshot.firstPublishedAt === null) {
    readiness = "publishable";
  } else if (snapshot.status === "published" && snapshot.firstPublishedAt !== null) {
    readiness = "published";
  }

  const choices: PreviewGalleryChoice[] = [];
  if (preview.gallery.selection !== undefined) {
    for (const mediaId of preview.gallery.draftIds) {
      let readUrl: string | null = null;
      try {
        const resolved = await resolveMedia({ mediaId, purpose: "gallery" });
        readUrl = resolved !== null && resolved.mediaId === mediaId ? resolved.readUrl : null;
      } catch {
        readUrl = null;
      }
      choices.push({ mediaId, readUrl });
    }
  }

  return {
    revision: snapshot.draft.revision,
    // computePublicationPreview succeeded, so the policy accepted the level.
    accessLevel: snapshot.accessLevel as AccessLevel,
    digest: preview.digest,
    gallery: {
      total: preview.gallery.draftIds.length,
      limit: preview.gallery.limit,
      selection: preview.gallery.selection,
      proposed: preview.gallery.proposed,
      choices,
    },
    premiumSections: preview.premiumSections,
    readiness,
    otherActiveFreeDrafts,
    // T2-UX (UX-10) — display only: the address the success screen offers.
    ...(readiness === "published" && isPublicSlugShape(snapshot.slug) ? { publicSlug: snapshot.slug } : {}),
  };
}

/** The family had already reached the Preview (T08 recorded as completed)
 * and the Hero, still well-formed, no longer carries a main photo. Before
 * T08 was ever completed the Preview simply stays `locked`. */
function heroPhotoMissing(content: MemorialPublicationSnapshot["draft"]["content"]): boolean {
  if (readGuidedFlowState(content).T08?.status !== "completed") return false;
  const read = inspectHero(content);
  return read.status === "valid" && read.hero.photo === null;
}
