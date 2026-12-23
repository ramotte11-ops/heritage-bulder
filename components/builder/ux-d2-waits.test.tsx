// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AutosaveIndicator } from "./AutosaveIndicator";
import { BuilderOpening } from "./BuilderOpening";
import { PreviewEntry } from "./preview/PreviewEntry";
import { PreviewEntryContext } from "./preview/BuilderPreviewHost";
import { JourneyMoves } from "./journey/JourneyEntry";
import { JourneyContext, type JourneyNavigation } from "./journey/journey-context";

vi.mock("next/font/google", () => {
  const font = () => ({ variable: "", className: "" });
  return { Allura: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Playfair_Display: font, Inter: font };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
afterEach(cleanup);

const dots = (element: Element) => element.querySelector("[data-waiting-dots]");

describe("UX-D2 — no gesture without an answer", () => {
  it("« Enregistrement… » carries the dots, « Enregistré » never does", () => {
    const view = (status: "saving" | "saved" | "error") => (
      <AutosaveIndicator language="fr" state={{ status } as Parameters<typeof AutosaveIndicator>[0]["state"]} onRetry={vi.fn()} />
    );
    const { container, rerender } = render(view("saving"));
    expect(dots(container)).not.toBeNull();
    rerender(view("saved"));
    expect(dots(container)).toBeNull();
    rerender(view("error"));
    expect(dots(container)).toBeNull();
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("« Voir l'aperçu »: the wait replaces the eye, visible on a phone where the words are not", () => {
    const entry = { language: "fr" as const, unavailable: false, open: vi.fn(), registerButton: vi.fn() };
    const { rerender } = render(<PreviewEntryContext.Provider value={{ ...entry, busy: false }}><PreviewEntry /></PreviewEntryContext.Provider>);
    expect(screen.getByRole("button").querySelector("svg")).not.toBeNull();
    rerender(<PreviewEntryContext.Provider value={{ ...entry, busy: true }}><PreviewEntry /></PreviewEntryContext.Provider>);
    const button = screen.getByRole<HTMLButtonElement>("button");
    expect(button.querySelector("svg")).toBeNull();
    expect(dots(button)).not.toBeNull();
    expect(button.disabled).toBe(true);
  });

  it("the chevrons: dots on the one pressed, one move for repeated clicks, a refusal said and the way free again", async () => {
    let answer: (ok: boolean) => void = () => {};
    const goNext = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const journey = {
      language: "fr",
      goNext,
      goPrevious: vi.fn(async () => true),
      hasPendingInput: () => false,
      snapshot: { revising: null, current: null, review: false, sections: [] },
    } as unknown as JourneyNavigation;
    render(<JourneyContext.Provider value={journey}><JourneyMoves>{null}</JourneyMoves></JourneyContext.Provider>);
    const next = screen.getByRole<HTMLButtonElement>("button", { name: "Suivant" });
    const previous = screen.getByRole("button", { name: "Précédent" });
    await act(async () => {
      fireEvent.click(next);
      fireEvent.click(next);
      fireEvent.click(previous);
    });
    expect(goNext).toHaveBeenCalledTimes(1);
    expect(dots(next)).not.toBeNull();
    expect(dots(previous)).toBeNull();
    expect(next.getAttribute("aria-busy")).toBe("true");
    expect(screen.getByRole("status").textContent).toBe("Un instant…");
    await act(async () => answer(false));
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(dots(next)).toBeNull();
    expect(next.disabled).toBe(false);
  });

  it("the opening shows a silhouette and a light, never a progress figure", () => {
    const { container } = render(<BuilderOpening />);
    expect(container.querySelectorAll("[data-skeleton]").length).toBeGreaterThan(2);
    expect(container.querySelector("[data-waiting-line]")).not.toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("Ouverture de votre hommage…");
  });
});
