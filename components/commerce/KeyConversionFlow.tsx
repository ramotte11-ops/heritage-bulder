"use client";

import Link from "@/components/navigation/IntentLink";
import { useActionState, useState, type ReactNode } from "react";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import { StageIntro, surfaceClass } from "@/components/builder/preview/publication/publication-parts";
import styles from "@/components/builder/preview/publication/publication.module.css";
import type { Language } from "@/config/languages";
import {
  INITIAL_KEY_CONVERSION_VIEW,
  keyConversionTexts,
  type KeyConversionView,
} from "@/lib/entitlement/key-conversion-view";
import type { HeroCropWindowGeometry } from "@/lib/memorial/hero-crop-geometry";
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
 *
 * T2-UX (UX-01, 02, 03, 07, 12) : composition resserrée (le cadre de « La
 * dernière page » garde ses matières, pas ses respirations de publication),
 * durée dite une seule fois, clé masquée une fois vérifiée, attente portée
 * par `PendingActionLabel`, réussite titrée selon l'état réel.
 */

export interface KeyConversionTarget {
  memorialId: string;
  displayName: string;
  years: string | null;
  photoUrl: string | null;
  /** Cadrage confirmé par la famille, même géométrie que la carte de l'espace familial. */
  photoFrame?: HeroCropWindowGeometry | null;
}

type Action = (state: KeyConversionView, formData: FormData) => Promise<KeyConversionView>;

/**
 * La clé vérifiée, montrée sans être relue en entier : le préfixe de version
 * et ses quatre derniers caractères. La valeur complète reste dans le
 * formulaire (le serveur la revérifie à la confirmation) ; ce masque est une
 * discrétion d'écran, pas une frontière de sécurité.
 */
export function maskActivationKey(raw: string): string {
  const compact = raw.replace(/[^0-9A-Za-z]/g, "").toUpperCase();
  const hasPrefix = /^HH1/.test(compact);
  const body = hasPrefix ? compact.slice(3) : compact;
  const tail = body.slice(-4);
  return `${hasPrefix ? "HH1-" : ""}••••-••••-${tail}`;
}

export function KeyConversionFlow({
  action,
  target,
  builderHref,
  spaceHref,
  publicHref = null,
  returnToPreview = false,
  language,
}: {
  action: Action;
  target: KeyConversionTarget;
  builderHref: string;
  spaceHref: string;
  /** L'adresse publique, seulement quand l'hommage est réellement en ligne. */
  publicHref?: string | null;
  returnToPreview?: boolean;
  language: Language;
}) {
  const t = keyConversionTexts(language);
  const [view, formAction, pending] = useActionState(action, INITIAL_KEY_CONVERSION_VIEW);
  const [key, setKey] = useState("");
  // « Modifier la clé » : retour à la saisie sans recharger la page, pour la
  // réponse affichée à cet instant. La réponse suivante du serveur referme
  // d'elle-même ce retour ; rien n'est consommé par une nouvelle vérification.
  const [editingView, setEditingView] = useState<KeyConversionView | null>(null);
  const editingKey = editingView === view;

  const frame = target.photoFrame ?? null;
  const portrait = (
    <figure className={keyStyles.target} data-key-conversion-target="">
      <div className={keyStyles.window}>
        {target.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- URL signée courte, comme la carte de l'espace familial.
          <img
            className={frame ? keyStyles.photo : `${keyStyles.photo} ${keyStyles.photoCover}`}
            src={target.photoUrl}
            alt={t.text("keyConversion.photoAlt", { name: target.displayName })}
            style={
              frame
                ? {
                    left: `${frame.leftPercent}%`,
                    top: `${frame.topPercent}%`,
                    width: `${frame.widthPercent}%`,
                    height: `${frame.heightPercent}%`,
                  }
                : undefined
            }
          />
        ) : (
          <div className={keyStyles.noPhoto} aria-hidden="true" />
        )}
      </div>
      <figcaption>
        <strong>{target.displayName}</strong>
        {target.years ? <span>{target.years}</span> : null}
      </figcaption>
    </figure>
  );

  const section = (state: string, children: ReactNode) => (
    <section
      className={`${surfaceClass(styles.invite)} ${keyStyles.flow}`}
      // A8 — light, as every commercial screen: the surface's colours (olive primary) need the ambiance.
      data-ambiance="light"
      aria-labelledby="key-conversion-title"
      data-key-conversion={state}
    >
      <div className={`${styles.inviteInner} ${keyStyles.inner}`}>{children}</div>
    </section>
  );

  const spaceLink = (
    <Link href={spaceHref} className={`${styles.ghost} ${pageStyles.secondaryAction}`} data-action-rank="secondary">
      {t.text("keyConversion.backSpace")}
    </Link>
  );

  if (view.step === "done") {
    const until = t.date(view.completeUntil);
    const online = view.stage === "online" && publicHref !== null;
    return section(
      "done",
      <>
        {portrait}
        <StageIntro
          eyebrow={t.text("keyConversion.eyebrow")}
          title={t.text("keyConversion.doneTitle")}
          lede={t.stageAfter(view.stage)}
          titleId="key-conversion-title"
        />
        {/* La durée n'est rappelée qu'une fois : datée quand elle a commencé ;
            pour un brouillon, la phrase d'état dit déjà quand elle commencera. */}
        {until && view.stage !== "draft" ? (
          <p role="status" className={`${styles.actionNote} ${keyStyles.until}`}>
            {t.text("keyConversion.activeUntil", { date: until })}
          </p>
        ) : null}
        <div className={`${styles.inviteActions} ${pageStyles.actions} ${keyStyles.actions}`}>
          {online ? (
            <a
              href={publicHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`${styles.primary} ${pageStyles.primaryAction}`}
              data-action-rank="primary"
              data-key-conversion-view=""
            >
              {t.text("keyConversion.viewTribute")}
              <span className={keyStyles.srOnly}> {t.text("keyConversion.newTab")}</span>
            </a>
          ) : (
            <Link href={builderHref} className={`${styles.primary} ${pageStyles.primaryAction}`} data-action-rank="primary">
              {t.text("keyConversion.backBuilder")}
            </Link>
          )}
          {spaceLink}
        </div>
      </>,
    );
  }

  if (view.step === "stopped") {
    return section(
      "stopped",
      <>
        {portrait}
        <StageIntro
          eyebrow={t.text("keyConversion.eyebrow")}
          title={t.text("keyConversion.stoppedTitle")}
          lede={t.notice(view.notice)}
          titleId="key-conversion-title"
        />
        <div className={`${styles.inviteActions} ${pageStyles.actions} ${keyStyles.actions}`}>
          <Link href={builderHref} className={`${styles.primary} ${pageStyles.primaryAction}`} data-action-rank="primary">
            {t.text("keyConversion.backBuilder")}
          </Link>
          {spaceLink}
        </div>
      </>,
    );
  }

  const confirming = view.step === "confirm" && !editingKey;
  const expires = view.step === "confirm" ? t.date(view.keyExpiresAt) : null;
  return section(
    confirming ? "confirm" : "enter",
    <>
      {portrait}
      <StageIntro
        eyebrow={t.text("keyConversion.eyebrow")}
        title={t.text(confirming ? "keyConversion.confirmTitle" : "keyConversion.enterTitle")}
        lede={t.text(confirming ? "keyConversion.confirmLede" : "keyConversion.enterLede")}
        titleId="key-conversion-title"
      />
      {confirming && view.step === "confirm" ? (
        <div className={keyStyles.summary} data-key-conversion-summary="">
          <ul className={keyStyles.benefits}>
            {t.benefits(view.stage).map((benefit) => (
              <li key={benefit}>{benefit}</li>
            ))}
          </ul>
          <div className={keyStyles.aside}>
            <dl className={keyStyles.price}>
              <div>
                <dt>{t.text("keyConversion.priceLabel")}</dt>
                <dd>{t.text("keyConversion.paidByKey")}</dd>
              </div>
              <div className={keyStyles.total}>
                <dt>{t.text("keyConversion.remaining")}</dt>
                <dd>{t.text("keyConversion.zero")}</dd>
              </div>
            </dl>
            <p className={keyStyles.stage}>{t.stageBefore(view.stage)}</p>
            {expires ? <p className={keyStyles.validity}>{t.text("keyConversion.keyValidUntil", { date: expires })}</p> : null}
          </div>
        </div>
      ) : null}
      <form
        action={formAction}
        className={keyStyles.form}
        aria-busy={pending || undefined}
      >
        {confirming ? (
          <div className={keyStyles.verified} data-key-conversion-masked="">
            <span className={keyStyles.verifiedLabel}>{t.text("keyConversion.keyVerified")}</span>
            <span className={keyStyles.verifiedKey}>{maskActivationKey(key)}</span>
            <button
              type="button"
              className={keyStyles.changeKey}
              onClick={() => setEditingView(view)}
              disabled={pending}
            >
              {t.text("keyConversion.changeKey")}
            </button>
            {/* La clé voyage avec la confirmation, comme avant : le serveur la
                revérifie et l'empreinte ; elle n'est simplement plus affichée. */}
            <input type="hidden" name="activationKey" value={key} />
          </div>
        ) : (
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
              readOnly={pending}
              placeholder="HH1-XXXXXXXX-XXXXXXXX-…"
            />
          </label>
        )}
        {confirming ? (
          <label className={keyStyles.confirm}>
            <input type="checkbox" name="confirmTarget" value={target.memorialId} required disabled={pending} />
            <span>{t.text("keyConversion.confirmCheckbox", { name: target.displayName })}</span>
          </label>
        ) : null}
        <input type="hidden" name="intent" value={confirming ? "confirm" : "check"} />
        <div className={keyStyles.formActions}>
          <button
            type="submit"
            disabled={pending}
            aria-busy={pending || undefined}
            className={`${styles.primary} ${pageStyles.primaryAction}`}
          >
            <PendingActionLabel
              pending={pending}
              pendingLabel={t.text(confirming ? "keyConversion.converting" : "keyConversion.checking")}
            >
              {t.text(confirming ? "keyConversion.confirmButton" : "keyConversion.checkButton")}
            </PendingActionLabel>
          </button>
          {returnToPreview && !pending ? (
            <Link href={builderHref} className={`${styles.ghost} ${pageStyles.secondaryAction}`} data-action-rank="secondary">
              {t.text("keyConversion.backBuilder")}
            </Link>
          ) : null}
          {spaceLink}
        </div>
        {view.notice && !editingKey ? (
          <p role="alert" className={keyStyles.error}>
            {t.notice(view.notice)}
          </p>
        ) : null}
      </form>
    </>,
  );
}
