"use client";

import { Suspense, lazy, useCallback, useEffect, useEffectEvent, useRef, useState, type ComponentProps } from "react";
import type { Language } from "@/config/languages";
import { translate, translateWith } from "@/lib/i18n/translate";
import type { PreviewPublication, PublishFromPreview, PublishFromPreviewOutcome } from "@/lib/memorial/publication-preview-types";
import type { PublicationRecap as PublicationRecapData } from "@/lib/memorial/publication-recap";
import type { FamilyStartResult, PartnerCodeActions, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import { WaitingLink } from "../WaitingLink";
import { PendingActionLabel } from "../PendingActionLabel";
import { FAMILY_SPACE_PATH } from "@/lib/builder/family-space";
import { memorialIdOfBuilderPath, publishedPath } from "@/lib/owner/sharing-paths";
import { heroPhotoPath } from "./hero-photo-path";
import { PublicationRecap } from "./PublicationRecap";
import { OfferChoice } from "./publication/OfferChoice";
import { OpenConfirmation, PublicationFailed, PublicationUnsure, RepublishedActions } from "./publication/PublicationAnswers";
import { PublishedActions } from "./publication/PublishedActions";
import { FloatingInvitation } from "./publication/FloatingInvitation";
import { usePublicationDoubt } from "./publication/use-publication-doubt";
import { useInvitation } from "./publication/use-invitation";
import { OpenGlyph, PublicationStage, Seal } from "./publication/publication-parts";
import styles from "./publication/publication.module.css";

// QG 004-B — loaded only when an authenticated publication is refused for an
// unverified address: the guest Builder (/creer), which shares this panel's
// module graph, must never statically reach a Server Action or Supabase
// (components/builder/guest/guest-import-graph.test.ts).
const EmailVerificationStep = lazy(() =>
  import("@/components/auth/EmailVerificationStep").then((module) => ({ default: module.EmailVerificationStep })),
);

/**
 * QG 008 Lot 3 — « Publier » in the private Preview of the AUTHENTICATED
 * Builder (BuilderPreviewHost renders this only when the page hands it a
 * `publish` action; the guest Builder and the pilots never do).
 *
 * 05-R2-B — « La dernière page », the compositions validated by the PO
 * (05-R2-A, docs/validation/05-r2a-derniere-page):
 * - A, the invitation: UX-D3 — a floating panel over the end of the Preview,
 *   never above the Hero. It arrives by itself once at most per opening of the
 *   Preview, and only when there is something to publish; closed, it leaves a
 *   pill. Every outcome is said in it;
 * - it opens the publication stage: the recap of the free (C) or complete (D)
 *   tribute — what will be public, what stays private, for how long — where,
 *   for an `avis` with more than six photos, the gallery choice is made (the
 *   six first are proposed; each change reloads the Preview and its
 *   fingerprint);
 * - « Confirmer la publication » sends ONLY the revision, the fingerprint and
 *   the selection currently shown — one call at a time — and shows the outcome;
 * - B, the address check, appears in the same stage only when the server
 *   refuses for an unverified address; once proven, publishing stays the
 *   family's own click.
 * - 09-Q: a first publication leads to its own page
 *   (/owner/hommages/{id}/publie), which reads the database again. While the
 *   server works the panel waits; an answer that never came, or a failure, is
 *   first checked against the database: « n'a pas abouti » is only said of a
 *   tribute that is really not published.
 * Display only: nothing here decides what is published.
 */

export interface PreviewPublicationPanelProps {
  language: Language;
  publication: PreviewPublication;
  /** 05-R1 — what the confirmation says (lib/memorial/publication-recap.ts). */
  recap: PublicationRecapData;
  publish: PublishFromPreview;
  /** Re-reads the Preview for this selection; `false` when it could not. */
  reload: (gallerySelection?: string[]) => Promise<boolean>;
  /** The authorized Builder route (for « Ajouter la photo principale »). */
  builderPath: string | null;
  onBackToCreation: () => void;
  /**
   * Chef 10, 10-C.1-C — l'action serveur liée à l'hommage autorisé
   * (`startCompleteCheckoutAction`). Passée seulement par la page du
   * Builder authentifié ; absente, « Choisir l'hommage complet » garde son
   * comportement 10-B1.
   */
  startCompleteCheckout?: (presented: PresentedQuote | null) => Promise<FamilyStartResult>;
  /** INFLUENCE-01 — saisie d'un code partenaire, liée au même hommage. */
  partnerCode?: PartnerCodeActions;
  keyConversionHref?: string;
  /** Another collection is being tried on: nothing is proposed meanwhile. */
  suspended?: boolean;
  /**
   * UX-F — the family asked to publish from outside the Preview: the
   * publication is there at once, without the tribute to go through first.
   * Leaving it before confirming returns to the screen it came from.
   */
  direct?: boolean;
}

const ERROR_KEYS = {
  hero_photo_required: "publish.heroPhotoRequired",
  free_window_closed: "publish.windowClosed",
  free_quota_reached: "publish.quotaReached",
  signed_out: "publish.signedOut",
  access_refused: "publish.accessRefused",
} as const;

type StageMode = "offer" | "recap" | "verify" | "ready";

/** The stage a first publication opens on; `null` when something must be said first. */
function firstStage(publication: PreviewPublication): StageMode | null {
  const { readiness, accessLevel, offerChoice } = publication;
  if (readiness !== "publishable" || freeRefusal(publication) !== null) return null;
  return accessLevel !== "avis" || offerChoice === undefined ? "recap" : "offer";
}

/** UX-G — the free publication cannot serve this tribute: the family is told
 * before it confirms anything, with what it can really do. */
function freeRefusal({ readiness, accessLevel, offerChoice, freeUnavailable }: PreviewPublication) {
  if (readiness !== "publishable" || accessLevel !== "avis") return null;
  const eligibility = freeUnavailable ?? offerChoice?.free.eligibility ?? "eligible";
  if (eligibility === "eligible") return null;
  return eligibility === "used" ? "free_quota_reached" : "free_window_closed";
}

const STAGE_TITLE_ID = "publication-stage-title";

export function PreviewPublicationPanel({
  language,
  publication,
  recap,
  publish,
  reload,
  builderPath,
  onBackToCreation,
  startCompleteCheckout,
  partnerCode,
  keyConversionHref,
  suspended = false,
  direct = false,
}: PreviewPublicationPanelProps) {
  const [stage, setStage] = useState<StageMode | null>(() => (direct ? firstStage(publication) : null));
  // Until the first answer of the server, or the stage left.
  const [cameToPublish, setCameToPublish] = useState(stage !== null);
  const [pending, setPending] = useState(false);
  const [checkoutPending, setCheckoutPending] = useState(false);
  const checkoutInFlight = useRef(false);
  const [reloading, setReloading] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [answered, setOutcome] = useState<PublishFromPreviewOutcome | null>(null);
  const doubt = usePublicationDoubt(publication, reload);
  // What the database says prevails over an answer that was lost.
  const outcome = doubt.settled ?? answered;
  const [justVerified, setJustVerified] = useState(false);
  // QG 004-B — the proof is recorded: the stage says so, publishing stays the family's click.
  const verified = useCallback(() => {
    setOutcome(null);
    setJustVerified(true);
    setStage((current) => (current === null ? null : "ready"));
  }, []);
  const republicationVerified = useCallback(() => setOutcome(null), []);
  const inFlight = useRef(false);
  const confirmButton = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (stage === "recap" || stage === "ready") confirmButton.current?.focus({ preventScroll: true });
    // 10-B1 — E opens on its first available choice (the free one, unless it is unavailable).
    if (stage === "offer") document.querySelector<HTMLButtonElement>("[data-offer-choose]:not(:disabled), [data-complete-checkout]:not(:disabled)")?.focus({ preventScroll: true });
  }, [stage]);

  const leaveStage = useEffectEvent(() => closeStage());
  useEffect(() => {
    if (stage === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !inFlight.current && !checkoutInFlight.current) {
        event.stopPropagation();
        leaveStage();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [stage]);

  const { gallery, readiness, republication } = publication;
  // Chef 10, 10-B1 — « E · Le choix de l'offre » s'intercale entre A et C
  // seulement quand le serveur l'a décrite (activée, première publication
  // d'un hommage gratuit). Sinon, A ouvre C ou D exactement comme avant.
  const offerChoice = readiness === "publishable" && publication.accessLevel === "avis" ? publication.offerChoice : undefined;
  // Never « prêt » when the free publication cannot serve, whether the server
  // knew it beforehand or has just answered so.
  const freeRefused =
    outcome === "free_quota_reached" || outcome === "free_window_closed" ? outcome : freeRefusal(publication);
  const refusal = freeRefused ?? (offerChoice === undefined && outcome === "access_refused" ? outcome : null);
  const proposes =
    outcome === "republished" || outcome === "republication_closed"
      ? false
      : readiness === "published"
        ? republication === "ready"
        : readiness === "publishable" && refusal === null && outcome !== "hero_photo_required" && outcome !== "published" && outcome !== "already_published";

  const { arrival, pill, end, show, dismiss } = useInvitation({
    watching: !suspended && stage === null,
    proposes,
    shownAtOnce: direct && !cameToPublish,
  });

  const published = outcome === "published" || outcome === "already_published" ||
    (readiness === "published" && republication === undefined);
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);

  if (suspended || readiness === "unavailable") return null;

  const invitation = (props: Omit<ComponentProps<typeof FloatingInvitation>, "language" | "ambiance" | "end" | "arrival" | "pill" | "proposes" | "locked" | "onOpen" | "onClose">) => (
    <FloatingInvitation
      {...props}
      language={language}
      ambiance={recap.ambiance}
      end={end}
      arrival={stage === null ? arrival : null}
      pill={pill && stage === null}
      proposes={proposes}
      locked={pending || reloading}
      onOpen={show}
      onClose={dismiss}
    />
  );

  const answer = (props: Pick<ComponentProps<typeof FloatingInvitation>, "state" | "title" | "lede" | "children"> & { locked?: boolean; onClose?: () => void }) => (
    <FloatingInvitation
      locked
      onClose={() => {}}
      {...props}
      language={language}
      ambiance={recap.ambiance}
      end={end}
      arrival="quick"
      pill={false}
      proposes={false}
      review={false}
      onOpen={show}
    />
  );

  // « Votre hommage est en cours de publication »: nothing to close, nothing to press twice.
  const memorialId = memorialIdOfBuilderPath(builderPath);
  const confirmed = memorialId !== null && (outcome === "published" || outcome === "already_published");
  if (pending || confirmed) {
    return answer({
      state: "waiting",
      title: t("publish.waitTitle"),
      lede: t("publish.waitText"),
      children: (
        <>
          <p className={styles.status}>
            <PendingActionLabel pending pendingLabel={t("common.pleaseWait")}>{null}</PendingActionLabel>
          </p>
          {confirmed && <OpenConfirmation href={publishedPath(memorialId)} />}
        </>
      ),
    });
  }

  if (doubt.state !== null) {
    const failed = doubt.state === "failed";
    const leave = () => {
      doubt.clear();
      dismiss();
    };
    return answer({
      state: failed ? "failed" : "unsure",
      title: t(failed ? "publish.failTitle" : "publish.unsureTitle"),
      lede: t(failed ? "publish.failText" : "publish.unsureText"),
      locked: false,
      onClose: leave,
      children: failed ? (
        <PublicationFailed language={language} onRetry={doubt.operation === "republish" ? () => { doubt.clear(); show(); } : () => { doubt.clear(); openStage(); }} />
      ) : (
        <PublicationUnsure language={language} checking={doubt.state === "checking"} onCheck={doubt.check} />
      ),
    });
  }

  if (published) {
    return invitation({
      state: "done",
      title: t(outcome === "published" ? "publish.done" : "publish.alreadyPublished"),
      review: false,
      children: <PublishedActions language={language} publicSlug={publication.publicSlug ?? null} onBackToCreation={onBackToCreation} />,
    });
  }

  const heroMissing = readiness === "hero_photo_required" || outcome === "hero_photo_required";
  const selection = gallery.selection;
  const busy = pending || reloading || checkoutPending;

  // The commercial choice shares the stage with the payment departure.
  // While the server answers, keep the other choices unavailable.
  async function startCheckout(presented: PresentedQuote | null): Promise<FamilyStartResult> {
    if (startCompleteCheckout === undefined || checkoutInFlight.current || inFlight.current) return { kind: "pending" };
    checkoutInFlight.current = true;
    setCheckoutPending(true);
    let redirecting = false;
    try {
      const result = await startCompleteCheckout(presented);
      redirecting = result.kind === "redirect";
      return result;
    } finally {
      if (!redirecting) {
        checkoutInFlight.current = false;
        setCheckoutPending(false);
      }
    }
  }
  const free = publication.accessLevel === "avis";

  async function changeSelection(mediaId: string, checked: boolean) {
    if (selection === undefined || busy) return;
    const wanted = new Set(selection);
    if (checked) wanted.add(mediaId);
    else wanted.delete(mediaId);
    if (wanted.size === 0 || (gallery.limit !== null && wanted.size > gallery.limit)) return;
    const next = gallery.choices.map((choice) => choice.mediaId).filter((id) => wanted.has(id));
    setReloading(true);
    setReloadFailed(false);
    setOutcome(null);
    try {
      setReloadFailed(!(await reload(next)));
    } catch {
      setReloadFailed(true);
    } finally {
      setReloading(false);
    }
  }

  async function confirm(operation?: "republish") {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setPending(true);
    let result: PublishFromPreviewOutcome | "unanswered";
    try {
      const selected = selection === undefined ? undefined : [...selection];
      result = operation === "republish"
        ? await publish(publication.revision, publication.digest, selected, operation)
        : await publish(publication.revision, publication.digest, selected);
      if (result === "preview_outdated") {
        await reload(selection === undefined ? undefined : [...selection]);
      }
    } catch {
      result = "unanswered";
    }
    inFlight.current = false;
    setPending(false);
    // 09-Q — the tribute may be published all the same: the database is asked, never the family.
    if (result === "failed" || result === "unanswered") {
      setOutcome(null);
      setCameToPublish(false);
      setStage(null);
      doubt.raise(operation, result === "unanswered");
      return;
    }
    setOutcome(result);
    if (result !== "email_unverified") setCameToPublish(false);
    // The answer to the family's own gesture, said at once.
    if (result !== "email_unverified") show();
    // T2-UX (UX-10) — one read of the Preview, to learn the public address
    // the database has just given the tribute. Read only; if it fails the
    // success screen keeps its other ways out.
    if (memorialId === null && (result === "published" || result === "already_published") && publication.publicSlug === undefined) {
      const selected = selection === undefined ? undefined : [...selection];
      void Promise.resolve()
        .then(() => reload(selected))
        .catch(() => false);
    }
    if (operation === "republish") return;
    // QG 004-B — the address must be proven once: the check opens in the same stage.
    if (result === "email_unverified") {
      setJustVerified(false);
      setStage("verify");
    } else {
      setStage(null);
    }
  }

  function openStage() {
    if (outcome === "email_unverified") setOutcome(null);
    dismiss();
    setStage(offerChoice !== undefined ? "offer" : "recap");
  }

  function closeStage() {
    if (checkoutInFlight.current) return;
    if (outcome === "email_unverified") setOutcome(null);
    if (cameToPublish) return onBackToCreation();
    setStage(null);
  }

  const errorKey = outcome !== null && outcome in ERROR_KEYS ? ERROR_KEYS[outcome as keyof typeof ERROR_KEYS] : null;

  const freeSaid =
    freeRefused === "free_quota_reached" ? ({ title: "publish.freeUsedTitle", text: "publish.freeUsedText" } as const)
    : freeRefused === "free_window_closed" ? ({ title: "publish.freeExpiredTitle", text: "publish.freeExpiredText" } as const)
    : null;

  const signInHref = builderPath === null ? null : `/login?next=${encodeURIComponent(builderPath)}`;
  const firstPublication = heroMissing
    ? invitation({
        state: "hero-photo-required",
        title: t("publish.inviteAlmost"),
        review: true,
        children: (
          <>
            <p role="alert" className={styles.alert}>
              {t("publish.heroPhotoRequired")}
            </p>
            {builderPath !== null && (
              <WaitingLink className={styles.primary} href={heroPhotoPath(builderPath) ?? undefined} pendingLabel={t("common.pleaseWait")}>
                {t("publish.addHeroPhoto")}
              </WaitingLink>
            )}
          </>
        ),
      })
    : invitation({
        state: refusal === null ? "publishable" : "refused",
        title: t(freeSaid !== null ? freeSaid.title : refusal === null ? "publish.inviteTitle" : "publish.inviteSaved"),
        // UX-G — the refusal is said once, in the panel; what stays is what is true and kind.
        pillLabel: refusal === null ? undefined : t("publish.inviteSaved"),
        lede: freeSaid !== null ? t(freeSaid.text) : refusal === null ? t("publish.inviteLede") : undefined,
        review: true,
        children: (
          <>
            {outcome === "preview_outdated" && (
              <p role="status" className={styles.notice}>
                {t("publish.outdated")}
              </p>
            )}
            {justVerified && outcome === null && (
              <p role="status" className={styles.notice} data-publication-verified="">
                {t("verify.readyToPublish")}
              </p>
            )}
            {errorKey !== null && (
              // Already the panel's own title when the free publication cannot serve.
              <p role="alert" className={freeSaid === null ? styles.alert : styles.srOnly}>
                {t(errorKey)}
              </p>
            )}
            {outcome === "signed_out" && signInHref !== null ? (
              <WaitingLink className={styles.primary} href={signInHref} pendingLabel={t("common.pleaseWait")}>
                {t("publish.signIn")}
              </WaitingLink>
            ) : freeSaid !== null ? (
              <div className={styles.freeWays} data-free-unavailable={refusal}>
                <p className={styles.notice}>{t("publish.freeWays")}</p>
                {offerChoice !== undefined && (
                  <button type="button" className={styles.primary} disabled={busy} onClick={openStage} data-publication-cta="">
                    {t("publish.seeOptions")}
                  </button>
                )}
                {keyConversionHref !== undefined && (
                  <WaitingLink className={styles.ghost} href={keyConversionHref} pendingLabel={t("common.pleaseWait")} data-free-unavailable-key="">
                    {t("commerce.useKey")}
                  </WaitingLink>
                )}
                <WaitingLink className={offerChoice === undefined && keyConversionHref === undefined ? styles.primary : styles.ghost} href={FAMILY_SPACE_PATH} pendingLabel={t("common.pleaseWait")} data-free-unavailable-space="">
                  {t("flowPause.backToSpace")}
                </WaitingLink>
              </div>
            ) : refusal === null || offerChoice !== undefined ? (
              <button type="button" className={styles.primary} disabled={busy} onClick={openStage} data-publication-cta="">
                {t(refusal === null ? "publish.inviteCta" : "publish.seeOptions")}
              </button>
            ) : null}
          </>
        ),
      });

  const picker =
    selection === undefined
      ? undefined
      : {
          selected: selection.length,
          total: gallery.total,
          node: (
            <section className={styles.pickerCard} aria-labelledby="publication-picker-title">
              <header className={styles.cardHead}>
                <h3 id="publication-picker-title" className={styles.tagPublic}>
                  <OpenGlyph /> {t("publish.galleryPublic")}
                </h3>
                <span className={styles.pickerCount}>
                  <strong>{selection.length}</strong> {t("publish.pickerOf")}
                </span>
              </header>
              <fieldset className={styles.picker} disabled={busy} data-publication-gallery="">
                <legend className={styles.srOnly}>
                  {translateWith(language, "publish.gallerySelection", { selected: selection.length, total: gallery.total })}{" "}
                  {t("publish.galleryLimit")}
                </legend>
                <div className={styles.pickerGrid}>
                  {gallery.choices.map((choice, index) => {
                    const selected = selection.includes(choice.mediaId);
                    const full = gallery.limit !== null && selection.length >= gallery.limit;
                    return (
                      <label key={choice.mediaId} className={styles.tile} data-on={selected || undefined} data-selected={selected}>
                        <input
                          type="checkbox"
                          checked={selected}
                          disabled={!selected && full}
                          onChange={(event) => void changeSelection(choice.mediaId, event.currentTarget.checked)}
                        />
                        {choice.readUrl !== null ? (
                          // eslint-disable-next-line @next/next/no-img-element -- owner-only signed URL, never optimized
                          <img src={choice.readUrl} alt="" />
                        ) : (
                          <span className={styles.thumbMissing} aria-hidden="true" />
                        )}
                        <span className={styles.tileMark} aria-hidden="true" />
                        <span className={styles.srOnly}>{translateWith(language, "publish.galleryPhoto", { index: index + 1 })}</span>
                      </label>
                    );
                  })}
                </div>
                <p className={styles.pickerHint}>{t("publish.pickerHint")}</p>
                {reloading && (
                  <p className={styles.notice} data-publication-gallery-loading="">
                    <PendingActionLabel pending pendingLabel={t("common.pleaseWait")}>
                      {null}
                    </PendingActionLabel>
                  </p>
                )}
                {reloadFailed && (
                  <p role="alert" className={styles.alert} data-publication-gallery-error="">
                    {t("preview.unavailable")}
                  </p>
                )}
              </fieldset>
            </section>
          ),
        };

  if (republication !== undefined && readiness === "published") {
    const done = outcome === "republished";
    const changed = republication === "ready" && outcome !== "republication_closed";
    const verification = !done && outcome === "email_unverified";
    const notice = outcome === "republication_closed" || republication === "closed"
      ? "republish.closed"
      : republication === "waitingForVideo" ? "republish.waitingForVideo"
      : republication === "videoUnavailable" ? "republish.videoUnavailable"
      : republication === "mediaUnavailable" ? "republish.mediaUnavailable"
      : null;
    return invitation({
      state: changed && !done ? "publishable" : "done",
      title: t(done ? "republish.doneTitle" : changed ? "republish.changedTitle" : "republish.currentTitle"),
      lede: t(done ? "republish.doneText" : changed ? "republish.changedText" : "republish.currentText"),
      review: !verification && !done,
      children: (
        <>
          {!done && notice !== null && <p role="status" className={styles.notice}>{t(notice)}</p>}
          {!done && !verification && outcome !== null && outcome !== "republication_closed" && (
            <p role="alert" className={styles.alert}>{t("republish.failed")}</p>
          )}
          {!done && !verification && republication !== "closed" && outcome !== "republication_closed" && picker?.node}
          {verification && (
            <Suspense fallback={<PendingActionLabel pending pendingLabel={t("common.pleaseWait")}>{null}</PendingActionLabel>}>
              <EmailVerificationStep language={language} onVerified={republicationVerified} accountEmail={publication.accountEmail} />
            </Suspense>
          )}
          {done && <RepublishedActions language={language} publicSlug={publication.publicSlug ?? null} memorialId={memorialId} />}
          {changed && !done && !verification && (
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => void confirm("republish")}
              data-republication-confirm=""
            >
              {t("republish.cta")}
            </button>
          )}
        </>
      ),
    });
  }

  const accountWarning =
    free && publication.otherActiveFreeDrafts > 0 ? (
      <p className={styles.warning} data-free-publication-warning="">
        {t("publish.freeAccountWarning")}
      </p>
    ) : undefined;

  const cancelButton = (
    <button type="button" className={styles.ghost} disabled={pending || checkoutPending} onClick={closeStage}>
      {t(cameToPublish ? "common.back" : "publish.cancel")}
    </button>
  );

  let stageNode = null;
  if (stage === "offer" && offerChoice !== undefined) {
    stageNode = (
      <PublicationStage
        language={language}
        recap={recap}
        step="offer"
        labelledBy={STAGE_TITLE_ID}
        footer={
          <>
            <p className={styles.actionNote}>{t("offer.footer")}</p>
            <div className={styles.actionButtons}>{cancelButton}</div>
          </>
        }
      >
        <OfferChoice
          language={language}
          offer={offerChoice}
          titleId={STAGE_TITLE_ID}
          busy={busy}
          // The free choice opens C — the publication itself is unchanged:
          // the server re-reads the level in the database when confirming.
          onChooseFree={() => { if (!checkoutInFlight.current) setStage("recap"); }}
          startCheckout={startCompleteCheckout === undefined ? undefined : startCheckout}
          partnerCode={partnerCode}
          keyConversionHref={keyConversionHref}
        />
      </PublicationStage>
    );
  } else if (stage === "recap") {
    const footerLead = free
      ? t("publish.footerFree")
      : t(publication.premiumTerm === "active" ? "publish.footerComplete" : "publish.footerCompleteNeutral");
    stageNode = (
      <PublicationStage
        language={language}
        recap={recap}
        step="recap"
        labelledBy={STAGE_TITLE_ID}
        footer={
          <>
            <p className={styles.actionNote}>
              {footerLead}
              <span> — {t("publish.footerNothingYet")}</span>
            </p>
            <div className={styles.actionButtons}>
              {cancelButton}
              <button
                ref={confirmButton}
                type="button"
                className={styles.primary}
                disabled={busy}
                onClick={() => void confirm()}
                data-publication-confirm=""
              >
                {t("publish.confirm")}
              </button>
            </div>
          </>
        }
      >
        <PublicationRecap
          language={language}
          recap={recap}
          premiumTerm={publication.premiumTerm}
          picker={picker}
          accountWarning={accountWarning}
          titleId={STAGE_TITLE_ID}
        />
      </PublicationStage>
    );
  } else if (stage === "verify" || stage === "ready") {
    stageNode = (
      <PublicationStage
        language={language}
        recap={recap}
        step="verify"
        labelledBy={STAGE_TITLE_ID}
        footer={
          <>
            <p className={styles.actionNote}>
              {t("publish.verifyFooter")}
              <span> — {t("publish.verifyFooterMore")}</span>
            </p>
            <div className={styles.actionButtons}>{cancelButton}</div>
          </>
        }
      >
        <div className={styles.verify}>
          <aside className={styles.steps} aria-label={t("verify.stepsLabel")}>
            <ol>
              <li data-done="">
                <span className={styles.stepMark} aria-hidden="true" />
                <span className={styles.stepTitle}>{t("verify.stepRecap")}</span>
                <span className={styles.stepText}>{t("verify.stepRecapText")}</span>
              </li>
              <li data-current={stage === "verify" || undefined} data-done={stage === "ready" || undefined}>
                <span className={styles.stepMark} aria-hidden="true" />
                <span className={styles.stepTitle}>{t("verify.stepEmail")}</span>
                <span className={styles.stepText}>{t("verify.stepEmailText")}</span>
              </li>
              <li data-current={stage === "ready" || undefined}>
                <span className={styles.stepMark} aria-hidden="true" />
                <span className={styles.stepTitle}>{t("verify.stepPublish")}</span>
                <span className={styles.stepText}>{t("verify.stepPublishText")}</span>
              </li>
            </ol>
          </aside>
          {stage === "ready" ? (
            <div className={styles.verified} data-publication-verified="">
              <Seal />
              <p className={styles.eyebrow}>{t("publish.readyEyebrow")}</p>
              <h2 id={STAGE_TITLE_ID} className={styles.stageTitle}>
                {t("publish.readyTitle")}
              </h2>
              <p className={styles.stageLede}>{t("publish.readyLede")}</p>
              {errorKey !== null && (
                <p role="alert" className={styles.alert}>
                  {t(errorKey)}
                </p>
              )}
              <div className={styles.formActions}>
                <button
                  ref={confirmButton}
                  type="button"
                  className={styles.primary}
                  disabled={busy}
                  onClick={() => void confirm()}
                  data-publication-confirm=""
                >
                  {t("publish.confirm")}
                </button>
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <p className={styles.status} data-email-verification-loading="">
                  <PendingActionLabel pending pendingLabel={t("common.pleaseWait")}>
                    {null}
                  </PendingActionLabel>
                </p>
              }
            >
              <EmailVerificationStep
                language={language}
                onVerified={verified}
                accountEmail={publication.accountEmail ?? null}
                titleId={STAGE_TITLE_ID}
              />
            </Suspense>
          )}
        </div>
      </PublicationStage>
    );
  }

  return (
    <>
      {firstPublication}
      {stageNode}
    </>
  );
}
