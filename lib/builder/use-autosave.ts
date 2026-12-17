"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createAutosaveController } from "./autosave-controller";
import { hasUnsavedChanges, INITIAL_AUTOSAVE_STATE, type AutosaveState } from "./autosave-state";
import type { MemorialContent } from "@/types/memorial";
import { useRegisterPreviewFlush } from "./preview-flush-registry";

/**
 * Mission 009B (runtime + real Builder wiring) / Mission 010 (loss
 * protection) — the thin React binding for autosave-controller.ts.
 * Deliberately close to zero logic: every actual concurrency/debounce/
 * retry decision lives in the controller (fully tested without React —
 * see autosave-controller.test.ts). This file has no test of its own,
 * consistent with this codebase's existing convention of never
 * DOM-rendering a component/hook in tests (no `components/builder/*`
 * file has one either, and Vitest here runs in the "node" environment
 * — see vitest.config.mts). The equivalent logical sequences (skip the
 * mount value, notify on each subsequent change, stay inert without a
 * `persist`, and — Mission 010 — the exact activation condition the
 * `beforeunload` guard below uses) are exercised directly against the
 * real controller and the real lib/builder/builder-state.ts in
 * autosave-integration.test.ts / autosave-controller.test.ts.
 *
 * `content` is meant to be `BuilderState.content`
 * (lib/builder/builder-state.ts) — the Builder's one existing source of
 * truth for its content. This hook only ever *observes* that value; it
 * never copies it into a second, parallel piece of state. Every
 * reference change to `content` after the initial mount triggers one
 * autosave cycle for the new value — nothing narrower (e.g. "only
 * SectionEditor's onChange") needs to individually remember to call
 * anything, so a future content-changing action (a photo crop, a
 * reorder, ...) is covered automatically as long as it goes through
 * `BuilderState.content`, which every Builder mutation already does.
 *
 * `persist` is optional on purpose: when absent (the Mission 003 demo
 * screens, which have no legitimate `memorialId` to persist against —
 * see this mission's report), no controller is even created, `content`
 * changes are observed and silently ignored, and — Mission 010 — no
 * `beforeunload` guard is ever armed either: `state` never leaves
 * `idle` in that mode, so `hasUnsavedChanges` is always `false`. A
 * future real Builder screen passes one once it has a real, authorized
 * `memorialId`:
 *
 * ```tsx
 * useAutosave({
 *   content: state.content,
 *   persist: (content) => draftRepository.saveDraftContent(memorialId, content),
 * });
 * ```
 *
 * `persist` may be a fresh closure on every render. Deliberately never
 * handed to the controller via a React ref read later — this project's
 * lint rules forbid touching a ref (even indirectly, through a
 * closure) during render, so the controller's `setPersist` is instead
 * called from a plain `useEffect`, which runs strictly after render.
 *
 * ## Mission 010 — loss protection
 *
 * A native `beforeunload` listener is registered only while
 * `hasUnsavedChanges(state)` is true (autosave-state.ts), and removed
 * the moment it stops being true — never left attached permanently.
 * `event.preventDefault()` + a truthy `event.returnValue` is the
 * standards-compliant minimum that makes a browser show its own
 * native confirmation dialog; no custom message is ever authored here
 * (modern browsers ignore one anyway, and forcing text that might not
 * even be shown would be misleading).
 *
 * A best-effort `online` listener calls `retry()` when the browser
 * regains connectivity — harmless when there is nothing to retry
 * (`retry()` itself is a no-op outside `error`, see
 * autosave-controller.ts), and not a claim that `navigator.onLine`
 * proves the server is reachable, only that it's worth trying again.
 * `retry` is also returned directly, for a future explicit "try again"
 * affordance — no UI for that is built in this mission.
 */
export interface UseAutosaveOptions<T = MemorialContent> {
  content: T;
  persist?: (content: T) => Promise<{ updatedAt: string }>;
}

export interface UseAutosaveResult {
  state: AutosaveState;
  /** Explicitly retries the last unsaved content. No-op unless the
   * current state is `error`, and a no-op entirely in persist-less
   * (demo) mode. */
  retry: () => void;
  /** Mission 034 QG micro-audit — drains any pending/in-flight autosave
   * to durable completion (cancelling its debounce, awaiting whatever is
   * already in flight) before a caller issues its own separate,
   * order-sensitive write. See `AutosaveController.flush`'s own
   * docstring (autosave-controller.ts) for the full guarantee and why it
   * exists. Resolves immediately, doing nothing, in persist-less (demo)
   * mode — there is no controller, and therefore nothing to drain. */
  flush: () => Promise<void>;
  /** Mission 04-J (EXPERIMENT) — see `AutosaveController.persistVia`.
   * Always `null` in persist-less (demo) mode. */
  persistVia: (write: () => Promise<{ updatedAt: string }>) => Promise<void> | null;
  /** Mission 04-K (EXPERIMENT) — the controller's status NOW (not the
   * last rendered one), for a caller deciding between two writes. */
  getStatus: () => AutosaveState["status"];
}

function noopSubscribe(): () => void {
  return () => {};
}

function getNoopState(): AutosaveState {
  return INITIAL_AUTOSAVE_STATE;
}

function noopRetry(): void {}

function noopFlush(): Promise<void> {
  return Promise.resolve();
}

function noopPersistVia(): null {
  return null;
}

function idleStatus(): AutosaveState["status"] {
  return "idle";
}

/**
 * The DOM-facing core of the Mission 010 `beforeunload` guard, pulled out
 * as a plain, exported, closure-free function purely so it has a direct
 * unit test (see use-autosave.test.ts) without pulling jsdom or any DOM
 * rendering into this codebase (still `environment: "node"` — see
 * vitest.config.mts). Not a new abstraction over the browser API: it's
 * the exact same two calls the inline listener used before, unchanged in
 * behaviour, just given a name and a type narrow enough that a plain
 * fake object satisfies it in a test.
 *
 * `preventDefault()` is the standards-track signal, sufficient on its
 * own in modern evergreen browsers. `returnValue` is set only as a
 * legacy fallback for older engines that still require it before they'll
 * show the prompt — this project's own DOM types mark
 * `BeforeUnloadEvent.returnValue` `@deprecated` (lib.dom.d.ts). It's set
 * to a plain `true`, never a string: no browser has rendered a custom
 * `beforeunload` message in years (they all show their own fixed, native
 * text), so a string here would misleadingly read as "the confirmation
 * text" when it is not one. No custom message is ever authored.
 */
export function applyBeforeUnloadGuard(event: Pick<BeforeUnloadEvent, "preventDefault" | "returnValue">): void {
  event.preventDefault();
  event.returnValue = true;
}

export function useAutosave<T = MemorialContent>({ content, persist }: UseAutosaveOptions<T>): UseAutosaveResult {
  // Decided once, from the first render's persist — see this file's
  // docstring: real callers pass a stable "is autosave enabled at all"
  // answer for a given mount (either always a function, or always
  // undefined), never toggle between the two mid-session.
  const [controller] = useState(() => (persist ? createAutosaveController({ persist }) : null));

  useEffect(() => {
    if (controller && persist) controller.setPersist(persist);
  });

  useEffect(() => {
    // StrictMode re-runs this effect after its cleanup on the same
    // controller: resume it, or every later edit would be ignored.
    controller?.resume();
    return () => controller?.destroy();
  }, [controller]);

  const isFirstContentRender = useRef(true);
  // 13-L6 — the last `content` this effect has seen. React re-runs a
  // mount's effects (StrictMode replay, effect re-subscription after
  // `controller` resumes) with the SAME `content` object: past the
  // first-render guard, that replay used to schedule a save of an
  // unchanged value and show « Enregistrement… » on a Builder just
  // opened. Only a NEW content value is an edit worth saving.
  const lastSeenContent = useRef<T | undefined>(undefined);
  useEffect(() => {
    if (isFirstContentRender.current) {
      // The mount value is what was just loaded (or the demo fixture)
      // — never something to immediately "autosave" back.
      isFirstContentRender.current = false;
      lastSeenContent.current = content;
      return;
    }
    if (Object.is(content, lastSeenContent.current)) return;
    lastSeenContent.current = content;
    controller?.notifyContentChanged(content);
  }, [content, controller]);

  const state = useSyncExternalStore(
    controller ? controller.subscribe : noopSubscribe,
    controller ? controller.getState : getNoopState,
    // Hotfix — the SSR snapshot. React requires this third argument the
    // moment a component using useSyncExternalStore can be rendered on
    // the server (every real Guided Flow screen: direct navigation and
    // a browser refresh both server-render the full tree); omitting it
    // throws "Missing getServerSnapshot" and 500s the whole route.
    //
    // Always `getNoopState` — never `controller ? controller.getState :
    // getNoopState` — and deliberately never touches `controller` at
    // all: `getServerSnapshot` runs during the server pass (no
    // `window`, no timers, no real save ever attempted there) AND once
    // more on the client during hydration, before this hook's own
    // effects have run. At that exact moment `controller`'s own
    // internal state is ALSO still `INITIAL_AUTOSAVE_STATE` verbatim
    // (autosave-controller.ts's `createAutosaveController` starts every
    // controller at that exact value, and `notifyContentChanged` is
    // only ever called from the `content`-change effect above, which
    // explicitly skips the mount value — see `isFirstContentRender`).
    // So server and the first client snapshot are the SAME value,
    // satisfying useSyncExternalStore's own hydration-consistency
    // contract, not merely a plausible-looking guess: idle, no pending
    // save, no save "in progress", no fake error, no dependency on
    // `window` or on whether a controller happens to exist yet.
    getNoopState,
  );

  // Armed only while there's a real risk — re-evaluated on every state
  // transition, so it's added/removed exactly when that risk
  // appears/disappears, never left attached once `saved`/`idle`.
  useEffect(() => {
    if (!hasUnsavedChanges(state)) return;

    // applyBeforeUnloadGuard is a stable, module-level function — safe to
    // add/remove by direct reference, no wrapper closure needed.
    window.addEventListener("beforeunload", applyBeforeUnloadGuard);
    return () => window.removeEventListener("beforeunload", applyBeforeUnloadGuard);
  }, [state]);

  // Best-effort recovery: regaining connectivity is a reasonable moment
  // to retry a failed save without waiting for another edit. retry()'s
  // own guard makes this a no-op whenever there's nothing to retry.
  useEffect(() => {
    if (!controller) return;

    const handleOnline = () => controller.retry();

    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
  }, [controller]);

  // Étape 3 — lets the Builder's Preview host drain this step's autosave
  // before reading the saved draft (./preview-flush-registry.ts). A
  // no-op outside a host, and for a mount with no autosave at all.
  useRegisterPreviewFlush(controller ? controller.flush : null);

  return {
    state,
    retry: controller ? controller.retry : noopRetry,
    flush: controller ? controller.flush : noopFlush,
    persistVia: controller ? controller.persistVia : noopPersistVia,
    getStatus: controller ? () => controller.getState().status : idleStatus,
  };
}
