"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { MemorialContent } from "@/types/memorial";
import { mergeHeroCropAdoptions, withAdoptedHeroCrops, type HeroCropAdoption } from "@/lib/memorial/hero-crop-adoption";

export type DraftSaveResponse =
  | { status: "saved"; updatedAt: string; revision: number }
  | { status: "conflict" };

export type ConfigurationSaveResponse = { status: "saved" } | { status: "conflict" };

type LegacyDraftSaveResponse = { updatedAt: string; revision?: number };

export type DraftSaveTransport = (
  content: MemorialContent,
  expectedRevision: number,
) => Promise<DraftSaveResponse | LegacyDraftSaveResponse>;

export class DraftRevisionConflictError extends Error {
  readonly code = "DRAFT_REVISION_CONFLICT";

  constructor() {
    super("The memorial changed while this form was open.");
    this.name = "DraftRevisionConflictError";
  }
}

export function isDraftRevisionConflict(error: unknown): error is DraftRevisionConflictError {
  return error instanceof DraftRevisionConflictError;
}

interface DraftRevisionContextValue {
  conflictContent: MemorialContent | null;
  conflictDownloadValue: unknown;
  reportConflict(content?: MemorialContent, downloadValue?: unknown): void;
  save(content: MemorialContent, transport: DraftSaveTransport): Promise<{ updatedAt: string; revision: number }>;
  commit(
    content: MemorialContent | null,
    operation: (expectedRevision: number) => Promise<DraftSaveResponse | LegacyDraftSaveResponse>,
  ): Promise<{ updatedAt: string; revision: number }>;
  /** UX-H05 — a framing just confirmed over the screen that stays open
   * (hero-crop-adoption.ts). `null`: another screen is open, freshly read. */
  adoptHeroCrops(adoption: HeroCropAdoption | null): void;
  /** What that screen must send: every whole-content save goes through it. */
  current(content: MemorialContent): MemorialContent;
}

const DraftRevisionContext = createContext<DraftRevisionContextValue | null>(null);

export function DraftRevisionProvider({
  initialRevision,
  initialContent,
  children,
}: {
  initialRevision: number;
  initialContent: MemorialContent;
  children: ReactNode;
}) {
  const revision = useRef(initialRevision);
  const conflict = useRef(false);
  const adoption = useRef<HeroCropAdoption | null>(null);
  const commitTail = useRef<Promise<void>>(Promise.resolve());
  /** COR-07 — what the last save of this tab stored, and the revision it gave. */
  const stored = useRef<{ content: string; updatedAt: string; revision: number } | null>(null);
  const [conflictContent, setConflictContent] = useState<MemorialContent | null>(null);
  const [conflictDownloadValue, setConflictDownloadValue] = useState<unknown>(null);

  const markConflict = useCallback((content: MemorialContent, downloadValue: unknown = content) => {
    conflict.current = true;
    setConflictContent(content);
    setConflictDownloadValue(downloadValue);
  }, []);

  const commit = useCallback(
    (
      content: MemorialContent | null,
      operation: (expectedRevision: number) => Promise<DraftSaveResponse | LegacyDraftSaveResponse>,
    ): Promise<{ updatedAt: string; revision: number }> => {
      const pending = commitTail.current.then(async () => {
        if (conflict.current) throw new DraftRevisionConflictError();

        const result = await operation(revision.current);
        if ("status" in result && result.status === "conflict") {
          markConflict(content ?? initialContent);
          throw new DraftRevisionConflictError();
        }

        if (!("revision" in result) || result.revision === undefined) {
          throw new Error("The draft save did not return a revision.");
        }

        revision.current = result.revision;
        return { updatedAt: result.updatedAt, revision: result.revision };
      });

      // Keep same-tab writes FIFO, but let a failed caller observe its own
      // rejection without poisoning later queue bookkeeping.
      commitTail.current = pending.then(
        () => undefined,
        () => undefined,
      );
      return pending;
    },
    [initialContent, markConflict],
  );

  const adoptHeroCrops = useCallback((next: HeroCropAdoption | null) => {
    adoption.current = next === null ? null : mergeHeroCropAdoptions(adoption.current, next);
  }, []);
  const current = useCallback((content: MemorialContent) => withAdoptedHeroCrops(content, adoption.current), []);

  const value = useMemo<DraftRevisionContextValue>(
    () => ({
      adoptHeroCrops,
      current,
      conflictContent,
      conflictDownloadValue,
      reportConflict: (content = initialContent, downloadValue = content) =>
        markConflict(content, downloadValue),
      commit,
      save: (content, transport) => {
        // Now, and again when its turn comes: the screen may have been left meanwhile.
        const own = current(content);
        return commit(content, async (expectedRevision) => {
          const sent = current(own);
          const text = JSON.stringify(sent);
          const last = stored.current;
          // An explicit save is followed by the autosave of the very same
          // content: already stored by this tab, and nothing written since.
          if (last !== null && last.revision === expectedRevision && last.content === text) {
            return { status: "saved", updatedAt: last.updatedAt, revision: last.revision };
          }
          const result = await transport(sent, expectedRevision);
          if ("revision" in result && result.revision !== undefined) {
            stored.current = { content: text, updatedAt: result.updatedAt, revision: result.revision };
          }
          return result;
        });
      },
    }),
    [adoptHeroCrops, commit, conflictContent, conflictDownloadValue, current, initialContent, markConflict],
  );

  return <DraftRevisionContext.Provider value={value}>{children}</DraftRevisionContext.Provider>;
}

/**
 * Gives every draft-writing screen the same browser revision. The fallback
 * keeps isolated component tests and the local demo compatible; the real
 * Builder is always inside DraftRevisionProvider.
 */
export function useRevisionedDraftPersist(
  transport: DraftSaveTransport,
): (content: MemorialContent) => Promise<{ updatedAt: string; revision?: number }>;
export function useRevisionedDraftPersist(transport: undefined): undefined;
export function useRevisionedDraftPersist(
  transport: DraftSaveTransport | undefined,
): ((content: MemorialContent) => Promise<{ updatedAt: string; revision?: number }>) | undefined;
export function useRevisionedDraftPersist(
  transport: DraftSaveTransport | undefined,
): ((content: MemorialContent) => Promise<{ updatedAt: string; revision?: number }>) | undefined {
  const coordinator = useContext(DraftRevisionContext);
  const save = useCallback(
    async (content: MemorialContent) => {
      if (transport === undefined) throw new Error("Draft persistence is unavailable.");
      if (coordinator !== null) return coordinator.save(content, transport);

      // Isolated component tests use historical one-argument fakes.
      const result = await (transport as unknown as (
        value: MemorialContent,
      ) => Promise<DraftSaveResponse | { updatedAt: string }>)(content);
      if ("status" in result) {
        if (result.status === "conflict") throw new DraftRevisionConflictError();
        return { updatedAt: result.updatedAt, revision: result.revision };
      }
      return result;
    },
    [coordinator, transport],
  );
  return transport === undefined ? undefined : save;
}

export function useDraftRevisionCoordinator(): DraftRevisionContextValue | null {
  return useContext(DraftRevisionContext);
}
