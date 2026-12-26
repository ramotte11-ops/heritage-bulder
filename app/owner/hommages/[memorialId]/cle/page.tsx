import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { isLanguage, type Language } from "@/config/languages";
import { notFound, redirect } from "next/navigation";
import { CommercePage } from "@/components/commerce/CommercePage";
import { KeyConversionFlow } from "@/components/commerce/KeyConversionFlow";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import { loadFamilySpace } from "@/lib/owner/load-family-space";
import { loadTributePhotos, type FamilyTributePhoto } from "@/lib/owner/load-tribute-photos";
import { isMediaIdentifier } from "@/lib/media/media-path";
import { keyConversionTexts } from "@/lib/entitlement/key-conversion-view";
import { keyConversionAction } from "./actions";

/**
 * Chef 14, 14-T2 — conversion Premium d'un hommage de la famille avec une
 * clé ou une carte cadeau. `memorialId` est une affirmation : honorée
 * seulement pour un hommage de la famille connectée (404 sinon). La base
 * revérifie propriétaire, clé et hommage à chaque étape.
 *
 * L'identifiant de tentative est tiré à chaque affichage : il accompagne la
 * confirmation, si bien qu'un double envoi ou une réponse perdue rejoue le
 * même résultat sans seconde consommation.
 *
 * Langue : `?langue=` explicite, sinon la langue de l'hommage, sinon le
 * français (même règle que l'offre Premium payante).
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function KeyConversionPage({
  params,
  searchParams,
}: {
  params: Promise<{ memorialId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { memorialId } = await params;
  const query = await searchParams;
  const explicitLanguage = typeof query.langue === "string" && isLanguage(query.langue) ? query.langue : null;
  const space = await loadFamilySpace();
  if (space.status === "visitor") {
    const next = isMediaIdentifier(memorialId) ? `/owner/hommages/${memorialId}/cle` : "/owner";
    const login = new URLSearchParams({ next });
    if (explicitLanguage !== null) login.set("langue", explicitLanguage);
    redirect(`/login?${login}`);
  }
  if (space.status !== "ready") notFound();
  const tribute = space.tributes.find((candidate) => candidate.id === memorialId);
  if (!tribute) notFound();
  const language: Language = explicitLanguage ?? tribute.language ?? "fr";
  const returnToPreview = query.apercu === "1" && tribute.state === "in_preparation";
  const builderHref = `/builder/${encodeURIComponent(tribute.id)}${returnToPreview ? "?apercu=1" : ""}`;
  const spaceHref = `/owner?hommage=${encodeURIComponent(tribute.id)}`;
  const t = keyConversionTexts(language);

  let photo: FamilyTributePhoto | null = null;
  try {
    photo = (await loadTributePhotos(createServerMediaEngineDeps(), space.actor, [tribute])).get(tribute.id) ?? null;
  } catch {
    photo = null;
  }

  const attemptId = randomUUID();
  return (
    <CommercePage language={language} ambiance="light" spaceHref={spaceHref}>
      <title>{t.text("keyConversion.pageTitle")}</title>
      <KeyConversionFlow
        action={keyConversionAction.bind(null, tribute.id, attemptId)}
        target={{
          memorialId: tribute.id,
          displayName: tribute.displayName ?? t.text("keyConversion.defaultName"),
          years: tribute.years,
          photoUrl: photo?.readUrl ?? null,
          photoFrame: photo?.frame ?? null,
        }}
        builderHref={builderHref}
        returnToPreview={returnToPreview}
        spaceHref={spaceHref}
        publicHref={tribute.publicSlug ? `/hommage/${encodeURIComponent(tribute.publicSlug)}` : null}
        language={language}
      />
    </CommercePage>
  );
}
