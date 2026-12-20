import { notFound } from "next/navigation";
import type { Language } from "@/config/languages";
import type { FamilyCommerceStatus, FamilyCommerceView } from "@/lib/commerce/family/family-commerce-types";
import { describeCompleteOffer } from "@/lib/memorial/offer/offer-choice";
import type { FamilyTribute } from "@/lib/owner/family-space";
import { CommercePage } from "@/components/commerce/CommercePage";
import { CommerceStatusPanel, type CommerceScreen } from "@/components/commerce/CommerceStatusPanel";
import { CompleteOfferPage } from "@/components/commerce/CompleteOfferPage";
import { KeyConversionFlow } from "@/components/commerce/KeyConversionFlow";
import { FamilyShell } from "@/components/owner/FamilyShell";
import { translate } from "@/lib/i18n/translate";
import { TributeCard, type TributeCommerce } from "@/components/owner/TributeCard";
import styles from "@/components/owner/FamilySpace.module.css";
import { pilotKeyConversionAction, pilotRefreshAction, pilotStartAction } from "./pilot-actions";

/**
 * 10-C.1-C — PILOTE du parcours familial de paiement, données FICTIVES.
 *
 * Page de DÉVELOPPEMENT : fichier `page.dev.tsx`, routé par `next dev`
 * seulement (`next.config.ts`, `pageExtensionsFor`) ; absent de tout build de
 * production, et `notFound()` en seconde barrière. Aucune session, aucune
 * base, aucun appel Stripe : le simulateur ne peut accorder aucun droit.
 *
 *   /pilote/commerce?screen=offer|confirmed|already_complete|verifying|deferred|
 *                    not_finalized|failed|review|closed|unknown|unavailable|cards
 *                  &variant=light|dark&lang=fr|en|es&published=1&withdrawn=1
 *                  &start=pending|verifying|already_complete|email_unverified|review|closed|refused|unavailable|price_changed
 *                  &price=<centimes affichés>&next=<centimes en vigueur>   (10-C.2, fictifs)
 */
const VIEWS: readonly FamilyCommerceView[] = [
  "free", "confirmed", "already_complete", "verifying", "deferred", "not_finalized", "failed", "review", "closed",
];
const PILOT_PRICE_CENTS = 11_900;

function pilotCents(value: string | string[] | undefined, fallback: number): number {
  return typeof value === "string" && /^[1-9]\d{2,6}$/.test(value) ? Number(value) : fallback;
}

export default async function CommercePilotPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  const ambiance = params.variant === "dark" ? "dark" : "light";
  const language: Language = params.lang === "en" || params.lang === "es" ? params.lang : "fr";
  const screen = typeof params.screen === "string" ? params.screen : "offer";
  const neverPublished = params.published !== "1";
  const withdrawn = params.withdrawn === "1";
  const startKind = typeof params.start === "string" ? params.start : "pending";
  // 10-C.2 — le tarif affiché et celui « en vigueur » au clic : fictifs.
  const shownCents = pilotCents(params.price, PILOT_PRICE_CENTS);
  const start = pilotStartAction.bind(null, startKind, pilotCents(params.next, shownCents));
  const spaceHref = "/pilote/commerce?screen=cards";
  const builderHref = "/pilote/preview";

  if (screen === "cards") return <PilotCards language={language} />;

  const view = screen === "activation_pending" ? "verifying" :
    screen === "activation_review" ? "review" : VIEWS.find((value) => value === screen);
  const status: FamilyCommerceStatus | null = view === undefined ? null : {
    view,
    ...(screen === "activation_pending" ? { presentation: "activation_pending" } as const : {}),
    canStart: view === "free" || view === "not_finalized" || view === "failed",
    settling: view === "verifying" || view === "deferred",
    language,
    ambiance,
    neverPublished,
  };

  return (
    <CommercePage language={language} ambiance={ambiance}>
      <p data-pilot-banner style={{ margin: 0, padding: "8px 16px", font: "600 13px system-ui, sans-serif", textAlign: "center", color: ambiance === "dark" ? "#efe6d6" : "#2b2118" }}>
        Pilote 10-C.1-C — données fictives, aucune session, aucun paiement.
      </p>
      {screen === "key" ? (
        <KeyConversionFlow
          action={pilotKeyConversionAction}
          target={{ memorialId: "pilot-tribute", displayName: "Camille Durand", years: "1938 – 2024", photoUrl: null }}
          builderHref={`/pilote/preview?publish=avis&offer=1&checkout=1&lang=${language}`}
          spaceHref={spaceHref}
          returnToPreview
          language={language}
        />
      ) : screen === "offer" ? (
        <CompleteOfferPage
          language={language}
          ambiance={ambiance}
          complete={describeCompleteOffer({ version: `pv:pilot-${shownCents}`, amountMinor: shownCents, currency: "EUR", taxIncluded: true, payment: "one_time" }, "checkout")}
          start={start}
          neverPublished={neverPublished}
          withdrawn={withdrawn}
          spaceHref={spaceHref}
        />
      ) : (
        <CommerceStatusPanel
          language={language}
          ambiance={ambiance}
          initial={screenOf(screen, status)}
          refresh={status === null ? undefined : pilotRefreshAction.bind(null, status)}
          startCheckout={status?.canStart ? start : undefined}
          price={{ version: `pv:pilot-${shownCents}`, amountMinor: shownCents }}
          builderHref={builderHref}
          spaceHref={spaceHref}
          pollDelaysMs={[]}
        />
      )}
    </CommercePage>
  );
}

function screenOf(screen: string, status: FamilyCommerceStatus | null): CommerceScreen {
  if (status !== null) return { kind: "state", status };
  return screen === "unknown" ? { kind: "unknown" } : { kind: "unavailable" };
}

const CARDS: readonly { tribute: FamilyTribute; commerce: TributeCommerce }[] = [
  { tribute: card("pilot-free", "Camille Durand", "in_preparation"), commerce: { view: "free", canStart: true } },
  { tribute: card("pilot-complete", "Louis Martin", "published"), commerce: { view: "confirmed", canStart: false } },
  { tribute: card("pilot-verifying", "Jeanne Moreau", "published"), commerce: { view: "verifying", canStart: false } },
  { tribute: card("pilot-review", "Henri Lefèvre", "voluntarily_withdrawn"), commerce: { view: "review", canStart: false } },
];

function card(id: string, displayName: string, state: FamilyTribute["state"]): FamilyTribute {
  return { id, displayName, language: "fr", state, years: "1938 – 2024", photo: null, publicSlug: state === "published" ? `pilot${id.length}abc` : null, freeDeadlines: null };
}

function PilotCards({ language }: { language: Language }) {
  return (
    <FamilyShell language={language} email="famille@exemple.fr" title={translate(language, "owner.spaceTitle")} homeHref="/pilote/commerce?screen=cards">
      <p data-pilot-banner style={{ margin: "0 0 16px", font: "600 13px system-ui, sans-serif", textAlign: "center" }}>
        Pilote 10-C.1-C — cartes de l’espace famille, données fictives.
      </p>
      <ul className={styles.list}>
        {CARDS.map(({ tribute, commerce }) => (
          <TributeCard key={tribute.id} tribute={tribute} photo={null} language={language} notes={[]} commerce={commerce} />
        ))}
      </ul>
    </FamilyShell>
  );
}
