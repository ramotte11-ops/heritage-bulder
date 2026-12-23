"use client";

import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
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
  moves,
  children,
}: {
  language: Language;
  snapshot: JourneySnapshot;
  skinVariant: SkinVariant | null;
  /** 13-L2-D — the collections offered (`builderCollectionChoices`). */
  collections?: readonly CollectionId[];
  returnToPreview: boolean;
  moves: GuestJourneyMoves;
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
    backNavigationFailed: false,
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
    startReview: () => move(openReview),
    finishStep: moves.finishStep,
    hasPendingInput: () => pendingInputs.hasPending() || hasIncompleteNativeInput(),
    };
  }, [language, snapshot, skinVariant, collections, returnToPreview, moves, pendingInputs, canLeaveCurrentScreen]);

  return (
    <PendingInputRegistryContext.Provider value={pendingInputs}>
      <JourneyContext.Provider value={value}>{children}</JourneyContext.Provider>
    </PendingInputRegistryContext.Provider>
  );
}
