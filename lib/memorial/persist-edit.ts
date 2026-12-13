import type {
  MemorialEditRepository,
  MemorialEditSnapshot,
} from "@/lib/adapters/memorial-edit-repository";
import {
  authorizeMemorialEdit,
  isPracticalCeremonyEdit,
  type CeremonyEditLock,
  type MemorialMutationClaim,
} from "./edit-authorization";
import type { MemorialContent } from "@/types/memorial";
import { isCollectionId } from "@/config/skins";
import { canUseCollection } from "./collection-access";
import { heroCropsRespectFloors, inspectHero } from "./hero";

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

  const checksCeremony = input.snapshot.firstPublishedAt !== null &&
    input.mutations.some(({ kind, target }) => kind === "content" && isPracticalCeremonyEdit(target));
  const announced = checksCeremony
    ? await input.repository.isCeremonyAnnounced?.(input.access.memorialId, input.access.ownerId)
    : undefined;
  authorize(input.snapshot, input.mutations, announced === true ? "open" : announced === false ? "closed" : "unknown");
  assertHeroCropFloors(input.content, input.mutations);

  const result = await input.repository.commitDraft({
    memorialId: input.access.memorialId,
    ownerId: input.access.ownerId,
    expectedRevision: input.expectedRevision ?? input.snapshot.draft.revision,
    expectedStatus: input.snapshot.status,
    expectedFirstPublishedAt: input.snapshot.firstPublishedAt,
    content: input.content,
    operation: input.operation,
    mutationTargets: auditTargets(input.mutations),
  });

  return result;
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
      !canUseCollection(input.value, { ownerId: input.access.ownerId })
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
