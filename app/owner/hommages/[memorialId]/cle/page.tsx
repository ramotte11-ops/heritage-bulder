import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CommercePage } from "@/components/commerce/CommercePage";
import { KeyConversionFlow } from "@/components/commerce/KeyConversionFlow";
import { createServerMediaEngineDeps } from "@/lib/media/server-media-engine";
import { loadFamilySpace } from "@/lib/owner/load-family-space";
import { loadTributePhotos } from "@/lib/owner/load-tribute-photos";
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
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Utiliser une clé HERITAGE",
  robots: { index: false, follow: false },
};

export default async function KeyConversionPage({ params }: { params: Promise<{ memorialId: string }> }) {
  const space = await loadFamilySpace();
  if (space.status === "visitor") redirect("/login");
  if (space.status !== "ready") notFound();
  const { memorialId } = await params;
  const tribute = space.tributes.find((candidate) => candidate.id === memorialId);
  if (!tribute) notFound();

  let photoUrl: string | null = null;
  try {
    photoUrl = (await loadTributePhotos(createServerMediaEngineDeps(), space.actor, [tribute])).get(tribute.id)?.readUrl ?? null;
  } catch {
    photoUrl = null;
  }

  const attemptId = randomUUID();
  return (
    <CommercePage language="fr" ambiance="light">
      <KeyConversionFlow
        action={keyConversionAction.bind(null, tribute.id, attemptId)}
        target={{
          memorialId: tribute.id,
          displayName: tribute.displayName ?? "Hommage sans nom",
          years: tribute.years,
          photoUrl,
        }}
        builderHref={`/builder/${encodeURIComponent(tribute.id)}`}
        spaceHref={`/owner?hommage=${encodeURIComponent(tribute.id)}`}
      />
    </CommercePage>
  );
}
