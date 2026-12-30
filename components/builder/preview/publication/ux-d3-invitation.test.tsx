// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GuestInvitation } from "../GuestInvitation";
import { PreviewPublicationPanel } from "../PreviewPublicationPanel";
import type { PreviewPublication } from "@/lib/memorial/publication-preview-types";
import type { PublicationRecap } from "@/lib/memorial/publication-recap";

/**
 * UX-D3 — the panel arrives by itself once, at the effective end of the
 * Preview, after a breath; it never interrupts, and never insists.
 */

// 09-Q — the confirmation page the panel leads to.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "", className: "" });
  return { Allura: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Playfair_Display: font, Inter: font };
});

const observers = new Set<{ callback: IntersectionObserverCallback }>();
const reach = (isIntersecting: boolean) =>
  act(() => observers.forEach(({ callback }) => callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver)));
const wait = (ms: number) => {
  // A tenth of a second at a time, so that each state is on screen before the next.
  for (let left = ms; left > 0; left -= 100) act(() => vi.advanceTimersByTime(Math.min(100, left)));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", class {
    entry: { callback: IntersectionObserverCallback };
    constructor(callback: IntersectionObserverCallback) { this.entry = { callback }; }
    observe() { observers.add(this.entry); }
    disconnect() { observers.delete(this.entry); }
  });
});
afterEach(() => {
  cleanup();
  observers.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const recap = { offer: "free", ambiance: "light", portrait: null, visible: [], galleryCount: null, videoCount: null, previewOnlyVideoCount: 0, contributions: null, hiddenSections: [] } as unknown as PublicationRecap;
const publication = (overrides: Partial<PreviewPublication> = {}): PreviewPublication => ({
  revision: 1, accessLevel: "avis", digest: "c".repeat(64), premiumSections: [], readiness: "publishable", otherActiveFreeDrafts: 0,
  gallery: { total: 0, limit: 6, selection: undefined, proposed: false, choices: [] }, ...overrides,
});

function show(overrides: Partial<PreviewPublication> = {}) {
  const publish = vi.fn(async () => "published" as const);
  const tree = (suspended = false) => (
    <main data-memorial-preview="">
      <div data-heritage-tribute=""><video /><button type="button">Dans l&apos;hommage</button></div>
      <PreviewPublicationPanel language="fr" publication={publication(overrides)} recap={recap} publish={publish} reload={async () => true}
        builderPath="/builder/a" onBackToCreation={() => {}} suspended={suspended} />
    </main>
  );
  const view = render(tree());
  const video = view.container.querySelector("video")!;
  const play = (playing: boolean) => {
    Object.defineProperty(video, "paused", { configurable: true, value: !playing });
    fireEvent(video, new Event(playing ? "play" : "pause"));
  };
  return { publish, play, compare: (on: boolean) => view.rerender(tree(on)) };
}
const panel = () => screen.queryByRole("dialog");
const pill = () => document.querySelector<HTMLButtonElement>("[data-invitation-pill]");

describe("UX-D3 — the automatic arrival", () => {
  it("nothing before the end; at the end, a pause of 800 ms, then the slow arrival", () => {
    show();
    wait(5000);
    expect(panel()).toBeNull();
    expect(pill()).toBeNull();
    reach(true);
    wait(799);
    expect(panel()).toBeNull();
    wait(1);
    expect(document.querySelector("[data-invitation-arrival=contemplative]")).not.toBeNull();
    // The panel takes the focus, never its action.
    expect(document.activeElement).toBe(panel());
  });

  it("going back up cancels it; the next arrival counts a full pause again", () => {
    show();
    reach(true);
    wait(500);
    reach(false);
    wait(3000);
    expect(panel()).toBeNull();
    expect(pill()).toBeNull();
    reach(true);
    wait(799);
    expect(panel()).toBeNull();
    wait(1);
    expect(panel()).not.toBeNull();
  });

  it("closed by « Pas maintenant », it never comes back by itself; the pill opens it at once", () => {
    show();
    reach(true);
    wait(800);
    fireEvent.click(screen.getByRole("button", { name: "Pas maintenant" }));
    // A gesture made while it was still arriving is not an answer.
    expect(panel()).not.toBeNull();
    wait(700);
    fireEvent.click(screen.getByRole("button", { name: "Pas maintenant" }));
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(pill());
    for (let time = 0; time < 3; time++) {
      reach(false);
      reach(true);
      wait(2000);
    }
    expect(panel()).toBeNull();
    fireEvent.click(pill()!);
    expect(document.querySelector("[data-invitation-arrival=quick]")).not.toBeNull();
  });

  it("trying on another collection does not renew it", () => {
    const { compare } = show();
    reach(true);
    wait(1500);
    fireEvent.keyDown(document, { key: "Escape" });
    compare(true);
    expect(pill()).toBeNull();
    compare(false);
    reach(true);
    wait(2000);
    expect(panel()).toBeNull();
    expect(pill()).not.toBeNull();
  });

  it("another window over the tribute is never covered", () => {
    show();
    reach(true);
    const dialog = document.body.appendChild(document.createElement("dialog"));
    dialog.setAttribute("open", "");
    wait(2000);
    expect(document.querySelector("[data-invitation-arrival]")).toBeNull();
    expect(pill()).not.toBeNull();
    dialog.remove();
  });
});

describe("UX-D3 — a video is never interrupted", () => {
  it("playing at the end: no panel, no pill over it; once over, the pill only", () => {
    const { play } = show();
    play(true);
    reach(true);
    wait(5000);
    expect(panel()).toBeNull();
    expect(pill()).toBeNull();
    play(false);
    wait(5000);
    reach(false);
    reach(true);
    wait(5000);
    expect(panel()).toBeNull();
    expect(pill()).not.toBeNull();
  });

  it("started during the pause: the arrival is dropped for good", () => {
    const { play } = show();
    reach(true);
    wait(400);
    play(true);
    wait(5000);
    expect(panel()).toBeNull();
    play(false);
    wait(5000);
    expect(panel()).toBeNull();
    expect(pill()).not.toBeNull();
  });
});

describe("UX-D3 — the words follow the real state", () => {
  it.each([
    ["published, nothing new", { readiness: "published", republication: "unchanged" }, "Votre hommage est publié"],
    ["a video still being prepared", { readiness: "published", republication: "waitingForVideo" }, "Votre hommage est publié"],
    ["no main photo", { readiness: "hero_photo_required" }, "Votre hommage est presque prêt"],
  ] as const)("%s: no solicitation, only the pill", (_, state, label) => {
    show(state);
    reach(true);
    wait(5000);
    expect(panel()).toBeNull();
    expect(screen.getByRole("button", { name: label })).toBe(pill());
  });

  it("changes to publish: proposed, and published from the panel itself", async () => {
    const { publish } = show({ readiness: "published", republication: "ready" });
    reach(true);
    wait(1500);
    expect(screen.getByRole("dialog", { name: "Votre hommage a évolué" })).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Publier mes modifications" })));
    expect(publish).toHaveBeenCalledOnce();
  });

  it.each([["fr", "Me connecter pour publier"], ["en", "Sign in to publish"], ["es", "Iniciar sesión para publicar"]] as const)(
    "the guest is led to sign in, never told it publishes (%s)",
    (language, label) => {
      render(<GuestInvitation language={language} ambiance="dark" signInHref="/brouillon/sauvegarder?langue=fr" suspended={false} />);
      reach(true);
      wait(1500);
      expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe("/brouillon/sauvegarder?langue=fr");
    },
  );
});

describe("UX-D3 — keyboard and motion", () => {
  it("Tab stays in the panel; Escape closes it and the page scrolls again; focus returns to the tribute", () => {
    show();
    const inside = screen.getByRole("button", { name: "Dans l'hommage" });
    inside.focus();
    reach(true);
    wait(1500);
    expect(document.body.style.overflow).toBe("hidden");
    const last = screen.getByRole("button", { name: "Pas maintenant" });
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Fermer" }));
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: "Escape" });
    expect(panel()).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(inside);
  });

  it("the validated choreography, and stillness under reduced motion", () => {
    const read = (file: string) => readFileSync(path.resolve(import.meta.dirname, "../../../..", file), "utf8");
    const tokens = read("styles/tokens/primitives.css");
    expect(tokens).toContain("--heritage-motion-contemplative: 1.4s;");
    expect(tokens).toContain("--heritage-motion-contemplative-fade: 1.2s;");
    expect(tokens).toContain("--heritage-easing-contemplative: cubic-bezier(.22,.61,.36,1);");
    const css = read("components/feedback/arriving.module.css");
    expect(css).toMatch(/--arriving-veil: var\(--heritage-motion-contemplative\);\s*--arriving-fade: var\(--heritage-motion-contemplative-fade\);\s*--arriving-rise: var\(--heritage-motion-contemplative\);/);
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\.veil,\s*\.rise \{\s*animation: none;/);
  });
});
