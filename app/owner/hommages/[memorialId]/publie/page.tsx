import { redirect } from "next/navigation";
import { FamilyShell } from "@/components/owner/FamilyShell";
import { PublishedMoment } from "@/components/owner/sharing/PublishedMoment";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import { loadSharedTribute, type SharedTribute } from "@/lib/owner/load-shared-tribute";
import { loadTributePhotos } from "@/lib/owner/load-tribute-photos";
import { publishedPath, sharePath } from "@/lib/owner/sharing-paths";

/**
 * 09-Q — the confirmation of a first publication, a page rather than a panel:
 * it is read from the database each time, never from what the Builder believes.
 * A tribute no longer online has its own words, in « Partager mon hommage ».
 */
export const dynamic = "force-dynamic";

async function photoOf({ space, tribute }: SharedTribute) {
  try {
    return (await loadTributePhotos(createServerMediaEngineDeps(), space.actor, [tribute])).get(tribute.id) ?? null;
  } catch (error) {
    console.error("Published tribute: photo unavailable:", error instanceof Error ? error.message : error);
    return null;
  }
}

export default async function PublishedTributePage({ params, searchParams }: {
  params: Promise<{ memorialId: string }>;
  searchParams: Promise<{ langue?: string | string[] }>;
}) {
  const { memorialId } = await params;
  const { langue } = await searchParams;
  const shared = await loadSharedTribute(memorialId, langue, publishedPath(memorialId));
  if (shared.sharing.state !== "online") redirect(sharePath(memorialId));

  return (
    <FamilyShell language={shared.language} email={shared.space.email} homeHref={shared.spaceHref}>
      <PublishedMoment
        language={shared.language}
        memorialId={shared.tribute.id}
        name={shared.name}
        sharing={shared.sharing}
        photo={await photoOf(shared)}
        spaceHref={shared.spaceHref}
      />
    </FamilyShell>
  );
}
