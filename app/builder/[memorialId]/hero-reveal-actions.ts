"use server";

import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import { MemorialEditConflictError } from "@/lib/adapters/memorial-edit-repository";
import { createSupabaseMemorialEditRepository } from "@/lib/adapters/supabase/memorial-edit-repository";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { resolveSkinVariantRuntime } from "@/lib/memorial/skin-runtime";
import { changedConfigurationMutation } from "@/lib/memorial/edit-mutations";
import { commitAuthorizedConfigurationEdit } from "@/lib/memorial/persist-edit";
import type { ConfigurationSaveResponse } from "@/lib/builder/draft-revision";
import { isCollectionId } from "@/config/skins";

/**
 * Mission 035 (QG-authorized, section 18 audit) — T08's one write onto
 * `memorials`: the family's confirmed Light/Dark ambiance.
 *
 * Kept in its OWN file rather than folded into `./actions.ts` for one
 * concrete reason, not just tidiness: `actions.ts`'s former
 * `saveEditorialContextAction` guard (removed with T02 in B02-L2) asserted that file's source contains
 * no mention of a skin at all, so that a context/skin coupling could
 * never sneak back in unnoticed. Adding this action there would trip
 * that guard on the word "skin" alone, for a reason that has nothing to
 * do with what it actually protects. `media-actions.ts` already
 * established the precedent that one Server Action file per Guided Flow
 * concern is normal in this route — this is that same pattern, once
 * more, for T08.
 *
 * ## Same shape, same rules as `saveLanguageAction`
 *
 * Re-authorized on EVERY call (never once at render time, never trusting
 * a decision an earlier render made), the id used is `access.memorialId`
 * (the verified one, never the raw argument), the lifecycle is re-read
 * server-side, and Security V1 is applied before the atomic write. A
 * refusal REJECTS — never a fabricated success. `skinVariant` arrives as a plain `string`
 * and is re-validated here (`resolveSkinVariantRuntime` — the ONE place
 * a raw value becomes a checked `SkinVariant`, lib/memorial/skin-runtime.ts)
 * before anything else runs: a Server Action's argument crosses a
 * network boundary and must never be trusted just because today's one
 * client happens to only ever send `"light"`/`"dark"`.
 *
 * ## Why this never also writes T08's own `StepRecord`
 *
 * Mission 035 section 6's durable ordering — persist `skin_variant`
 * FIRST, wait for that to actually succeed, only THEN mark T08 completed
 * — is composed by the CALLER (`HeroRevealStep.tsx`), not fused into one
 * action here: this action's only job is the `memorials` write, exactly
 * mirroring how `commitPageC`/`commitPageD` (the content-side writes)
 * are already separate from the generic `saveDraftAction` that actually
 * persists them. `HeroRevealStep` awaits this action, and only calls
 * `commitPageE` (lib/builder/guided-flow/hero-step.ts) + `saveDraftAction`
 * once it resolves — never before, and never if it rejects.
 *
 * The published snapshot retains its own ambiance until the family
 * confirms republication.
 */
export async function saveSkinVariantAction(
  memorialId: string,
  expectedSkinVariant: string,
  skinVariant: string,
): Promise<ConfigurationSaveResponse> {
  const expected = resolveSkinVariantRuntime(expectedSkinVariant);
  if (expected.status !== "resolved") {
    throw new Error("Unsupported expected skin variant.");
  }
  const resolved = resolveSkinVariantRuntime(skinVariant);
  if (resolved.status !== "resolved") {
    throw new Error("Unsupported skin variant.");
  }

  const access = await authorizeMemorialForRequest(memorialId);

  if (access.status !== "granted") {
    // Deliberately opaque and deliberately a rejection — the same
    // collapsed denial every other Guided Flow write in this route
    // already uses (see actions.ts's own docstring).
    throw new Error("Hero ambiance save refused.");
  }

  const supabase = await createServerSupabaseClient();
  const editRepository = createSupabaseMemorialEditRepository(supabase);
  const snapshot = await editRepository.load(access.memorialId);
  if (snapshot === null) throw new Error("Hero ambiance save refused.");

  try {
    await commitAuthorizedConfigurationEdit({
      repository: editRepository,
      access,
      snapshot,
      target: "skinVariant",
      expectedValue: expected.variant,
      value: resolved.variant,
      mutations: changedConfigurationMutation("skinVariant", snapshot.skinVariant, resolved.variant),
    });
    return { status: "saved" };
  } catch (error) {
    if (
      error instanceof MemorialEditConflictError ||
      (typeof error === "object" && error !== null && "code" in error && error.code === "MEMORIAL_EDIT_CONFLICT")
    ) {
      return { status: "conflict" };
    }
    throw error;
  }
}

/**
 * 13-L2 — T08's collection choice (Intemporel / Épure), the configuration
 * write the 13-L1 foundation prepared (`commitAuthorizedConfigurationEdit`
 * target `"skin"`, SQL D-B4). Same contract as `saveSkinVariantAction`:
 * re-authorized on every call, both values re-validated here, the
 * availability of a NEW collection decided by `canUseCollection` on the
 * server (never by the client), a refusal rejects, a concurrent change
 * answers `conflict`.
 *
 * Only the collection is written: the Intemporel ambiance stored in
 * `skin_variant` is kept untouched while Épure is chosen (Épure renders
 * Light whatever is stored — `effectiveLook`), so coming back to
 * Intemporel restores the family's own ambiance. The published copy keeps
 * its collection until a voluntary republication.
 */
export async function saveSkinAction(
  memorialId: string,
  expectedSkin: string,
  skin: string,
): Promise<ConfigurationSaveResponse> {
  if (!isCollectionId(expectedSkin)) throw new Error("Unsupported expected collection.");
  if (!isCollectionId(skin)) throw new Error("Unsupported collection.");

  const access = await authorizeMemorialForRequest(memorialId);
  if (access.status !== "granted") throw new Error("Hero collection save refused.");

  const supabase = await createServerSupabaseClient();
  const editRepository = createSupabaseMemorialEditRepository(supabase);
  const snapshot = await editRepository.load(access.memorialId);
  if (snapshot === null) throw new Error("Hero collection save refused.");

  try {
    await commitAuthorizedConfigurationEdit({
      repository: editRepository,
      access,
      snapshot,
      target: "skin",
      expectedValue: expectedSkin,
      value: skin,
      mutations: changedConfigurationMutation("skin", snapshot.skin, skin),
    });
    return { status: "saved" };
  } catch (error) {
    if (
      error instanceof MemorialEditConflictError ||
      (typeof error === "object" && error !== null && "code" in error && error.code === "MEMORIAL_EDIT_CONFLICT")
    ) {
      return { status: "conflict" };
    }
    throw error;
  }
}
