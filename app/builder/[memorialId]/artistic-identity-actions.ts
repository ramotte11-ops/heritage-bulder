"use server";

import { isStoredUniverse } from "@/config/artistic-catalogue";
import { isCollectionId } from "@/config/skins";
import { MemorialEditConflictError, type ArtisticIdentityValues } from "@/lib/adapters/memorial-edit-repository";
import { createSupabaseMemorialEditRepository } from "@/lib/adapters/supabase/memorial-edit-repository";
import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import type { ConfigurationSaveResponse } from "@/lib/builder/draft-revision";
import { commitAuthorizedArtisticIdentity } from "@/lib/memorial/persist-edit";
import { resolveSkinVariantRuntime } from "@/lib/memorial/skin-runtime";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";

/** Both arguments cross the network: every value is re-validated, and only
 * these three fields are ever read. */
function identityValues(raw: unknown): ArtisticIdentityValues {
  const { skin, artisticUniverse, skinVariant } = (raw ?? {}) as Record<string, unknown>;
  const variant = resolveSkinVariantRuntime(skinVariant);
  if (!isCollectionId(skin) || (artisticUniverse !== null && !isStoredUniverse(artisticUniverse)) || variant.status !== "resolved") {
    throw new Error("Unsupported artistic identity.");
  }
  return { skin, artisticUniverse, skinVariant: variant.variant };
}

/**
 * 13-B.02 — the confirmation of an artistic choice, for the UX-H gallery (no
 * screen calls it yet). `expected` is `trial.stored`, `choice` the
 * `confirmable` answer of `resolveArtisticConfirmation`. Same contract as
 * `saveSkinAction`: re-authorized on every call, a concurrent change answers
 * `conflict`, any other refusal rejects.
 */
export async function saveArtisticIdentityAction(
  memorialId: string,
  expected: unknown,
  choice: unknown,
): Promise<ConfigurationSaveResponse> {
  const expectedValues = identityValues(expected);
  const value = identityValues(choice);

  const access = await authorizeMemorialForRequest(memorialId);
  if (access.status !== "granted") throw new Error("Artistic identity save refused.");

  const repository = createSupabaseMemorialEditRepository(await createServerSupabaseClient());
  const snapshot = await repository.load(access.memorialId);
  if (snapshot === null) throw new Error("Artistic identity save refused.");

  try {
    await commitAuthorizedArtisticIdentity({ repository, access, snapshot, expected: expectedValues, value });
    return { status: "saved" };
  } catch (error) {
    if (error instanceof MemorialEditConflictError) return { status: "conflict" };
    throw error;
  }
}
