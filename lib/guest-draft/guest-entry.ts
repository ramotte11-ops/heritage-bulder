/**
 * UX-F (F09) — how the family space leads to the creation page.
 *
 * `nouveau`: a new tribute was asked for, so a blank path opens; whatever was
 * begun in this browser is set aside, never replaced. Once done, the address
 * becomes `espace`: a reload must not ask for yet another tribute.
 * `espace`: the family came from its own space. It only chooses the words
 * shown (no « create your account »): the session is verified by the save.
 */
export const NEW_TRIBUTE_HREF = "/creer?nouveau=1";
export const SPACE_CREATION_HREF = "/creer?espace=1";

export interface GuestEntry {
  startNew: boolean;
  fromSpace: boolean;
}

export function readGuestEntry(): GuestEntry {
  const query = new URLSearchParams(window.location.search);
  const startNew = query.get("nouveau") === "1";
  return { startNew, fromSpace: startNew || query.get("espace") === "1" };
}

/** The new path is open: its address no longer asks for one. */
export function settleGuestEntry(): void {
  window.history.replaceState(window.history.state, "", SPACE_CREATION_HREF);
}
