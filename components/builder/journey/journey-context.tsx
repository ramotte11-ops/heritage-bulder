"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "@/config/languages";
import type { CollectionId, SkinVariant } from "@/config/skins";
import {
  isJourneyScreenId,
  journeySectionForScreen,
  type JourneyScreenId,
  type JourneySection,
  type JourneySnapshot,
} from "@/lib/builder/guided-flow/journey";
import {
  HOME,
  afterSave,
  leave,
  openAnswer,
  openReview,
  openSection,
  serializeNavigation,
  type NavigationClaim,
} from "@/lib/builder/guided-flow/navigation";
import { readLastStep, rememberLastStep, resolveLastStep } from "@/lib/builder/guided-flow/last-step";
import { readAgainOnReturn } from "@/lib/builder/family-space";
import type { SectionId } from "@/config/sections";
import type { SectionVisibilityEntry } from "@/lib/memorial/visibility-entries";
import { PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";
import { applyBeforeUnloadGuard } from "@/lib/builder/use-autosave";
import { useHistoryGuard } from "@/lib/builder/use-history-guard";
import {
  createPendingInputRegistry,
  hasIncompleteNativeInput,
  PendingInputRegistryContext,
} from "./pending-input";
import { useDraftRevisionCoordinator, type DraftSaveResponse } from "@/lib/builder/draft-revision";
import { translate } from "@/lib/i18n/translate";

/**
 * B03 — « Mon parcours »: what the entry (`JourneyEntry`, rendered by
 * `BuilderScreen`) and every Guided Flow step read.
 *
 * Outside a route journey the context is `null`: the entry renders
 * nothing. `useStepDone` may still use the narrow local completion
 * provider; without either provider it falls back to the historical
 * `router.refresh()`.
 */
export interface JourneyNavigation {
  language: Language;
  snapshot: JourneySnapshot;
  /** `memorials.skin_variant` as persisted — shown on T08's row once
   * T08 is done (« Ambiance : Claire / Sombre »). `null` when unknown. */
  skinVariant: SkinVariant | null;
  /** 13-L2-D — the collections the server offers this family
   * (`builderCollectionChoices`). Two → « Changer de style » is offered on
   * every screen once T08 is done. Absent → never offered. */
  collections?: readonly CollectionId[];
  /** Saves the current screen's pending autosave, then opens `id` for
   * revision. Resolves `false` (and navigates nowhere) if that save
   * fails — the screen's own AutosaveIndicator already shows why.
   * `options.returnToPreview`: opened from the Preview (« Changer
   * l'ambiance ») — the revised screen then leads back to the Preview.
   * `options.startTransition`: the caller's transition, so that its
   * pending state lasts until the route has brought the screen. */
  openScreen: (id: JourneyScreenId, options?: OpenScreenOptions) => Promise<boolean>;
  /** UX-A — a whole rubrique, one screen after the other. */
  openSection?: (section: JourneySection, options?: NavigationOptions) => Promise<boolean>;
  /** UX-A — the neighbouring screen, within what the family is doing.
   * Saves what is typed and marks nothing. `null` → no such screen. */
  goPrevious?: ((options?: NavigationOptions) => Promise<boolean>) | null;
  goNext?: ((options?: NavigationOptions) => Promise<boolean>) | null;
  /** Saves, then goes back to where the family stopped (back to the
   * Preview when the screen was opened from it). */
  resume: (options?: NavigationOptions) => Promise<boolean>;
  /** This screen was opened from the Preview: « Continuer » and the way
   * back lead to the Preview again (`?apercu=1`). Absent → `false`. */
  returnToPreview?: boolean;
  /** Explicitly leaves rubrique revision and resumes the normal route. */
  finishReview: (options?: NavigationOptions) => Promise<boolean>;
  /** Chef 03 / O05 — « Reprendre mon parcours depuis le début »: drains
   * the screen's autosave, then opens the first screen of the full review.
   * Absent → the host offers no full review (the entry is not shown). */
  startReview?: (options?: NavigationOptions) => Promise<boolean>;
  /** Called by a step once its own Continue (or skip) is saved. */
  finishStep: () => void;
  /** UX-H — reads the route again under the screen, which stays mounted.
   * Absent where the host already holds what has just been saved. */
  refresh?: () => void;
  /** UX-G — saves what is typed before the family leaves the workshop.
   * `false`: not everything is saved, the screen must stay. */
  saveBeforeLeaving?: () => Promise<boolean>;
  /** UX-G — on the return welcome: the screen the family was on when it
   * left, still accessible. « Continuer » opens it again. */
  lastStep?: LastStep | null;
  /** The current screen holds input the autosave cannot save yet
   * (./pending-input.tsx) — « Mon parcours » asks before leaving. */
  hasPendingInput: () => boolean;
  /** A browser Back navigation stayed on the form because its autosave
   * or conflict guard could not safely release it. */
  backNavigationFailed: boolean;
  /** « Gérer les rubriques visibles ». `null` → the entry is absent (a
   * host that does not provide it: the QG demo, unit tests). */
  visibility?: JourneyVisibility | null;
}

/**
 * Mission 04-D — how a navigation is started. `startTransition`: the
 * caller's transition, so that its pending state (« Un instant… ») lasts
 * until the route has brought the destination — not merely until the
 * autosave drain is over. A host whose moves are instant may ignore it.
 */
export interface NavigationOptions {
  startTransition?: (navigate: () => void) => void;
}

export interface OpenScreenOptions extends NavigationOptions {
  returnToPreview?: boolean;
  /** UX-A — come back to this very screen, not to the rubrique's list. */
  returnHere?: boolean;
  /** Chef 03 / O04 — the rubrique to come back to after the save, when it
   * is not the screen's own (A00 reopened from « L'annonce de décès »).
   * Validated server-side (`REVISION_SECTION_ALIASES`). */
  section?: JourneySection;
  /** 13-L2-R1 — T08 opens on this collection (« Choisir cette collection »
   * from the Preview's comparison). Validated server-side; writes nothing. */
  collection?: CollectionId;
}

export interface LastStep {
  screen: JourneyScreenId;
  open: (options?: NavigationOptions) => Promise<boolean>;
}

/** Runs `navigate` in the caller's transition when one is given. */
function startNavigation(options: NavigationOptions, navigate: () => void): void {
  if (options.startTransition) options.startTransition(navigate);
  else navigate();
}

export interface JourneyVisibility {
  /** Computed server-side from the composition (`resolveVisibilityEntries`). */
  sections: SectionVisibilityEntry[];
  /** Drains the current screen's autosave, saves the choice, refreshes
   * the route (the screen stays mounted, its fields untouched). Resolves
   * `false` — nothing changed — if either save fails. */
  setVisible: (sectionId: SectionId, visible: boolean) => Promise<boolean>;
}

export const JourneyContext = createContext<JourneyNavigation | null>(null);

/**
 * Small common seam for a Builder host whose progression is not driven by
 * an App Router refresh. The authenticated route does not provide it and
 * therefore keeps its historical Journey/router behaviour unchanged.
 */
const BuilderStepCompletionContext = createContext<(() => void) | null>(null);

export function BuilderStepCompletionProvider({
  finishStep,
  children,
}: {
  finishStep: () => void;
  children: ReactNode;
}) {
  return (
    <BuilderStepCompletionContext.Provider value={finishStep}>
      {children}
    </BuilderStepCompletionContext.Provider>
  );
}

export function useJourney(): JourneyNavigation | null {
  return useContext(JourneyContext);
}

/**
 * What a Guided Flow step calls once its commit is saved, instead of a
 * bare `router.refresh()`: on the normal route it IS `router.refresh()`
 * (the route's gates move on); on a screen opened for revision it goes
 * back to the route without `?etape=`, whose gates recompute every
 * conditional step and resume where the family stopped.
 */
export function useStepDone(): () => void {
  const router = useRouter();
  const journey = useContext(JourneyContext);
  const localCompletion = useContext(BuilderStepCompletionContext);
  return useCallback(() => {
    if (localCompletion !== null) localCompletion();
    else if (journey !== null) journey.finishStep();
    else router.refresh();
  }, [journey, localCompletion, router]);
}

export type StepDetour = "opened" | "failed" | "unavailable";

/**
 * UX-A — from a step to another one it depends on (« Modifier l'annonce »
 * under the notice, « Ajuster la photo » under the ambiance), and back to
 * it once saved. Nothing is marked undone on the way, so whatever was
 * validated stays validated unless the answer itself changes.
 * `unavailable`: no journey, or a screen that cannot be reopened — the
 * caller keeps its own way.
 */
export function useStepDetour(): (id: JourneyScreenId) => Promise<StepDetour> {
  const journey = useContext(JourneyContext);
  return useCallback(async (id) => {
    if (journey?.snapshot.navigation === undefined) return "unavailable";
    const target = journey.snapshot.sections.flatMap((section) => section.screens).find((screen) => screen.id === id);
    if (target === undefined || !target.accessible || target.status === "current") return "unavailable";
    return (await journey.openScreen(id, { returnHere: true })) ? "opened" : "failed";
  }, [journey]);
}

function claimPath(builderPath: string, claim: NavigationClaim): string {
  const query = serializeNavigation(claim);
  return query === "" ? builderPath : `${builderPath}?${query}`;
}

/** Read when the welcome is shown; nothing else writes it meanwhile. */
const subscribeNever = () => () => {};

/** The page always gives the position; a snapshot built without it (tests,
 * isolated hosts) says as much with its own fields. */
function currentClaim(snapshot: JourneySnapshot, returnToPreview: boolean): NavigationClaim {
  if (snapshot.navigation !== undefined) return snapshot.navigation.claim;
  if (snapshot.revising === null) return { ...HOME, section: snapshot.reviewingSection };
  return {
    ...HOME,
    intent: snapshot.review ? "review" : "answer",
    screen: snapshot.revising,
    section: snapshot.review ? null : snapshot.reviewingSection ?? journeySectionForScreen(snapshot.revising),
    preview: returnToPreview,
  };
}

/**
 * The real route's provider (`BuilderPreviewHost` mounts it when the
 * page hands it a journey). `builderPath` is built server-side from the
 * AUTHORIZED memorial id, and screen ids come from the fixed catalog —
 * no free-form URL is ever pushed.
 */
export function RouteJourneyProvider({
  language,
  snapshot,
  skinVariant = null,
  collections,
  visibility = null,
  builderPath,
  returnToPreview = false,
  welcome = false,
  children,
}: {
  language: Language;
  snapshot: JourneySnapshot;
  skinVariant?: SkinVariant | null;
  /** 13-L2-D — the collections offered, decided server-side. */
  collections?: readonly CollectionId[];
  /** The revised screen was opened from the Preview (validated server-side). */
  returnToPreview?: boolean;
  /** The return welcome is shown: the last step is read, not replaced. */
  welcome?: boolean;
  /** « Gérer les rubriques visibles »: the rows, and the bound
   * `saveSectionVisibilityAction` for the AUTHORIZED memorial. */
  visibility?: {
    sections: SectionVisibilityEntry[];
    save: (sectionId: string, visible: boolean, expectedRevision: number) => Promise<DraftSaveResponse>;
  } | null;
  builderPath: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const registry = useContext(PreviewFlushRegistryContext);
  const draftRevision = useDraftRevisionCoordinator();
  const [pendingInputs] = useState(createPendingInputRegistry);
  const [backNavigationFailed, setBackNavigationFailed] = useState(false);

  const drained = useCallback(async (): Promise<boolean> => {
    if (registry === null) return true;
    try {
      await registry.flushAll();
      return true;
    } catch {
      return false;
    }
  }, [registry]);

  const canLeaveCurrentScreen = useCallback(async (): Promise<boolean> => {
    if (draftRevision?.conflictContent != null) return false;
    if (!(await drained())) return false;
    return draftRevision?.conflictContent == null;
  }, [draftRevision, drained]);

  // Closing or reloading the tab with unsaved, incomplete input: the
  // browser's own warning (same guard as the autosave's).
  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (pendingInputs.hasPending() || hasIncompleteNativeInput()) applyBeforeUnloadGuard(event);
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [pendingInputs]);

  // App Router transitions do not fire `beforeunload`: Back and Forward go
  // through the guard, on every screen that holds input. An entry of this
  // tribute is then always read again from the server — the App Router's
  // own Back would show it as it was before the last save.
  const history = useHistoryGuard({
    active: snapshot.revising !== null || snapshot.current !== null,
    confirmLeave: () =>
      !(pendingInputs.hasPending() || hasIncompleteNativeInput()) ||
      window.confirm(`${translate(language, "journey.pending")}\n\n${translate(language, "journey.pendingLeave")}`),
    canLeave: canLeaveCurrentScreen,
    onFailed: setBackNavigationFailed,
    onArrive(entry) {
      if (window.location.pathname !== builderPath) return false;
      const screen = isJourneyScreenId(entry.heritageScreen) ? entry.heritageScreen : null;
      router.replace(
        screen === null
          ? `${builderPath}${window.location.search}`
          : claimPath(builderPath, { ...HOME, screen }),
      );
      return true;
    },
  });
  // The App Router rewrites the entry on each of its own moves: its rank is
  // put back every time the route has brought a screen.
  useEffect(() => history.mark(), [history, snapshot]);

  // UX-G — once the family has left, Back reads the tribute again. A layout
  // effect: in place as soon as the screen is gone, even for a Back made at
  // once. The guard of `useHistoryGuard` only ever releases itself.
  useLayoutEffect(() => () => readAgainOnReturn(builderPath), [builderPath]);

  const position = useMemo(() => currentClaim(snapshot, returnToPreview), [snapshot, returnToPreview]);
  useEffect(() => {
    if (!welcome) rememberLastStep(builderPath, position);
  }, [builderPath, position, welcome]);
  const storedStep = useSyncExternalStore(subscribeNever, () => (welcome ? readLastStep(builderPath) : null), () => null);

  const value = useMemo<JourneyNavigation>(() => {
    const from = position;
    const last = resolveLastStep(storedStep, snapshot);
    /** Saves, then navigates. `replace`: the position left is not worth a
     * browser « Retour » (already out of the normal progression). */
    async function move(claim: NavigationClaim, options: NavigationOptions, replace: boolean, suffix = ""): Promise<boolean> {
      if (!(await canLeaveCurrentScreen())) return false;
      const path = `${claimPath(builderPath, claim)}${suffix}`;
      if (!replace) history.willPush();
      startNavigation(options, () => (replace ? router.replace(path) : router.push(path)));
      return true;
    }
    const { previous = null, next = null } = snapshot.navigation ?? {};
    const reviewingSection = snapshot.reviewingSection !== null;
    return {
      language,
      snapshot,
      skinVariant,
      ...(collections === undefined ? {} : { collections }),
      backNavigationFailed,
      returnToPreview,
      openScreen: (id, options = {}) =>
        move(
          openAnswer(from, id, {
            section: options.section,
            preview: options.returnToPreview,
            returnHere: options.returnHere,
          }),
          options,
          // From the rubrique's list only: an answer being edited is a
          // screen that the browser's Back must find again.
          reviewingSection && snapshot.revising === null,
          options.collection ? `&collection=${options.collection}` : "",
        ),
      openSection: (section, options = {}) => move(openSection(section), options, reviewingSection),
      goPrevious: previous === null ? null : (options = {}) => move(previous, options, false),
      goNext: next === null ? null : (options = {}) => move(next, options, false),
      resume: (options = {}) => move(leave(from), options, returnToPreview || reviewingSection),
      finishReview: (options = {}) => move(HOME, options, true),
      saveBeforeLeaving: canLeaveCurrentScreen,
      lastStep: last === null ? null : { screen: last.screen!, open: (options = {}) => move(last, options, true) },
      startReview: (options = {}) => move(openReview(from), options, false),
      finishStep() {
        // On the normal progression the route's own gates move on; anywhere
        // else, the next position is resolved by the route from the draft
        // as just saved.
        if (snapshot.revising === null) {
          // Same address, next screen: an entry of its own, so that Back
          // comes to the screen just answered instead of leaving.
          if (snapshot.current !== null) {
            history.mark({ heritageScreen: snapshot.current });
            history.push({ heritageScreen: null });
          }
          router.refresh();
          return;
        }
        const path = claimPath(builderPath, afterSave(from));
        if (from.intent !== "review" && from.intent !== "section") {
          router.replace(path);
          return;
        }
        history.willPush();
        router.push(path);
      },
      refresh: () => router.refresh(),
      hasPendingInput: () => pendingInputs.hasPending() || hasIncompleteNativeInput(),
      visibility:
        visibility === null
          ? null
          : {
              sections: visibility.sections,
              async setVisible(sectionId, visible) {
                if (!(await canLeaveCurrentScreen())) return false;
                try {
                  if (draftRevision === null) {
                    await visibility.save(sectionId, visible, 0);
                  } else {
                    await draftRevision.commit(null, (expectedRevision) =>
                      visibility.save(sectionId, visible, expectedRevision),
                    );
                  }
                } catch {
                  return false;
                }
                router.refresh();
                return true;
              },
            },
    };
  }, [
    language,
    snapshot,
    skinVariant,
    collections,
    visibility,
    builderPath,
    returnToPreview,
    router,
    pendingInputs,
    draftRevision,
    backNavigationFailed,
    canLeaveCurrentScreen,
    history,
    position,
    storedStep,
  ]);

  return (
    <PendingInputRegistryContext.Provider value={pendingInputs}>
      <JourneyContext.Provider value={value}>{children}</JourneyContext.Provider>
    </PendingInputRegistryContext.Provider>
  );
}
