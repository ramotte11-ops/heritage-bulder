"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Language } from "@/config/languages";
import type { CommerceStatusResult } from "@/lib/commerce/family/family-commerce-types";
import type { FamilyCommerceStatus, FamilyCommerceView, FamilyStartResult, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate } from "@/lib/i18n/translate";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import { Fleuron, surfaceClass } from "@/components/builder/preview/publication/publication-parts";
import styles from "@/components/builder/preview/publication/publication.module.css";
import pageStyles from "./commerce-page.module.css";

/** 10-C.1-C-R1 — hiérarchie des actions (PO) : principale et secondaire. */
const PRIMARY = `${styles.primary} ${pageStyles.primaryAction}`;
const SECONDARY = `${styles.ghost} ${pageStyles.secondaryAction}`;
import { CompleteCheckoutButton } from "./CompleteCheckoutButton";

/**
 * Chef 10, 10-C.1-C — l'état du paiement de l'hommage complet, tel que le
 * serveur l'a relu en base : après le retour de Stripe, après une
 * annulation, ou depuis l'espace familial.
 *
 * Composition : la surface d'invitation de « La dernière page » (05-R2-B),
 * dans l'ambiance de l'hommage (Light / Dark), sans nouvelle matière.
 *
 * Jamais de confirmation prématurée : « activé » n'est dit que si la base a
 * accordé les droits. Une vérification en cours est relue au plus quatre
 * fois, à intervalles croissants (3 s, 6 s, 12 s, 24 s), par une lecture SQL
 * seule ; ensuite, seule la famille relance, d'un geste. Aucun appel Stripe
 * depuis le navigateur.
 */

export type CommerceScreen =
  | { kind: "state"; status: FamilyCommerceStatus }
  | { kind: "unknown" }
  | { kind: "unavailable" };

export const STATUS_POLL_DELAYS_MS = [3_000, 6_000, 12_000, 24_000] as const;

const COPY: Record<FamilyCommerceView | "unknown" | "unavailable", { title: TranslationKey; text: TranslationKey }> = {
  confirmed: { title: "commerce.confirmedTitle", text: "commerce.confirmedText" },
  already_complete: { title: "commerce.alreadyCompleteTitle", text: "commerce.alreadyCompleteText" },
  verifying: { title: "commerce.verifyingTitle", text: "commerce.verifyingText" },
  activation_pending: { title: "commerce.activationPendingTitle", text: "commerce.activationPendingText" },
  activation_review: { title: "commerce.activationReviewTitle", text: "commerce.activationReviewText" },
  deferred: { title: "commerce.deferredTitle", text: "commerce.deferredText" },
  not_finalized: { title: "commerce.notFinalizedTitle", text: "commerce.notFinalizedText" },
  free: { title: "commerce.notFinalizedTitle", text: "commerce.notFinalizedText" },
  failed: { title: "commerce.failedTitle", text: "commerce.failedText" },
  review: { title: "commerce.reviewTitle", text: "commerce.reviewText" },
  closed: { title: "commerce.closedTitle", text: "commerce.closedText" },
  unknown: { title: "commerce.unknownTitle", text: "commerce.unknownText" },
  unavailable: { title: "commerce.unavailableTitle", text: "commerce.unavailableText" },
};

export interface CommerceStatusPanelProps {
  language: Language;
  ambiance: "light" | "dark";
  initial: CommerceScreen;
  /** Relecture SQL liée à l'hommage autorisé ; absente : aucune relecture. */
  refresh?: () => Promise<CommerceStatusResult>;
  /** Départ vers le paiement, lié à l'hommage autorisé ; absent : aucune reprise. */
  startCheckout?: (presented: PresentedQuote | null) => Promise<FamilyStartResult>;
  /**
   * 10-C.2 — le tarif de la reprise, rendu par le serveur : celui de la
   * dernière tentative de la famille, sinon le tarif applicable. S'il n'est
   * plus celui qui s'applique, le serveur rend le nouveau à confirmer.
   */
  price?: PresentedQuote | null;
  builderHref: string | null;
  spaceHref: string;
  /** Pilote et tests : délais de relecture. */
  pollDelaysMs?: readonly number[];
}

export function CommerceStatusPanel({
  language,
  ambiance,
  initial,
  refresh,
  startCheckout,
  price = null,
  builderHref,
  spaceHref,
  pollDelaysMs = STATUS_POLL_DELAYS_MS,
}: CommerceStatusPanelProps) {
  const [screen, setScreen] = useState<CommerceScreen>(initial);
  const [attempt, setAttempt] = useState(0);
  const [checking, setChecking] = useState(false);
  const title = useRef<HTMLHeadingElement | null>(null);
  const t = (key: TranslationKey) => translate(language, key);

  const status = screen.kind === "state" ? screen.status : null;
  const settling = status?.settling === true && refresh !== undefined;
  const exhausted = settling && attempt >= pollDelaysMs.length;

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!settling || exhausted || refresh === undefined) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setChecking(true);
      try {
        const next = await refresh();
        if (cancelled) return;
        if (next.kind === "status") setScreen({ kind: "state", status: next.status });
        else if (next.kind === "refused") setScreen({ kind: "unknown" });
      } catch {
        // Une relecture manquée n'efface rien : la suivante, ou la famille, relira.
      } finally {
        if (!cancelled) {
          setChecking(false);
          setAttempt((value) => value + 1);
        }
      }
    }, pollDelaysMs[attempt]);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [settling, exhausted, attempt, refresh, pollDelaysMs]);

  /** Une relecture immédiate, à la demande de la famille (une à la fois). */
  async function checkNow() {
    if (refresh === undefined || checking) return;
    setChecking(true);
    try {
      const next = await refresh();
      if (next.kind === "status") setScreen({ kind: "state", status: next.status });
      else if (next.kind === "refused") setScreen({ kind: "unknown" });
    } catch {
      // Rien n'est perdu ; la famille peut relancer.
    } finally {
      setChecking(false);
    }
  }

  const kind: FamilyCommerceView | "unknown" | "unavailable" = status?.view ?? (screen.kind === "state" ? "unavailable" : screen.kind);
  const copy = COPY[kind];
  const done = kind === "confirmed" || kind === "already_complete";
  const resumable = status !== null && status.canStart && startCheckout !== undefined;
  const canReturnToBuilder = status !== null && kind !== "closed" && builderHref !== null &&
    (done || resumable || status.neverPublished);
  const builderPrimary = canReturnToBuilder && !resumable && !exhausted;

  // 10-C.1-C-R1 : une seule action principale par écran ; le retour à
  // l'espace devient principal lorsqu'il est la seule action proposée.
  const hasPrimary = builderPrimary || resumable || exhausted;

  return (
    <section
      className={surfaceClass(styles.invite)}
      data-ambiance={ambiance}
      data-commerce-state={kind}
      aria-labelledby="commerce-status-title"
    >
      <div className={styles.inviteInner}>
        <div className={styles.inviteText} aria-live="polite">
          <p className={styles.eyebrow}>{t("commerce.offerEyebrow")}</p>
          <h1 id="commerce-status-title" className={`${styles.inviteTitle} ${pageStyles.announced}`} tabIndex={-1} ref={title}>
            {t(copy.title)}
          </h1>
          <Fleuron className={styles.inviteFleuron} />
          <p className={styles.inviteLede}>{t(copy.text)}</p>
          {done && status?.neverPublished ? (
            <p className={styles.notice} data-commerce-not-published="">
              {t("commerce.notPublishedYet")}
            </p>
          ) : null}
          {exhausted ? (
            <p className={styles.notice} role="status" data-commerce-still-verifying="">
              {t("commerce.stillVerifying")}
            </p>
          ) : null}

          <div className={`${styles.inviteActions} ${pageStyles.actions}`}>
            {done && builderHref !== null ? (
              <Link href={builderHref} className={PRIMARY} data-commerce-continue="" data-action-rank="primary">
                {t("commerce.continue")}
              </Link>
            ) : null}
            {resumable ? (
              <CompleteCheckoutButton
                language={language}
                start={startCheckout}
                price={price}
                label={t(kind === "free" ? "offer.completeCta" : "commerce.resume")}
                className={PRIMARY}
                noticeClassName={styles.notice}
                alertClassName={styles.alert}
              />
            ) : null}
            {exhausted ? (
              <button
                type="button"
                className={PRIMARY}
                disabled={checking}
                onClick={() => void checkNow()}
                data-commerce-check-again=""
                data-action-rank="primary"
              >
                <PendingActionLabel pending={checking} pendingLabel={t("commerce.checking")}>
                  {t("commerce.checkAgain")}
                </PendingActionLabel>
              </button>
            ) : null}
            {!done && canReturnToBuilder ? (
              <Link href={builderHref} className={builderPrimary ? PRIMARY : SECONDARY} data-action-rank={builderPrimary ? "primary" : "secondary"}>
                {t("commerce.continue")}
              </Link>
            ) : null}
            {(!resumable || !canReturnToBuilder || done) ? (
              <Link
                href={spaceHref}
                className={hasPrimary ? SECONDARY : PRIMARY}
                data-commerce-space=""
                data-action-rank={hasPrimary ? "secondary" : "primary"}
              >
                {t("commerce.backToSpace")}
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
