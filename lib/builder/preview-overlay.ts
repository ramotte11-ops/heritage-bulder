import { createContext } from "react";

/**
 * UX-B — the open Preview's own « close », for the browser's Back: Back
 * from the Preview returns to the screen underneath, never out of it.
 */
export interface PreviewOverlay {
  /** Closes the open Preview; `null` while none is open. */
  closer: () => (() => void) | null;
  /** The Preview is open, until the returned function is called. */
  opened: (close: () => void) => () => void;
  /** Tells the history guard that the Preview opens; returns the way to stop. */
  onOpen: (listener: () => void) => () => void;
}

export function createPreviewOverlay(): PreviewOverlay {
  let closer: (() => void) | null = null;
  let listener: (() => void) | null = null;
  return {
    closer: () => closer,
    opened(close) {
      // One over another (an enlarged Hero over its trial): Back closes the last.
      const underneath = closer;
      closer = close;
      listener?.();
      return () => {
        if (closer === close) closer = underneath;
      };
    },
    onOpen(next) {
      listener = next;
      return () => {
        if (listener === next) listener = null;
      };
    },
  };
}

export const PreviewOverlayContext = createContext<PreviewOverlay | null>(null);
