"use client";

import { useId, useState } from "react";
import type { Language } from "@/config/languages";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import { FREE_PUBLIC_DAYS } from "@/lib/memorial/publication-recap";
import type { CompleteOfferPrice, PreviewOfferChoice } from "@/lib/memorial/publication-preview-types";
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
 * - « Vous possédez déjà une clé HERITAGE ? » n'est jamais un lien vers
 *   /activate (qui crée un NOUVEL hommage) : il le dit, dans la carte.
 *
 * Affichage seulement. Le tarif vient des données du serveur, jamais du code.
 */

export interface OfferChoiceProps {
  language: Language;
  offer: PreviewOfferChoice;
  titleId: string;
  onChooseFree: () => void;
  busy?: boolean;
}

const FREE_UNAVAILABLE: Record<Exclude<PreviewOfferChoice["free"]["eligibility"], "eligible">, TranslationKey> = {
  used: "offer.freeUsed",
  expired: "offer.freeExpired",
};

/** The language's own currency layout (symbol before or after the amount); no cents when the amount is whole. */
export function formatOfferPrice(price: CompleteOfferPrice, language: Language): string {
  const whole = price.amountMinor % 100 === 0;
  return new Intl.NumberFormat(language, {
    style: "currency",
    currency: price.currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(price.amountMinor / 100);
}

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

export function OfferChoice({ language, offer, titleId, onChooseFree, busy = false }: OfferChoiceProps) {
  const t = (key: TranslationKey) => translate(language, key);
  const [completeChosen, setCompleteChosen] = useState(false);
  const [keyAsked, setKeyAsked] = useState(false);
  const ids = useId();
  const freeLaterId = `${ids}-free-later`;
  const freeReasonId = `${ids}-free-reason`;
  const completeNoticeId = `${ids}-complete-notice`;
  const keyNoticeId = `${ids}-key-notice`;

  const eligibility = offer.free.eligibility;
  const freeReason = eligibility === "eligible" ? null : FREE_UNAVAILABLE[eligibility];
  const price = offer.complete.price;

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
          <h3 id={`${ids}-complete`} className={styles.offerName}>
            {t("offer.completeName")}
          </h3>
          <p className={styles.offerFigure}>
            <span className={styles.offerWords}>{t("publish.completeYears")}</span>
          </p>
          <p className={styles.offerFigureText}>{t("publish.completeYearsText")}</p>
          <p className={styles.offerPrice} data-offer-price={price === null ? "pending" : price.amountMinor}>
            {price === null ? (
              <i>{t("offer.pricePending")}</i>
            ) : (
              <>
                <b>{formatOfferPrice(price, language)}</b> <span>{t("offer.priceTerms")}</span>
              </>
            )}
          </p>
          <Contents
            items={[
              { label: t("offer.allSections") },
              { label: t("visibility.section.gallery"), detail: translateWith(language, "offer.galleryUpTo", { count: offer.complete.galleryTarget }) },
              { label: t("offer.videos"), detail: translateWith(language, "offer.videosUpTo", { count: offer.complete.maxVideos, minutes: offer.complete.maxVideoMinutes }) },
              { label: t("visibility.section.testimonials") },
              { label: t("offer.shareLink") },
            ]}
          />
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
          <button
            type="button"
            className={styles.offerKey}
            aria-expanded={keyAsked}
            aria-controls={keyNoticeId}
            onClick={() => setKeyAsked(true)}
            data-offer-key=""
          >
            {t("offer.keyLink")}
          </button>
          <p id={keyNoticeId} className={styles.offerNotice} role="status" hidden={!keyAsked} data-offer-key-soon="">
            {keyAsked ? t("offer.keySoon") : null}
          </p>
        </section>
      </div>
    </div>
  );
}
