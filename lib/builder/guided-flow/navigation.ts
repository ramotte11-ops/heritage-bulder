import type { MemorialContent } from "@/types/memorial";
import {
  JOURNEY_SECTIONS,
  isJourneyScreenId,
  journeySectionForScreen,
  resolveJourneyScreens,
  resolveReviewingSection,
  resolveRevisionContext,
  type JourneyLocks,
  type JourneyOverrides,
  type JourneyScreenId,
  type JourneyScreenState,
  type JourneySection,
} from "./journey";

/**
 * UX-A — the ONE navigation engine of the Builder, shared by the
 * authenticated route (position in the URL) and the guest runtime
 * (position in memory and `sessionStorage`).
 *
 * Pure: no I/O, no React, never a write. It holds no order and no rule of
 * its own about screens — the catalog, the gates and the locks stay
 * `journey.ts`'s — only where the family is, why, and where it goes next.
 *
 * ## Four intentions
 *
 * - `continue`: the normal progression. No screen → the first screen left
 *   to complete (or the resting screen); a screen → an earlier one, looked
 *   at again. Saving leads to the next screen left to complete.
 * - `section`: a whole rubrique, screen after screen.
 * - `answer`: one precise answer. Saving leads back to its origin.
 * - `review`: every reached screen, in order.
 *
 * ## A claim, then a state
 *
 * A `NavigationClaim` is what a browser holds (a URL, a stored string):
 * never trusted. `resolveNavigation` reads it against the draft AS SAVED
 * and the locks, so a future, hidden or locked screen is never shown,
 * whatever the claim says. It also computes the screen AFTER a save, which
 * only the saved draft can tell (an answer changed on the way adds or
 * removes screens).
 */
export type NavigationIntent = "continue" | "section" | "answer" | "review";

export interface NavigationClaim {
  intent: NavigationIntent;
  /** The screen asked for. `null` → computed from the draft. */
  screen: JourneyScreenId | null;
  /** `section` / `review`: the screen just saved — show the one after it. */
  after: JourneyScreenId | null;
  /** The rubrique worked on; with `continue` and no screen, the rubrique
   * whose list « Mon parcours » shows open. */
  section: JourneySection | null;
  /** On T08: opened from the Preview, leads back to it. Anywhere else: the
   * Preview opens again on this position. */
  preview: boolean;
  /** Where the family was when it left for this answer. */
  origin: NavigationClaim | null;
}

export interface NavigationContext {
  content: MemorialContent;
  overrides?: JourneyOverrides;
  locks?: JourneyLocks;
}

export interface NavigationState {
  /** The claim as honored — what to store, and what every move starts from. */
  claim: NavigationClaim;
  /** The screen shown out of the normal progression; `null` → the current one. */
  revising: JourneyScreenId | null;
  /** The rubrique the journey is in (its list opens when nothing is revised). */
  reviewingSection: JourneySection | null;
  /** Neighbours within the intention's own scope; `null` → no such move. */
  previous: NavigationClaim | null;
  next: NavigationClaim | null;
}

/** What the client needs to move: serializable, part of `JourneySnapshot`. */
export type NavigationSnapshot = Pick<NavigationState, "claim" | "previous" | "next">;

export const HOME: NavigationClaim = {
  intent: "continue",
  screen: null,
  after: null,
  section: null,
  preview: false,
  origin: null,
};

/** An answer opened from an answer, and so on: bounded, a URL carries it. */
const MAX_ORIGINS = 3;

function bounded(claim: NavigationClaim | null, depth = MAX_ORIGINS): NavigationClaim | null {
  if (claim === null || depth === 0) return null;
  return { ...claim, after: null, origin: bounded(claim.origin, depth - 1) };
}

// ---------------------------------------------------------------------
// Moves — claims built from the current position. Nothing is resolved
// here: the destination is always read from the saved draft.
// ---------------------------------------------------------------------

export interface OpenAnswerOptions {
  /** The rubrique to come back to, when it is not the screen's own. */
  section?: JourneySection;
  /** Opened from the Preview: leads back to it, over the same screen. */
  preview?: boolean;
  /** Come back exactly here afterwards, instead of the rubrique's list. */
  returnHere?: boolean;
}

export function openAnswer(from: NavigationClaim, screen: JourneyScreenId, options: OpenAnswerOptions = {}): NavigationClaim {
  const preview = options.preview === true;
  const keepsOrigin = options.returnHere === true || (preview && from.screen !== null);
  return {
    ...HOME,
    intent: "answer",
    screen,
    section: options.section ?? journeySectionForScreen(screen),
    preview,
    origin: keepsOrigin ? bounded(from) : null,
  };
}

export function openSection(section: JourneySection): NavigationClaim {
  return { ...HOME, intent: "section", section };
}

/** From a screen opened out of order, the review comes back to it. */
export function openReview(from: NavigationClaim): NavigationClaim {
  return { ...HOME, intent: "review", origin: from.screen === null ? null : bounded(from) };
}

/** Back to where the family was; `null` when nothing was recorded. */
function returnTo(claim: NavigationClaim): NavigationClaim | null {
  if (claim.origin !== null) return { ...claim.origin, preview: claim.origin.preview || claim.preview };
  return claim.preview ? { ...HOME, preview: true } : null;
}

/** The shown screen's own « Continuer » (or « Passer ») has been saved. */
export function afterSave(claim: NavigationClaim): NavigationClaim {
  switch (claim.intent) {
    case "continue":
      return HOME;
    case "section":
    case "review":
      return { ...claim, screen: null, after: claim.screen, preview: false };
    case "answer":
      return returnTo(claim) ?? { ...HOME, section: claim.section };
  }
}

/** Leaving without going further (« Reprendre où j'en étais », « Terminer la relecture »). */
export function leave(claim: NavigationClaim): NavigationClaim {
  return returnTo(claim) ?? HOME;
}

// ---------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------

function state(claim: NavigationClaim, screens: readonly JourneyScreenState[]): NavigationState {
  const shown = claim.screen;
  return {
    claim,
    revising: shown,
    reviewingSection: claim.intent === "review" || (claim.intent === "continue" && shown !== null) ? null : claim.section,
    ...neighbours(claim, screens),
  };
}

function neighbours(
  claim: NavigationClaim,
  screens: readonly JourneyScreenState[],
): Pick<NavigationState, "previous" | "next"> {
  if (claim.intent === "answer") return { previous: null, next: null };
  const current = screens.find((screen) => screen.status === "current")?.id ?? null;
  const shown = claim.screen ?? current;
  const scope = screens.filter(
    (screen) => screen.accessible && (claim.intent !== "section" || screen.section === claim.section),
  );
  // The resting screen comes after every other one.
  const index = shown === null ? scope.length : scope.findIndex((screen) => screen.id === shown);
  const at = (id: JourneyScreenId): NavigationClaim =>
    claim.intent === "continue" && id === current
      ? HOME
      : { ...claim, screen: id, after: null, preview: false, section: claim.intent === "section" ? claim.section : null };

  const previous = index > 0 ? at(scope[index - 1].id) : null;
  // The screen left to complete is passed only by its own « Continuer » or « Passer ».
  if (shown === null || shown === current) return { previous, next: null };
  const following = scope[index + 1];
  return { previous, next: following === undefined ? afterSave(claim) : at(following.id) };
}

/** Reads a claim against the saved draft. Anything it cannot honor falls
 * back to a place that exists: the origin, else the normal progression. */
export function resolveNavigation(context: NavigationContext, claim: NavigationClaim): NavigationState {
  const { content, overrides, locks = [] } = context;
  const screens = resolveJourneyScreens(content, overrides, locks);
  const accessible = (id: JourneyScreenId | null) =>
    id !== null && screens.some((screen) => screen.id === id && screen.accessible);
  const home = (section: JourneySection | null = null, preview = claim.preview) =>
    state(
      { ...HOME, preview, section: section === null ? null : resolveReviewingSection(content, section, locks, overrides) },
      screens,
    );

  if (claim.intent === "answer") {
    const revision = resolveRevisionContext(content, claim.screen, claim.section ?? undefined, locks, overrides);
    if (revision === null) return claim.origin === null ? home() : resolveNavigation(context, claim.origin);
    return state({ ...claim, screen: revision.screen, section: revision.section, after: null }, screens);
  }

  if (claim.intent === "continue") {
    if (claim.screen === null) return home(claim.section);
    const reopenable = resolveRevisionContext(content, claim.screen, undefined, locks, overrides);
    return reopenable === null
      ? home()
      : state({ ...claim, screen: reopenable.screen, section: null, after: null, origin: null }, screens);
  }

  // `section` and `review` walk a list of screens, the current one included.
  const inScope = (screen: JourneyScreenState) => claim.intent === "review" || screen.section === claim.section;
  if (claim.screen !== null) {
    const asked = screens.find((screen) => screen.id === claim.screen)!;
    return accessible(claim.screen) && inScope(asked) ? state({ ...claim, after: null }, screens) : home(claim.section);
  }
  const start = claim.after === null ? 0 : screens.findIndex((screen) => screen.id === claim.after) + 1;
  const following = screens.slice(start).find((screen) => screen.accessible && inScope(screen));
  if (following !== undefined) return state({ ...claim, screen: following.id, after: null }, screens);
  // The end of the rubrique or of the review.
  if (claim.origin !== null) return resolveNavigation(context, { ...claim.origin, preview: claim.origin.preview || claim.preview });
  return home(claim.section);
}

// ---------------------------------------------------------------------
// One text form, for the route's query and the guest's stored position.
// Ids of the fixed catalogs only: never an answer, never a name.
// ---------------------------------------------------------------------

/** The position shown, with its screen always named: what one history
 * entry keeps. « The first screen left to complete » is another screen
 * once this one is saved. */
export function pinNavigation(claim: NavigationClaim, current: JourneyScreenId | null): NavigationClaim {
  return claim.intent === "continue"
    ? { ...HOME, screen: claim.screen ?? current }
    : { ...claim, after: null, preview: claim.screen === "reveal" && claim.preview };
}

/** `?parcours=` — `revue` predates this module. */
const INTENT_QUERY = { continue: "suite", section: "rubrique", review: "revue" } as const;
/** `?apercu=` — `1` on T08 or the normal route (historical); `ouvert` to
 * open the Preview again over a screen shown out of order. */
const PREVIEW_OPEN = "ouvert";

const ORIGIN_SEPARATOR = "~";

function originToken(claim: NavigationClaim): string {
  return [claim.intent, claim.screen ?? "", claim.section ?? "", claim.preview ? "1" : ""].join(".");
}

function serializeOrigin(origin: NavigationClaim | null): string {
  const tokens: string[] = [];
  for (let claim = origin; claim !== null; claim = claim.origin) tokens.push(originToken(claim));
  return tokens.join(ORIGIN_SEPARATOR);
}

export function serializeNavigation(claim: NavigationClaim): string {
  const parts: string[] = [];
  const screenless = claim.screen === null;
  if (claim.intent !== "answer" && !(claim.intent === "continue" && screenless)) {
    parts.push(`parcours=${INTENT_QUERY[claim.intent]}`);
  }
  if (claim.after !== null) parts.push(`apres=${claim.after}`);
  if (!screenless) parts.push(`etape=${claim.screen}`);
  if (claim.section !== null) parts.push(`rubrique=${claim.section}`);
  if (claim.preview) parts.push(`apercu=${screenless || claim.screen === "reveal" ? "1" : PREVIEW_OPEN}`);
  if (claim.origin !== null) parts.push(`origine=${serializeOrigin(claim.origin)}`);
  return parts.join("&");
}

function isSection(value: unknown): value is JourneySection {
  return typeof value === "string" && (JOURNEY_SECTIONS as readonly string[]).includes(value);
}

const INTENTS: readonly NavigationIntent[] = ["continue", "section", "answer", "review"];

/** All or nothing: a chain with one unknown word is no origin at all. */
function parseOrigin(raw: unknown): NavigationClaim | null {
  if (typeof raw !== "string" || raw === "") return null;
  const tokens = raw.split(ORIGIN_SEPARATOR);
  if (tokens.length > MAX_ORIGINS) return null;
  let origin: NavigationClaim | null = null;
  for (const token of tokens.reverse()) {
    const [intent, screen, section, preview, ...rest] = token.split(".");
    if (
      rest.length > 0 ||
      preview === undefined ||
      !INTENTS.includes(intent as NavigationIntent) ||
      (screen !== "" && !isJourneyScreenId(screen)) ||
      (section !== "" && !isSection(section)) ||
      (preview !== "" && preview !== "1")
    ) {
      return null;
    }
    origin = {
      intent: intent as NavigationIntent,
      screen: screen === "" ? null : (screen as JourneyScreenId),
      after: null,
      section: section === "" ? null : (section as JourneySection),
      preview: preview === "1",
      origin,
    };
  }
  return origin;
}

/**
 * Reads the route's query — or the same words stored by the guest. Every
 * word outside the fixed catalogs is refused; whether the screen may be
 * shown is `resolveNavigation`'s decision, never this one's.
 */
export function parseNavigation(query: Readonly<Record<string, string | string[] | undefined>>): NavigationClaim {
  const { parcours, etape, rubrique, apres, apercu } = query;
  const screen = isJourneyScreenId(etape) ? etape : null;
  const section = isSection(rubrique) ? rubrique : null;
  const after = isJourneyScreenId(apres) ? apres : null;
  const origin = parseOrigin(query.origine);
  // `1` marks T08's way back, or the normal route; it never opens the
  // Preview over another screen shown out of order.
  const preview = apercu === PREVIEW_OPEN || (apercu === "1" && (etape === undefined || etape === "reveal"));
  const home: NavigationClaim = { ...HOME, preview };

  if (parcours === INTENT_QUERY.review) {
    if (etape !== undefined && screen === null) return home;
    return { ...home, intent: "review", screen, after, origin };
  }
  if (parcours === INTENT_QUERY.section) {
    if (section === null || (etape !== undefined && screen === null)) return home;
    return { ...home, intent: "section", screen, after, section, origin };
  }
  if (parcours === INTENT_QUERY.continue) return { ...home, screen };
  if (etape === undefined) return { ...home, section };
  // `?etape=`, with or without its rubrique: a rubrique that means nothing
  // refuses the whole pair.
  if (screen === null || (rubrique !== undefined && section === null)) return home;
  return { ...home, intent: "answer", screen, section, origin };
}
