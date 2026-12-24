import { redirect } from "next/navigation";
import { FamilyDashboard, type FamilyDashboardView } from "@/components/owner/FamilyDashboard";
import type { FamilyAttentions, FamilyContributionsSummary } from "@/components/owner/FamilyFeatures";
import { isLanguage, type Language } from "@/config/languages";
import { UNKNOWN_OWNER_FREE_PUBLICATION_STATUS } from "@/lib/adapters/owner-free-publication-status-repository";
import type { FamilySpaceRepository } from "@/lib/adapters/family-space-repository";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import type { HeritageActor } from "@/lib/auth/heritage-actor";
import { selectTribute, type FamilyTribute } from "@/lib/owner/family-space";
import { loadFamilySpace } from "@/lib/owner/load-family-space";
import { loadTributeStages, type TributeCardStage } from "@/lib/owner/load-tribute-stages";
import { SupabaseDraftRepository } from "@/lib/adapters/supabase/draft-repository";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { loadTributePhotos, type FamilyTributePhoto } from "@/lib/owner/load-tribute-photos";
import { getPendingContributionCounts } from "@/lib/memorial/contributions/family-contribution-actions";
import { familyCommerceRuntime } from "@/lib/commerce/family/runtime";
import type { TributeCommerce } from "@/components/owner/TributeCard";

/**
 * « Mon espace famille » — the family dashboard (Lot 1).
 *
 * The place where a family finds its tributes again, with the photograph
 * of each Hero, its real status and its actions, and the attentions
 * actually received (symbolic offerings: counters and private book).
 *
 * Every card stays the existing Builder / public-page path: this page adds
 * no way in, changes no right, writes nothing. Its reads are the existing
 * ones (`loadFamilySpace`), plus the Builder's own signed photo read.
 */
export const dynamic = "force-dynamic";

/** How many gestures the dashboard's « Carnet des attentions » previews. */
const ATTENTION_PREVIEW = 2;

function requestedLanguage(raw: string | string[] | undefined): Language | null {
  return typeof raw === "string" && isLanguage(raw) ? raw : null;
}

async function loadAttentions(repository: FamilySpaceRepository, memorialId: string): Promise<FamilyAttentions> {
  try {
    const [counts, page] = await Promise.all([
      repository.countOfferings(memorialId),
      repository.listOfferings(memorialId, { offset: 0, limit: ATTENTION_PREVIEW }),
    ]);
    return { status: "ready", counts, latest: page.offerings, hasMore: page.hasMore };
  } catch (error) {
    console.error("Owner space: attentions unavailable:", error instanceof Error ? error.message : error);
    return { status: "unavailable" };
  }
}

/**
 * Lot 3 — the selected tribute's stories and photographs awaiting the
 * family (contract E5 § 3.1). The identity is the SESSION's, resolved by the
 * action itself; only the tribute id this page already validated is passed.
 */
async function loadContributionsSummary(memorialId: string): Promise<FamilyContributionsSummary> {
  try {
    const result = await getPendingContributionCounts(memorialId);
    if (result.status !== "ok") return { status: "unavailable" };
    const row = result.counts.find((count) => count.memorialId === memorialId);
    return { status: "ready", pending: row?.pendingTotal ?? 0 };
  } catch (error) {
    console.error("Owner space: contributions summary unavailable:", error instanceof Error ? error.message : error);
    return { status: "unavailable" };
  }
}

async function loadPhotos(
  actor: HeritageActor,
  tributes: readonly FamilyTribute[],
): Promise<Map<string, FamilyTributePhoto>> {
  try {
    return await loadTributePhotos(createServerMediaEngineDeps(), actor, tributes);
  } catch (error) {
    console.error("Owner space: photos unavailable:", error instanceof Error ? error.message : error);
    return new Map();
  }
}

/**
 * Chef 10, 10-C.1-C — l'état commercial de chaque hommage, relu en base,
 * seulement quand le parcours de paiement est ouvert. Une lecture qui échoue
 * n'affiche rien pour cet hommage (fermé par défaut) ; rien n'est écrit.
 */
async function loadCommerce(ownerId: string | null, tributes: readonly FamilyTribute[]): Promise<Map<string, TributeCommerce> | undefined> {
  const runtime = familyCommerceRuntime();
  if (runtime === null || ownerId === null) return undefined;
  const entries = await Promise.all(
    tributes.map(async (tribute) => {
      try {
        const status = await runtime.status(ownerId, tribute.id, "space");
        return status === null ? null : ([tribute.id, { view: status.view, presentation: status.presentation, canStart: status.canStart }] as const);
      } catch {
        return null;
      }
    }),
  );
  return new Map(entries.filter((entry) => entry !== null));
}

/** UX-B — finished preparations and changes to publish; never blocks the space. */
async function loadStages(ownerId: string | null, tributes: readonly FamilyTribute[]): Promise<Map<string, TributeCardStage>> {
  if (ownerId === null) return new Map();
  try {
    return await loadTributeStages(new SupabaseDraftRepository(await createServerSupabaseClient()), ownerId, tributes);
  } catch {
    return new Map();
  }
}

export default async function OwnerPage(
  {
    searchParams = Promise.resolve({}),
  }: { searchParams?: Promise<{ langue?: string | string[]; hommage?: string | string[] }> } = {},
) {
  const space = await loadFamilySpace();
  if (space.status === "visitor") redirect("/login");

  const params = await searchParams;
  const languageParam = requestedLanguage(params.langue);
  const tributes = space.status === "ready" ? space.tributes : [];
  const language: Language =
    languageParam ?? tributes.find((tribute) => tribute.language !== null)?.language ?? "fr";

  let view: FamilyDashboardView;
  if (space.status === "ready") {
    // `?hommage=` is a claim: honoured only for one of the family's own tributes.
    const selected = selectTribute(tributes, typeof params.hommage === "string" ? params.hommage : null);
    if (selected === null) {
      view = { status: "none" };
    } else {
      const ownerId = space.actor.owner?.id ?? null;
      const [attentions, photos, contributions, commerce, stages] = await Promise.all([
        loadAttentions(space.repository, selected.id),
        loadPhotos(space.actor, tributes),
        loadContributionsSummary(selected.id),
        loadCommerce(ownerId, tributes),
        loadStages(ownerId, tributes),
      ]);
      view = { status: "tributes", tributes, photos, selected, attentions, contributions, stages, ...(commerce === undefined ? {} : { commerce }) };
    }
  } else {
    view = { status: space.status };
  }

  return (
    <FamilyDashboard
      language={language}
      languageParam={languageParam}
      email={space.email}
      isOwner={space.status === "ready" || (space.status === "none" && space.isOwner)}
      publication={space.status === "error" ? UNKNOWN_OWNER_FREE_PUBLICATION_STATUS : space.publication}
      view={view}
      account={space.status === "error" ? null : space.account}
      now={new Date()}
    />
  );
}
