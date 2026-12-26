"use client";

import { useId, useState } from "react";
import { useStepDetour, useStepDone } from "./journey/journey-context";
import type { Language } from "@/config/languages";
import type { Skin, SkinVariant } from "@/config/skins";
import type { MemorialContent } from "@/types/memorial";
import type { TranslationKey } from "@/lib/i18n/keys";
import { translate } from "@/lib/i18n/translate";
import { resolveSkinRuntime } from "@/lib/memorial/skin-runtime";
import { artisticIdentityOf, deathNoticeCompositionOf } from "@/config/artistic-catalogue";
import { resolveSectionRenderer } from "@/config/memorial-section-renderers";
import { formatHeroDateRange } from "@/lib/memorial/format-hero-date";
import { readHeroForEditing } from "@/lib/builder/guided-flow/hero-step";
import {
  commitA03,
  deathNoticeStepProgress,
  readDeathNoticeForEditing,
  reopenA01,
  reopenA02,
} from "@/lib/builder/guided-flow/death-notice-step";
import { DeathNoticeV2 } from "@/components/memorial/death-notice/v2/DeathNoticeV2";
import { DeathNoticeEpure } from "@/components/memorial/death-notice/epure/DeathNoticeEpure";
import { BuilderScreen } from "./BuilderScreen";
import { BuilderChrome } from "./BuilderChrome";
import { PendingActionLabel } from "./PendingActionLabel";
import { PrimaryButton } from "./PrimaryButton";
import { TributeScope } from "./TributeScope";
import ui from "./ui.module.css";
import styles from "./DeathNoticePreviewStep.module.css";
import { useRevisionedDraftPersist, type DraftSaveTransport } from "@/lib/builder/draft-revision";

/** L7-B — the renderers A03 can draw, keyed like the assembled Memorial's
 * own registry (`SECTION_RENDERERS.deathNotice`): A03 always shows the
 * renderer the published page would use for this skin, never a list of its
 * own that a new collection could be missing from. */
const A03_RENDERERS = ["DeathNoticeV2", "DeathNoticeEpure"] as const;

type A03Renderer = (typeof A03_RENDERERS)[number];

function a03Renderer(skin: Skin | null): A03Renderer | null {
  const key = resolveSectionRenderer("deathNotice", skin);
  return A03_RENDERERS.find((built) => built === key) ?? null;
}

const PRECISION_LABELS = [
  ["generalLocation", "deathNotice.blockLocation"],
  ["familyMessage", "deathNotice.blockFamilyMessage"],
  ["thought", "deathNotice.blockThought"],
  ["quote", "deathNotice.blockQuote"],
  ["other", "deathNotice.blockOther"],
] as const;

interface DeathNoticePreviewStepProps {
  language: Language;
  /** The memorial's current draft content — A01 and A02 are already
   * guaranteed resolved by the time this renders (see
   * app/builder/[memorialId]/page.tsx's own `needsA03` gate). */
  content: MemorialContent;
  /** `memorials.skin` — the family's actual cultural skin, RE-VALIDATED
   * here (never trusted as a bare TS type crossing the DB boundary).
   * Decides WHICH renderer this screen shows, or whether it shows an
   * honest "unavailable" notice instead — see this component's own
   * docstring, "The skin guard". */
  skin: Skin;
  /** `memorials.skin_variant` — passed through to the real renderer's own
   * `SkinScope`/asset selection. */
  skinVariant: SkinVariant;
  /** 13-B.04 — the stored universe (`memorials.artistic_universe`): with the
   * skin, it selects the cultural notice the published page will show. Absent
   * or null = universal. */
  artisticUniverse?: string | null;
  /** A bound Server Action — the same seam every Guided Flow screen uses. */
  persist: DraftSaveTransport;
  /** Optional local-runtime progress. Authenticated callers keep the
   * canonical content-derived calculation by omitting it. */
  progress?: number;
}

/**
 * Mission 039B — A03: the Death Notice preview, obligatoire et
 * non-passable (mission brief section 1).
 *
 * Avis de décès V2 — integration: the Memorial zone below is now the
 * validated `DeathNoticeV2` (the same renderer the assembled Memorial
 * uses for `deathNotice`), at its `section` heading level under this
 * screen's own title (UX-C). Everything else on this screen is unchanged.
 * The notes below about `DeathNoticeIntemporel` (V1, kept registered
 * for rollback) describe the layout decision, which V2 follows as is:
 * full-bleed, its width capped only by its own stylesheet.
 *
 * ## Correction pass — the Memorial is no longer a card inside the Builder
 *
 * The FIRST pass wrapped `DeathNoticeIntemporel` in `BuilderScreen`
 * (`<BuilderScreen progress={...}>{children}</BuilderScreen>`), which
 * imposes its own 600px-capped `.frame`, HERITAGE wordmark, "Stories
 * live forever" signature and Builder parchment background on WHATEVER
 * it wraps. The QG/PO test — "si on cache tous les contrôles Builder, ce
 * qui reste doit pouvoir être directement le vrai mini-site" — failed
 * outright: what remained was a small ivory card floating inside another
 * ivory Builder card, never the full-bleed Memorial Stage the four
 * canonical references show.
 *
 * This component now renders TWO clearly separate zones, neither
 * constraining the other's width:
 *
 *   1. `DeathNoticeIntemporel` itself — full-bleed, edge-to-edge up to
 *      its OWN `max-width: 841px`/`1672px` (`geometry.json`'s own
 *      `runtime_width`), exactly as a visitor would see it on the
 *      published page or a future Live Preview. Nothing here (this
 *      component's own CSS) sets a width, background, or padding on it.
 *   2. A slim, visually distinct Builder strip above (progress) and
 *      below (« Continuer », then « Modifier mon avis de décès » and its two
 *      parts) — capped at a modest
 *      reading width of its own (`DeathNoticePreviewStep.module.css`'s
 *      own `.builderBar`/`.builderControls`), which never reaches into
 *      or resizes the Memorial above/below it.
 *
 * `BuilderScreen` is still used for the two states where there is no
 * real Memorial to show at all (corrupted data, an unavailable skin) —
 * those are plain Builder notices, not the Memorial, so the "card inside
 * a card" complaint does not apply to them; every other Guided Flow
 * screen already shows its own corrupted/notice states the same way.
 *
 * ## No editable field of its own
 *
 * A03 is principally a read/verify screen, so there is no `useAutosave`
 * here: `content` is rendered exactly as handed in by the page, and the
 * only two things this screen ever writes are an explicit "Modifier…"
 * reopen or the explicit "Continuer" verification.
 *
 * ## Corruption
 *
 * A03 reads BOTH canonical models (Hero, Death Notice) — either one
 * being corrupted shows the same honest, non-inventing notice every
 * other Guided Flow screen already shows, never a silent repair.
 *
 * ## The skin guard (mission brief section 15)
 *
 * Nothing in the Guided Flow route (`needsPageA`…`needsA03`) reads
 * `memorial.skin`, so a `musulman`/`juif`/`hindou` memorial must never
 * silently receive the `intemporel` renderer. This component is the ONE
 * place that decision is made, via `resolveSkinRuntime` — the existing
 * canonical mechanism, never a second, bespoke validity check.
 *
 * L7-B — a skin without a renderer is no longer a dead end. The screen says
 * the layout cannot be shown, gives the family's own texts to read (exactly
 * what A03's fingerprint covers) and keeps both « Modifier… ». Going on
 * takes a button that says what it confirms: the texts were read. Nothing
 * is ever validated by itself, and no other skin's renderer is shown.
 */
export function DeathNoticePreviewStep({
  language,
  content,
  skin,
  skinVariant,
  artisticUniverse = null,
  persist,
  progress: progressOverride,
}: DeathNoticePreviewStepProps) {
  const saveDraft = useRevisionedDraftPersist(persist);
  const stepDone = useStepDone();
  // UX-A — both texts are edited without marking anything undone: the
  // notice is checked again only if it has changed (its fingerprint).
  const openStep = useStepDetour();
  const [pendingAction, setPendingAction] = useState<"announcement" | "precisions" | "continue" | null>(null);
  const [submitError, setSubmitError] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const editChoicesId = useId();
  const isSubmitting = pendingAction !== null;

  const heroRead = readHeroForEditing(content);
  const deathNoticeRead = readDeathNoticeForEditing(content);

  if (heroRead.status !== "ready" || deathNoticeRead.status !== "ready") {
    return (
      <BuilderScreen progress={0}>
        <p role="alert" className={styles.error}>
          {translate(language, "hero.dataUnavailable")}
        </p>
      </BuilderScreen>
    );
  }

  const progress = progressOverride ?? deathNoticeStepProgress(content);

  const skinResolution = resolveSkinRuntime(skin);
  // An unknown universe is unavailable, as on the published page: never
  // silently the universal notice.
  const identity = artisticUniverse === null ? null : artisticIdentityOf(skin, artisticUniverse);
  const known = skinResolution.status === "resolved" && (artisticUniverse === null || identity !== null);
  const renderer = a03Renderer(known ? skinResolution.skin : null);
  const composition = identity === null ? null : deathNoticeCompositionOf(identity);

  async function handleEditAnnouncement() {
    if (isSubmitting) return;
    setSubmitError(false);
    setPendingAction("announcement");

    const detour = await openStep("announcementText");
    if (detour === "opened") return;
    if (detour === "failed") {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    const reopened = reopenA01(content);
    if (!reopened.ok) {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    try {
      await saveDraft(reopened.content);
    } catch {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    stepDone();
  }

  async function handleEditPrecisions() {
    if (isSubmitting) return;
    setSubmitError(false);
    setPendingAction("precisions");

    const detour = await openStep("announcementDetails");
    if (detour === "opened") return;
    if (detour === "failed") {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    const reopened = reopenA02(content);
    if (!reopened.ok) {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    try {
      await saveDraft(reopened.content);
    } catch {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    stepDone();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitError(false);
    setPendingAction("continue");

    const committed = commitA03(content);
    if (!committed.ok) {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    try {
      await saveDraft(committed.content);
    } catch {
      setSubmitError(true);
      setPendingAction(null);
      return;
    }

    stepDone();
  }

  const editChoice = (action: "announcement" | "precisions", label: TranslationKey, edit: () => Promise<void>) => (
    <button
      type="button"
      className={styles.editChoice}
      disabled={isSubmitting}
      aria-busy={pendingAction === action || undefined}
      onClick={() => void edit()}
    >
      <PendingActionLabel pending={pendingAction === action} pendingLabel={translate(language, "common.pleaseWait")}>
        {translate(language, label)}
      </PendingActionLabel>
    </button>
  );
  const title = <h1 className={styles.title}>{translate(language, "deathNotice.noticeTitle")}</h1>;
  const controls = (
    <form className={renderer === null ? ui.form : styles.builderControls} onSubmit={handleSubmit}>
      <div className={styles.ctaWrap}>
        <PrimaryButton
          type="submit"
          disabled={isSubmitting}
          pending={pendingAction === "continue"}
          pendingLabel={translate(language, "common.pleaseWait")}
        >
          {translate(language, renderer === null ? "deathNotice.reviewedContinue" : "common.continue")}
        </PrimaryButton>
      </div>

      {/* One way to modify the notice; it leads to either of its two parts. */}
      <div className={styles.editZone}>
        <button
          type="button"
          className={styles.editLink}
          disabled={isSubmitting}
          aria-expanded={choosing}
          aria-controls={editChoicesId}
          onClick={() => setChoosing((value) => !value)}
        >
          {translate(language, "deathNotice.editNotice")}
        </button>
        <div id={editChoicesId} hidden={!choosing} className={styles.editChoices}>
          {editChoice("announcement", "deathNotice.editNoticeText", handleEditAnnouncement)}
          {editChoice("precisions", "deathNotice.editNoticeDetails", handleEditPrecisions)}
        </div>
      </div>

      {submitError && (
        <p role="alert" className={styles.error}>
          {translate(language, "errors.generic")}
        </p>
      )}
    </form>
  );

  if (renderer === null) {
    const { hero } = heroRead;
    const { deathNotice } = deathNoticeRead;
    const dates = formatHeroDateRange(hero.birth, hero.death, language);
    return (
      <BuilderScreen progress={progress}>
        {title}
        <p role="alert" className={styles.unavailable}>
          {translate(language, "deathNotice.previewSkinUnavailable")}
        </p>
        <section className={styles.review} data-death-notice-review="">
          <p className={styles.reviewName}>{hero.displayName}</p>
          {dates !== null && <p>{dates}</p>}
          <p className={styles.reviewText}>{deathNotice.announcementText}</p>
          {PRECISION_LABELS.map(([field, label]) =>
            deathNotice.precisions[field] === null ? null : (
              <div key={field}>
                <p className={styles.reviewLabel}>{translate(language, label)}</p>
                <p className={styles.reviewText}>{deathNotice.precisions[field]}</p>
              </div>
            ),
          )}
        </section>
        {controls}
      </BuilderScreen>
    );
  }

  return (
    <main className={styles.page}>
      {/* The Builder's own head, above; the Avis itself is unchanged. */}
      <div className={styles.builderBar}>
        <BuilderChrome progress={progress} />
        <div className={styles.column}>{title}</div>
      </div>

      <TributeScope className={styles.tribute}>
        {renderer === "DeathNoticeEpure" ? (
          <DeathNoticeEpure
            hero={heroRead.hero}
            deathNotice={deathNoticeRead.deathNotice}
            language={language}
            skinVariant={skinVariant}
            headingLevel="section"
            composition={composition}
          />
        ) : (
          <DeathNoticeV2
            hero={heroRead.hero}
            deathNotice={deathNoticeRead.deathNotice}
            language={language}
            skinVariant={skinVariant}
            headingLevel="section"
            composition={composition}
          />
        )}
      </TributeScope>

      {controls}
    </main>
  );
}
