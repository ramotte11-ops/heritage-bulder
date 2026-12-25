import { guardPopstate } from "./popstate-relay";

/** UX-G — the family space, where « Mon espace » leads. */
export const FAMILY_SPACE_PATH = "/owner";

/**
 * Once the family has left the workshop, the App Router would show the page
 * it left again, exactly as the server first sent it: answers saved since
 * then would look lost, and the next save would meet a newer revision. So
 * coming Back to that tribute reads it again. The next workshop screen puts
 * its own guard in this one's place.
 */
export function readAgainOnReturn(
  builderPath: string,
  reload: () => void = () => window.location.reload(),
): void {
  guardPopstate((event) => {
    if (window.location.pathname !== builderPath) return;
    event.stopImmediatePropagation();
    reload();
  });
}
