/**
 * UX-B — how the guest arrived on the creation page.
 *
 * `return`: the page was opened (a link, a bookmark, a new tab) — a family
 * with a draft is welcomed back. `stay`: a reload, the browser's Back or
 * Forward, or the save page's « Revenir à la création » — the screen the
 * family was on comes back. Unknown → `stay`, the historical behaviour.
 */
export type GuestArrival = "return" | "stay";

export function readGuestArrival(): GuestArrival {
  try {
    const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (entry === undefined) return "stay";
    // Reached inside the site without loading a document (the family space's
    // « Créer un nouvel hommage »).
    if (new URL(entry.name).pathname !== window.location.pathname) return "return";
    if (entry.type !== "navigate") return "stay";
    if (document.referrer !== "") {
      const from = new URL(document.referrer);
      if (from.origin === window.location.origin && from.pathname.startsWith("/brouillon")) return "stay";
    }
    return "return";
  } catch {
    return "stay";
  }
}
