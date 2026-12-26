"use server";

import { MemorialEditConflictError } from "@/lib/adapters/memorial-edit-repository";
import { createSupabaseMemorialEditRepository } from "@/lib/adapters/supabase/memorial-edit-repository";
import { authorizeMemorialForRequest, getHeritageActor } from "@/lib/auth/heritage-session";
import { artisticIdentityOf, storedArtisticIdentity } from "@/config/artistic-catalogue";
import { COLLECTIONS, isCollectionId } from "@/config/skins";
import { commitPageE, readHeroForEditing, writeHeroCollectionCrop } from "@/lib/builder/guided-flow/hero-step";
import { resolveHeroCropStepData } from "@/lib/builder/guided-flow/resolve-hero-crop-step";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import type { ArtisticConfirmRequest, ArtisticConfirmResult, ArtisticTrialData } from "@/lib/memorial/artistic-trial-port";
import { changedMemorialContentMutations } from "@/lib/memorial/edit-mutations";
import { readHeroCollectionCrop } from "@/lib/memorial/hero";
import { EPURE_DEFAULT_HERO_CROP } from "@/lib/memorial/hero-crop-geometry";
import { commitAuthorizedDraftEdit } from "@/lib/memorial/persist-edit";
import { resolveSkinVariantRuntime } from "@/lib/memorial/skin-runtime";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import type { MemorialContent } from "@/types/memorial";
import { saveArtisticIdentityAction } from "./artistic-identity-actions";

/**
 * UX-H — what a trial shows: the tribute as stored now, its photo through a
 * fresh signed URL. Read-only. `null`: no photo to show, or a tribute whose
 * style is outside the catalogue.
 */
export async function loadArtisticTrialAction(memorialId: string): Promise<ArtisticTrialData | null> {
  const [actor, access] = await Promise.all([getHeritageActor(), authorizeMemorialForRequest(memorialId)]);
  if (access.status !== "granted") throw new Error("Artistic trial refused.");

  const snapshot = await createSupabaseMemorialEditRepository(await createServerSupabaseClient()).load(access.memorialId);
  const identity = snapshot === null ? null : artisticIdentityOf(snapshot.skin, snapshot.artisticUniverse);
  if (snapshot === null || identity === null) return null;
  const variant = resolveSkinVariantRuntime(snapshot.skinVariant);
  const read = readHeroForEditing(snapshot.draft.content);
  if (variant.status !== "resolved" || read.status !== "ready") return null;

  const photo = await resolveHeroCropStepData(
    { mediaEngine: createServerMediaEngineDeps() },
    actor,
    access.memorialId,
    snapshot.draft.content,
  );
  if (photo === null) return null;
  return {
    stored: { ...storedArtisticIdentity(identity), skinVariant: variant.variant },
    revision: snapshot.draft.revision,
    hero: read.hero,
    photoUrl: photo.readUrl,
    crops: {
      intemporel: readHeroCollectionCrop(read.hero, "intemporel"),
      epure: readHeroCollectionCrop(read.hero, "epure"),
    },
  };
}

/**
 * UX-H — « Choisir cette création », the one write of a trial.
 *
 * The identity goes through 13-B.02's own confirmation, unchanged. Framings
 * adjusted during the trial and, from the first reveal, T08 are content: they
 * are prepared and checked BEFORE the identity is written, and committed under
 * the draft's revision right after it. If that second write does not go
 * through, the identity is put back. These are two transactions: only one SQL
 * function could make them one (docs/chef13-a-ux-h-confirmation-atomique.md).
 */
export async function confirmArtisticTrialAction(
  memorialId: string,
  request: ArtisticConfirmRequest,
  expectedRevision: number,
): Promise<ArtisticConfirmResult> {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error("Unsupported draft revision.");
  const { expected, choice, completesReveal } = request;
  const { intemporel = null, epure = null } = request.crops ?? {};
  // Without content to write, the draft and its revision are none of its business.
  const nothingMore = { status: "saved", updatedAt: new Date().toISOString(), revision: expectedRevision } as const;

  if (completesReveal !== true && intemporel === null && epure === null) {
    const saved = await saveArtisticIdentityAction(memorialId, expected, choice);
    return saved.status === "saved" ? nothingMore : { status: "conflict", on: "identity" };
  }

  const [actor, access] = await Promise.all([getHeritageActor(), authorizeMemorialForRequest(memorialId)]);
  if (access.status !== "granted") throw new Error("Artistic trial refused.");
  const repository = createSupabaseMemorialEditRepository(await createServerSupabaseClient());
  const snapshot = await repository.load(access.memorialId);
  if (snapshot === null) throw new Error("Artistic trial refused.");
  if (snapshot.draft.revision !== expectedRevision) return { status: "conflict", on: "draft" };

  let content = snapshot.draft.content;
  const frame = (result: ReturnType<typeof writeHeroCollectionCrop>) => {
    if (!result.ok) throw new Error("Artistic trial refused: photo.");
    content = result.content;
  };
  if (intemporel !== null) frame(writeHeroCollectionCrop(content, "intemporel", intemporel));
  if (epure !== null) frame(writeHeroCollectionCrop(content, "epure", epure));
  else if (completesReveal && isCollectionId(choice.skin) && COLLECTIONS[choice.skin].family === "epure") {
    // Épure confirmed without a framing of its own: its prepositioning is recorded (13-L2).
    const read = readHeroForEditing(content);
    if (read.status === "ready" && readHeroCollectionCrop(read.hero, "epure") === null) {
      frame(writeHeroCollectionCrop(content, "epure", EPURE_DEFAULT_HERO_CROP));
    }
  }
  if (completesReveal) content = await completeReveal(actor, access.memorialId, content);

  const mutations = changedMemorialContentMutations(snapshot.draft.content, content);
  const saved = await saveArtisticIdentityAction(memorialId, expected, choice);
  if (saved.status === "conflict") return { status: "conflict", on: "identity" };
  if (mutations.length === 0) return nothingMore;

  try {
    const written = await commitAuthorizedDraftEdit({
      repository,
      access,
      snapshot,
      expectedRevision,
      content,
      operation: "content.saved",
      mutations,
    });
    return { status: "saved", ...written };
  } catch (error) {
    // Never « nothing is saved » when the style could not be put back: the
    // refusal alone makes the screen read what is stored before saying so.
    const restored = await saveArtisticIdentityAction(memorialId, choice, expected).catch(() => null);
    if (restored?.status !== "saved") throw new Error("Artistic trial interrupted: stored style unverified.");
    if (error instanceof MemorialEditConflictError) return { status: "conflict", on: "draft" };
    throw error;
  }
}

/** T08, exactly as its own screen completes it: the photo is checked again. */
async function completeReveal(
  actor: Awaited<ReturnType<typeof getHeritageActor>>,
  memorialId: string,
  content: MemorialContent,
): Promise<MemorialContent> {
  const photo = await resolveHeroCropStepData({ mediaEngine: createServerMediaEngineDeps() }, actor, memorialId, content);
  const committed = commitPageE(content, photo?.media ?? null);
  if (!committed.ok) throw new Error("Artistic trial refused: reveal.");
  return committed.content;
}
