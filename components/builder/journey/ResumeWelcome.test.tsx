// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TributeStage } from "@/lib/builder/guided-flow/tribute-stage";
import { resolveJourney, type JourneySnapshot } from "@/lib/builder/guided-flow/journey";
import { throughA02, throughA03 } from "@/lib/memorial/assembly/test-fixtures";
import { translate } from "@/lib/i18n/translate";
import type { PreviewEntryState } from "../preview/BuilderPreviewHost";
import type { MemorialContent } from "@/types/memorial";

const { push, replace, refresh } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, refresh }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "--font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { ResumeWelcome } = await import("./ResumeWelcome");
const { RouteJourneyProvider } = await import("./journey-context");
const { PreviewEntryContext } = await import("../preview/BuilderPreviewHost");

const STARTED = throughA02();
const FINISHED = (() => {
  const base = throughA03() as unknown as { guidedFlow: Record<string, unknown> };
  const passed = ["A09", "A10", "A11", "A12", "A13", "A15", "A16", "A17"].map((id) => [id, { status: "skipped" }]);
  return {
    ...base,
    guidedFlow: { ...base.guidedFlow, A04: { status: "completed", answer: "no" }, ...Object.fromEntries(passed) },
  } as unknown as MemorialContent;
})();
const open = vi.fn();
const start = vi.fn();

function show(content: MemorialContent, stage: TributeStage, options: { ownerSpace?: boolean; preview?: boolean; photoMissing?: boolean; publication?: PreviewEntryState["publication"]; publishedNow?: boolean } = {}) {
  const snapshot: JourneySnapshot = { ...resolveJourney(content), stage };
  render(
    <PreviewEntryContext.Provider
      value={options.preview === false ? null : { language: "fr", busy: false, unavailable: false, heroPhotoRequired: options.photoMissing, heroPhotoPath: "/builder/m-1?etape=photo", open, publication: "publication" in options ? options.publication : options.ownerSpace === false ? { signedIn: false, signInHref: "/brouillon/sauvegarder?langue=fr" } : { start }, publishedNow: options.publishedNow, registerButton: () => {} }}
    >
      <RouteJourneyProvider language="fr" snapshot={snapshot} builderPath="/builder/m-1" welcome>
        <ResumeWelcome progress={0.6} name="Marie" ownerSpace={options.ownerSpace} />
      </RouteJourneyProvider>
    </PreviewEntryContext.Provider>,
  );
}
const choices = () => [...document.querySelectorAll("[data-resume-choice]")].map((el) => el.getAttribute("data-resume-choice"));
const choice = (id: string) => document.querySelector(`[data-resume-choice="${id}"]`) as HTMLButtonElement;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, "");
  window.localStorage.clear();
});

describe("ResumeWelcome", () => {
  it("in preparation: continue (with the next rubrique), edit, reread — in that order, then the Preview as soon as it exists", async () => {
    show(STARTED, "preparing", { preview: false });
    expect(choices()).toEqual(["continue", "edit", "reread"]);
    cleanup();
    show(STARTED, "preparing");
    expect(choices()).toEqual(["continue", "edit", "reread", "publish", "preview"]);
    expect(choice("publish").textContent).toBe(translate("fr", "publish.inviteCta"));
    expect(choice("preview").textContent).toBe(translate("fr", "resume.previewPublished"));
    fireEvent.click(choice("preview"));
    expect(open).toHaveBeenCalledOnce();
    expect(choice("continue").textContent).toContain(translate("fr", "journey.section.deathNotice"));
    fireEvent.click(choice("continue"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/builder/m-1"));
  });

  it("UX-G — « Continuer » goes back to the last screen left, while the draft still opens it", async () => {
    window.localStorage.setItem("heritage.builder.last-step./builder/m-1", "etape=photo");
    show(FINISHED, "finished");
    expect(choices()).toContain("continue");
    expect(choice("continue").textContent).toContain(translate("fr", "journey.section.person"));
    fireEvent.click(choice("continue"));
    await waitFor(() => expect(replace.mock.calls.concat(push.mock.calls).flat().join()).toContain("etape=photo"));
  });

  it.each(["etape=inconnue", "n'importe quoi", ""])("UX-G — a remembered position that means nothing any more (%s) changes nothing", (stored) => {
    window.localStorage.setItem("heritage.builder.last-step./builder/m-1", stored);
    show(FINISHED, "finished");
    expect(choices()).toEqual(["publish", "preview", "edit", "reread"]);
  });

  it("UX-G — another tribute's last screen is never proposed", () => {
    window.localStorage.setItem("heritage.builder.last-step./builder/m-2", "etape=photo");
    show(FINISHED, "finished");
    expect(choices()).not.toContain("continue");
  });

  it("« Modifier » opens the summary and navigates nowhere", () => {
    show(STARTED, "preparing");
    fireEvent.click(choice("edit"));
    expect(screen.getByRole("dialog", { name: translate("fr", "journey.title") })).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("« Relire » starts the review from the first screen", async () => {
    show(STARTED, "preparing");
    fireEvent.click(choice("reread"));
    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/builder\/m-1\?.*parcours=revue/)));
  });

  it("UX-F — finished: « Publier » first, straight, then the Preview, and nothing left to continue", () => {
    show(FINISHED, "finished");
    expect(choices()).toEqual(["publish", "preview", "edit", "reread"]);
    expect(choice("publish").textContent).toBe(translate("fr", "publish.inviteCta"));
    fireEvent.click(choice("publish"));
    expect(start).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(choice("preview"));
    expect(open).toHaveBeenCalledOnce();
  });

  it("finished without an available Preview: the summary leads to what is missing", () => {
    show(FINISHED, "finished", { preview: false });
    expect(choices()).toEqual(["edit", "reread"]);
  });

  it("says why the Preview cannot open, with the way to the main photo", () => {
    show(FINISHED, "finished", { photoMissing: true });
    expect(screen.getByRole("alert").textContent).toContain(translate("fr", "publish.heroPhotoRequired"));
    expect(screen.getByRole("link", { name: translate("fr", "publish.addHeroPhoto") }).getAttribute("href")).toBe("/builder/m-1?etape=photo");
  });

  it("published: edit first; published with changes: publishing them first", () => {
    show(FINISHED, "published");
    expect(choices()).toEqual(["edit", "reread", "preview"]);
    cleanup();
    show(FINISHED, "publishedWithChanges");
    expect(choices()).toEqual(["publish", "preview", "edit", "reread"]);
    expect(choice("publish").textContent).toBe(translate("fr", "republish.cta") + translate("fr", "resume.previewChangesHint"));
    cleanup();
    show(STARTED, "published");
    expect(choices().at(-1)).toBe("continue");
  });

  it("UX-F — published a moment ago from here: said at once, and no longer proposed", () => {
    show(FINISHED, "publishedWithChanges", { publishedNow: true });
    expect(choices()).toEqual(["edit", "reread", "preview"]);
    expect(document.querySelector('[data-tribute-stage="published"]')).toBeTruthy();
  });

  it("the guest is led to sign in before publishing, never sent to a family space", () => {
    show(FINISHED, "finished", { ownerSpace: false });
    expect(choice("preview").textContent).toContain(translate("fr", "resume.previewFinishedGuest"));
    const links = screen.getAllByRole("link");
    expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      [translate("fr", "publish.signInToPublish"), "/brouillon/sauvegarder?langue=fr"],
    ]);
  });
});
