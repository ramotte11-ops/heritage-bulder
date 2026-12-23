import { createContext, type RefObject } from "react";

/**
 * UX-B — the open Preview's own « close », for the browser's Back: Back
 * from the Preview returns to the screen underneath, never out of it.
 * `current` is `null` while no Preview is open.
 */
export const PreviewOverlayContext = createContext<RefObject<(() => void) | null> | null>(null);
