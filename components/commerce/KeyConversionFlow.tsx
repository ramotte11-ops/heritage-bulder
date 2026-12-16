"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { StageIntro, surfaceClass } from "@/components/builder/preview/publication/publication-parts";
import styles from "@/components/builder/preview/publication/publication.module.css";
import {
  INITIAL_KEY_CONVERSION_VIEW,
  NOTICES,
  PREMIUM_BENEFITS,
  PREMIUM_PRICE_LABEL,
  STAGE_AFTER,
  STAGE_BEFORE,
  formatFrenchDate,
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
}: {
  action: Action;
  target: KeyConversionTarget;
  builderHref: string;
  spaceHref: string;
}) {
  const [view, formAction, pending] = useActionState(action, INITIAL_KEY_CONVERSION_VIEW);
  const [key, setKey] = useState("");

  const portrait = (
    <figure className={keyStyles.target} data-key-conversion-target="">
      {target.photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- URL signée courte, comme la carte de l'espace familial.
        <img className={keyStyles.photo} src={target.photoUrl} alt={`Photographie de ${target.displayName}`} />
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
        Retour au Builder
      </Link>
      <Link href={spaceHref} className={`${styles.ghost} ${pageStyles.secondaryAction}`} data-action-rank="secondary">
        Retour à mon espace familial
      </Link>
    </div>
  );

  if (view.step === "done") {
    const until = formatFrenchDate(view.completeUntil);
    return (
      <section className={surfaceClass(styles.invite)} aria-labelledby="key-conversion-title" data-key-conversion="done">
        <div className={styles.inviteInner}>
          <StageIntro eyebrow="Hommage Premium" title="Conversion confirmée" lede={STAGE_AFTER[view.stage]} titleId="key-conversion-title" />
          {portrait}
          <p role="status" className={styles.actionNote}>
            {until ? `Premium actif jusqu’au ${until}.` : "Les dix années Premium commenceront à la première publication."}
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
          <StageIntro eyebrow="Hommage Premium" title="Conversion non effectuée" lede={NOTICES[view.notice]} titleId="key-conversion-title" />
          {portrait}
          {backLinks}
        </div>
      </section>
    );
  }

  const confirming = view.step === "confirm";
  const expires = confirming ? formatFrenchDate(view.keyExpiresAt) : null;
  return (
    <section className={surfaceClass(styles.invite)} aria-labelledby="key-conversion-title" data-key-conversion={view.step}>
      <div className={styles.inviteInner}>
        <StageIntro
          eyebrow="Hommage Premium"
          title={confirming ? "Confirmez l’hommage à convertir" : "Utiliser une clé ou une carte cadeau"}
          lede={
            confirming
              ? "Vérifiez qu’il s’agit bien de l’hommage auquel vous destinez cette clé. Rien n’est utilisé avant votre confirmation."
              : "Saisissez la clé HERITAGE reçue avec votre carte cadeau ou de la part de votre professionnel. Elle est vérifiée sans être utilisée."
          }
          titleId="key-conversion-title"
        />
        {portrait}
        {confirming ? (
          <div className={keyStyles.summary} data-key-conversion-summary="">
            <ul className={keyStyles.benefits}>
              {PREMIUM_BENEFITS.map((benefit) => (
                <li key={benefit}>{benefit}</li>
              ))}
            </ul>
            <dl className={keyStyles.price}>
              <div>
                <dt>Hommage Premium</dt>
                <dd>{PREMIUM_PRICE_LABEL}</dd>
              </div>
              <div>
                <dt>Réglé par votre clé</dt>
                <dd>− {PREMIUM_PRICE_LABEL}</dd>
              </div>
              <div className={keyStyles.total}>
                <dt>Reste à payer</dt>
                <dd>0 €</dd>
              </div>
            </dl>
            <p className={styles.offerUnder}>{STAGE_BEFORE[view.stage]}</p>
            {expires ? <p className={styles.actionNote}>Clé valable jusqu’au {expires}.</p> : null}
          </div>
        ) : null}
        <form action={formAction} className={keyStyles.form}>
          <label className={keyStyles.field}>
            <span>Clé HERITAGE</span>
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
              <span>Je confirme vouloir passer l’hommage de {target.displayName} en Premium avec cette clé.</span>
            </label>
          ) : null}
          <input type="hidden" name="intent" value={confirming ? "confirm" : "check"} />
          <button type="submit" disabled={pending} className={`${styles.primary} ${pageStyles.primaryAction}`}>
            {pending ? "Vérification…" : confirming ? "Confirmer la conversion" : "Vérifier ma clé"}
          </button>
          {view.notice ? (
            <p role="alert" className={keyStyles.error}>
              {NOTICES[view.notice]}
            </p>
          ) : null}
        </form>
        <div className={`${styles.inviteActions} ${pageStyles.actions}`}>
          <Link href={spaceHref} className={`${styles.ghost} ${pageStyles.secondaryAction}`} data-action-rank="secondary">
            Retour à mon espace familial
          </Link>
        </div>
      </div>
    </section>
  );
}
