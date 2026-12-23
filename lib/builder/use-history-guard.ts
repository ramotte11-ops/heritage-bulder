"use client";

import { useCallback, useContext, useEffect, useMemo, useRef } from "react";
import { guardPopstate } from "./popstate-relay";
import { PreviewOverlayContext } from "./preview-overlay";

/**
 * The browser's Back and Forward inside the Builder — one mechanism for the
 * authenticated route and the guest runtime.
 *
 * Neither `popstate` nor the App Router waits for a save. So a move is first
 * undone (the screen never unmounts), the screen's autosave is drained, and
 * only then is the same move played again and honored. An open Preview is
 * closed instead. Incomplete input that cannot be saved is asked about.
 *
 * Every history entry of the Builder carries its rank (`heritageIndex`), so
 * that Back and Forward are told apart. An entry without one lies outside
 * the Builder: it can only be reached by going back.
 */

export interface HistoryEntry {
  heritageIndex?: number;
  /** The route: the normal progression's screen this entry was showing. */
  heritageScreen?: string | null;
  /** The guest: the position this entry shows. */
  heritagePosition?: string;
}

export function readEntry(state: unknown): HistoryEntry {
  return typeof state === "object" && state !== null ? (state as HistoryEntry) : {};
}

function go(delta: number): void {
  if (delta === 1) window.history.forward();
  else if (delta === -1) window.history.back();
  else window.history.go(delta);
}

export interface HistoryGuardOptions {
  /** A screen whose input must be saved before it is left. */
  active: boolean;
  /** Asked synchronously; `false` → stay. Only when input is incomplete. */
  confirmLeave: () => boolean;
  /** Drains the autosave; `false` → the move is not honored. */
  canLeave: () => Promise<boolean>;
  onFailed: (failed: boolean) => void;
  /** The entry is reached. `true` → handled here, the App Router must not act. */
  onArrive: (entry: HistoryEntry) => boolean;
}

export interface HistoryRecorder {
  /** Marks the present entry (keeps the App Router's own state). */
  mark: (entry?: Omit<HistoryEntry, "heritageIndex">) => void;
  /** Adds an entry on the same address. */
  push: (entry: Omit<HistoryEntry, "heritageIndex">) => void;
  /** The App Router is about to add an entry of its own. */
  willPush: () => void;
}

type Phase = "restore" | "drain" | "waiting" | "waitingRestore" | "allow" | null;

export function useHistoryGuard(options: HistoryGuardOptions): HistoryRecorder {
  const overlay = useContext(PreviewOverlayContext);
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });
  const index = useRef<number | null>(null);
  const phase = useRef<Phase>(null);
  const drainResult = useRef<boolean | null>(null);

  useEffect(() => {
    /** Where the move being examined leads, from the entry shown. */
    let delta = -1;

    function finish(safe: boolean) {
      optionsRef.current.onFailed(!safe);
      phase.current = safe ? "allow" : null;
      if (safe) go(delta);
    }

    function handlePopState(event: PopStateEvent) {
      const entry = readEntry(event.state);
      const target = entry.heritageIndex ?? null;
      // Outside the Builder: just before its first entry.
      const undo = (index.current ?? 0) - (target ?? -1);

      if (phase.current === null) {
        if (undo === 0) return;
        const close = overlay?.closer() ?? null;
        if (close === null && !optionsRef.current.active) {
          arrive(event, entry);
          return;
        }
        event.stopImmediatePropagation();
        delta = -undo;
        if (close !== null) {
          close();
          phase.current = "restore";
        } else {
          phase.current = optionsRef.current.confirmLeave() ? "drain" : "restore";
        }
        go(undo);
        return;
      }
      if (phase.current === "allow") {
        phase.current = null;
        arrive(event, entry);
        return;
      }
      event.stopImmediatePropagation();
      if (phase.current === "restore") {
        phase.current = null;
      } else if (phase.current === "drain") {
        phase.current = "waiting";
        void optionsRef.current.canLeave().then((safe) => {
          if (phase.current === "waitingRestore") drainResult.current = safe;
          else if (phase.current === "waiting") finish(safe);
        });
      } else if (phase.current === "waiting") {
        // A second Back while the save is pending must not start another
        // drain or move farther back.
        phase.current = "waitingRestore";
        go(undo);
      } else {
        phase.current = "waiting";
        const safe = drainResult.current;
        drainResult.current = null;
        if (safe !== null) finish(safe);
      }
    }

    function arrive(event: PopStateEvent, entry: HistoryEntry) {
      if (entry.heritageIndex !== undefined) index.current = entry.heritageIndex;
      if (optionsRef.current.onArrive(entry)) event.stopImmediatePropagation();
    }

    // Before the Builder's first entry lies another page, or nothing: Back
    // would leave without a `popstate`. The open Preview gets an entry of its
    // own there, a copy of the present one, so that Back can close it.
    function shelter() {
      if ((index.current ?? 0) !== 0) return;
      index.current = 1;
      window.history.pushState({ ...readEntry(window.history.state), heritageIndex: 1 }, "");
    }

    const release = guardPopstate(handlePopState);
    const deaf = overlay?.onOpen(shelter);
    return () => {
      release();
      deaf?.();
      phase.current = null;
      drainResult.current = null;
    };
  }, [overlay]);

  const mark = useCallback((entry: Omit<HistoryEntry, "heritageIndex"> = {}) => {
    const state = readEntry(window.history.state);
    index.current ??= state.heritageIndex ?? 0;
    window.history.replaceState({ ...state, ...entry, heritageIndex: index.current }, "");
  }, []);

  const push = useCallback((entry: Omit<HistoryEntry, "heritageIndex">) => {
    index.current = (index.current ?? 0) + 1;
    window.history.pushState({ ...entry, heritageIndex: index.current }, "");
  }, []);

  const willPush = useCallback(() => {
    index.current = (index.current ?? 0) + 1;
  }, []);

  return useMemo(() => ({ mark, push, willPush }), [mark, push, willPush]);
}
