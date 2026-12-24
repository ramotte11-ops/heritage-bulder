import type { Language } from "@/config/languages";
import type { Skin } from "@/config/skins";
import { GUEST_BUILDER_V1_SKIN } from "@/config/guest-builder";
import type { MemorialContent } from "@/types/memorial";
import type { DraftSaveResponse, DraftSaveTransport } from "@/lib/builder/draft-revision";
import { needsWelcome } from "@/lib/builder/guided-flow/welcome-step";
import { needsA00 } from "@/lib/builder/guided-flow/announcement-choice-step";
import { needsPageA, needsPageB } from "@/lib/builder/guided-flow/hero-step";
import {
  currentJourneyScreenAfter,
  type JourneyScreenId,
} from "@/lib/builder/guided-flow/journey";
import {
  createGuestDraftV3,
  updateGuestDraftV3,
  type GuestDraftV3,
  type GuestDraftV3ValidationReason,
} from "./guest-draft-v3";
import type {
  GuestDraftV3ReadResult,
  GuestDraftV3StorageErrorCode,
  GuestDraftV3WriteResult,
} from "./guest-draft-v3-store";
import { isGuestHeroCropComplete, isGuestHeroPhotoComplete, isGuestHeroRevealComplete } from "./guest-hero-media";

/** The narrow storage surface used by the guest runtime. It has no clear(). */
export interface GuestBuilderDraftStore {
  read(): Promise<GuestDraftV3ReadResult>;
  save(draft: GuestDraftV3, expectedRevision: number | null): Promise<GuestDraftV3WriteResult>;
}

export type GuestBuilderStage =
  | "language"
  | "welcome"
  | "identity"
  | "announcementChoice"
  | "phrase"
  | "heroPhoto"
  | "heroCrop"
  | "heroReveal"
  | "postRevealPending";

export type GuestBuilderRuntimeErrorReason =
  | GuestDraftV3StorageErrorCode
  | GuestDraftV3ValidationReason
  | "incompatible"
  | "corrupted"
  | "migration_failed"
  | "revision_conflict";

export class GuestBuilderRuntimeError extends Error {
  constructor(readonly reason: GuestBuilderRuntimeErrorReason) {
    super(`Guest Builder persistence failed: ${reason}`);
    this.name = "GuestBuilderRuntimeError";
  }
}

export interface GuestDraftRuntimeOptions {
  store: GuestBuilderDraftStore;
  getDraft: () => GuestDraftV3;
  acceptDraft: (draft: GuestDraftV3) => void;
  now?: () => string;
}

export interface LoadGuestDraftOptions {
  store: GuestBuilderDraftStore;
  createId: () => string;
  now?: () => string;
}

function nowIso(now: (() => string) | undefined): string {
  return (now ?? (() => new Date().toISOString()))();
}

function readFailure(result: Exclude<GuestDraftV3ReadResult, { status: "empty" | "ready" }>): GuestBuilderRuntimeError {
  switch (result.status) {
    case "incompatible":
      return new GuestBuilderRuntimeError("incompatible");
    case "corrupted":
      return new GuestBuilderRuntimeError("corrupted");
    case "migration_failed":
      return new GuestBuilderRuntimeError("migration_failed");
    case "error":
      return new GuestBuilderRuntimeError(result.error.code);
  }
}

function writeFailure(result: Extract<GuestDraftV3WriteResult, { ok: false }>): GuestBuilderRuntimeError {
  return new GuestBuilderRuntimeError(result.reason);
}

/**
 * Reads the one active guest draft, or creates it once. A concurrent tab
 * winning creation is handled by re-reading; no record is ever deleted.
 */
export async function loadOrCreateGuestDraft({
  store,
  createId,
  now,
}: LoadGuestDraftOptions): Promise<GuestDraftV3> {
  const read = await store.read();
  if (read.status === "ready") return read.draft;
  if (read.status !== "empty") throw readFailure(read);

  const created = createBlankDraft(createId, now);
  const saved = await store.save(created, null);
  if (saved.ok) return created;
  if (saved.reason !== "revision_conflict") throw writeFailure(saved);

  // Another tab created the single active draft between read and create.
  const concurrent = await store.read();
  if (concurrent.status === "ready") return concurrent.draft;
  if (concurrent.status === "empty") throw new GuestBuilderRuntimeError("revision_conflict");
  throw readFailure(concurrent);
}

function createBlankDraft(createId: () => string, now: (() => string) | undefined): GuestDraftV3 {
  const created = createGuestDraftV3({ draftId: createId(), transferKey: createId(), now: nowIso(now) });
  if (!created.ok) throw new GuestBuilderRuntimeError(created.reason);
  return created.draft;
}

/** UX-F (F09) — « Créer un nouvel hommage »: always a blank path. A failure
 * is said; it never falls back on the tribute already begun. */
export async function startNewGuestDraft({
  store,
  createId,
  now,
}: Omit<LoadGuestDraftOptions, "store"> & {
  store: { startNew(draft: GuestDraftV3): Promise<GuestDraftV3WriteResult> };
}): Promise<GuestDraftV3> {
  const created = createBlankDraft(createId, now);
  const saved = await store.startNew(created);
  if (!saved.ok) throw writeFailure(saved);
  return created;
}

/** The shared Builder route, stopped immediately after T08/reveal. */
export function resolveGuestBuilderStage(draft: GuestDraftV3): GuestBuilderStage {
  if (draft.language === null) return "language";
  if (needsWelcome(null, draft.content)) return "welcome";
  if (needsPageA(draft.content)) return "identity";
  if (needsPageB(draft.content)) return "phrase";
  if (needsA00(draft.content)) return "announcementChoice";
  if (!isGuestHeroPhotoComplete(draft)) return "heroPhoto";
  if (!isGuestHeroCropComplete(draft)) return "heroCrop";
  if (!isGuestHeroRevealComplete(draft)) return "heroReveal";
  return "postRevealPending";
}

/**
 * Prepared post-T08 navigation for the guest Builder.
 *
 * The local Hero contract is authoritative for T06-T08, so this never asks
 * the authenticated gates to find a server `mediaId`. Once that local Hero is
 * complete, every later decision comes directly from `JOURNEY_SCREENS` via
 * `currentJourneyScreenAfter`: no second A00/A04 condition chain exists here.
 * The UI runtime deliberately does not consume this resolver yet.
 */
export function resolveGuestPostHeroScreen(draft: GuestDraftV3): JourneyScreenId | null {
  if (!isGuestHeroRevealComplete(draft)) return null;
  return currentJourneyScreenAfter(draft.content, "reveal");
}

/** Re-exported product authority for future guest screen adapters. */
export { GUEST_BUILDER_V1_SKIN };

/** L7-B — the collection every guest screen and the guest Preview render:
 * the one chosen at T08, else the V1 default (a draft that never chose). */
export function guestDraftSkin(draft: Pick<GuestDraftV3, "skinId">): Skin {
  return draft.skinId ?? GUEST_BUILDER_V1_SKIN;
}

function updatedContent(draft: GuestDraftV3, content: MemorialContent, now: () => string) {
  const updated = updateGuestDraftV3(draft, { content, now: now() });
  if (!updated.ok) throw new GuestBuilderRuntimeError(updated.reason);
  return updated.draft;
}

/**
 * Adapts the local V3 CAS store to the existing DraftRevisionProvider.
 * The store performs the revision comparison and write atomically.
 */
/** Key-order-independent JSON equality (draft content is plain JSON). */
function sameJson(left: unknown, right: unknown): boolean {
  return stableJson(left) === stableJson(right);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export function createGuestDraftSaveTransport({
  store,
  getDraft,
  acceptDraft,
  now = () => new Date().toISOString(),
}: GuestDraftRuntimeOptions): DraftSaveTransport {
  return async (content, expectedRevision): Promise<DraftSaveResponse> => {
    const current = getDraft();
    if (current.revision !== expectedRevision) return { status: "conflict" };
    // Chef 03 / O05 — the server's own rule (persist-edit.ts): content
    // identical to the stored draft is an idempotent confirmation — no
    // write, same revision. « Continuer » on an unchanged screen (the full
    // review) therefore never rewrites the local draft.
    if (sameJson(current.content, content)) {
      return { status: "saved", updatedAt: current.updatedAt, revision: current.revision };
    }

    const next = updatedContent(current, content, now);
    const result = await store.save(next, expectedRevision);
    if (!result.ok) {
      if (result.reason === "revision_conflict") return { status: "conflict" };
      throw writeFailure(result);
    }

    acceptDraft(next);
    return { status: "saved", updatedAt: next.updatedAt, revision: next.revision };
  };
}

/** T01's local equivalent, using the same V3 CAS and stable identifiers. */
export async function saveGuestDraftLanguage(
  options: GuestDraftRuntimeOptions,
  language: Language,
): Promise<{ response: { status: "saved" } | { status: "conflict" }; draft?: GuestDraftV3 }> {
  const current = options.getDraft();
  const updated = updateGuestDraftV3(current, {
    language,
    now: nowIso(options.now),
  });
  if (!updated.ok) throw new GuestBuilderRuntimeError(updated.reason);

  const result = await options.store.save(updated.draft, current.revision);
  if (!result.ok) {
    if (result.reason === "revision_conflict") return { response: { status: "conflict" } };
    throw writeFailure(result);
  }

  options.acceptDraft(updated.draft);
  return { response: { status: "saved" }, draft: updated.draft };
}
