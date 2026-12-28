// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

/** UX-H01 — « Un hommage qui lui ressemble », under the first revealed Hero. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { HeroRevealStep } = await import("../HeroRevealStep");
const { StyleStudioContext } = await import("./style-studio-context");
const { CONTEMPLATION_MS } = await import("./use-reveal-invitation");

const MEDIA_ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
const content = (T08?: object) => ({
  hero: {
    displayName: "Jeanne Morel", birth: { precision: "year", year: 1938 }, death: { precision: "year", year: 2026 },
    shortPhrase: null, photo: { mediaId: MEDIA_ID, crop: { focalX: 0.5, focalY: 0.5, zoom: 1 } },
  },
  guidedFlow: { T04: { status: "skipped" }, T05: { status: "completed" }, T06: { status: "completed" }, T07: { status: "completed" }, ...(T08 ? { T08 } : {}) },
});
const openGallery = vi.fn();
const persist = vi.fn();
let seen: ((visible: boolean) => void) | null;
let pictures: number;

function reveal({ offersUniverses = true, T08 }: { offersUniverses?: boolean; T08?: object } = {}) {
  render(
    <StyleStudioContext.Provider value={{ tributeKey: "t1", offersUniverses, openMenu: null, openGallery }}>
      <HeroRevealStep
        language="fr" content={content(T08) as never} initialSkinVariant="light" collections={["intemporel", "epure"]} initialSkin="intemporel"
        photo={{ media: { id: MEDIA_ID, purpose: "hero", status: "ready" } as never, readUrl: "https://storage.test/p" }}
        persist={persist} saveSkinVariant={vi.fn()} saveSkin={vi.fn()}
      />
    </StyleStudioContext.Provider>,
  );
  if (T08 === undefined) {
    fireEvent.click(screen.getByRole("radio", { name: /^Intemporel/ }));
    fireEvent.click(screen.getByRole("button", { name: "Découvrir mon hommage" }));
  }
}
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const contemplate = async () => { await pass(CONTEMPLATION_MS + 50); act(() => seen?.(true)); await pass(900); };
const panel = () => screen.queryByRole("dialog", { name: "Un hommage qui lui ressemble" });

beforeEach(() => {
  vi.useFakeTimers();
  window.localStorage.clear();
  openGallery.mockReset(); persist.mockReset();
  seen = null; pictures = 900;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { seen = (visible) => callback([{ isIntersecting: visible }]); }
    observe() {} disconnect() { seen = null; }
  });
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([{}] as never);
  vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockImplementation(() => pictures);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("UX-H01", () => {
  it("comes only after the contemplation and the end of the Hero, then opens the gallery on what is shown", async () => {
    reveal();
    await pass(CONTEMPLATION_MS - 100);
    expect(seen).toBeNull();
    await pass(200);
    expect(panel()).toBeNull();
    act(() => seen?.(true));
    await pass(900);
    expect(panel()).not.toBeNull();
    await pass(700);
    fireEvent.click(screen.getByRole("button", { name: "Découvrir les univers" }));
    expect(openGallery).toHaveBeenCalledWith(expect.objectContaining({ shown: "intemporel-universel", skinVariant: "light" }));
    expect(panel()).toBeNull();
    expect(persist).not.toHaveBeenCalled();
  });

  it.each(["Continuer mon hommage", "Fermer"])("« %s » closes it for good, without writing; the discreet command brings it back", async (name) => {
    reveal();
    await contemplate();
    await pass(700);
    fireEvent.click(screen.getByRole("button", { name }));
    await contemplate(); await contemplate();
    expect(panel()).toBeNull();
    expect(persist).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Un hommage qui lui ressemble" }));
    expect(panel()).not.toBeNull();
    cleanup();
    reveal();
    await contemplate();
    expect(panel()).toBeNull();
  });

  it("does not come over a Hero that did not arrive", async () => {
    pictures = 0;
    reveal();
    await contemplate();
    expect(panel()).toBeNull();
  });

  it("does not come by itself once the reveal is confirmed; the command stays", async () => {
    reveal({ T08: { status: "completed" } });
    await contemplate();
    expect(panel()).toBeNull();
    expect(screen.getByRole("button", { name: "Un hommage qui lui ressemble" })).toBeTruthy();
  });

  it("promises nothing while a single universe is open", async () => {
    reveal({ offersUniverses: false });
    await contemplate();
    expect(panel()).toBeNull();
    expect(screen.queryByRole("button", { name: "Un hommage qui lui ressemble" })).toBeNull();
  });
});
