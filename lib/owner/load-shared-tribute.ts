import "server-only";
import { notFound, redirect } from "next/navigation";
import { isLanguage, type Language } from "@/config/languages";
import type { TributeSharing } from "@/lib/adapters/owned-memorial-list-repository";
import { translate } from "@/lib/i18n/translate";
import type { FamilyTribute } from "./family-space";
import { loadFamilySpace, type FamilySpace } from "./load-family-space";

export interface SharedTribute {
  space: Extract<FamilySpace, { status: "ready" }>;
  tribute: FamilyTribute;
  sharing: TributeSharing;
  name: string;
  language: Language;
  /** Back to the family space, on this tribute. */
  spaceHref: string;
}

/**
 * 09-Q — the one entry of « publie » and « partager »: a published tribute of
 * the signed-in family. No session: sign in, then come back here (the link of
 * a mail keeps its destination). Unknown, someone else's or never published:
 * the same 404.
 */
export async function loadSharedTribute(memorialId: string, langue: string | string[] | undefined, returnTo: string): Promise<SharedTribute> {
  const space = await loadFamilySpace();
  if (space.status === "visitor") redirect(`/login?next=${returnTo}`);
  if (space.status !== "ready") notFound();
  const tribute = space.tributes.find((candidate) => candidate.id === memorialId);
  if (!tribute?.sharing) notFound();

  const asked = typeof langue === "string" && isLanguage(langue) ? langue : null;
  const language = asked ?? tribute.language ?? "fr";
  const query = new URLSearchParams({ ...(asked ? { langue: asked } : {}), hommage: tribute.id });
  return {
    space,
    tribute,
    sharing: tribute.sharing,
    name: tribute.displayName ?? translate(language, "owner.defaultName"),
    language,
    spaceHref: `/owner?${query}`,
  };
}
