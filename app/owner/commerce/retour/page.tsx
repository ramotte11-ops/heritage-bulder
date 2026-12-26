import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isLanguage, type Language } from "@/config/languages";
import { getHeritageActor } from "@/lib/auth/heritage-session";
import { checkoutReference, RETURN_COOKIE, RETURN_PATH } from "@/lib/commerce/family/return-reference";
import { familyCommerceRuntime, resumePrice } from "@/lib/commerce/family/runtime";
import type { PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import { translate } from "@/lib/i18n/translate";
import { CommercePage } from "@/components/commerce/CommercePage";
import { CommerceStatusPanel, type CommerceScreen } from "@/components/commerce/CommerceStatusPanel";
import { readCommerceStatusAction, startCompleteCheckoutAction } from "../actions";

/**
 * Chef 10, 10-C.1-C — le retour depuis Stripe Checkout
 * (`success_url` = /owner/commerce/retour?session_id={CHECKOUT_SESSION_ID},
 * construit par le serveur dans checkout-service.ts).
 *
 * Ce retour n'est JAMAIS une preuve de paiement. `session_id` est une donnée
 * non fiable : le serveur vérifie d'abord, sans appel au fournisseur, que la
 * session appartient à une commande de la famille connectée ; puis il relit
 * la session chez Stripe par le chemin unifié du webhook
 * (`PaymentSync.syncSession`), où seul le SQL accorde les droits ; enfin il
 * relit l'état en base. Le navigateur ne déclenche rien d'autre.
 *
 * Non connecté : la page de connexion, puis CETTE page, qui reprend la
 * référence dans un cookie (return-reference.ts) — jamais un renvoi qui
 * recopierait l'identifiant de session dans une autre URL. Sans aucune
 * référence (connexion finie dans un autre navigateur) : l'espace familial.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Search = { session_id?: string | string[]; langue?: string | string[] };

export default async function CommerceReturnPage({ searchParams = Promise.resolve({}) }: { searchParams?: Promise<Search> } = {}) {
  const query = await searchParams;
  const languageParam = typeof query.langue === "string" && isLanguage(query.langue) ? query.langue : null;
  // L'URL de Stripe prime ; le cookie ne sert qu'à une adresse sans référence.
  const sessionId = query.session_id ?? (await cookies()).get(RETURN_COOKIE)?.value;
  const actor = await getHeritageActor();
  if (sessionId === undefined) redirect("/owner");
  if (actor.audience === "visitor") redirect(`/login?next=${checkoutReference(sessionId) ? RETURN_PATH : "/owner"}${languageParam ? `&langue=${languageParam}` : ""}`);

  const runtime = familyCommerceRuntime();
  let screen: CommerceScreen = { kind: "unavailable" };
  let memorialId: string | null = null;
  let price: PresentedQuote | null = null;
  if (runtime !== null && actor.owner !== null) {
    const result = await runtime.returnFromCheckout(actor.owner.id, sessionId);
    if (result.kind === "state") {
      screen = { kind: "state", status: result.status };
      memorialId = result.memorialId;
  // 10-C.2 — le tarif de la reprise : celui de la dernière tentative (déjà vu par
  // la famille), sinon l'applicable ; le serveur re-compare au départ.
      if (result.status.canStart) price = await resumePrice(runtime, actor.owner.id, result.memorialId);
    } else {
      screen = { kind: result.kind };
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
