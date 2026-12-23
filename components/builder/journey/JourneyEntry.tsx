"use client";

import { useCallback, useContext, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import { translate } from "@/lib/i18n/translate";
import type { TranslationKey } from "@/lib/i18n/keys";
import {
  JOURNEY_SECTION_MEMORIAL_SECTION,
  journeySectionForScreen,
  type JourneyScreenId,
  type JourneyScreenState,
  type JourneySection,
  type JourneySectionState,
} from "@/lib/builder/guided-flow/journey";
import type { SectionId } from "@/config/sections";
import type { CollectionId } from "@/config/skins";
import type { SectionVisibilityEntry } from "@/lib/memorial/visibility-entries";
import { BuilderBrand } from "../BuilderChrome";
import { WaitingDots } from "@/components/feedback/WaitingDots";
import { PendingActionLabel } from "../PendingActionLabel";
import { sectionStepState, type StepState } from "@/lib/builder/guided-flow/step-states";
import { PreviewEntryContext } from "../preview/BuilderPreviewHost";
import { useJourney, type JourneyNavigation, type JourneyVisibility } from "./journey-context";
import styles from "./JourneyEntry.module.css";

/**
 * B03 / UX-B — the summary (« Sommaire »): a discreet, always-present control in the
 * Builder chrome (`BuilderScreen`) and the panel it opens.
 *
 * Opening the panel is purely local UI: no navigation, no write, the
 * current screen stays mounted underneath with its fields and autosave
 * untouched. Only an explicit « Revoir » / « Reprendre » navigates, and
 * only after the screen's pending autosave is drained
 * (`JourneyNavigation.openScreen` / `resume`).
 *
 * Renders nothing outside a journey provider (T01, the Welcome).
 */

const STATE_MARK: Record<StepState, string> = {
  filled: "✓",
  skipped: "↷",
  toComplete: "○",
  notApplicable: "–",
};

/** The real state of a screen; derived from its status when the host gives
 * none (the QG demo). */
function stepState(screen: JourneyScreenState, journey: JourneyNavigation): StepState {
  const known = journey.snapshot.states?.[screen.id];
  if (known !== undefined) return known;
  if (screen.status === "hidden" || screen.status === "deferred") return "notApplicable";
  return screen.status === "done" ? "filled" : "toComplete";
}

function revealScreen(journey: JourneyNavigation): JourneyScreenState | undefined {
  return journey.snapshot.sections.flatMap((section) => section.screens).find((screen) => screen.id === "reveal");
}

/**
 * Mission 04-D — one move out of the screen at a time, whichever journey
 * control started it: each control has its own guard, and a navigation
 * now stays in flight until the destination is ready, so a second
 * control must not start another one meanwhile.
 */
let moveLockOwner: object | null = null;

function moveInFlight(): boolean {
  return moveLockOwner !== null;
}

function takeMoveLock(token: { current: object | null }): boolean {
  if (moveLockOwner !== null) return false;
  token.current = {};
  moveLockOwner = token.current;
  return true;
}

function releaseMoveLock(token: { current: object | null }): void {
  if (token.current !== null && moveLockOwner === token.current) moveLockOwner = null;
  token.current = null;
}

/** A guarded move: receives the transition its navigation must run in
 * (`NavigationOptions.startTransition`) and resolves `false` — nothing
 * navigated — when the screen could not be left safely. */
type GuardedAction = (startTransition: (navigate: () => void) => void) => Promise<boolean>;

/**
 * Every navigation out of the current screen goes through here: if the
 * screen holds input the autosave cannot save yet (./pending-input.tsx),
 * the family is asked first — stay and finish it, or leave without it —
 * never a silent loss. Otherwise the screen's autosave is drained and
 * the navigation runs (`JourneyNavigation.openScreen` / `resume`).
 *
 * Mission 04-D — the end of the autosave drain is NOT the end of the
 * wait. The navigation itself runs in this guard's own transition (the
 * mechanism « Changer l'ambiance » introduced), so the activated
 * control keeps « Un instant… » — and every control stays disabled —
 * until the route has brought the destination. `onDone` (closing the
 * panel) runs inside that same transition: it is committed together
 * with the new screen, never before it. A host whose moves are instant
 * and do not use the transition (the guest runtime's resume, the QG
 * demo) keeps its historical behaviour: `onDone` right after the move.
 */
export function useGuardedNavigation(journey: JourneyNavigation, onDone?: () => void) {
  const [busy, startTransition] = useTransition();
  const [navigating, startNavigation] = useTransition();
  const [failed, setFailed] = useState(false);
  const [waiting, setWaiting] = useState<null | { key: string; action: GuardedAction }>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const pending = busy || navigating;
  const lockToken = useRef<object | null>(null);

  // The shared lock is released once this guard's move is over (failed,
  // or the destination is there), or when the guard goes away with it.
  useEffect(() => {
    if (!pending) releaseMoveLock(lockToken);
  }, [pending]);
  useEffect(() => () => releaseMoveLock(lockToken), []);

  async function execute(action: GuardedAction) {
    let transitioned = false;
    const ok = await action((navigate) => {
      transitioned = true;
      startNavigation(() => {
        navigate();
        onDone?.();
      });
    });
    if (!ok) {
      // Nothing navigated: the controls are usable again at once.
      setPendingKey(null);
      setFailed(true);
      return;
    }
    if (!transitioned) onDone?.();
  }

  function begin(key: string, action: GuardedAction) {
    // Another journey control (the revision notice, the panel, the full
    // review entry, « Changer l'ambiance ») is already leaving the screen.
    if (!takeMoveLock(lockToken)) return;
    setFailed(false);
    setPendingKey(key);
    startTransition(async () => execute(action));
  }

  return {
    busy: pending,
    /** The activated control, shown busy for as long as the move is
     * genuinely in flight: drain, then the route's own transition. */
    activeKey: pending ? pendingKey : null,
    failed,
    waiting: waiting !== null,
    run(key: string, action: GuardedAction) {
      if (pending || moveInFlight()) return;
      if (journey.hasPendingInput()) {
        setWaiting({ key, action });
        return;
      }
      begin(key, action);
    },
    leave() {
      const queued = waiting;
      setWaiting(null);
      if (queued !== null) begin(queued.key, queued.action);
    },
    stay() {
      setWaiting(null);
    },
  };
}

export function PendingConfirm({
  journey,
  onStay,
  onLeave,
}: {
  journey: JourneyNavigation;
  onStay: () => void;
  onLeave: () => void;
}) {
  const stayRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => stayRef.current?.focus(), []);
  return (
    <div role="alert" className={styles.pending}>
      <p className={styles.pendingText}>{translate(journey.language, "journey.pending")}</p>
      <div className={styles.pendingActions}>
        <button ref={stayRef} type="button" className={styles.actionButton} onClick={onStay}>
          {translate(journey.language, "journey.pendingStay")}
        </button>
        <button type="button" className={styles.linkButton} onClick={onLeave}>
          {translate(journey.language, "journey.pendingLeave")}
        </button>
      </div>
    </div>
  );
}

export function JourneyEntry() {
  const journey = useJourney();
  const reviewingSection = journey?.snapshot.reviewingSection ?? null;
  const revising = journey?.snapshot.revising ?? null;
  const [open, setOpen] = useState(reviewingSection !== null && revising === null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(open);

  // Mission 04-D — the panel may close inside a navigation's transition
  // (committed with the new screen): focus comes back to the entry only
  // once the panel is really gone, never while it still says « Un instant… ».
  useEffect(() => {
    if (wasOpen.current && !open) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  if (journey === null) return null;
  const { language } = journey;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={styles.entryButton}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        {translate(language, "journey.open")}
      </button>
      {open && <JourneyPanel journey={journey} onClose={close} />}
    </>
  );
}

/**
 * UX-B — « Précédent » / « Suivant »: the neighbouring screen, within what
 * the family is doing (the normal path, one rubrique, the rereading). What
 * is typed is saved first; nothing is marked as treated. Absent when there
 * is no such screen — the question left to complete is only passed by its
 * own « Continuer » or « Passer ».
 */
export function JourneyMoves({ children }: { children: ReactNode }) {
  const journey = useJourney();
  const previous = journey?.goPrevious ?? null;
  const next = journey?.goNext ?? null;
  if (journey === null || (previous === null && next === null)) {
    return (
      <div className={styles.navRow}>
        <JourneyPlace />
        <div className={styles.navEnd}>{children}</div>
      </div>
    );
  }
  return (
    <JourneyMovesRow journey={journey} previous={previous} next={next}>
      {children}
    </JourneyMovesRow>
  );
}

type Move = NonNullable<JourneyNavigation["goPrevious"]>;

function JourneyMovesRow({
  journey,
  previous,
  next,
  children,
}: {
  journey: JourneyNavigation;
  previous: Move | null;
  next: Move | null;
  children: ReactNode;
}) {
  const guard = useGuardedNavigation(journey);
  const button = (key: "previous" | "next", move: Move) => (
    <button
      type="button"
      className={styles.moveButton}
      data-move={key}
      onClick={() => guard.run(key, (startTransition) => move({ startTransition }))}
      disabled={guard.busy}
      aria-busy={guard.activeKey === key || undefined}
    >
      {/* UX-D2 — the wait takes the chevron's place: nothing moves, on a
          phone as well, where the word is not shown. */}
      <span className={styles.moveSign}>
        {guard.activeKey === key ? (
          <WaitingDots />
        ) : (
          <svg className={styles.moveIcon} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d={key === "previous" ? "M10 3 5 8l5 5" : "M6 3l5 5-5 5"} />
          </svg>
        )}
      </span>
      <span className={key === "previous" ? styles.srOnly : styles.moveLabel}>{translate(journey.language, `journey.${key}`)}</span>
    </button>
  );
  return (
    <>
      <div className={styles.navRow}>
        <div className={styles.navStart}>
          {previous !== null && button("previous", previous)}
          <JourneyPlace />
        </div>
        <div className={styles.navEnd}>
          {children}
          {next !== null && button("next", next)}
        </div>
        <span role="status" className={styles.srOnly}>
          {guard.activeKey !== null && translate(journey.language, "common.pleaseWait")}
        </span>
      </div>
      {guard.waiting && <PendingConfirm journey={journey} onStay={guard.stay} onLeave={guard.leave} />}
      {guard.failed && (
        <p role="alert" className={styles.error}>
          {translate(journey.language, "journey.saveFailed")}
        </p>
      )}
    </>
  );
}

/**
 * UX-C — where the family is: the rubrique of the screen shown and, away
 * from the normal path, whether it is being modified or reread. Discreet,
 * above the screen's own title; absent when no screen is being answered.
 */
function JourneyPlace() {
  const journey = useJourney();
  const screen = journey?.snapshot.revising ?? journey?.snapshot.current ?? null;
  if (journey === null || screen === null) return null;
  const { language, snapshot } = journey;
  // The question that decides of the death notice belongs to it for the
  // family, wherever the summary lists it.
  const section = screen === "announcementChoice" ? "deathNotice" : journeySectionForScreen(screen);
  const mode = snapshot.review ? "reread" : snapshot.revising !== null ? "edit" : null;
  return (
    <p className={styles.place} data-journey-place={section} data-journey-mode={mode ?? "create"}>
      <span>{translate(language, `journey.section.${section}` as TranslationKey)}</span>
      {mode !== null && <span className={styles.mode}>{translate(language, `journey.mode.${mode}`)}</span>}
    </p>
  );
}

/** Shown under the Builder's navigation row while a screen is open for
 * revision: what « Continuer » will do, and the way back without
 * changing anything. */
export function JourneyRevisingNotice() {
  const journey = useJourney();
  if (journey === null) return null;
  if (journey.snapshot.revising !== null) return <RevisingNotice journey={journey} />;
  // UX-B — the browser's Back is guarded on the normal path too.
  return journey.backNavigationFailed ? (
    <p role="alert" className={styles.error}>
      {translate(journey.language, "journey.saveFailed")}
    </p>
  ) : null;
}

/** UX-A — what « Continuer » will really do from here. */
function revisingText(journey: JourneyNavigation): TranslationKey {
  const claim = journey.snapshot.navigation?.claim;
  if (claim?.intent === "section") return "journey.revisingSection";
  return claim !== undefined && (claim.intent === "continue" || claim.origin !== null)
    ? "journey.revisingAndBack"
    : "journey.revising";
}

function RevisingNotice({ journey }: { journey: JourneyNavigation }) {
  const guard = useGuardedNavigation(journey);
  // Opened from the Preview (« Changer l'ambiance »): both ways lead back to it.
  const fromPreview = journey.returnToPreview === true;
  // Chef 03 / O05 — a step of the full review: said so, with the way out.
  const review = journey.snapshot.review;
  const text = review ? "journey.fullReviewNotice" : fromPreview ? "journey.revisingFromPreview" : revisingText(journey);
  const way: TranslationKey = review ? "journey.fullReviewFinish" : fromPreview ? "journey.backToPreview" : "journey.resume";
  return (
    <div className={styles.revising} data-full-review={review || undefined}>
      <p className={styles.revisingText}>{translate(journey.language, text)}</p>
      <button
        type="button"
        className={styles.quietLink}
        onClick={() => guard.run("resume", (startTransition) => journey.resume({ startTransition }))}
        disabled={guard.busy}
        aria-busy={guard.activeKey === "resume" || undefined}
      >
        <PendingActionLabel
          pending={guard.activeKey === "resume"}
          pendingLabel={translate(journey.language, "common.pleaseWait")}
        >
          {translate(journey.language, way)}
        </PendingActionLabel>
      </button>
      {guard.waiting && <PendingConfirm journey={journey} onStay={guard.stay} onLeave={guard.leave} />}
      {guard.failed && (
        <p role="alert" className={styles.error}>
          {translate(journey.language, "journey.saveFailed")}
        </p>
      )}
      {journey.backNavigationFailed && (
        <p role="alert" className={styles.error}>
          {translate(journey.language, "journey.saveFailed")}
        </p>
      )}
    </div>
  );
}

export function JourneyPanel({ journey, onClose }: { journey: JourneyNavigation; onClose: () => void }) {
  const { language, snapshot } = journey;
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const guard = useGuardedNavigation(journey, onClose);
  const { busy, failed } = guard;
  // « Gérer les rubriques visibles » replaces the steps inside the SAME
  // dialog (no second overlay); « Retour à mon parcours » comes back.
  const [view, setView] = useState<"journey" | "visibility">("journey");
  const visibility = journey.visibility ?? null;
  // Mission 04-D — while a move is in flight the panel stays, busy, until
  // the destination is ready: closing it then (Escape, backdrop,
  // « Fermer ») would show the old screen again with no sign of the wait.
  // The move itself closes it, with the new screen.
  const dismiss = busy ? undefined : onClose;

  useEffect(() => {
    closeRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  useEffect(() => {
    if (dismiss === undefined) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss?.();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [dismiss]);

  const actions: RowActions = {
    review: (id, section) =>
      guard.run(id, (startTransition) =>
        journey.openScreen(id, section === undefined ? { startTransition } : { section, startTransition }),
      ),
    resume: () =>
      guard.run("resume", (startTransition) =>
        (snapshot.reviewingSection === null ? journey.resume : journey.finishReview)({ startTransition }),
      ),
    editSection: (section) =>
      guard.run(`section-${section}`, (startTransition) => journey.openSection!(section, { startTransition })),
    busy,
    pendingKey: guard.activeKey,
  };
  const preview = useContext(PreviewEntryContext);
  const { startReview } = journey;
  const reveal = revealScreen(journey);
  const toolLabel = styleToolLabel(journey);
  const canChangeStyle = toolLabel !== null && reveal !== undefined && reveal.accessible && reveal.status !== "current" && snapshot.revising !== "reveal";
  const canReread = startReview !== undefined && !snapshot.review && snapshot.sections.some((section) =>
    section.screens.some((screen) => screen.accessible && screen.status !== "current"));

  return (
    <div className={styles.overlay} onClick={(event) => event.target === event.currentTarget && dismiss?.()}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={styles.panel} aria-busy={busy}>
        <div className={styles.panelHead}>
          <BuilderBrand />
          <button
            ref={closeRef}
            type="button"
            className={styles.closeButton}
            onClick={dismiss}
            disabled={dismiss === undefined}
          >
            {translate(language, "journey.close")}
          </button>
        </div>
        <h2 id={titleId} className={styles.panelTitle}>
          {translate(language, view === "visibility" ? "visibility.title" : "journey.title")}
        </h2>

        {view === "visibility" && visibility !== null ? (
          <VisibilityManager
            language={language}
            visibility={visibility}
            onBack={() => setView("journey")}
          />
        ) : (
          <>
            <p className={styles.intro}>{translate(language, "journey.intro")}</p>

            {(snapshot.revising !== null || snapshot.reviewingSection !== null) && (
              <button
                type="button"
                className={styles.resumeButton}
                onClick={actions.resume}
                disabled={busy}
                aria-busy={actions.pendingKey === "resume" || undefined}
              >
                <PendingActionLabel
                  pending={actions.pendingKey === "resume"}
                  pendingLabel={translate(language, "common.pleaseWait")}
                >
                  {translate(
                    language,
                    snapshot.reviewingSection === null ? "journey.resume" : "journey.finishReview",
                  )}
                </PendingActionLabel>
              </button>
            )}
            {guard.waiting && (
              <PendingConfirm
                journey={journey}
                onStay={() => {
                  // Back to the screen, to finish the answer.
                  guard.stay();
                  onClose();
                }}
                onLeave={guard.leave}
              />
            )}
            {failed && (
              <p role="alert" className={styles.error}>
                {translate(language, "journey.saveFailed")}
              </p>
            )}

            {(canReread || canChangeStyle || preview !== null) && (
              <div className={styles.tools}>
                {canReread && (
                  <PanelTool
                    label="journey.fullReviewStart"
                    short="journey.rereadShort"
                    journey={journey}
                    busy={busy}
                    pending={guard.activeKey === "fullReview"}
                    onClick={() => guard.run("fullReview", (startTransition) => startReview({ startTransition }))}
                  />
                )}
                {canChangeStyle && (
                  <PanelTool
                    label={toolLabel}
                    journey={journey}
                    busy={busy}
                    pending={guard.activeKey === "style"}
                    onClick={() =>
                      guard.run("style", (startTransition) =>
                        journey.openScreen("reveal", { returnHere: true, startTransition }),
                      )
                    }
                  />
                )}
                {preview !== null && (
                  <PanelTool
                    label="preview.view"
                    short="preview.short"
                    journey={journey}
                    busy={busy}
                    pending={false}
                    onClick={() => {
                      onClose();
                      preview.open();
                    }}
                  />
                )}
              </div>
            )}

            <ol className={styles.sections}>
              {snapshot.sections.map((section) => (
                <SectionItem key={section.id} section={section} journey={journey} actions={actions} />
              ))}
            </ol>

            {visibility !== null && (
              <button type="button" className={styles.manageButton} onClick={() => setView("visibility")}>
                {translate(language, "journey.manageVisibility")}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

interface RowActions {
  /** `section`: the rubrique to come back to when it is not the screen's own. */
  review: (id: JourneyScreenId, section?: JourneySection) => void;
  resume: () => void;
  /** Every question of a rubrique, one after the other. */
  editSection: (section: JourneySection) => void;
  busy: boolean;
  pendingKey: string | null;
}

/** The way to T08, named after what the selected collection really offers. */
function styleToolLabel(journey: JourneyNavigation): TranslationKey | null {
  const severalStyles = (journey.collections ?? []).length > 1;
  if (journey.snapshot.ambianceChoice === true) return severalStyles ? "journey.styleAndAmbiance" : "preview.changeAmbiance";
  return severalStyles ? "hero.changeStyle" : null;
}

/** One of the summary's own ways; `short` is what is shown when the full
 * wording, kept as the accessible name, is too long for one compact line. */
function PanelTool({
  label,
  short = label,
  journey,
  busy,
  pending,
  onClick,
}: {
  label: TranslationKey;
  short?: TranslationKey;
  journey: JourneyNavigation;
  busy: boolean;
  pending: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.linkButton}
      onClick={onClick}
      disabled={busy}
      aria-busy={pending || undefined}
      aria-label={short === label || pending ? undefined : translate(journey.language, label)}
    >
      <PendingActionLabel pending={pending} pendingLabel={translate(journey.language, "common.pleaseWait")}>
        {translate(journey.language, short)}
      </PendingActionLabel>
    </button>
  );
}

/**
 * One rubrique: a block, CLOSED by default (PO), whose header carries
 * its title and one status; opening it shows its steps with their
 * existing « Revoir » / « Continuer ici ». Generic over the catalog: a
 * rubrique added to `JOURNEY_SECTIONS` appears here with no change.
 * The steps stay mounted (`hidden`), never rebuilt on opening.
 */
function SectionItem({
  section,
  journey,
  actions,
}: {
  section: JourneySectionState;
  journey: JourneyNavigation;
  actions: RowActions;
}) {
  const { language } = journey;
  const active = journey.snapshot.reviewingSection === section.id;
  const [open, setOpen] = useState(active);
  const contentId = useId();
  const title = translate(language, `journey.section.${section.id}` as TranslationKey);
  const memorialSection = JOURNEY_SECTION_MEMORIAL_SECTION[section.id];
  const hiddenFromMemorial =
    journey.visibility?.sections.some((entry) => entry.sectionId === memorialSection && entry.hidden) ?? false;
  const noteKey = sectionNoteKey(section);
  const choice = changeChoiceTarget(section, journey);
  // The steps are listed whenever one of them applies; a rubrique that
  // does not apply at all (the death notice after « Non » / « Plus tard »)
  // shows only its note and the way back to its question.
  const listed = section.screens.some((screen) => screen.status !== "hidden" && screen.status !== "deferred");
  const states = section.screens.map((screen) => stepState(screen, journey));
  // « Pas encore décidé » / « Plus tard » keeps its own word (Chef 03 / O04).
  const state = section.status === "deferred" ? "deferred" : sectionStepState(states);
  const editable = section.screens.filter((screen) => screen.accessible);
  const canEditSection =
    journey.openSection !== undefined && editable.length > 1 && editable.some((screen) => screen.status !== "current");

  return (
    <li className={styles.section} data-status={section.status} data-state={state} data-section={section.id} data-open={open}>
      <h3 className={styles.sectionHeading}>
        <button
          type="button"
          className={styles.sectionToggle}
          aria-expanded={open}
          aria-controls={contentId}
          onClick={() => setOpen((value) => !value)}
        >
          <span className={styles.sectionName}>
            <span className={styles.sectionTitle}>{title}</span>
            {hiddenFromMemorial && (
              <span className={styles.hiddenTag}>{translate(language, "journey.hiddenFromMemorial")}</span>
            )}
            {/* Only the person's own rubrique is needed to publish. */}
            {section.id !== "person" && state === "toComplete" && (
              <span className={styles.optional}>{translate(language, "journey.optional")}</span>
            )}
          </span>
          <span className={styles.sectionMeta}>
            <span className={styles.sectionStatus}>
              {translate(language, state === "deferred" ? "journey.sectionStatus.deferred" : `journey.state.${state}`)}
            </span>
            <svg className={styles.chevron} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M4 6l4 4 4-4" />
            </svg>
          </span>
        </button>
      </h3>
      <div id={contentId} hidden={!open}>
        {noteKey !== null && <p className={styles.hiddenNote}>{translate(language, noteKey)}</p>}
        {section.screens.some((screen) => screen.locked) && (
          <p className={styles.lockedNote} data-locked-note="">
            <RowIcon kind="locked" />
            {translate(language, "journey.lockedAfterPublication")}
          </p>
        )}
        {choice !== null && (
          <ChangeChoiceButton choice={choice} sectionTitle={title} journey={journey} actions={actions} />
        )}
        {listed && (
          <ul className={styles.screens}>
            {section.screens.map((screen, index) => {
              const label = translate(
                language,
                screen.id === "reveal" && journey.snapshot.ambianceChoice !== true
                  ? "journey.screen.revealStyle"
                  : (`journey.screen.${screen.id}` as TranslationKey),
              );
              return (
                <li key={screen.id} className={styles.screen} data-status={screen.status} data-state={states[index]} data-screen={screen.id}>
                  <ScreenRow screen={screen} state={states[index]} label={label} journey={journey} actions={actions} />
                </li>
              );
            })}
          </ul>
        )}
        {canEditSection && (
          <button
            type="button"
            className={styles.quietLink}
            data-edit-section={section.id}
            onClick={() => actions.editSection(section.id)}
            disabled={actions.busy}
            aria-busy={actions.pendingKey === `section-${section.id}` || undefined}
            aria-label={`${translate(language, "journey.editSection")} — ${title}`}
          >
            <PendingActionLabel
              pending={actions.pendingKey === `section-${section.id}`}
              pendingLabel={translate(language, "common.pleaseWait")}
            >
              {translate(language, "journey.editSection")}
            </PendingActionLabel>
          </button>
        )}
      </div>
    </li>
  );
}

/**
 * Chef 03 / O04 — the note a rubrique carries when (part of) it does not
 * apply given the family's answers. `null` → no note.
 */
function sectionNoteKey(section: JourneySectionState): TranslationKey | null {
  if (section.id === "deathNotice") {
    if (section.status === "deferred") return "journey.deferredNote";
    if (section.status === "hidden") return "journey.deathNoticeHiddenNote";
    return null;
  }
  if (section.id === "ceremony") return section.status === "deferred" ? "journey.ceremonyDeferredNote" : null;
  return section.status === "hidden" ? "journey.hiddenNote" : null;
}

interface ChoiceTarget {
  id: JourneyScreenId;
  section: JourneySection;
}

/**
 * Chef 03 / O04 — « Modifier mon choix »: the question a rubrique depends
 * on, reopened as it was answered (its screen seeds itself from the
 * stored answer; opening writes nothing). Only when that question is
 * reopenable right now — reached and not locked after publication.
 * - the death notice, answered « Non » or « Plus tard »: A00, coming back
 *   to this rubrique afterwards (`REVISION_SECTION_ALIASES`);
 * - the ceremony, answered « Pas encore décidé »: A04.
 */
function changeChoiceTarget(section: JourneySectionState, journey: JourneyNavigation): ChoiceTarget | null {
  let target: ChoiceTarget | null = null;
  if (section.id === "deathNotice" && (section.status === "hidden" || section.status === "deferred")) {
    target = { id: "announcementChoice", section: "deathNotice" };
  } else if (section.id === "ceremony" && section.status === "deferred") {
    target = { id: "ceremonyMoment", section: "ceremony" };
  }
  if (target === null) return null;
  const id = target.id;
  const state = journey.snapshot.sections.flatMap((s) => s.screens).find((screen) => screen.id === id);
  if (state === undefined || !state.accessible || state.status === "current" || journey.snapshot.revising === id) return null;
  return target;
}

function ChangeChoiceButton({
  choice,
  sectionTitle,
  journey,
  actions,
}: {
  choice: ChoiceTarget;
  sectionTitle: string;
  journey: JourneyNavigation;
  actions: RowActions;
}) {
  const label = translate(journey.language, "journey.changeChoice");
  return (
    <button
      type="button"
      className={styles.actionButton}
      data-change-choice={choice.id}
      onClick={() => actions.review(choice.id, choice.section)}
      disabled={actions.busy}
      aria-busy={actions.pendingKey === choice.id || undefined}
      aria-label={`${label} — ${sectionTitle}`}
    >
      <PendingActionLabel
        pending={actions.pendingKey === choice.id}
        pendingLabel={translate(journey.language, "common.pleaseWait")}
      >
        {label}
      </PendingActionLabel>
    </button>
  );
}

/**
 * « Gérer les rubriques visibles »: hide or show each section of the
 * memorial, never deleting anything. Rows come from the server
 * (`resolveVisibilityEntries`, the composition the Preview uses); each
 * change drains the screen's autosave, saves, and refreshes the route.
 */
function VisibilityManager({
  language,
  visibility,
  onBack,
}: {
  language: JourneyNavigation["language"];
  visibility: JourneyVisibility;
  onBack: () => void;
}) {
  const backRef = useRef<HTMLButtonElement | null>(null);
  const [busy, setBusy] = useState<SectionId | null>(null);
  const [failed, setFailed] = useState(false);
  const [isPending, startTransition] = useTransition();
  useEffect(() => backRef.current?.focus(), []);

  function toggle(entry: SectionVisibilityEntry) {
    if (busy !== null || isPending) return;
    setBusy(entry.sectionId);
    setFailed(false);
    startTransition(async () => {
      const ok = await visibility.setVisible(entry.sectionId, entry.hidden);
      setBusy(null);
      if (!ok) setFailed(true);
    });
  }

  const note = (entry: SectionVisibilityEntry): TranslationKey | null => {
    if (!entry.ready) return "visibility.pendingNote";
    if (!entry.hidden) return null;
    return entry.archivable ? "visibility.archivedNote" : "visibility.hiddenNote";
  };

  return (
    <div className={styles.visibility}>
      <button ref={backRef} type="button" className={styles.linkButton} onClick={onBack}>
        {translate(language, "visibility.back")}
      </button>
      <p className={styles.intro}>{translate(language, "visibility.intro")}</p>

      <ul className={styles.visibilityList} aria-busy={busy !== null || isPending}>
        <li className={styles.visibilityRow} data-visibility-section="hero">
          <span className={styles.visibilityLabel}>{translate(language, "visibility.hero")}</span>
          <span className={styles.status}>{translate(language, "visibility.alwaysVisible")}</span>
        </li>
        {visibility.sections.map((entry) => {
          const label = translate(language, `visibility.section.${entry.sectionId}` as TranslationKey);
          const noteKey = note(entry);
          const action = translate(language, entry.hidden ? "visibility.show" : "visibility.hide");
          return (
            <li
              key={entry.sectionId}
              className={styles.visibilityRow}
              data-visibility-section={entry.sectionId}
              data-hidden={entry.hidden}
            >
              <span className={styles.visibilityLabel}>
                {label}
                {noteKey !== null && <span className={styles.screenDetail}>{translate(language, noteKey)}</span>}
              </span>
              <span className={styles.statusAndAction}>
                <span className={styles.status}>
                  {translate(language, entry.hidden ? "visibility.hidden" : "visibility.visible")}
                </span>
                <button
                  type="button"
                  className={styles.actionButton}
                  onClick={() => toggle(entry)}
                  disabled={busy !== null || isPending}
                  aria-busy={busy === entry.sectionId || undefined}
                  aria-label={`${action} — ${label}`}
                >
                  <PendingActionLabel
                    pending={busy === entry.sectionId}
                    pendingLabel={translate(language, "common.pleaseWait")}
                  >
                    {action}
                  </PendingActionLabel>
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {visibility.sections.length === 0 && <p className={styles.hiddenNote}>{translate(language, "visibility.empty")}</p>}
      {failed && (
        <p role="alert" className={styles.error}>
          {translate(language, "visibility.saveFailed")}
        </p>
      )}
    </div>
  );
}

/**
 * Chef 03 / O05 — « Reprendre mon parcours depuis le début », on the
 * Guided Flow's resting screen: one discreet, explicit entry — the same
 * text-link treatment as the screen's other ways out. It opens the first
 * screen of the full review (after draining the autosave), never a new
 * draft and never a reset: every answer stays where it is.
 * Renders nothing outside a journey, when the host offers no review, or
 * while a screen is already being revised.
 */
export function FullReviewEntry() {
  const journey = useJourney();
  if (journey === null || journey.startReview === undefined || journey.snapshot.revising !== null) return null;
  return <FullReviewAction journey={journey} start={journey.startReview} />;
}

function FullReviewAction({
  journey,
  start,
}: {
  journey: JourneyNavigation;
  start: NonNullable<JourneyNavigation["startReview"]>;
}) {
  const guard = useGuardedNavigation(journey);
  return (
    <div className={styles.revising}>
      <button
        type="button"
        className={styles.linkButton}
        onClick={() => guard.run("fullReview", (startTransition) => start({ startTransition }))}
        disabled={guard.busy}
        aria-busy={guard.activeKey === "fullReview" || undefined}
      >
        <PendingActionLabel
          pending={guard.activeKey === "fullReview"}
          pendingLabel={translate(journey.language, "common.pleaseWait")}
        >
          {translate(journey.language, "journey.fullReviewStart")}
        </PendingActionLabel>
      </button>
      {guard.waiting && <PendingConfirm journey={journey} onStay={guard.stay} onLeave={guard.leave} />}
      {guard.failed && (
        <p role="alert" className={styles.error}>
          {translate(journey.language, "journey.saveFailed")}
        </p>
      )}
    </div>
  );
}

/** T08's row, once T08 is done: the ambiance actually saved
 * (`memorials.skin_variant`), so the family sees which one they chose. */
function ScreenDetail({ screen, journey }: { screen: JourneyScreenState; journey: JourneyNavigation }) {
  if (screen.locked) return null;
  // Chef 03 / O03 — repères not confirmed yet: say they are not in the
  // memorial, so « À compléter » is never a mystery.
  if (screen.pendingConfirmation) {
    return (
      <span className={styles.screenDetail} data-pending-confirmation="true">
        {translate(journey.language, "journey.traditionsUnconfirmed")}
      </span>
    );
  }
  if (screen.id !== "reveal" || screen.status !== "done" || journey.skinVariant === null) return null;
  // Never an ambiance for a collection that ships only one.
  if (journey.snapshot.ambianceChoice !== true) return null;
  return (
    <span className={styles.screenDetail} data-ambiance={journey.skinVariant}>
      {translate(journey.language, journey.skinVariant === "dark" ? "journey.ambiance.dark" : "journey.ambiance.light")}
    </span>
  );
}

/**
 * « Changer l'ambiance » — the Preview's discreet way back to T08, opened
 * for revision exactly like « Revoir » in « Mon parcours » (same guard
 * against unsaved input, same drained autosave, same `?etape=`), marked
 * as coming from the Preview so that T08 leads back to it. The click is
 * acknowledged until the route has brought T08: the navigation runs in
 * this control's own transition, so « Un instant… » (disabled) lasts as
 * long as the server works, never a button that looks inert.
 * Renders nothing outside a journey, or while T08 is not reopenable.
 */
export function ChangeAmbianceLink({
  className,
  kind,
}: {
  className?: string;
  /** « Ambiance » — the host shows it only for a collection shipping
   * several; « Collection » — only when there is another one to choose. */
  kind: "ambiance" | "collection";
}) {
  const journey = useJourney();
  if (journey === null || (kind === "collection" && (journey.collections ?? []).length < 2)) return null;
  const reveal = journey.snapshot.sections.flatMap((section) => section.screens).find((screen) => screen.id === "reveal");
  if (reveal === undefined || !reveal.accessible || reveal.status === "current" || journey.snapshot.revising === "reveal") {
    return null;
  }
  return (
    <ChangeAmbianceAction
      journey={journey}
      className={className}
      label={kind === "ambiance" ? "preview.ambiance" : "preview.collection"}
      name={kind === "ambiance" ? "preview.changeAmbiance" : undefined}
    />
  );
}

/**
 * 13-L2-E — « Choisir cette collection », from the Preview's private
 * comparison: T08 opened for revision exactly like « Changer
 * l'ambiance » (leading back to the Preview), where the family confirms —
 * or cancels. The comparison itself never writes anything.
 */
export function AdoptCollectionLink({ className, collection }: { className?: string; collection?: CollectionId }) {
  const journey = useJourney();
  if (journey === null) return null;
  const reveal = journey.snapshot.sections.flatMap((section) => section.screens).find((screen) => screen.id === "reveal");
  if (reveal === undefined || !reveal.accessible || reveal.status === "current" || journey.snapshot.revising === "reveal") {
    return null;
  }
  return <AdoptCollectionAction journey={journey} className={className} collection={collection} />;
}

function AdoptCollectionAction({
  journey,
  className,
  collection,
}: {
  journey: JourneyNavigation;
  className?: string;
  collection?: CollectionId;
}) {
  const guard = useGuardedNavigation(journey);
  const pending = guard.activeKey === "adopt";
  return (
    <div className={styles.revising}>
      <button
        type="button"
        className={className ?? styles.linkButton}
        onClick={() =>
          guard.run("adopt", (startTransition) =>
            journey.openScreen("reveal", { returnToPreview: true, collection, startTransition }),
          )
        }
        disabled={guard.busy}
        aria-busy={pending || undefined}
      >
        <PendingActionLabel pending={pending} pendingLabel={translate(journey.language, "common.pleaseWait")}>
          {translate(journey.language, "preview.compareAdopt")}
        </PendingActionLabel>
      </button>
      {guard.waiting && <PendingConfirm journey={journey} onStay={guard.stay} onLeave={guard.leave} />}
      {guard.failed && (
        <p role="alert" className={styles.error}>
          {translate(journey.language, "journey.saveFailed")}
        </p>
      )}
    </div>
  );
}

function ChangeAmbianceAction({
  journey,
  className,
  label,
  name,
}: {
  journey: JourneyNavigation;
  className?: string;
  label: TranslationKey;
  /** The full name read by screen readers, when the label is shortened. */
  name?: TranslationKey;
}) {
  // The guard runs the navigation in its own transition (the mechanism
  // this control introduced, now shared by every guarded move).
  const guard = useGuardedNavigation(journey);
  const pending = guard.activeKey === "ambiance";
  return (
    <div className={styles.revising}>
      <button
        type="button"
        className={className ?? styles.linkButton}
        onClick={() =>
          guard.run("ambiance", (startTransition) =>
            journey.openScreen("reveal", { returnToPreview: true, startTransition }),
          )
        }
        disabled={guard.busy}
        aria-busy={pending || undefined}
        aria-label={name === undefined || pending ? undefined : translate(journey.language, name)}
      >
        <PendingActionLabel
          pending={pending}
          pendingLabel={translate(journey.language, "common.pleaseWait")}
        >
          {translate(journey.language, label)}
        </PendingActionLabel>
      </button>
      {guard.waiting && <PendingConfirm journey={journey} onStay={guard.stay} onLeave={guard.leave} />}
      {guard.failed && (
        <p role="alert" className={styles.error}>
          {translate(journey.language, "journey.saveFailed")}
        </p>
      )}
    </div>
  );
}

/** A pencil, a padlock: decorative, always beside words. */
function RowIcon({ kind }: { kind: "edit" | "locked" }) {
  return (
    <svg className={styles.rowIcon} viewBox="0 0 16 16" aria-hidden="true" focusable="false" data-icon={kind}>
      <path
        d={
          kind === "edit"
            ? "M3 13l.6-2.7 7.2-7.2a1.2 1.2 0 0 1 1.7 0l.4.4a1.2 1.2 0 0 1 0 1.7l-7.2 7.2L3 13zM9.8 4.1l2.1 2.1"
            : "M4 7.5h8v5.5H4zM5.5 7.5V5.3a2.5 2.5 0 0 1 5 0v2.2"
        }
      />
    </svg>
  );
}

/**
 * UX-C — one answer of the summary: the whole line opens it, a pencil says
 * so. A line that opens nothing (being answered, to come, not planned) is
 * plain text; a line locked since publication carries a padlock, explained
 * once for the rubrique (`journey.lockedAfterPublication`).
 */
function ScreenRow({
  screen,
  state,
  label,
  journey,
  actions,
}: {
  screen: JourneyScreenState;
  state: StepState;
  label: string;
  journey: JourneyNavigation;
  actions: RowActions;
}) {
  const { language, snapshot } = journey;
  const aboutId = useId();
  const beingRevised = snapshot.revising === screen.id;
  const here = beingRevised || (screen.status === "current" && snapshot.revising === null);
  const resumes = screen.status === "current" && snapshot.revising !== null;
  const opens = !resumes && screen.accessible && screen.status !== "current" && !beingRevised;
  const status = translate(
    language,
    here ? "journey.status.current" : screen.status === "deferred" ? "journey.status.deferred" : `journey.state.${state}`,
  );
  // A filled answer's ✓ says so already: the word stays for screen readers
  // only, so the open block reads light (PO).
  const quiet = state === "filled" && !here;
  const pending = actions.pendingKey === (resumes ? "resume" : screen.id);

  const content = (
    <>
      <span className={styles.mark} aria-hidden="true">
        {STATE_MARK[state]}
      </span>
      <span className={styles.screenLabel}>
        {label}
        <span id={aboutId}>
          <ScreenDetail screen={screen} journey={journey} />
          <span className={quiet || resumes ? styles.srOnly : styles.status}> {status}</span>
        </span>
      </span>
      <span className={styles.rowEnd}>
        <PendingActionLabel pending={pending} pendingLabel={translate(language, "common.pleaseWait")}>
          {resumes && translate(language, "journey.continueHere")}
          {opens && <RowIcon kind="edit" />}
          {screen.locked && (
            <>
              <RowIcon kind="locked" />
              <span className={styles.srOnly}>{translate(language, "journey.locked")}</span>
            </>
          )}
        </PendingActionLabel>
      </span>
    </>
  );

  if (!opens && !resumes) return <div className={styles.row}>{content}</div>;
  return (
    <button
      type="button"
      className={styles.row}
      onClick={resumes ? actions.resume : () => actions.review(screen.id)}
      disabled={actions.busy}
      aria-busy={pending || undefined}
      aria-label={`${translate(language, resumes ? "journey.continueHere" : "journey.review")} — ${label}`}
      aria-describedby={aboutId}
    >
      {content}
    </button>
  );
}
