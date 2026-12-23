import {
  HOME,
  parseNavigation,
  serializeNavigation,
  type NavigationClaim,
} from "@/lib/builder/guided-flow/navigation";

/**
 * UX-A — the guest's position, kept through a reload: what the URL does for
 * the authenticated route. `sessionStorage`, so it lasts as long as the tab
 * and never becomes part of the draft. It holds the draft's local id and
 * screen names, never an answer.
 *
 * Storage may be refused (private browsing): the family then simply comes
 * back to the first screen left to complete, as before.
 */
const KEY = "heritage.builder.position";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveGuestPosition(draftId: string, claim: NavigationClaim): void {
  // The Preview never opens by itself after a reload: on a phone, a draft
  // rich in photographs could then fail again at each attempt.
  const kept = claim.screen === "reveal" ? claim : { ...claim, preview: false };
  const position = serializeNavigation(kept);
  try {
    if (position === "") storage()?.removeItem(KEY);
    else storage()?.setItem(KEY, JSON.stringify({ draftId, position }));
  } catch {
    // Full or refused: the position is a convenience, the draft is safe.
  }
}

/** A claim, as untrusted as a URL: `resolveGuestNavigation` decides. */
export function readGuestPosition(draftId: string): NavigationClaim {
  try {
    const raw = storage()?.getItem(KEY);
    if (raw == null) return HOME;
    const stored: unknown = JSON.parse(raw);
    if (typeof stored !== "object" || stored === null) return HOME;
    const { draftId: owner, position } = stored as { draftId?: unknown; position?: unknown };
    if (owner !== draftId || typeof position !== "string") return HOME;
    return parseNavigation(Object.fromEntries(new URLSearchParams(position)));
  } catch {
    return HOME;
  }
}
