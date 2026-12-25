import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isLanguage, type Language } from "@/config/languages";
import { authorizeMemorialForRequest, getHeritageActor } from "@/lib/auth/heritage-session";
import { familyCommerceRuntime, resumePrice } from "@/lib/commerce/family/runtime";
import type { PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import { translate } from "@/lib/i18n/translate";
import { CommercePage } from "@/components/commerce/CommercePage";
import { CommerceStatusPanel, type CommerceScreen } from "@/components/commerce/CommerceStatusPanel";
import { readCommerceStatusAction, startCompleteCheckoutAction } from "../actions";

/**
 * Chef 10, 10-C.1-C — la famille a quitté Stripe sans payer
 * (`cancel_url` = /owner/commerce/annule?memorial=…, construit par le
 * serveur).
 *
 * Quitter la page de paiement ne prouve PAS l'absence de paiement : rien
 * n'est expiré, supprimé, réinitialisé ni recréé ici. L'écran dit l'état
 * réel relu en base ; un paiement qui aurait abouti malgré tout est appliqué
 * par le webhook ou le rapprochement, et la page le montrera à la relecture.
 * `memorial` est une affirmation, honorée seulement pour un hommage de la
 * famille connectée (réponse unique sinon).
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Search = { memorial?: string | string[]; langue?: string | string[] };

export default async function CommerceCancelPage({ searchParams = Promise.resolve({}) }: { searchParams?: Promise<Search> } = {}) {
  const query = await searchParams;
  const languageParam = typeof query.langue === "string" && isLanguage(query.langue) ? query.langue : null;
  const actor = await getHeritageActor();
  if (actor.audience === "visitor") redirect(`/login?next=/owner${languageParam ? `&langue=${languageParam}` : ""}`);

  const runtime = familyCommerceRuntime();
  let screen: CommerceScreen = { kind: "unavailable" };
  let memorialId: string | null = null;
  let price: PresentedQuote | null = null;
  if (runtime !== null && typeof query.memorial === "string") {
    try {
      const access = await authorizeMemorialForRequest(query.memorial);
      const status = access.status === "granted" ? await runtime.status(access.ownerId, access.memorialId, "return") : null;
      if (access.status === "granted" && status !== null) {
        screen = { kind: "state", status };
        memorialId = access.memorialId;
        // 10-C.2 — le tarif de la reprise : celui de la dernière tentative (déjà vu par
        // la famille), sinon l'applicable ; le serveur re-compare au départ.
        if (status.canStart) price = await resumePrice(runtime, access.ownerId, access.memorialId);
      } else {
        screen = { kind: "unknown" };
      }
    } catch {
      screen = { kind: "unavailable" };
    }
  } else if (runtime !== null) {
    screen = { kind: "unknown" };
  }

  const status = screen.kind === "state" ? screen.status : null;
  const language: Language = languageParam ?? status?.language ?? "fr";
  const spaceHref = memorialId === null ? "/owner" : `/owner?hommage=${encodeURIComponent(memorialId)}`;
  return (
    <CommercePage language={language} ambiance={status?.ambiance ?? "light"} spaceHref={spaceHref}>
      <title>{translate(language, "commerce.pageTitle")}</title>
      <CommerceStatusPanel
        language={language}
        ambiance={status?.ambiance ?? "light"}
        initial={screen}
        refresh={memorialId === null ? undefined : readCommerceStatusAction.bind(null, memorialId, "return")}
        startCheckout={memorialId === null ? undefined : startCompleteCheckoutAction.bind(null, memorialId)}
        price={price}
        builderHref={memorialId === null ? null : `/builder/${encodeURIComponent(memorialId)}${status?.neverPublished ? "?apercu=1" : ""}`}
        spaceHref={spaceHref}
      />
    </CommercePage>
  );
}
