import type { JourneySnapshot } from "./journey";

/** UX-B — the address of a voluntary return (`/builder/<id>?reprise=1`):
 * the family space's own links. A reload keeps the address, so it keeps
 * whatever screen the family is on. */
export const RESUME_QUERY = "reprise";
export const RESUME_VALUE = "1";

export function resumePath(builderPath: string): string {
  return `${builderPath}?${RESUME_QUERY}=${RESUME_VALUE}`;
}

/** « Started »: at least one answer the family can come back to. Before
 * that there is nothing to choose — the first question is shown at once. */
export function isJourneyStarted(snapshot: Pick<JourneySnapshot, "sections">): boolean {
  return snapshot.sections.some((section) =>
    section.screens.some((screen) => screen.accessible && screen.status !== "current"),
  );
}
