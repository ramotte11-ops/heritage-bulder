import type { Metadata } from "next";
import Link from "@/components/navigation/IntentLink";
import { notFound, redirect } from "next/navigation";
import { isLanguage, type Language } from "@/config/languages";
import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import { completeOfferAvailability, familyCommerceRuntime } from "@/lib/commerce/family/runtime";
import type { FamilyCommerceStatus } from "@/lib/commerce/family/family-commerce";
import { describeCompleteOffer } from "@/lib/memorial/offer/offer-choice";
import { loadFamilySpace } from "@/lib/owner/load-family-space";
import { translate } from "@/lib/i18n/translate";
import { CommercePage } from "@/components/commerce/CommercePage";
import { CommerceStatusPanel } from "@/components/commerce/CommerceStatusPanel";
import { CompleteOfferPage } from "@/components/commerce/CompleteOfferPage";
import pageStyles from "@/components/commerce/commerce-page.module.css";
import { applyPartnerCodeAction, readCommerceStatusAction, removePartnerCodeAction, startCompleteCheckoutAction } from "@/app/owner/commerce/actions";

/**
 * Chef 10, 10-C.1-C — « Découvrir l'hommage complet », depuis l'espace
 * familial. `memorialId` est une affirmation, honorée seulement pour un
 * hommage de la famille connectée (404 sinon, comme le carnet des
 * attentions). L'offre n'est proposée que si le serveur l'autorise ; sinon
 * l'état réel est montré (paiement en vérification, déjà complet…).
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function CompleteTributeOfferPage({
  params,
  searchParams = Promise.resolve({}),
}: {
  params: Promise<{ memorialId: string }>;
  searchParams?: Promise<{ langue?: string | string[] }>;
}) {
  const space = await loadFamilySpace();
  if (space.status === "visitor") redirect("/login");
  if (space.status !== "ready") notFound();
  const { memorialId } = await params;
  const tribute = space.tributes.find((candidate) => candidate.id === memorialId);
  if (!tribute) notFound();

  const query = await searchParams;
  const languageParam = typeof query.langue === "string" && isLanguage(query.langue) ? query.langue : null;
  const spaceHref = `/owner?hommage=${encodeURIComponent(tribute.id)}`;
  const builderHref = `/builder/${encodeURIComponent(tribute.id)}`;

  const runtime = familyCommerceRuntime();
  let availability: Awaited<ReturnType<typeof completeOfferAvailability>> = { acquisition: "unavailable", price: null };
  let status: FamilyCommerceStatus | null = null;
  if (runtime !== null) {
    try {
      const access = await authorizeMemorialForRequest(tribute.id);
      if (access.status === "granted") {
        status = await runtime.status(access.ownerId, access.memorialId, "space");
        // 10-C.2 — le tarif de CETTE famille pour CET hommage, depuis le registre.
        availability = await completeOfferAvailability(access.ownerId, access.memorialId);
      }
    } catch {
      status = null;
    }
  }
  const language: Language = languageParam ?? tribute.language ?? status?.language ?? "fr";
  const ambiance = status?.ambiance ?? "light";
  const start = startCompleteCheckoutAction.bind(null, tribute.id);

  return (
    <CommercePage language={language} ambiance={ambiance} spaceHref={spaceHref}>
      <title>{translate(language, "commerce.pageTitle")}</title>
      {status !== null && status.canStart && availability.acquisition === "checkout" ? (
        <CompleteOfferPage
          language={language}
          ambiance={ambiance}
          complete={describeCompleteOffer(availability.price, availability.acquisition)}
          start={start}
          partnerCode={{ apply: applyPartnerCodeAction.bind(null, tribute.id), remove: removePartnerCodeAction.bind(null, tribute.id) }}
          neverPublished={status.neverPublished}
          withdrawn={tribute.state === "voluntarily_withdrawn"}
          spaceHref={spaceHref}
        />
      ) : (
        <CommerceStatusPanel
          language={language}
          ambiance={ambiance}
          initial={status === null ? { kind: "unavailable" } : { kind: "state", status }}
          refresh={status === null ? undefined : readCommerceStatusAction.bind(null, tribute.id, "space")}
          builderHref={builderHref}
          spaceHref={spaceHref}
        />
      )}
      {/* 14-T2 — même moteur de droits, autre moyen d'acquisition : la clé ou la carte cadeau. */}
      <p data-complete-offer-key="">
        <Link className={pageStyles.keyLink} href={`/owner/hommages/${encodeURIComponent(tribute.id)}/cle`}>{translate(language, "commerce.useKey")}</Link>
      </p>
    </CommercePage>
  );
}
