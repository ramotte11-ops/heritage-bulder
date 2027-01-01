import type { MemorialOwnershipRepository } from "@/lib/adapters/memorial-ownership-repository";
import { SupabaseMemorialOwnershipRepository } from "@/lib/adapters/supabase/memorial-ownership-repository";
import { createSupabaseMemorialPublicationRepository } from "@/lib/adapters/supabase/memorial-publication-repository";
import { authorizeMemorialAccess } from "@/lib/auth/memorial-access";
import { getHeritageActor } from "@/lib/auth/heritage-session";
import type { HeritageActor } from "@/lib/auth/heritage-actor";
import { createOwnerDraftBatchResolver } from "@/lib/memorial/assembly/owner-draft-batch-resolver";
import type { MediaResolver } from "@/lib/memorial/assembly/media-resolver";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { createEmailVerificationStore } from "@/lib/auth/email-verification";
import { premiumJournalGate } from "@/lib/premium-journal/runtime";
import { journalPublicationTerm } from "@/lib/premium-journal/wiring";
import type { MemorialContent } from "@/types/memorial";
import { readPublicationSong } from "./music/server-songs";
import { supabasePremiumReadModel } from "@/lib/premium-journal/supabase-read-model";
import {
  publishMemorial,
  type MemorialPublicationRepository,
  type PublishMemorialResult,
} from "./publish-memorial";
import {
  publishFromPreview,
  type MemorialFirstPublicationRepository,
  type PublishFromPreviewResult,
} from "./publish-from-preview";

export interface AuthorizedPublicationDeps {
  memorialOwnershipRepository: MemorialOwnershipRepository;
  publicationRepository: MemorialPublicationRepository;
  resolveMedia: MediaResolver;
}

/** Pure request-boundary core: ownership comes only from the resolved actor. */
export async function authorizeAndPublishMemorial(
  deps: AuthorizedPublicationDeps,
  actor: HeritageActor,
  input: { memorialId: string; expectedRevision: number; gallerySelection?: unknown },
): Promise<PublishMemorialResult> {
  const access = await authorizeMemorialAccess(
    { memorialOwnershipRepository: deps.memorialOwnershipRepository },
    actor,
    input.memorialId,
  );
  if (access.status !== "granted") return { ok: false, code: "not_found_or_forbidden" };

  return publishMemorial(
    { repository: deps.publicationRepository, resolveMedia: deps.resolveMedia },
    {
      memorialId: access.memorialId,
      ownerId: access.ownerId,
      expectedRevision: input.expectedRevision,
      gallerySelection: input.gallerySelection,
    },
  );
}

/**
 * Internal server foundation only. This file is not a Server Action and is
 * intentionally not imported by any route or client-facing component.
 */
export async function publishMemorialForCurrentOwner(
  memorialId: string,
  expectedRevision: number,
  gallerySelection?: unknown,
): Promise<PublishMemorialResult> {
  const actor = await getHeritageActor();
  const mediaEngine = createServerMediaEngineDeps();
  const readClient = await createServerSupabaseClient();

  return authorizeAndPublishMemorial(
    {
      memorialOwnershipRepository: new SupabaseMemorialOwnershipRepository(
        createServiceRoleSupabaseClient(),
      ),
      publicationRepository: createSupabaseMemorialPublicationRepository(readClient),
      // 10-B3-A+B-R1 — one ownership proof, one read of the memorial's ready
      // media, ONE grouped signature (Storage still proves every object
      // exists), ownership proven again. Validation only: the signature is
      // never an authorization — the transactional commit decides.
      resolveMedia: createOwnerDraftBatchResolver(mediaEngine, actor, memorialId),
    },
    actor,
    { memorialId, expectedRevision, gallerySelection },
  );
}

/**
 * QG 008 Lot 3 — « Publier » from the private preview, for the owner of
 * the memorial only. The identity comes from the server session; the
 * revision, fingerprint and gallery choice from the preview are untrusted
 * and re-checked by publishFromPreview against the stored draft.
 */
export async function authorizeAndPublishFromPreview(
  deps: {
    memorialOwnershipRepository: MemorialOwnershipRepository;
    publicationRepository: MemorialFirstPublicationRepository;
    resolveMedia: MediaResolver;
    /** QG 004-B — HERITAGE's proof of the owner's current address. */
    isOwnerEmailVerified?: (ownerId: string) => Promise<boolean>;
    /** 07-MUSIQUE — the draft's song, confirmed usable by the database. */
    readPublicationSong?: (scope: { memorialId: string; ownerId: string; draft: MemorialContent }) => Promise<{ id: string | null }>;
  },
  actor: HeritageActor,
  input: { memorialId: string; expectedRevision: number; expectedDigest: string; gallerySelection?: unknown },
): Promise<PublishFromPreviewResult> {
  // QG 008 Lot 3 — no session at all is not the same as « not yours »:
  // the family is told to sign in again only when signing in can help.
  if (actor.audience === "visitor") return { ok: false, code: "signed_out" };
  const access = await authorizeMemorialAccess(
    { memorialOwnershipRepository: deps.memorialOwnershipRepository },
    actor,
    input.memorialId,
  );
  if (access.status !== "granted") return { ok: false, code: "not_found_or_forbidden" };
  const { memorialId, ownerId } = access;
  const readSong = deps.readPublicationSong;
  return publishFromPreview(
    {
      repository: deps.publicationRepository, resolveMedia: deps.resolveMedia, isOwnerEmailVerified: deps.isOwnerEmailVerified,
      publishableSong: readSong && (async (draft) => (await readSong({ memorialId, ownerId, draft })).id),
    },
    {
      memorialId: access.memorialId,
      ownerId: access.ownerId,
      expectedRevision: input.expectedRevision,
      expectedDigest: input.expectedDigest,
      gallerySelection: input.gallerySelection,
    },
  );
}

export async function publishFromPreviewForCurrentOwner(
  memorialId: string,
  expectedRevision: number,
  expectedDigest: string,
  gallerySelection?: unknown,
): Promise<PublishFromPreviewResult> {
  const actor = await getHeritageActor();
  const mediaEngine = createServerMediaEngineDeps();
  const readClient = await createServerSupabaseClient();
  const result = await authorizeAndPublishFromPreview(
    {
      memorialOwnershipRepository: new SupabaseMemorialOwnershipRepository(
        createServiceRoleSupabaseClient(),
      ),
      publicationRepository: createSupabaseMemorialPublicationRepository(readClient),
      // 10-B3-A+B-R1 — one ownership proof, one read of the memorial's ready
      // media, ONE grouped signature (Storage still proves every object
      // exists), ownership proven again. Validation only: the signature is
      // never an authorization — the transactional commit decides.
      resolveMedia: createOwnerDraftBatchResolver(mediaEngine, actor, memorialId),
      isOwnerEmailVerified: (ownerId) => createEmailVerificationStore().isOwnerVerified(ownerId),
      readPublicationSong: (scope) => readPublicationSong(createServiceRoleSupabaseClient, scope),
    },
    actor,
    { memorialId, expectedRevision, expectedDigest, gallerySelection },
  );
  // S2 — une première publication Complète fixe l'échéance : elle est
  // journalisée au mieux ici, et le balayage de routine la rattrape sinon.
  const journal = result.ok && result.outcome === "published" ? premiumJournalGate() : null;
  if (journal) await journalPublicationTerm(journal, supabasePremiumReadModel(createServiceRoleSupabaseClient()), memorialId);
  return result;
}
