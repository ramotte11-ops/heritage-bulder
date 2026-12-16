"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { StageIntro, surfaceClass } from "@/components/builder/preview/publication/publication-parts";
import styles from "@/components/builder/preview/publication/publication.module.css";
import type { Language } from "@/config/languages";
import {
  INITIAL_KEY_CONVERSION_VIEW,
  keyConversionTexts,
  type KeyConversionView,
} from "@/lib/entitlement/key-conversion-view";
import pageStyles from "./commerce-page.module.css";
import keyStyles from "./key-conversion.module.css";

/**
 * Chef 14, 14-T2 — « J'ai une clé ou une carte cadeau ».
 *
 * Trois temps, toujours décidés par le serveur :
 *  1. saisie de la clé (vérifiée sans être consommée) ;
 *  2. confirmation explicite de l'hommage visé : nom, photographie si elle
 *     existe, avantages Premium, reste à payer 0 €, conséquence exacte sur la
 *     visibilité ; une case à cocher porte l'identifiant de CET hommage ;
 *  3. résultat réel relu en base, puis retour au Builder ou à l'espace.
 * La clé saisie reste dans ce formulaire ; l'identifiant de tentative est
 * fixé par la page, si bien qu'un double envoi ou un réessai ne consomme
 * jamais une seconde fois.
 * Tous les textes viennent du sous-dictionnaire `keyConversion` (FR, EN, ES).
 */

export interface KeyConversionTarget {
  memorialId: string;
  displayName: string;
  years: string | null;
  photoUrl: string | null;
}

type Action = (state: KeyConversionView, formData: FormData) => Promise<KeyConversionView>;

export function KeyConversionFlow({
  action,
  target,
  builderHref,
  spaceHref,
  language,
}: {
  action: Action;
  target: KeyConversionTarget;
  builderHref: string;
  spaceHref: string;
  language: Language;
}) {
  const t = keyConversionTexts(language);
  const price = t.text("keyConversion.price");
  const [view, formAction, pending] = useActionState(action, INITIAL_KEY_CONVERSION_VIEW);
  const [key, setKey] = useState("");

  const portrait = (
    <figure className={keyStyles.target} data-key-conversion-target="">
      {target.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL signée courte, comme la carte de l'espace familial.
        <img className={keyStyles.photo} src={target.photoUrl} alt={t.text("keyConversion.photoAlt", { name: target.displayName })} />
      ) : (
        <div className={keyStyles.noPhoto} aria-hidden="true" />
      )}
      <figcaption>
        <strong>{target.displayName}</strong>
        {target.years ? <span>{target.years}</span> : null}
      </figcaption>
    </figure>
  );

  const backLinks = (
    <div className={`${styles.inviteActions} ${pageStyles.actions}`}>
      <Link href={builderHref} className={`${styles.primary} ${pageStyles.primaryAction}`} data-action-rank="primary">
        {t.text("keyConversion.backBuilder")}
      </Link>
      <Link href={spaceHref} className={`${styles.ghost} ${pageStyles.secondaryAction}`} data-action-rank="secondary">
        {t.text("keyConversion.backSpace")}
      </Link>
    </div>
  );

  if (view.step === "done") {
    const until = t.date(view.completeUntil);
    return (
      <section className={surfaceClass(styles.invite)} aria-labelledby="key-conversion-title" data-key-conversion="done">
        <div className={styles.inviteInner}>
          <StageIntro
            eyebrow={t.text("keyConversion.eyebrow")}
            title={t.text("keyConversion.doneTitle")}
            lede={t.stageAfter(view.stage)}
            titleId="key-conversion-title"
          />
          {portrait}
          <p role="status" className={styles.actionNote}>
            {until ? t.text("keyConversion.activeUntil", { date: until }) : t.text("keyConversion.startsAtPublication")}
          </p>
          {backLinks}
        </div>
      </section>
    );
  }

  if (view.step === "stopped") {
    return (
      <section className={surfaceClass(styles.invite)} aria-labelledby="key-conversion-title" data-key-conversion="stopped">
        <div className={styles.inviteInner}>
          <StageIntro
            eyebrow={t.text("keyConversion.eyebrow")}
            title={t.text("keyConversion.stoppedTitle")}
            lede={t.notice(view.notice)}
            titleId="key-conversion-title"
          />
          {portrait}
          {backLinks}
        </div>
      </section>
    );
  }

  const confirming = view.step === "confirm";
  const expires = confirming ? t.date(view.keyExpiresAt) : null;
  return (
    <section className={surfaceClass(styles.invite)} aria-labelledby="key-conversion-title" data-key-conversion={view.step}>
      <div className={styles.inviteInner}>
        <StageIntro
          eyebrow={t.text("keyConversion.eyebrow")}
          title={t.text(confirming ? "keyConversion.confirmTitle" : "keyConversion.enterTitle")}
          lede={t.text(confirming ? "keyConversion.confirmLede" : "keyConversion.enterLede")}
          titleId="key-conversion-title"
        />
        {portrait}
        {confirming ? (
          <div className={keyStyles.summary} data-key-conversion-summary="">
            <ul className={keyStyles.benefits}>
              {t.benefits.map((benefit) => (
                <li key={benefit}>{benefit}</li>
              ))}
            </ul>
            <dl className={keyStyles.price}>
              <div>
                <dt>{t.text("keyConversion.priceLabel")}</dt>
                <dd>{price}</dd>
              </div>
              <div>
                <dt>{t.text("keyConversion.paidByKey")}</dt>
                <dd>− {price}</dd>
              </div>
              <div className={keyStyles.total}>
                <dt>{t.text("keyConversion.remaining")}</dt>
                <dd>{t.text("keyConversion.zero")}</dd>
              </div>
            </dl>
            <p className={styles.offerUnder}>{t.stageBefore(view.stage)}</p>
            {expires ? <p className={styles.actionNote}>{t.text("keyConversion.keyValidUntil", { date: expires })}</p> : null}
          </div>
        ) : null}
        <form action={formAction} className={keyStyles.form}>
          <label className={keyStyles.field}>
            <span>{t.text("keyConversion.keyField")}</span>
            <input
              type="text"
              name="activationKey"
              required
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              readOnly={confirming}
              disabled={pending}
              placeholder="HH1-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX"
            />
          </label>
          {confirming ? (
            <label className={keyStyles.confirm}>
              <input type="checkbox" name="confirmTarget" value={target.memorialId} required disabled={pending} />
              <span>{t.text("keyConversion.confirmCheckbox", { name: target.displayName })}</span>
            </label>
          ) : null}
          <input type="hidden" name="intent" value={confirming ? "confirm" : "check"} />
          <button type="submit" disabled={pending} className={`${styles.primary} ${pageStyles.primaryAction}`}>
            {t.text(pending ? "keyConversion.checking" : confirming ? "keyConversion.confirmButton" : "keyConversion.checkButton")}
          </button>
          {view.notice ? (
            <p role="alert" className={keyStyles.error}>
              {t.notice(view.notice)}
            </p>
          ) : null}
        </form>
        <div className={`${styles.inviteActions} ${pageStyles.actions}`}>
          <Link href={spaceHref} className={`${styles.ghost} ${pageStyles.secondaryAction}`} data-action-rank="secondary">
            {t.text("keyConversion.backSpace")}
          </Link>
        </div>
      </div>
    </section>
  );
}
