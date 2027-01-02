"use client";

import { Suspense, lazy, useId, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import type { FamilyStartResult, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate, translateWith } from "@/lib/i18n/translate";
import { formatOfferPrice } from "@/lib/memorial/offer/format-offer-price";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";

// Chargée seulement si le serveur refuse pour une adresse non vérifiée, comme
// dans PreviewPublicationPanel : ce module ne doit jamais atteindre
// statiquement une Server Action (graphe du Builder invité).
const EmailVerificationStep = lazy(() =>
  import("@/components/auth/EmailVerificationStep").then((module) => ({ default: module.EmailVerificationStep })),
);

/**
 * Chef 10, 10-C.1-C — « Choisir l'hommage complet », relié au paiement.
 *
 * `start` est l'action serveur LIÉE à l'hommage autorisé par la page
 * (`startCompleteCheckoutAction.bind(null, memorialId)`) : le navigateur ne
 * fournit ni devise, ni propriétaire, ni commande. 10-C.2 — il rend le tarif
 * qu'il a AFFICHÉ (version + montant, tels que le serveur les a rendus) :
 * une affirmation que le serveur compare au tarif applicable. S'il a changé,
 * rien n'est engagé : le nouveau tarif est dit (`price_changed`) et le
 * prochain clic le confirme. Jamais de débit silencieux. Une seule
 * demande à la fois (double clic, demandes concurrentes) ; le serveur
 * retrouve de toute façon une tentative déjà engagée.
 *
 * Après le choix : une attente claire, puis la redirection vers la session
 * Stripe Checkout hébergée que le serveur a vérifiée comme proposable en
 * dernier. Tout autre résultat est dit sobrement, sans détail technique ; le
 * travail de la famille n'est jamais touché.
 */

export interface CompleteCheckoutButtonProps {
  language: Language;
  start: (presented: PresentedQuote | null) => Promise<FamilyStartResult>;
  /** 10-C.2 — le tarif affiché à la famille (rendu par le serveur), ou null. */
  price?: PresentedQuote | null;
  /** 10-C.2 — le serveur a rendu un nouveau tarif : la page l'affiche à la place de l'ancien. */
  onPriceChanged?: (price: PresentedQuote) => void;
  label: string;
  className: string;
  /** Classes des messages (reprises de la surface qui accueille le bouton). */
  noticeClassName: string;
  alertClassName: string;
  disabled?: boolean;
  /** Redirection : remplaçable dans les tests et le pilote. */
  navigate?: (url: string) => void;
  /** Appelé quand le résultat dit un état que la page doit relire. */
  onSettled?: (result: FamilyStartResult) => void;
}

const MESSAGES: Partial<Record<FamilyStartResult["kind"], { key: TranslationKey; tone: "notice" | "alert" }>> = {
  pending: { key: "commerce.pendingText", tone: "notice" },
  verifying: { key: "commerce.verifyingText", tone: "notice" },
  already_complete: { key: "commerce.alreadyCompleteTitle", tone: "notice" },
  review: { key: "commerce.reviewTitle", tone: "notice" },
  closed: { key: "commerce.closedTitle", tone: "alert" },
  refused: { key: "commerce.refused", tone: "alert" },
  unavailable: { key: "commerce.unavailableText", tone: "alert" },
  email_unverified: { key: "commerce.emailUnverified", tone: "notice" },
};

export function CompleteCheckoutButton({
  language,
  start,
  price = null,
  onPriceChanged,
  label,
  className,
  noticeClassName,
  alertClassName,
  disabled = false,
  navigate = (url) => window.location.assign(url),
  onSettled,
}: CompleteCheckoutButtonProps) {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [result, setResult] = useState<FamilyStartResult | null>(null);
  // Le tarif que la famille a vu en dernier : l'affiché, puis celui re-confirmé.
  const [reconfirmed, setReconfirmed] = useState<PresentedQuote | null>(null);
  // Un tarif rendu par la page (code partenaire saisi ou retiré, relecture) remplace le re-confirmé.
  const [basis, setBasis] = useState(price);
  if (price !== basis) {
    setBasis(price);
    setReconfirmed(null);
  }
  const presented = reconfirmed ?? price;
  const messageId = useId();
  const t = (key: TranslationKey) => translate(language, key);

  async function choose() {
    if (inFlight.current || disabled || awaitingDecision) return;
    inFlight.current = true;
    setPending(true);
    setResult(null);
    let outcome: FamilyStartResult;
    try {
      outcome = await start(presented === null ? null : {
        version: presented.version,
        amountMinor: presented.amountMinor,
        // INFLUENCE-01 — seulement quand un code est montré : départ inchangé sinon.
        ...(presented.partner ? { partner: { code: presented.partner.code, totalMinor: presented.partner.totalMinor } } : {}),
      });
    } catch {
      outcome = { kind: "unavailable" };
    }
    if (outcome.kind === "redirect") {
      // La page reste en attente jusqu'au départ : aucun second clic.
      setRedirecting(true);
      navigate(outcome.url);
      return;
    }
    inFlight.current = false;
    setPending(false);
    if (outcome.kind === "price_changed") {
      setReconfirmed(outcome.price);
      onPriceChanged?.(outcome.price);
    }
    if (outcome.kind === "code_unavailable" && presented !== null) {
      const full = { ...presented, partner: null };
      setReconfirmed(full);
      onPriceChanged?.(full);
    }
    setResult(outcome);
    onSettled?.(outcome);
  }

  const message = result === null ? undefined
    : result.kind === "price_changed" ? { key: "commerce.priceChanged" as const, tone: "notice" as const }
    : result.kind === "code_unavailable" ? { key: "commerce.codeUnavailable" as const, tone: "notice" as const }
    : MESSAGES[result.kind];
  const messageText = message === undefined ? null
    : result?.kind === "price_changed" ? translateWith(language, message.key, { price: formatOfferPrice({ amountMinor: result.price.partner?.totalMinor ?? result.price.amountMinor }, language) })
    : result?.kind === "code_unavailable" ? translateWith(language, message.key, { price: formatOfferPrice({ amountMinor: presented?.amountMinor ?? 0 }, language) })
    : t(message.key);
  const busy = pending || redirecting;
  const awaitingDecision = result?.kind === "pending" || result?.kind === "verifying" || result?.kind === "review" || result?.kind === "already_complete";

  return (
    <>
      <button
        type="button"
        className={className}
        disabled={disabled || busy || awaitingDecision}
        aria-busy={busy || undefined}
        aria-describedby={message ? messageId : undefined}
        onClick={() => void choose()}
        data-complete-checkout=""
      >
        <PendingActionLabel pending={busy} pendingLabel={t("commerce.preparing")}>
          {label}
        </PendingActionLabel>
      </button>
      {busy ? (
        <p className={noticeClassName} data-complete-checkout-pending="">
          {t("commerce.secureNote")}
        </p>
      ) : null}
      {message ? (
        <p
          id={messageId}
          className={message.tone === "alert" ? alertClassName : noticeClassName}
          role={message.tone === "alert" ? "alert" : "status"}
          data-complete-checkout-result={result?.kind}
        >
          {messageText}
        </p>
      ) : null}
      {result?.kind === "email_unverified" ? (
        <Suspense fallback={<PendingActionLabel pending pendingLabel={t("common.pleaseWait")}>{null}</PendingActionLabel>}>
          <EmailVerificationStep language={language} onVerified={() => setResult(null)} accountEmail={null} />
        </Suspense>
      ) : null}
    </>
  );
}
