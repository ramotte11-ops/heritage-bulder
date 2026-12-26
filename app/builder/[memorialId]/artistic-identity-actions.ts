"use server";

import { MemorialEditConflictError } from "@/lib/adapters/memorial-edit-repository";
import { createSupabaseMemorialEditRepository } from "@/lib/adapters/supabase/memorial-edit-repository";
import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import type { ConfigurationSaveResponse } from "@/lib/builder/draft-revision";
import { commitAuthorizedArtisticIdentity } from "@/lib/memorial/persist-edit";
import { artisticIdentityValues } from "@/lib/memorial/artistic-identity-values";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";

/**
 * 13-B.02 — the confirmation of an artistic choice, for the UX-H gallery. `expected` is `trial.stored`, `choice` the
 * `confirmable` answer of `resolveArtisticConfirmation`. Same contract as
 * `saveSkinAction`: re-authorized on every call, a concurrent change answers
 * `conflict`, any other refusal rejects.
 */
export async function saveArtisticIdentityAction(
  memorialId: string,
  expected: unknown,
  choice: unknown,
): Promise<ConfigurationSaveResponse> {
  const expectedValues = artisticIdentityValues(expected);
  const value = artisticIdentityValues(choice);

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
