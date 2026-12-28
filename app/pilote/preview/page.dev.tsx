import { notFound } from "next/navigation";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { BuilderPreviewHost } from "@/components/builder/preview/BuilderPreviewHost";
import { PreviewEntry } from "@/components/builder/preview/PreviewEntry";
import { pilotStartAction } from "../commerce/pilot-actions";
import { loadPreviewPilotAction, loadVideoHostingPilotAction, publishPilotAction } from "./preview-pilot-action";
import type { PublishFromPreviewOutcome, RepublicationState } from "@/lib/memorial/publication-preview-types";

const PILOT_OUTCOMES: readonly PublishFromPreviewOutcome[] = ["published", "email_unverified", "preview_outdated", "failed", "republished"];
const REPUBLICATION_STATES: readonly RepublicationState[] = ["unchanged", "ready", "waitingForVideo", "videoUnavailable", "closed"];

/**
 * Offrandes symboliques V1 — M3 : la VRAIE Preview du Builder
 * (`BuilderPreviewHost` + `assembleMemorial` + `MemorialAssembly`), sur le
 * jeu de données de l'Atelier fondateur, sans session ni Supabase.
 *
 * Page de DÉVELOPPEMENT : fichier `page.dev.tsx`, routé par `next dev`
 * seulement (`next.config.ts`, `pageExtensionsFor`) ; absent de tout build
 * de production. `notFound()` reste une seconde barrière.
 *
 *   /pilote/preview?variant=light|dark&lang=fr|en|es&hidden=symbolicOfferings,story
 *                  &publish=avis&offer=1&free=used|expired   (10-B1 : interface E)
 *                  &checkout=1&start=pending|…              (10-C.1-C : départ simulé)
 *                  &videos=1&hls=http://localhost:4400/
 *
 * `videos=1` (VID-08) : deux souvenirs vidéo décrits ; `hls` : base d'un flux
 * HLS LOCAL de test (localhost seulement) servi comme leurs versions
 * « hébergées ». Sans `hls`, l'aperçu montre l'état « à sélectionner de
 * nouveau » (aucun fichier dans la session).
 *
 * `skin=epure`, `universe=juif` (13-B.11) : identité artistique de l'hommage.
 *
 * `hidden` : rubriques masquées appliquées au jeu de données (contrôle de la
 * Preview ; ce n'est pas une sauvegarde).
 */
export default async function PreviewPilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const variant: SkinVariant = params.variant === "dark" ? "dark" : "light";
  const skin = params.skin === "epure" ? "epure" : "intemporel";
  const language: Language = params.lang === "en" || params.lang === "es" ? params.lang : "fr";
  const universe = typeof params.universe === "string" ? params.universe : null;
  const hidden = typeof params.hidden === "string" ? params.hidden.split(",").filter(Boolean) : [];
  const videos = params.videos === "1";
  const hls = typeof params.hls === "string" ? params.hls : null;
  // 05-R2-B — « La dernière page » : ?publish=avis|complet [&term=active|inactive] [&outcome=…]
  const offer = params.publish === "avis" || params.publish === "complet" ? params.publish : null;
  const republication = REPUBLICATION_STATES.find((value) => value === params.republication);
  // Chef 10, 10-B1 — ?offer=1 : « E · Le choix de l'offre » ; &free=used|expired : statut gratuit simulé.
  const freeStatus: "eligible" | "used" | "expired" = params.free === "used" || params.free === "expired" ? params.free : "eligible";
  const publication = offer === null ? null : {
    accessLevel: offer,
    premiumTerm: params.term === "inactive" ? "inactive" : "active",
    ...(republication === undefined ? {} : { republication }),
    ...(params.offer === "1" ? { offerChoice: { free: freeStatus, checkout: params.checkout === "1" } } : {}),
  } as const;
  const outcome = PILOT_OUTCOMES.find((value) => value === params.outcome) ??
    (republication === undefined ? "email_unverified" : "republished");

  return (
    <BuilderPreviewHost
      available
      language={language}
      loadPreview={loadPreviewPilotAction.bind(null, variant, language, hidden, videos, publication, skin, universe)}
      publish={publication === null ? undefined : publishPilotAction.bind(null, outcome)}
      startCompleteCheckout={params.checkout === "1" ? pilotStartAction.bind(null, typeof params.start === "string" ? params.start : "pending", 11_900) : undefined}
      keyConversionHref={params.offer === "1" ? `/pilote/commerce?screen=key&lang=${language}` : undefined}
      videoHosting={videos && hls !== null ? loadVideoHostingPilotAction.bind(null, hls) : undefined}
    >
      <main style={{ padding: "48px 16px", fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
        <p data-pilot-banner style={{ margin: "0 0 16px", fontWeight: 600 }}>
          Pilote de la Preview du Builder — jeu de données de l’Atelier fondateur, aucune session, aucune écriture.
        </p>
        <PreviewEntry />
      </main>
    </BuilderPreviewHost>
  );
}
