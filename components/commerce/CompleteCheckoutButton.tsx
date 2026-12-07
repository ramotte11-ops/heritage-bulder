"use client";

import { Suspense, lazy, useId, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import type { FamilyStartResult } from "@/lib/commerce/family/family-commerce-types";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate } from "@/lib/i18n/translate";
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
 * fournit ni prix, ni devise, ni propriétaire, ni commande. Une seule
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
  start: () => Promise<FamilyStartResult>;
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
  const messageId = useId();
  const t = (key: TranslationKey) => translate(language, key);

  async function choose() {
    if (inFlight.current || disabled) return;
    inFlight.current = true;
    setPending(true);
    setResult(null);
    let outcome: FamilyStartResult;
    try {
      outcome = await start();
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
    setResult(outcome);
    onSettled?.(outcome);
  }

  const message = result === null ? undefined : MESSAGES[result.kind];
  const busy = pending || redirecting;

  return (
    <>
      <button
        type="button"
        className={className}
        disabled={disabled || busy}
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
          {t(message.key)}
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
