import type { DraftRepository } from "@/lib/adapters/draft-repository";
import { currentJourneyScreen } from "@/lib/builder/guided-flow/journey";
import type { TributeStage } from "@/lib/builder/guided-flow/tribute-stage";
import { hasUnpublishedChanges } from "@/lib/memorial/unpublished-changes";
import type { FamilyTribute } from "./family-space";

/**
 * UX-B — what a card adds to the tribute's state: a preparation whose path
 * is finished, a published tribute with changes to publish. An enrichment
 * only: a read that fails leaves the card as it was. Drafts are read with
 * the session-scoped client (row-level security), for the family's own
 * tributes only.
 */
export type TributeCardStage = Extract<TributeStage, "finished" | "publishedWithChanges">;

export async function loadTributeStages(
  drafts: Pick<DraftRepository, "getDraftContent">,
  ownerId: string,
  tributes: readonly FamilyTribute[],
): Promise<Map<string, TributeCardStage>> {
  const stages = await Promise.all(
    tributes.map(async ({ id, state }): Promise<readonly [string, TributeCardStage] | null> => {
      try {
        if (state === "in_preparation") {
          const draft = await drafts.getDraftContent(id);
          return draft !== null && currentJourneyScreen(draft.content) === null ? [id, "finished"] : null;
        }
        if (state === "published") {
          return (await hasUnpublishedChanges(id, ownerId)) === true ? [id, "publishedWithChanges"] : null;
        }
      } catch {
        // The state alone is shown.
      }
      return null;
    }),
  );
  return new Map(stages.filter((stage) => stage !== null));
}
