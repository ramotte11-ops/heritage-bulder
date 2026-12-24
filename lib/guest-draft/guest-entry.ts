/**
 * UX-F (F09) — the two workshops of a local draft.
 *
 * `/creer` is the guest's: no session, the browser's one guest draft.
 * `/owner/creer` is the family's: behind the session like all of `/owner`,
 * it only ever opens the drafts THIS account began in this browser.
 */
export const GUEST_CREATION_HREF = "/creer";
export const SPACE_CREATION_HREF = "/owner/creer";
/** A new tribute was asked for: a blank path opens, the one begun is kept. */
export const NEW_TRIBUTE_HREF = `${SPACE_CREATION_HREF}?nouveau=1`;
/** Who is signed in now, for a page rendered earlier (see `useSameAccount`). */
export const ACCOUNT_CHECK_HREF = `${SPACE_CREATION_HREF}/compte`;

export function asksForNewTribute(): boolean {
  return new URLSearchParams(window.location.search).get("nouveau") === "1";
}

/** The new path is open: a reload must not ask for yet another tribute. */
export function settleNewTribute(): void {
  window.history.replaceState(window.history.state, "", SPACE_CREATION_HREF);
}
