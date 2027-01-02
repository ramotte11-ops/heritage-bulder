import type { SectionId } from "@/config/sections";
import type { MemorialContent } from "@/types/memorial";
import { readGuidedFlowState, writeGuidedFlowState } from "./flow-state";
import type { StepRecord } from "./engine";
import type { NavigationSnapshot } from "./navigation";
import type { StepState } from "./step-states";
import type { TributeStage } from "./tribute-stage";
import {
  isPageBComplete,
  isPageCComplete,
  isPageDComplete,
  isPageEComplete,
  needsPageA,
  needsPageB,
  needsPageC,
  needsPageD,
  needsPageE,
} from "./hero-step";
import { isAnnouncementChosen, needsA00, readAnnouncementChoice } from "./announcement-choice-step";
import { isA01Complete, isA02Resolved, isA03Complete, needsA01, needsA02, needsA03 } from "./death-notice-step";
import {
  isA04Complete,
  isA14Resolved,
  needsA04,
  needsA05,
  needsA06,
  needsA07,
  needsA14,
  needsA08,
  readCeremonyMomentAnswer,
} from "./ceremony-step";
import { isA09Resolved, isTraditionsPendingConfirmation, needsA09 } from "./traditions-step";
import { isPersonSheetResolved, needsPersonSheet } from "./person-sheet-step";
import { isA13Resolved, needsA13 } from "./gallery-step";
import { isA15Resolved, needsA15 } from "./contributions-step";
import { isA16Resolved, needsA16 } from "./video-step";
import { isA17Resolved, needsA17 } from "./music-step";

/**
 * B03 — « Mon parcours »: the family-facing table of contents of the
 * Guided Flow, and the one rule deciding which screen may be reopened
 * for revision.
 *
 * Pure, framework-free, no I/O — same discipline as every other module
 * in this folder. It invents no progression of its own:
 *
 *   - `needs` is EXACTLY the gate `app/builder/[memorialId]/page.tsx`
 *     evaluates, in the same order, so `currentJourneyScreen` is the
 *     screen the route would show (journey.test.ts guards the order);
 *   - `resolved` is each step's own existing "done" predicate, read
 *     independently of the gates (a gate is also false before its step
 *     is reachable, so `!needs` alone never means "done");
 *   - `applicable` repeats the conditional rules already in force (A00
 *     for the death notice, A04 for A05-A08). Traditions (A09) is
 *     independent of A00 since Chef 03 / O03.
 *
 * ## Revision never deletes
 *
 * Reopening a screen is a navigation, never a write: the screen is
 * shown with what is stored, and only its own "Continuer" commits —
 * through the same commit functions as the first time. Nothing here
 * clears a record (unlike A03's `reopenA01`, which deliberately
 * un-marks A01): a screen that becomes hidden (A00 → "Non", A04 →
 * "Non") keeps its content and records, and simply reads `hidden`.
 *
 * ## Accessible vs future
 *
 * A screen may be reopened only once it is genuinely reached — already
 * resolved, or the current one — and only while applicable. A future
 * screen that depends on answers not given yet is never reachable from
 * here (B03 brief: no arbitrary jump forward).
 *
 * ## After publication
 *
 * Nothing here reads the memorial's status: « Gérer mon hommage » (a
 * later mission) can reuse this catalog and add its own per-screen
 * locks (the Hero's name, dates and main photograph) without changing
 * how the Guided Flow computes progress.
 */

export const JOURNEY_SECTIONS = ["person", "deathNotice", "ceremony", "traditions", "personSheet", "gallery", "contributions", "video", "music"] as const;
export type JourneySection = (typeof JOURNEY_SECTIONS)[number];

/**
 * The memorial section each « Mon parcours » block builds — what
 * « Gérer les rubriques visibles » hides or shows. `person` builds the
 * Hero, which is never hidden. `null`: 07-MUSIQUE — the song accompanies the
 * whole tribute, it is not a section of its page.
 *
 * Adding a rubrique to « Mon parcours » = one id here, its screens in
 * `JOURNEY_SCREENS`, one label per language (`journey.section.<id>`).
 * The panel renders whatever this catalog holds, and never a block
 * without a screen — an announced but unbuilt rubrique stays invisible.
 */
export const JOURNEY_SECTION_MEMORIAL_SECTION: Readonly<Record<JourneySection, SectionId | null>> = {
  person: "hero",
  deathNotice: "deathNotice",
  ceremony: "ceremony",
  traditions: "traditions",
  personSheet: "story",
  gallery: "gallery",
  // M7 — la rubrique « Contributions des proches » (SectionId historique `testimonials`).
  contributions: "testimonials",
  // VID-06 — « Des instants pour se souvenir » (SectionId `video`, premium).
  video: "video",
  music: null,
};

export const JOURNEY_SCREEN_IDS = [
  "identity",
  "phrase",
  "announcementChoice",
  "photo",
  "crop",
  "reveal",
  "announcementText",
  "announcementDetails",
  "announcementPreview",
  "ceremonyMoment",
  "ceremonyDateTime",
  "ceremonyVenue",
  "ceremonyAddress",
  "ceremonyProgramme",
  "ceremonyNote",
  "traditions",
  "personSheet",
  "gallery",
  "contributions",
  "video",
  "music",
] as const;
export type JourneyScreenId = (typeof JOURNEY_SCREEN_IDS)[number];

interface JourneyScreenDefinition {
  id: JourneyScreenId;
  section: JourneySection;
  /** The route's own gate for this screen (page.tsx), same order. */
  needs: (content: MemorialContent) => boolean;
  /** Already treated once, whichever way — read independently of the gates. */
  resolved: (content: MemorialContent) => boolean;
  /** Part of the route given the family's current answers —
   * `"undecided"` while the question it depends on (A00, A04) has not
   * been answered yet: neither hidden nor offered, simply upcoming;
   * `"deferred"` when the family answered A00 « Plus tard »: still to be
   * decided, never presented as required nor as not concerned. */
  applicable: (content: MemorialContent) => boolean | "undecided" | "deferred";
  /** Chef 03 / O03 — treated once, but holding matter the family still
   * has to confirm before it can enter the memorial: reads « À compléter »
   * (`toComplete`, reopenable) instead of « Terminée ». Display only —
   * never part of `needs`, so the route's progression is unchanged. */
  pendingConfirmation?: (content: MemorialContent) => boolean;
}

const always = () => true;
const announcement = (content: MemorialContent) => {
  const choice = readAnnouncementChoice(content);
  if (choice === null) return "undecided";
  if (choice === "later") return "deferred";
  return isAnnouncementChosen(content);
};
const ceremonyPlanned = (content: MemorialContent) => {
  const answer = readCeremonyMomentAnswer(content);
  if (answer === null) return "undecided";
  // Chef 03 / O04 — A04 « Pas encore décidé » is not « Non »: the detail
  // screens read « À décider », never « Non concernée ». The route itself
  // is unchanged (A05-A08 and A14 still apply only to « Oui »).
  if (answer === "undecided") return "deferred";
  return answer === "yes";
};
const recordResolved = (stepId: "A05" | "A06" | "A07" | "A08") => (content: MemorialContent) => {
  const status = readGuidedFlowState(content)[stepId]?.status;
  return status === "completed" || status === "skipped";
};

export const JOURNEY_SCREENS: readonly JourneyScreenDefinition[] = [
  { id: "identity", section: "person", needs: needsPageA, resolved: (c) => !needsPageA(c), applicable: always },
  { id: "phrase", section: "person", needs: needsPageB, resolved: isPageBComplete, applicable: always },
  {
    id: "announcementChoice",
    section: "person",
    needs: needsA00,
    // A pre-A00 draft that validated its notice reads "yes" (derived):
    // resolved too, and still reopenable to change the answer.
    resolved: (c) => readAnnouncementChoice(c) !== null,
    applicable: always,
  },
  { id: "photo", section: "person", needs: needsPageC, resolved: isPageCComplete, applicable: always },
  { id: "crop", section: "person", needs: needsPageD, resolved: isPageDComplete, applicable: always },
  { id: "reveal", section: "person", needs: needsPageE, resolved: isPageEComplete, applicable: always },
  {
    id: "announcementText",
    section: "deathNotice",
    needs: (c) => isAnnouncementChosen(c) && needsA01(c),
    resolved: isA01Complete,
    applicable: announcement,
  },
  {
    id: "announcementDetails",
    section: "deathNotice",
    needs: (c) => isAnnouncementChosen(c) && needsA02(c),
    resolved: isA02Resolved,
    applicable: announcement,
  },
  {
    id: "announcementPreview",
    section: "deathNotice",
    needs: (c) => isAnnouncementChosen(c) && needsA03(c),
    resolved: isA03Complete,
    applicable: announcement,
  },
  { id: "ceremonyMoment", section: "ceremony", needs: needsA04, resolved: isA04Complete, applicable: always },
  { id: "ceremonyDateTime", section: "ceremony", needs: needsA05, resolved: recordResolved("A05"), applicable: ceremonyPlanned },
  { id: "ceremonyVenue", section: "ceremony", needs: needsA06, resolved: recordResolved("A06"), applicable: ceremonyPlanned },
  { id: "ceremonyAddress", section: "ceremony", needs: needsA07, resolved: recordResolved("A07"), applicable: ceremonyPlanned },
  { id: "ceremonyProgramme", section: "ceremony", needs: needsA14, resolved: isA14Resolved, applicable: ceremonyPlanned },
  { id: "ceremonyNote", section: "ceremony", needs: needsA08, resolved: recordResolved("A08"), applicable: ceremonyPlanned },
  // Chef 03 / O03 — independent of A00 (PO decision): part of every route.
  {
    id: "traditions",
    section: "traditions",
    needs: needsA09,
    resolved: isA09Resolved,
    applicable: always,
    pendingConfirmation: isTraditionsPendingConfirmation,
  },
  { id: "personSheet", section: "personSheet", needs: needsPersonSheet, resolved: isPersonSheetResolved, applicable: always },
  { id: "gallery", section: "gallery", needs: needsA13, resolved: isA13Resolved, applicable: always },
  { id: "contributions", section: "contributions", needs: needsA15, resolved: isA15Resolved, applicable: always },
  { id: "video", section: "video", needs: needsA16, resolved: isA16Resolved, applicable: always },
  { id: "music", section: "music", needs: needsA17, resolved: isA17Resolved, applicable: always },
];

export function isJourneyScreenId(value: unknown): value is JourneyScreenId {
  return typeof value === "string" && (JOURNEY_SCREEN_IDS as readonly string[]).includes(value);
}

/**
 * Chef 03 / O05 — how a LOCKED screen the family never answered is read
 * for routing only: as passed, the way its own « Passer » / neutral
 * answer would have recorded it, so that the gates after it can open.
 * Only screens whose lock can leave an answer missing after publication
 * are listed (A00, T05, the ceremony); a screen absent from this table is
 * simply skipped.
 */
const LOCKED_SCREEN_PASSAGE: Partial<Record<JourneyScreenId, { step: string; record: StepRecord }>> = {
  announcementChoice: { step: "A00", record: { status: "skipped", answer: "later" } },
  phrase: { step: "T05", record: { status: "skipped" } },
  ceremonyMoment: { step: "A04", record: { status: "completed", answer: "undecided" } },
  ceremonyDateTime: { step: "A05", record: { status: "skipped" } },
  ceremonyVenue: { step: "A06", record: { status: "skipped" } },
  ceremonyAddress: { step: "A07", record: { status: "skipped" } },
  ceremonyProgramme: { step: "A14", record: { status: "skipped" } },
  ceremonyNote: { step: "A08", record: { status: "skipped" } },
};

/**
 * The content the ROUTE reads to find where the family stands, given the
 * locks: an in-memory copy in which a locked, never-answered step reads
 * as passed (`LOCKED_SCREEN_PASSAGE`). Never saved, never shown, never
 * handed to a screen or a composition: a stored answer always wins, and
 * every screen still renders — and every save is still decided on — the
 * real draft. Without locks, the content itself.
 */
export function routingContent(content: MemorialContent, locks: JourneyLocks): MemorialContent {
  if (locks.length === 0) return content;
  let flow = readGuidedFlowState(content);
  let changed = false;
  for (const id of locks) {
    const passage = LOCKED_SCREEN_PASSAGE[id];
    if (passage === undefined || (flow as Record<string, unknown>)[passage.step] !== undefined) continue;
    flow = { ...flow, [passage.step]: passage.record };
    changed = true;
  }
  return changed ? writeGuidedFlowState(content, flow) : content;
}

/** The screen the route shows right now (the first open gate), or
 * `null` once every built screen is behind the family.
 *
 * Chef 03 / O05 — `locks` (journey-locks.ts): an open gate the server
 * would refuse to save (after publication: a ceremony left to complete,
 * for instance) never blocks the family — the route moves on to the next
 * open, editable gate, in the same order, or rests on the final screen.
 * Nothing is written and no lock is bypassed: the locked screen is simply
 * not shown, and is read as passed for routing only (`routingContent`).
 * Without locks, exactly the historical reading. */
export function currentJourneyScreen(content: MemorialContent, locks: JourneyLocks = []): JourneyScreenId | null {
  const routing = routingContent(content, locks);
  return JOURNEY_SCREENS.find((screen) => !locks.includes(screen.id) && screen.needs(routing))?.id ?? null;
}

/**
 * The first open screen strictly after an already completed catalog screen.
 *
 * Local runtimes can own media completion without manufacturing the server
 * media references read by the earlier Hero gates. Starting after the locally
 * completed screen preserves the canonical order and every existing `needs`
 * predicate for the remainder of the one Builder journey.
 */
export function currentJourneyScreenAfter(
  content: MemorialContent,
  completedScreen: JourneyScreenId,
): JourneyScreenId | null {
  const completedIndex = JOURNEY_SCREENS.findIndex((screen) => screen.id === completedScreen);
  return JOURNEY_SCREENS.slice(completedIndex + 1).find((screen) => screen.needs(content))?.id ?? null;
}

/**
 * - `done`: treated once (completed or explicitly skipped);
 * - `current`: the screen the route shows right now;
 * - `toComplete`: reached but not (or no longer) done — e.g. the
 *   announcement preview after the text was edited;
 * - `upcoming`: not reached yet — never reopenable;
 * - `deferred`: depends on a question answered « Plus tard » (A00) or
 *   « Pas encore décidé » (A04) — « À décider », never reopenable from
 *   here (the family changes that answer instead);
 * - `hidden`: not part of the route given the current answers — its
 *   content is kept, never presented as a required step.
 */
export type JourneyScreenStatus = "done" | "current" | "toComplete" | "upcoming" | "deferred" | "hidden";

export interface JourneyScreenState {
  id: JourneyScreenId;
  section: JourneySection;
  status: JourneyScreenStatus;
  /** May be reopened for revision right now. */
  accessible: boolean;
  /** Chef 03 / O03 — holds matter not confirmed yet (Traditions without a
   * death notice): « Mon parcours » says it is not in the memorial yet. */
  pendingConfirmation: boolean;
  /** Chef 03 / O04 — already treated, but no longer editable (the server's
   * post-publication locks, `journey-locks.ts`): never offered for
   * revision, so no « Revoir » can end in a refused save. */
  locked: boolean;
}

export type JourneySectionStatus = "done" | "inProgress" | "upcoming" | "deferred" | "hidden";

export interface JourneySectionState {
  id: JourneySection;
  status: JourneySectionStatus;
  screens: JourneyScreenState[];
}

/** Serializable — handed by the Server Component to the client entry. */
export interface JourneySnapshot {
  sections: JourneySectionState[];
  current: JourneyScreenId | null;
  /** The screen being revised, when the route shows one out of order. */
  revising: JourneyScreenId | null;
  /** The rubrique whose list remains open between successive revisions. */
  reviewingSection: JourneySection | null;
  /** Chef 03 / O05 — « Reprendre mon parcours depuis le début »: the
   * revised screen is one step of the full, ordered review; once saved,
   * the next one follows (`nextReviewScreen`). */
  review: boolean;
  /** UX-A — the position and its neighbours (navigation.ts), which every
   * move starts from. Absent → a host without the engine (the QG demo). */
  navigation?: NavigationSnapshot;
  /** UX-B — what each screen really holds (`resolveStepStates`), the
   * statuses the summary shows. Absent → derived from `status`. */
  states?: Readonly<Record<JourneyScreenId, StepState>>;
  /** UX-B — the tribute's own stage (tribute-stage.ts). */
  stage?: TributeStage | null;
  /** UX-B — the part of the bar held by questions nobody can answer any
   * more (locked since publication): added to every screen's progress. */
  progressCredit?: number;
  /** The selected collection ships several ambiances (`offersAmbianceChoice`).
   * Absent or `false`: nothing speaks of an ambiance. */
  ambianceChoice?: boolean;
}

/**
 * QG 005-B — a local runtime that owns Hero media completion (the guest
 * Builder: T06-T08 live in its local draft, not in server media refs the
 * Hero gates read) supplies its own current screen and those screens'
 * completion. Everything else — the catalog, its order, every other
 * screen's predicates and the status rules below — stays this module's.
 * Absent → the route's own reading, unchanged.
 */
export interface JourneyOverrides {
  current: JourneyScreenId | null;
  resolved?: Partial<Record<JourneyScreenId, boolean>>;
}

/**
 * Chef 03 / O04 — screens the server would refuse to save right now
 * (`lockedJourneyScreens`, journey-locks.ts — the Security V1 policy, read,
 * never relaxed). Absent or empty → nothing locked (a draft, the guest).
 */
export type JourneyLocks = readonly JourneyScreenId[];

export function resolveJourneyScreens(
  content: MemorialContent,
  overrides?: JourneyOverrides,
  locks: JourneyLocks = [],
): JourneyScreenState[] {
  const current = overrides === undefined ? currentJourneyScreen(content, locks) : overrides.current;
  const currentIndex = current === null ? JOURNEY_SCREENS.length : JOURNEY_SCREENS.findIndex((s) => s.id === current);

  return JOURNEY_SCREENS.map((screen, index): JourneyScreenState => {
    const applicable = screen.applicable(content);
    const pending = screen.pendingConfirmation?.(content) ?? false;
    let status: JourneyScreenStatus;
    if (applicable === false) status = "hidden";
    else if (applicable === "undecided") status = "upcoming";
    else if (applicable === "deferred") status = "deferred";
    else if (screen.id === current) status = "current";
    else if (overrides?.resolved?.[screen.id] ?? screen.resolved(content)) {
      // Already treated: « Terminée », unless it still holds matter to
      // confirm — then « À compléter », reopenable wherever the family
      // stands in the route (never a forced return: `needs` is untouched).
      status = pending ? "toComplete" : "done";
    } else status = index < currentIndex ? "toComplete" : "upcoming";
    // A locked screen is never reopened for revision. The current screen
    // stays what the route shows: locks never change the progression.
    const locked = locks.includes(screen.id) && (status === "done" || status === "toComplete");
    const accessible = !locked && (status === "done" || status === "current" || status === "toComplete");
    return {
      id: screen.id,
      section: screen.section,
      status,
      accessible,
      pendingConfirmation: pending && status !== "hidden" && status !== "deferred" && status !== "upcoming",
      locked,
    };
  });
}

function sectionStatus(screens: JourneyScreenState[]): JourneySectionStatus {
  const visible = screens.filter((s) => s.status !== "hidden" && s.status !== "deferred");
  const deferred = screens.some((s) => s.status === "deferred");
  if (visible.length === 0) return deferred ? "deferred" : "hidden";
  // Chef 03 / O04 — the ceremony after « Pas encore décidé »: its question
  // is answered, its details still « À décider ».
  if (visible.every((s) => s.status === "done")) return deferred ? "deferred" : "done";
  if (visible.every((s) => s.status === "upcoming")) return "upcoming";
  return "inProgress";
}

export function journeySectionForScreen(id: JourneyScreenId): JourneySection {
  return JOURNEY_SCREENS.find((screen) => screen.id === id)!.section;
}

export function resolveJourney(
  content: MemorialContent,
  revising: JourneyScreenId | null = null,
  reviewingSection: JourneySection | null = revising === null ? null : journeySectionForScreen(revising),
  overrides?: JourneyOverrides,
  locks: JourneyLocks = [],
): JourneySnapshot {
  const screens = resolveJourneyScreens(content, overrides, locks);
  const sections = JOURNEY_SECTIONS.map((id): JourneySectionState => {
    const own = screens.filter((s) => s.section === id);
    return { id, status: sectionStatus(own), screens: own };
  }).filter((section) => section.screens.length > 0);
  const current = overrides === undefined ? currentJourneyScreen(content, locks) : overrides.current;
  return { sections, current, revising, reviewingSection, review: false };
}

/**
 * Chef 03 / O05 — the full review (« Reprendre mon parcours depuis le
 * début »): the next screen to show after `after` (`null` → from the
 * very first), in the catalog's natural order — the one order the route
 * itself follows.
 *
 * Deterministic and driven by the stored answers only: every call
 * recomputes the journey from the content as it stands NOW, so an answer
 * changed on the way (A00 or A04 → « Oui ») brings its screens into the
 * review right away, and a screen that no longer applies is left out —
 * its content kept. Only screens the family may genuinely reopen are
 * offered: already treated (`done` / `toComplete`) or the current one,
 * never a future screen, a hidden or deferred one, nor one the server
 * would refuse to save (`locks`). `null` → the review is over: the route
 * rests where the family stopped (the final screen once all is done).
 */
export function nextReviewScreen(
  content: MemorialContent,
  after: JourneyScreenId | null,
  overrides?: JourneyOverrides,
  locks: JourneyLocks = [],
): JourneyScreenId | null {
  const start = after === null ? 0 : JOURNEY_SCREENS.findIndex((screen) => screen.id === after) + 1;
  const screens = resolveJourneyScreens(content, overrides, locks);
  return screens.slice(start).find((screen) => screen.accessible)?.id ?? null;
}

/**
 * A raw `?rubrique=` value is only a navigation hint. Keep it when it
 * names a known rubrique that still contains at least one server-resolved
 * accessible screen; otherwise ignore it.
 */
export function resolveReviewingSection(
  content: MemorialContent,
  raw: unknown,
  locks: JourneyLocks = [],
  overrides?: JourneyOverrides,
): JourneySection | null {
  if (typeof raw !== "string" || !JOURNEY_SECTIONS.includes(raw as JourneySection)) return null;
  const section = raw as JourneySection;
  return resolveJourneyScreens(content, overrides, locks).some((screen) => screen.section === section && screen.accessible)
    ? section
    : null;
}

/**
 * The revision target the route may honor for a raw `?etape=` value —
 * a client claim, so validated here against the server's own reading
 * of the draft: a known screen, accessible now, and not the current
 * screen (which the route shows anyway). Anything else → `null`, and
 * the route simply shows the current screen.
 */
export function resolveRevisionTarget(
  content: MemorialContent,
  raw: unknown,
  locks: JourneyLocks = [],
  overrides?: JourneyOverrides,
): JourneyScreenId | null {
  if (!isJourneyScreenId(raw)) return null;
  const state = resolveJourneyScreens(content, overrides, locks).find((s) => s.id === raw);
  if (state === undefined || !state.accessible || state.status === "current") return null;
  return raw;
}

/**
 * Chef 03 / O04 — a question reopened from ANOTHER rubrique's block: A00
 * (« Votre proche ») from « L'annonce de décès » (« Modifier mon choix »),
 * so that once answered the family comes back to the announcement's list.
 * The only pairs ever accepted besides a screen's own rubrique.
 */
export const REVISION_SECTION_ALIASES: Readonly<Partial<Record<JourneyScreenId, readonly JourneySection[]>>> = {
  announcementChoice: ["deathNotice"],
  // 13-L2-D — « Changer de style » opens T08 from any rubrique and leads
  // back to it once confirmed: the rubrique is only where the family
  // returns, never a change of what T08 edits.
  reveal: JOURNEY_SECTIONS,
};

/** Validates the pair supplied by the browser and derives the rubrique
 * from the fixed catalog. A mismatched `?rubrique=` can never move a
 * screen into another rubrique (beyond `REVISION_SECTION_ALIASES`).
 * Legacy `?etape=` links remain valid. */
export function resolveRevisionContext(
  content: MemorialContent,
  rawScreen: unknown,
  rawSection: unknown,
  locks: JourneyLocks = [],
  overrides?: JourneyOverrides,
): { screen: JourneyScreenId; section: JourneySection } | null {
  const screen = resolveRevisionTarget(content, rawScreen, locks, overrides);
  if (screen === null) return null;
  const section = journeySectionForScreen(screen);
  if (rawSection === undefined || rawSection === section) return { screen, section };
  const alias = REVISION_SECTION_ALIASES[screen]?.find((candidate) => candidate === rawSection);
  return alias === undefined ? null : { screen, section: alias };
}
