"use client";

import Link from "@/components/navigation/IntentLink";
import { useState } from "react";
import type { Language } from "@/config/languages";
import type { FamilyStartResult, PartnerCodeActions, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import type { CompleteOfferPrice, PreviewOfferChoice } from "@/lib/memorial/publication-preview-types";
import { translate } from "@/lib/i18n/translate";
import { StageIntro, surfaceClass } from "@/components/builder/preview/publication/publication-parts";
import { CompleteOfferSummary, offerPriceFromQuote } from "@/components/builder/preview/publication/OfferChoice";
import styles from "@/components/builder/preview/publication/publication.module.css";
import pageStyles from "./commerce-page.module.css";
import { CompleteCheckoutButton } from "./CompleteCheckoutButton";
import { PartnerCodeField } from "./PartnerCodeField";

/**
 * Chef 10, 10-C.1-C — l'hommage complet proposé depuis l'espace familial,
 * pour un hommage déjà publié, retiré ou en préparation (conversion du MÊME
 * hommage : même identifiant, même adresse, mêmes contenus).
 *
 * Composition À SOUMETTRE À LA PO : l'introduction de scène et la carte
 * « complet » de l'interface E (même sommaire, même bouton), seules, sur la
 * surface de l'hommage. Aucune relance, aucun compte à rebours.
 */
export function CompleteOfferPage({
  language,
  ambiance,
  complete,
  start,
  partnerCode,
  neverPublished,
  withdrawn,
  spaceHref,
}: {
  language: Language;
  ambiance: "light" | "dark";
  complete: PreviewOfferChoice["complete"];
  start: (presented: PresentedQuote | null) => Promise<FamilyStartResult>;
  /** INFLUENCE-01 — saisie d'un code partenaire. */
  partnerCode?: PartnerCodeActions;
  neverPublished: boolean;
  withdrawn: boolean;
  spaceHref: string;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  // 10-C.2 — tarif re-confirmé par le serveur : même carte, même place.
  const [confirmedPrice, setConfirmedPrice] = useState<CompleteOfferPrice | null>(null);
  const shown = confirmedPrice === null ? complete : { ...complete, price: confirmedPrice };
  return (
    <section className={surfaceClass(styles.invite)} data-ambiance={ambiance} data-commerce-offer="" aria-labelledby="commerce-offer-title">
      <div className={styles.inviteInner}>
        <div className={styles.offer}>
          <StageIntro eyebrow={t("commerce.offerEyebrow")} title={t("commerce.offerTitle")} lede={t("commerce.offerLede")} titleId="commerce-offer-title" />
          <section className={`${styles.offerCard} ${styles.offerCardComplete} ${pageStyles.offerCardCompact}`} aria-labelledby="commerce-offer-complete" data-offer="complete">
            <CompleteOfferSummary
              language={language}
              complete={shown}
              headingId="commerce-offer-complete"
              yearsTextKey={neverPublished ? undefined : "commerce.yearsFromActivation"}
            />
            <PartnerCodeField language={language} price={shown.price} actions={partnerCode} onChange={setConfirmedPrice} />
            <CompleteCheckoutButton
              language={language}
              start={start}
              price={shown.price}
              onPriceChanged={(quote) => setConfirmedPrice(offerPriceFromQuote(quote))}
              label={t("offer.completeCta")}
              className={`${styles.primary} ${pageStyles.primaryAction} ${pageStyles.offerCta}`}
              noticeClassName={`${styles.offerNotice} ${pageStyles.offerCtaNote}`}
              alertClassName={`${styles.offerNotice} ${pageStyles.offerCtaNote}`}
            />
            {neverPublished ? <p className={styles.offerUnder}>{t("commerce.notPublishedYet")}</p> : null}
            {withdrawn ? <p className={styles.offerUnder}>{t("commerce.offerStaysPrivate")}</p> : null}
          </section>
          <p className={styles.actionNote}>{t("commerce.secureNote")}</p>
          <div className={`${styles.inviteActions} ${pageStyles.actions}`}>
            <Link href={spaceHref} className={`${styles.ghost} ${pageStyles.secondaryAction}`} data-action-rank="secondary">
              {t("commerce.backToSpace")}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
