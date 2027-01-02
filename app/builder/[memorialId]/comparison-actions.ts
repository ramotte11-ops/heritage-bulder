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
import { readHero } from "@/lib/memorial/hero";
import { resolveSkinVariantRuntime } from "@/lib/memorial/skin-runtime";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import { builderPreviewContent, markPreviewOnlySections } from "@/lib/memorial/builder-preview-content";
import { createOwnerDraftBatchResolver } from "@/lib/memorial/assembly/owner-draft-batch-resolver";
import { ALBUM_LOT_SIZE } from "@/lib/memorial/gallery/album-lot-types";
import { computePublicationPreview } from "@/lib/memorial/publication-preview";
import { collectionChoicesKeepingUniverse } from "@/lib/memorial/artistic-choices";
import { effectiveVariant, isCollectionId } from "@/config/skins";
import type { MemorialPublicationSnapshot } from "@/lib/memorial/publish-memorial";
import type { MemorialPreviewResult } from "@/components/builder/preview/BuilderPreviewHost";

/**
 * 13-L2-E — « Voir avec l'autre collection », from the private Preview
 * only (arbitrage 5: an internal state of the private Preview, never a
 * public-route parameter).
 *
 * Read-only by construction: the same authorized, unlocked SAVED draft the
 * Preview assembles (`loadMemorialPreviewAction`), assembled once more
 * with the OTHER collection — and nothing else. No repository write, no
 * `publication` (so « Publier » can never act on a comparison), no change
 * to `memorials.skin` / `skin_variant`, to the published copy or to any
 * preference. The collection must be one the server offers this owner
 * (`builderCollectionChoices` — Épure is open to every family since the PO
 * decision of 2026-12-15) and differ from the stored one. Épure renders Light; Intemporel
 * the family's stored ambiance. A collection whose rubriques cannot all
 * be assembled yet simply answers `unavailable`.
 */
export async function loadMemorialComparisonAction(
  memorialId: string,
  collection: unknown,
): Promise<MemorialPreviewResult> {
  if (!isCollectionId(collection)) throw new Error("Comparison refused.");
  // 13-L6 R13 — les deux résolutions restent indépendantes (chacune rejoue la
  // session), mais ne s'attendent plus l'une l'autre.
  const [actor, access] = await Promise.all([getHeritageActor(), authorizeMemorialForRequest(memorialId)]);
  if (access.status !== "granted") throw new Error("Comparison refused.");

  const supabase = await createServerSupabaseClient();
  let snapshot: MemorialPublicationSnapshot | null;
  try {
    snapshot = await createSupabaseMemorialPublicationRepository(supabase).load(access.memorialId);
  } catch {
    return { status: "unavailable" };
  }
  if (snapshot === null || snapshot.language === null) return { status: "unavailable" };
  if (collection === snapshot.skin) return { status: "unavailable" };
  if (!collectionChoicesKeepingUniverse(snapshot.skin, snapshot.artisticUniverse, { ownerId: access.ownerId }).includes(collection)) {
    return { status: "unavailable" };
  }

  const content = snapshot.draft.content;
  if (!isPreviewUnlocked(resolveHeroFlowState(content, readHero(content)))) return { status: "unavailable" };

  const stored = resolveSkinVariantRuntime(snapshot.skinVariant);
  if (stored.status !== "resolved") return { status: "unavailable" };
  const skinVariant = effectiveVariant(collection, stored.variant);

  const preview = computePublicationPreview({ draft: content, accessLevel: snapshot.accessLevel, skin: collection, publishableSongId: null });
  if (!preview.ok) return { status: "unavailable" };

  // 13-L6 R11/R13 — un hommage déjà publié montre ses contributions RÉELLES
  // (lecture publique), lues en parallèle de l'assemblage.
  const contributionsRead = startPreviewContributions(snapshot, {
    publicReadReady: CONTRIBUTIONS_DEPOSIT_PUBLIC_READY,
    read: (slug) => loadPublicContributionsInitial(createPublicContributionReadDeps(), slug),
  });

  const resolveMedia = createOwnerDraftBatchResolver(createServerMediaEngineDeps(), actor, access.memorialId, {
    deferGalleryAfter: ALBUM_LOT_SIZE,
  });
  const shown = builderPreviewContent({
    draft: content,
    projection: preview.projection.content,
    accessLevel: snapshot.accessLevel,
  });
  const assembled = markPreviewOnlySections(
    await assembleMemorial(
      { skin: collection, artisticUniverse: snapshot.artisticUniverse, skinVariant, language: snapshot.language, content: shown.content },
      { resolveMedia },
    ),
    shown.previewOnlySections,
  );
  if (assembled.status !== "assembled") return { status: "unavailable" };
  const contributions = await contributionsRead.settle(assembled);
  return { status: "ready", assembled, ...(contributions === undefined ? {} : { contributions }) };
}
