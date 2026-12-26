import type { JourneySnapshot } from "./journey";
import { parseNavigation, serializeNavigation, type NavigationClaim } from "./navigation";

/**
 * UX-G — the screen the family was on when it left, for « Continuer » on its
 * return. Only a screen shown OUT of the normal progression is kept: the
 * first one left to complete is always computed from the draft.
 *
 * On this device only, under the tribute's own id (or the local draft's):
 * another account never opens that tribute. Names of screens, never an
 * answer. Read as a claim — whoever honours it checks it against the saved
 * draft (`resolveNavigation`).
 */
const PREFIX = "heritage.builder.last-step.";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** `claim`: the position shown; without a screen, nothing is left to remember. */
export function rememberLastStep(tributeId: string, claim: NavigationClaim): void {
  try {
    if (claim.screen === null) {
      storage()?.removeItem(PREFIX + tributeId);
      return;
    }
    // T08 opened from the Preview keeps its way back; the Preview never
    // opens by itself over another screen.
    const kept = claim.screen === "reveal" ? claim : { ...claim, preview: false };
    storage()?.setItem(PREFIX + tributeId, serializeNavigation({ ...kept, after: null }));
  } catch {
    // Full or refused: « Continuer » leads to the first screen left to complete.
  }
}

export function readLastStep(tributeId: string): string | null {
  try {
    return storage()?.getItem(PREFIX + tributeId) ?? null;
  } catch {
    return null;
  }
}

/** The stored position, when it still means something in this journey. */
export function resolveLastStep(stored: string | null, snapshot: JourneySnapshot): NavigationClaim | null {
  if (stored === null || stored === "") return null;
  const claim = parseNavigation(Object.fromEntries(new URLSearchParams(stored)));
  if (claim.screen === null || claim.screen === snapshot.current) return null;
  const screen = snapshot.sections.flatMap((section) => section.screens).find((entry) => entry.id === claim.screen);
  return screen?.accessible === true ? claim : null;
}

