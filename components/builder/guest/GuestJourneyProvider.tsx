"use client";

import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Language } from "@/config/languages";
import type { CollectionId, SkinVariant } from "@/config/skins";
import type { JourneySnapshot } from "@/lib/builder/guided-flow/journey";
import {
  HOME,
  leave,
  openAnswer,
  openReview,
  openSection,
  type NavigationClaim,
} from "@/lib/builder/guided-flow/navigation";
import { PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";
import { applyBeforeUnloadGuard } from "@/lib/builder/use-autosave";
import { readEntry, useHistoryGuard } from "@/lib/builder/use-history-guard";
import { translate } from "@/lib/i18n/translate";
import { useDraftRevisionCoordinator } from "@/lib/builder/draft-revision";
import { JourneyContext, type JourneyNavigation, type NavigationOptions } from "@/components/builder/journey/journey-context";
import {
  createPendingInputRegistry,
  hasIncompleteNativeInput,
  PendingInputRegistryContext,
} from "@/components/builder/journey/pending-input";

/** The guest runtime's local moves — its stand-ins for the route's
 * `?etape=` / `?rubrique=` / `?apercu=1` navigations. */
export interface GuestJourneyMoves {
  /** Shows the position `next` gives from the present one. */
  navigate: (next: (from: NavigationClaim) => NavigationClaim) => void;
  finishStep: () => void;
  /** Browser Back / Forward: the position kept in the history entry. */
  restore: (position: string) => void;
}

/**
 * QG 005-B — « Mon parcours » for the guest Builder.
 *
 * The same `JourneyNavigation` contract `RouteJourneyProvider` fulfils for
 * the authenticated route, and the local-state model of the QG demo
 * (`app/builder/demo/page.tsx`): a revision target held by the runtime in
 * place of the URL. Every move first drains the current step's autosave
 * and refuses to leave a screen with an open revision conflict — the
 * route's own `canLeaveCurrentScreen` rule — so no answer or photo is lost
 * between screens. Rendered by `BuilderPreviewHost` (`localJourney`),
 * inside its flush registry.
 *
 * « Gérer les rubriques visibles » is not offered here (`visibility`
 * absent): the guest draft has no local visibility save yet.
 */
export function GuestJourneyProvider({
  language,
  snapshot,
  skinVariant,
  collections,
  returnToPreview,
  position,
  moves,
  lastStep = null,
  children,
}: {
  language: Language;
  snapshot: JourneySnapshot;
  skinVariant: SkinVariant | null;
  /** 13-L2-D — the collections offered (`builderCollectionChoices`). */
  collections?: readonly CollectionId[];
  returnToPreview: boolean;
  /** The position shown, in its text form: one history entry each. */
  position: string;
  moves: GuestJourneyMoves;
  /** UX-G — on the return welcome: where the family was when it left. */
  lastStep?: NavigationClaim | null;
  children: ReactNode;
}) {
  const registry = useContext(PreviewFlushRegistryContext);
  const draftRevision = useDraftRevisionCoordinator();
  const [pendingInputs] = useState(createPendingInputRegistry);

  const canLeaveCurrentScreen = useCallback(async (): Promise<boolean> => {
    if (draftRevision?.conflictContent != null) return false;
    if (registry !== null) {
      try {
        await registry.flushAll();
      } catch {
        return false;
      }
    }
    return draftRevision?.conflictContent == null;
  }, [draftRevision, registry]);

  // Closing or reloading the tab with unsaved, incomplete input: the
  // browser's own warning (same guard as the route's).
  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      if (pendingInputs.hasPending() || hasIncompleteNativeInput()) applyBeforeUnloadGuard(event);
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [pendingInputs]);

  // UX-B — the guest has no address per screen: each position gets a
  // history entry of its own on `/creer`, so Back comes to the previous
  // screen instead of leaving the creation.
  const [backNavigationFailed, setBackNavigationFailed] = useState(false);
  const arrived = useRef(true);
  const history = useHistoryGuard({
    active: snapshot.revising !== null || snapshot.current !== null,
    confirmLeave: () =>
      !(pendingInputs.hasPending() || hasIncompleteNativeInput()) ||
      window.confirm(`${translate(language, "journey.pending")}\n\n${translate(language, "journey.pendingLeave")}`),
    canLeave: canLeaveCurrentScreen,
    onFailed: setBackNavigationFailed,
    onArrive(entry) {
      if (entry.heritagePosition === undefined) return false;
      arrived.current = true;
      moves.restore(entry.heritagePosition);
      return true;
    },
  });
  useEffect(() => {
    // The first screen shown, or one reached by Back: the entry exists.
    if (arrived.current || readEntry(window.history.state).heritagePosition === position) {
      history.mark({ heritagePosition: position });
    } else {
      history.push({ heritagePosition: position });
    }
    arrived.current = false;
  }, [history, position]);

  const value = useMemo<JourneyNavigation>(() => {
    /** Saves, then moves — in the caller's transition when `options` has one. */
    async function move(
      next: (from: NavigationClaim) => NavigationClaim,
      options: NavigationOptions = {},
    ): Promise<boolean> {
      if (!(await canLeaveCurrentScreen())) return false;
      const navigate = () => moves.navigate(next);
      if (options.startTransition) options.startTransition(navigate);
      else navigate();
      return true;
    }
    const { previous = null, next = null } = snapshot.navigation ?? {};
    return {
    language,
    snapshot,
    skinVariant,
    ...(collections === undefined ? {} : { collections }),
    returnToPreview,
    backNavigationFailed,
    openScreen: (id, options = {}) =>
      move((from) => openAnswer(from, id, {
        section: options.section,
        preview: options.returnToPreview,
        returnHere: options.returnHere,
      }), options),
    openSection: (section, options) => move(() => openSection(section), options),
    goPrevious: previous === null ? null : (options) => move(() => previous, options),
    goNext: next === null ? null : (options) => move(() => next, options),
    // Instant moves: the panel closes right after them (`useGuardedNavigation`).
    resume: () => move(leave),
    finishReview: () => move(() => HOME),
    saveBeforeLeaving: canLeaveCurrentScreen,
    lastStep: lastStep?.screen == null ? null : { screen: lastStep.screen, open: () => move(() => lastStep) },
    startReview: () => move(openReview),
    finishStep: moves.finishStep,
    hasPendingInput: () => pendingInputs.hasPending() || hasIncompleteNativeInput(),
    };
  }, [language, snapshot, skinVariant, collections, returnToPreview, moves, pendingInputs, canLeaveCurrentScreen, backNavigationFailed, lastStep]);

  return (
    <PendingInputRegistryContext.Provider value={pendingInputs}>
      <JourneyContext.Provider value={value}>{children}</JourneyContext.Provider>
    </PendingInputRegistryContext.Provider>
  );
}
