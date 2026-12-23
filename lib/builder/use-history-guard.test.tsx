// @vitest-environment jsdom

import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPreviewOverlay, PreviewOverlayContext, type PreviewOverlay } from "./preview-overlay";
import { readEntry, useHistoryGuard } from "./use-history-guard";
import { useEffect } from "react";

const onArrive = vi.fn(() => true);

function Screen() {
  const history = useHistoryGuard({
    active: false,
    confirmLeave: () => true,
    canLeave: async () => true,
    onFailed: () => {},
    onArrive,
  });
  useEffect(() => history.mark({ heritagePosition: "photo" }), [history]);
  return null;
}

function builder(): PreviewOverlay {
  const overlay = createPreviewOverlay();
  render(<PreviewOverlayContext.Provider value={overlay}><Screen /></PreviewOverlayContext.Provider>);
  return overlay;
}
const entry = () => readEntry(window.history.state);

beforeEach(() => {
  onArrive.mockClear();
  window.history.pushState(null, "");
});
afterEach(cleanup);

it("Back closes a Preview opened on the Builder's very first entry, and the screen's entry stays", async () => {
  const overlay = builder();
  const length = window.history.length;
  const close = vi.fn();
  const closed = overlay.opened(close);
  expect(window.history.length).toBe(length + 1);
  expect(entry()).toEqual({ heritagePosition: "photo", heritageIndex: 1 });

  window.history.back();
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  await waitFor(() => expect(entry().heritageIndex).toBe(1));
  expect(onArrive).not.toHaveBeenCalled();
  closed();

  // Closed: Back is the family's own again, once per press.
  window.history.back();
  await waitFor(() => expect(onArrive).toHaveBeenCalledOnce());
  expect(close).toHaveBeenCalledOnce();
  expect(entry()).toEqual({ heritagePosition: "photo", heritageIndex: 0 });
});

it("adds nothing further along, nor for a Preview opened again", () => {
  window.history.replaceState({ heritageIndex: 3 }, "");
  const overlay = builder();
  const length = window.history.length;
  overlay.opened(() => {})();
  overlay.opened(() => {});
  expect(window.history.length).toBe(length);
  expect(entry().heritageIndex).toBe(3);
});
