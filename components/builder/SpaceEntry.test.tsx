// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resolveJourney } from "@/lib/builder/guided-flow/journey";
import { createPreviewFlushRegistry, PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";
import { throughA02 } from "@/lib/memorial/assembly/test-fixtures";
import { translate } from "@/lib/i18n/translate";
import { LANGUAGES } from "@/config/languages";

const { push, replace, refresh } = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, refresh }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "--font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { SpaceEntry, SpaceLink } = await import("./SpaceEntry");
const { OwnerSpaceProvider } = await import("./owner-space");
const { RouteJourneyProvider } = await import("./journey/journey-context");
const { usePendingInput } = await import("./journey/pending-input");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.localStorage.clear();
});

const entry = () => document.querySelector<HTMLAnchorElement>("[data-space-entry]");

function Unfinished() {
  usePendingInput(true);
  return null;
}

/** A connected workshop screen, whose autosave is `save`. */
function show(save: () => Promise<void>, options: { connected?: boolean; unfinished?: boolean } = {}) {
  const registry = createPreviewFlushRegistry();
  registry.register(save);
  const screenOf = (
    <PreviewFlushRegistryContext.Provider value={registry}>
      <RouteJourneyProvider language="fr" snapshot={resolveJourney(throughA02())} builderPath="/builder/m-1">
        <SpaceEntry />
        <input aria-label="saisie" defaultValue="Un texte" />
        {options.unfinished && <Unfinished />}
      </RouteJourneyProvider>
    </PreviewFlushRegistryContext.Provider>
  );
  render(options.connected === false ? screenOf : <OwnerSpaceProvider language="fr">{screenOf}</OwnerSpaceProvider>);
}

describe("SpaceEntry — « Mon espace »", () => {
  it("saves first: the family space opens only once everything is saved, with no question asked", async () => {
    let saved!: () => void;
    show(() => new Promise<void>((resolve) => { saved = resolve; }));
    expect(entry()!.textContent).toContain("Mon espace");
    expect(entry()!.getAttribute("href")).toBe("/owner");
    fireEvent.click(entry()!);
    await waitFor(() => expect(entry()!.getAttribute("aria-busy")).toBe("true"));
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    saved();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner"));
  });

  it("not saved: the screen stays with what was typed, says so, and the same gesture tries again", async () => {
    const save = vi.fn<() => Promise<void>>().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    show(save);
    fireEvent.change(screen.getByLabelText("saisie"), { target: { value: "Encore plus" } });
    fireEvent.click(entry()!);
    expect((await screen.findByRole("alert")).textContent).toBe(translate("fr", "journey.saveFailed"));
    expect(push).not.toHaveBeenCalled();
    expect((screen.getByLabelText("saisie") as HTMLInputElement).value).toBe("Encore plus");
    // The failed attempt has fully ended (React's own transition).
    await act(async () => {});
    fireEvent.click(entry()!);
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner"));
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("asks only about an answer that cannot be saved as it stands", async () => {
    const save = vi.fn(async () => {});
    show(save, { unfinished: true });
    fireEvent.click(entry()!);
    await waitFor(() => expect(document.body.textContent).toContain(translate("fr", "journey.pending")));
    expect(push).not.toHaveBeenCalled();
  });

  it("the guest workshop has no family space: nothing at all", () => {
    show(async () => {}, { connected: false });
    expect(entry()).toBeNull();
  });

  it("is named in the three languages", () => {
    for (const language of LANGUAGES) {
      render(<SpaceLink language={language} href="/owner?hommage=m" />);
      expect(entry()!.textContent).toContain(translate(language, "space.entry"));
      expect(entry()!.getAttribute("href")).toBe("/owner?hommage=m");
      cleanup();
    }
  });
});
