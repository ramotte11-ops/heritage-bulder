import {
  MemorialEditConflictError,
  type ArtisticIdentityValues,
  type MemorialEditRepository,
  type MemorialEditSnapshot,
} from "@/lib/adapters/memorial-edit-repository";
import {
  authorizeMemorialEdit,
  isPracticalCeremonyEdit,
  type CeremonyEditLock,
  type MemorialMutationClaim,
} from "./edit-authorization";
import type { MemorialContent } from "@/types/memorial";
import { artisticIdentityOf } from "@/config/artistic-catalogue";
import { isCollectionId } from "@/config/skins";
import { canUseArtisticIdentity } from "./artistic-choices";
import { canUseCollection } from "./collection-access";
import { heroCropsRespectFloors, inspectHero } from "./hero";
import { acceptsLifeStoryChapters } from "./life-story-limit";

const HERO_CROP_TARGETS = new Set(["hero.photo.crop", "hero.photo.cropsBySkin"]);

/** 13-L2 — the zoom floors (Intemporel 0,85, Épure 0,86) re-checked on the
 * server for every write that changes a crop: a browser can never store a
 * dezoom the Builder would not offer. Unchanged crops are never re-judged. */
function assertHeroCropFloors(content: MemorialContent, mutations: readonly MemorialMutationClaim[]): void {
  if (!mutations.some(({ kind, target }) => kind === "content" && HERO_CROP_TARGETS.has(target))) return;
  const hero = inspectHero(content);
  if (hero.status === "corrupted" || !heroCropsRespectFloors(hero.hero)) {
    throw new Error("Memorial edit refused: invalid_photo_crop.");
  }
}

export interface VerifiedMemorialOwner {
  memorialId: string;
  ownerId: string;
}

function authorize(snapshot: MemorialEditSnapshot, mutations: readonly MemorialMutationClaim[], ceremony: CeremonyEditLock = "unknown"): void {
  const decision = authorizeMemorialEdit(
    {
      actor: "owner",
      status: snapshot.status,
      firstPublicationExists: snapshot.firstPublishedAt !== null,
      locks: { ceremony },
    },
    mutations,
  );

  if (decision.decision === "DENY") {
    throw new Error(`Memorial edit refused: ${decision.reason}.`);
  }
}

function auditTargets(mutations: readonly MemorialMutationClaim[]): string[] {
  return mutations.map(({ kind, target }) => `${kind}.${target}`);
}

export async function commitAuthorizedDraftEdit(input: {
  repository: MemorialEditRepository;
  access: VerifiedMemorialOwner;
  snapshot: MemorialEditSnapshot;
  expectedRevision?: number;
  content: MemorialContent;
  operation: "content.saved" | "visibility.changed";
  mutations: readonly MemorialMutationClaim[];
}): Promise<{ updatedAt: string; revision: number }> {
  // The Server Action has already authenticated the owner, loaded this
  // server-side snapshot through RLS and computed the stored/submitted diff.
  // An empty diff is therefore a successful idempotent confirmation: keep the
  // durable timestamp and skip both the data write and its audit event.
  if (input.mutations.length === 0) {
    return { updatedAt: input.snapshot.draft.updatedAt, revision: input.snapshot.draft.revision };
  }

  await authorizeDraftContent(input);
  return input.repository.commitDraft({
    memorialId: input.access.memorialId,
    ownerId: input.access.ownerId,
    expectedRevision: input.expectedRevision ?? input.snapshot.draft.revision,
    expectedStatus: input.snapshot.status,
    expectedFirstPublishedAt: input.snapshot.firstPublishedAt,
    content: input.content,
    operation: input.operation,
    mutationTargets: auditTargets(input.mutations),
  });
}

/** Every control of a draft write, whichever transaction then carries it. */
async function authorizeDraftContent(input: {
  repository: MemorialEditRepository;
  access: VerifiedMemorialOwner;
  snapshot: MemorialEditSnapshot;
  content: MemorialContent;
  mutations: readonly MemorialMutationClaim[];
}): Promise<void> {
  const checksCeremony = input.snapshot.firstPublishedAt !== null &&
    input.mutations.some(({ kind, target }) => kind === "content" && isPracticalCeremonyEdit(target));
  const announced = checksCeremony
    ? await input.repository.isCeremonyAnnounced?.(input.access.memorialId, input.access.ownerId)
    : undefined;
  authorize(input.snapshot, input.mutations, announced === true ? "open" : announced === false ? "closed" : "unknown");
  assertHeroCropFloors(input.content, input.mutations);
  // 13-B.06 — also guarded in the database (HD418).
  if (!acceptsLifeStoryChapters(input.snapshot.draft.content, input.content)) {
    throw new Error("Memorial edit refused: life_story_too_long.");
  }
}

export async function commitAuthorizedConfigurationEdit(input: {
  repository: MemorialEditRepository;
  access: VerifiedMemorialOwner;
  snapshot: MemorialEditSnapshot;
  target: "language" | "skinVariant" | "skin";
  expectedValue?: string | null;
  value: string;
  mutations: readonly MemorialMutationClaim[];
}): Promise<void> {
  // As above, an empty server-computed diff is already the stored value. The
  // public configuration actions keep their existing Promise<void> contract.
  if (input.mutations.length === 0) return;

  authorize(input.snapshot, input.mutations);

  // 13-L1 — a NEW collection choice passes the one server-side availability
  // control, with the session-resolved owner as actor (Chef 11 § 7). Moving
  // between the Intemporel offer's two collections only; the SQL function
  // re-checks the offer and the lifecycle under the memorial lock.
  if (input.target === "skin") {
    const from = input.snapshot.skin;
    if (
      !isCollectionId(from) ||
      !isCollectionId(input.value) ||
      !canUseCollection(input.value, { ownerId: input.access.ownerId }) ||
      // 13-B.02 — a change of collection keeps the universe: the identity it
      // leads to must be open too.
      ((input.snapshot.artisticUniverse ?? null) !== null &&
        !canUseArtisticIdentity(input.value, input.snapshot.artisticUniverse, { ownerId: input.access.ownerId }))
    ) {
      throw new Error("Memorial edit refused: collection_unavailable.");
    }
  }

  await input.repository.commitConfiguration({
    memorialId: input.access.memorialId,
    ownerId: input.access.ownerId,
    expectedStatus: input.snapshot.status,
    expectedFirstPublishedAt: input.snapshot.firstPublishedAt,
    target: input.target,
    expectedValue:
      "expectedValue" in input
        ? input.expectedValue ?? null
        : input.target === "language"
          ? input.snapshot.language
          : input.target === "skin"
            ? input.snapshot.skin
            : input.snapshot.skinVariant,
    value: input.value,
    mutationTargets: auditTargets(input.mutations),
  });
}

/**
 * 13-B.02 — the write of an artistic identity alone: collection, universe and
 * ambiance together, or nothing. Only an explicit confirmation calls it (a
 * trial lives in the browser). The identity must be open to families, decided
 * here and never by the client; the SQL function re-checks owner, lifecycle,
 * offer and expected values under the memorial lock. Content, photos and
 * crops are not part of it, and the published copy waits for a republication.
 */
export async function commitAuthorizedArtisticIdentity(input: {
  repository: MemorialEditRepository;
  access: VerifiedMemorialOwner;
  snapshot: MemorialEditSnapshot;
  /** What the family's screen showed as stored. */
  expected: ArtisticIdentityValues;
  value: ArtisticIdentityValues;
}): Promise<void> {
  const { access, snapshot, expected, value } = input;
  if (authorizeArtisticIdentity(input) === "stored") return;

  await input.repository.commitArtisticIdentity({
    memorialId: access.memorialId,
    ownerId: access.ownerId,
    expectedStatus: snapshot.status,
    expectedFirstPublishedAt: snapshot.firstPublishedAt,
    expected,
    value,
  });
}

/**
 * UX-H — a confirmation that also writes content (a framing adjusted during the
 * trial, the end of « Son portrait »): the controls of both writes above, then
 * ONE transaction. Whatever refuses or breaks, neither is stored.
 */
export async function commitAuthorizedArtisticConfirmation(input: {
  repository: MemorialEditRepository;
  access: VerifiedMemorialOwner;
  snapshot: MemorialEditSnapshot;
  expected: ArtisticIdentityValues;
  value: ArtisticIdentityValues;
  expectedRevision: number;
  content: MemorialContent;
  mutations: readonly MemorialMutationClaim[];
}): Promise<{ updatedAt: string; revision: number }> {
  const { access, snapshot, value } = input;
  // Already this identity: the transaction still compares it under the lock.
  const expected = authorizeArtisticIdentity(input) === "stored" ? value : input.expected;
  await authorizeDraftContent(input);

  return input.repository.commitArtisticConfirmation({
    memorialId: access.memorialId,
    ownerId: access.ownerId,
    expectedStatus: snapshot.status,
    expectedFirstPublishedAt: snapshot.firstPublishedAt,
    expected,
    value,
    expectedRevision: input.expectedRevision,
    content: input.content,
    mutationTargets: auditTargets(input.mutations),
  });
}

/** Every control of an identity write. `stored`: it is already the family's. */
function authorizeArtisticIdentity(input: {
  access: VerifiedMemorialOwner;
  snapshot: MemorialEditSnapshot;
  expected: ArtisticIdentityValues;
  value: ArtisticIdentityValues;
}): "stored" | "new" {
  const { access, snapshot, expected, value } = input;
  const stored = { skin: snapshot.skin, artisticUniverse: snapshot.artisticUniverse ?? null, skinVariant: snapshot.skinVariant };
  // Already stored: a repeated confirmation succeeds and writes nothing.
  if (sameIdentityValues(stored, value)) return "stored";
  if (!sameIdentityValues(stored, expected)) throw new MemorialEditConflictError();

  authorize(snapshot, [{ kind: "configuration", target: "artisticIdentity" }]);
  const identity = artisticIdentityOf(value.skin, value.artisticUniverse);
  if (
    identity === null ||
    // A historical cultural offer never enters the catalogue.
    artisticIdentityOf(stored.skin, null) === null ||
    !canUseArtisticIdentity(value.skin, value.artisticUniverse, { ownerId: access.ownerId })
  ) {
    throw new Error("Memorial edit refused: artistic_identity_unavailable.");
  }
  // The ambiance is one the identity ships, or the stored one kept as it is.
  if (!identity.ambiances.includes(value.skinVariant) && value.skinVariant !== stored.skinVariant) {
    throw new Error("Memorial edit refused: ambiance_unavailable.");
  }
  return "new";
}

function sameIdentityValues(a: ArtisticIdentityValues, b: ArtisticIdentityValues): boolean {
  return a.skin === b.skin && a.artisticUniverse === b.artisticUniverse && a.skinVariant === b.skinVariant;
}
