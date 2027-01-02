"use client";

import { useId, useState } from "react";
import type { Language } from "@/config/languages";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { FREE_PUBLIC_DAYS } from "@/lib/memorial/publication-recap";
import type { CompleteOfferPrice, PreviewOfferChoice } from "@/lib/memorial/publication-preview-types";
import type { FamilyStartResult, PartnerCodeActions, PresentedPartner, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import { formatOfferPrice } from "@/lib/memorial/offer/format-offer-price";
import { CompleteCheckoutButton } from "@/components/commerce/CompleteCheckoutButton";
import { PartnerCodeField } from "@/components/commerce/PartnerCodeField";
import { StageIntro } from "./publication-parts";
import styles from "./publication.module.css";

/**
 * Chef 10, lot 10-B1 — « E · Le choix de l'offre », entre l'invitation A et
 * les récapitulatifs C / D (maquette V2 validée par la PO).
 *
 * Deux offres de même poids, sans badge ni mise en avant : la durée en grand
 * (comme C et D), un sommaire en filets pointillés, un bouton de choix au
 * fond légèrement soutenu, identique pour les deux.
 *
 * - « Choisir l'hommage gratuit » conduit au récapitulatif C (`onChooseFree`),
 *   seulement quand le compte peut encore publier gratuitement ; sinon le
 *   bouton est désactivé et une phrase calme dit pourquoi.
 * - « Choisir l'hommage complet » n'acquiert AUCUN droit : tant qu'aucun moyen
 *   d'obtention n'est raccordé (10-C, 10-D, 10-E), il ne mène ni à D, ni à un
 *   paiement, ni à une publication ; il le dit, dans la carte.
 *   10-C.1-C : quand le serveur décrit `acquisition: "checkout"` ET que la
 *   page fournit l'action liée (`startCheckout`), le même bouton, au même
 *   endroit, mène vers le paiement sécurisé (CompleteCheckoutButton). Les
 *   droits ne viennent que du paiement vérifié, jamais de ce clic.
 * - « Vous possédez déjà une clé HERITAGE ? » ouvre la conversion T2 de
 *   l'hommage autorisé, lorsque la page fournit cette destination.
 *
 * Affichage seulement. Le tarif vient des données du serveur, jamais du code.
 */

export interface OfferChoiceProps {
  language: Language;
  offer: PreviewOfferChoice;
  titleId: string;
  onChooseFree: () => void;
  busy?: boolean;
  /**
   * 10-C.1-C — l'action serveur liée à l'hommage autorisé ; absente : comportement 10-B1.
   * 10-C.2 — reçoit le tarif affiché ; le serveur le compare au tarif applicable.
   */
  startCheckout?: (presented: PresentedQuote | null) => Promise<FamilyStartResult>;
  /** INFLUENCE-01 — saisie d'un code partenaire ; absente ou programme fermé : aucun champ. */
  partnerCode?: PartnerCodeActions;
  keyConversionHref?: string;
}

const FREE_UNAVAILABLE: Record<Exclude<PreviewOfferChoice["free"]["eligibility"], "eligible">, TranslationKey> = {
  used: "offer.freeUsed",
  expired: "offer.freeExpired",
};

export { formatOfferPrice };

/** 10-C.2 — le tarif re-confirmé après un changement, sous la forme d'affichage. */
export function offerPriceFromQuote(quote: PresentedQuote): CompleteOfferPrice {
  return { version: quote.version, amountMinor: quote.amountMinor, currency: "EUR", taxIncluded: true, payment: "one_time", ...(quote.partner === undefined ? {} : { partner: partnerOf(quote.partner) }) };
}

const partnerOf = (partner: PresentedPartner | null): NonNullable<CompleteOfferPrice["partner"]> | null =>
  partner?.discountBasisPoints === undefined ? null
    : { code: partner.code, displayName: partner.displayName ?? "", discountBasisPoints: partner.discountBasisPoints, totalMinor: partner.totalMinor };

function Contents({ items }: { items: { label: string; detail?: string }[] }) {
  return (
    <ul className={styles.offerContents}>
      {items.map(({ label, detail }) => (
        <li key={label}>
          <span>{label}</span>
          <em>{detail ?? ""}</em>
        </li>
      ))}
    </ul>
  );
}

/**
 * 10-C.1-C — le sommaire de l'hommage complet (nom, durée, tarif, contenu),
 * extrait tel quel de la carte « complet » de E pour être repris, à
 * l'identique, sur la page de l'hommage complet de l'espace familial.
 */
export function CompleteOfferSummary({
  language,
  complete,
  headingId,
  yearsTextKey = "publish.completeYearsText",
}: {
  language: Language;
  complete: PreviewOfferChoice["complete"];
  headingId: string;
  /**
   * 10-C.1-C-R1 — point de départ des dix ans. Par défaut (aperçu, hommage
   * jamais publié) : la première publication. Hommage déjà publié ou retiré :
   * l'activation, selon le contrat de conversion.
   */
  yearsTextKey?: TranslationKey;
}) {
  const t = (key: TranslationKey) => translate(language, key);
  const price = complete.price;
  return (
    <>
      <h3 id={headingId} className={styles.offerName}>
        {t("offer.completeName")}
      </h3>
      <p className={styles.offerFigure}>
        <span className={styles.offerWords}>{t("publish.completeYears")}</span>
      </p>
      <p className={styles.offerFigureText}>{t(yearsTextKey)}</p>
      <p className={styles.offerPrice} data-offer-price={price === null ? "pending" : price.partner?.totalMinor ?? price.amountMinor}>
        {price === null ? (
          <i>{t("offer.pricePending")}</i>
        ) : price.partner ? (
          <>
            <span className={styles.srOnly}>{t("offer.priceBefore")} </span>
            <s>{formatOfferPrice(price, language)}</s>{" "}
            <span className={styles.srOnly}>{t("offer.priceAfter")} </span>
            <b>{formatOfferPrice({ amountMinor: price.partner.totalMinor }, language)}</b> <span>{t("offer.priceTerms")}</span>
          </>
        ) : (
          <>
            <b>{formatOfferPrice(price, language)}</b> <span>{t("offer.priceTerms")}</span>
          </>
        )}
      </p>
      <Contents
        items={[
          { label: t("offer.allSections") },
          { label: t("visibility.section.gallery"), detail: translateWith(language, "offer.galleryUpTo", { count: complete.galleryTarget }) },
          { label: t("offer.videos"), detail: translateWith(language, "offer.videosUpTo", { count: complete.maxVideos, minutes: complete.maxVideoMinutes }) },
          { label: t("visibility.section.testimonials") },
          { label: t("offer.shareLink") },
        ]}
      />
    </>
  );
}

export function OfferChoice({ language, offer, titleId, onChooseFree, busy = false, startCheckout, partnerCode, keyConversionHref }: OfferChoiceProps) {
  const t = (key: TranslationKey) => translate(language, key);
  const [completeChosen, setCompleteChosen] = useState(false);
  const [keyAsked, setKeyAsked] = useState(false);
  // 10-C.2 — le tarif re-confirmé par le serveur remplace l'affiché, au même endroit.
  const [confirmedPrice, setConfirmedPrice] = useState<CompleteOfferPrice | null>(null);
  const complete = confirmedPrice === null ? offer.complete : { ...offer.complete, price: confirmedPrice };
  const ids = useId();
  const freeLaterId = `${ids}-free-later`;
  const freeReasonId = `${ids}-free-reason`;
  const completeNoticeId = `${ids}-complete-notice`;
  const keyNoticeId = `${ids}-key-notice`;

  const eligibility = offer.free.eligibility;
  const freeReason = eligibility === "eligible" ? null : FREE_UNAVAILABLE[eligibility];

  return (
    <div className={styles.offer} data-publication-offer="">
      <StageIntro eyebrow={t("offer.eyebrow")} title={t("offer.title")} lede={t("offer.lede")} titleId={titleId} />
      <div className={styles.offerCards}>
        <section className={styles.offerCard} aria-labelledby={`${ids}-free`} data-offer="free" data-eligibility={eligibility}>
          <h3 id={`${ids}-free`} className={styles.offerName}>
            {t("offer.freeName")}
          </h3>
          <p className={styles.offerFigure}>
            <span className={styles.offerNumber}>{FREE_PUBLIC_DAYS}</span>
            <span className={styles.durationUnit}>{t("publish.durationDays")}</span>
          </p>
          <p className={styles.offerFigureText}>{t("publish.freeDurationText")}</p>
          <p className={styles.offerPrice}>
            <b>{t("offer.freePrice")}</b>
          </p>
          <Contents
            items={[
              { label: t("offer.sections") },
              { label: t("visibility.section.gallery"), detail: translateWith(language, "offer.galleryCount", { count: offer.free.galleryLimit }) },
              { label: t("visibility.section.testimonials") },
              { label: t("offer.shareLink") },
            ]}
          />
          <button
            type="button"
            className={styles.offerChoose}
            disabled={freeReason !== null || busy}
            aria-describedby={freeReason === null ? freeLaterId : freeReasonId}
            onClick={onChooseFree}
            data-offer-choose="free"
          >
            {t("offer.freeCta")}
          </button>
          {freeReason === null ? (
            <p id={freeLaterId} className={styles.offerUnder} data-offer-free-later="">
              {t("offer.freeLater")}
            </p>
          ) : (
            <p id={freeReasonId} className={styles.offerNotice} data-offer-free-unavailable={eligibility}>
              {t(freeReason)}
            </p>
          )}
        </section>

        <section className={`${styles.offerCard} ${styles.offerCardComplete}`} aria-labelledby={`${ids}-complete`} data-offer="complete">
          <CompleteOfferSummary language={language} complete={complete} headingId={`${ids}-complete`} />
          {offer.complete.acquisition === "checkout" && startCheckout !== undefined ? (
            <>
            <PartnerCodeField language={language} price={complete.price} actions={partnerCode} disabled={busy} onChange={setConfirmedPrice} />
            <CompleteCheckoutButton
              language={language}
              start={startCheckout}
              price={complete.price}
              onPriceChanged={(quote) => setConfirmedPrice(offerPriceFromQuote(quote))}
              label={t("offer.completeCta")}
              className={styles.offerChoose}
              noticeClassName={styles.offerNotice}
              alertClassName={styles.offerNotice}
              disabled={busy}
            />
            </>
          ) : (
            <>
            <button
              type="button"
              className={styles.offerChoose}
              aria-pressed={completeChosen}
              aria-controls={completeNoticeId}
              disabled={busy}
              onClick={() => setCompleteChosen(true)}
              data-offer-choose="complete"
            >
              {t("offer.completeCta")}
            </button>
            <p id={completeNoticeId} className={styles.offerNotice} role="status" hidden={!completeChosen} data-offer-complete-soon="">
              {completeChosen ? t("offer.completeSoon") : null}
            </p>
            </>
          )}
          {keyConversionHref !== undefined ? (
            <a
              className={styles.offerKey}
              href={busy ? undefined : keyConversionHref}
              aria-disabled={busy || undefined}
              data-offer-key=""
            >
              {t("offer.keyLink")}
            </a>
          ) : (
          <>
          <button
            type="button"
            className={styles.offerKey}
            aria-expanded={keyAsked}
            aria-controls={keyNoticeId}
            disabled={busy}
            onClick={() => setKeyAsked(true)}
            data-offer-key=""
          >
            {t("offer.keyLink")}
          </button>
          <p id={keyNoticeId} className={styles.offerNotice} role="status" hidden={!keyAsked} data-offer-key-soon="">
            {keyAsked ? t("offer.keySoon") : null}
          </p>
          </>
          )}
        </section>
      </div>
    </div>
  );
}
