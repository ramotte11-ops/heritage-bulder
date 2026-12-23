// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { resolveJourney, resolveRevisionContext } from "@/lib/builder/guided-flow/journey";
import { offersAmbianceChoice } from "@/config/skins";
import { throughA02 } from "@/lib/memorial/assembly/test-fixtures";
import { createPreviewFlushRegistry, PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";

/** UX-B — « Style et ambiance » (T08), offered in the summary once T08 is done. */

const { routerPush, routerReplace, useRouter } = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();
  const refresh = vi.fn();
  return { routerPush: push, routerReplace: replace, useRouter: vi.fn(() => ({ push, replace, refresh })) };
});
vi.mock("next/navigation", () => ({ useRouter }));
vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
}));

const { BuilderScreenNav } = await import("./BuilderScreenNav");
const { AdoptCollectionLink } = await import("./JourneyEntry");
const { RouteJourneyProvider } = await import("./journey-context");

afterEach(() => {
  cleanup();
  routerPush.mockClear();
  routerReplace.mockClear();
});

/** A03 current (rubrique « L'annonce de décès »), the Hero — T08 included — done. */
const PARTIAL = throughA02();
const BOTH = ["intemporel", "epure"] as const;

function renderNav(collections?: readonly ("intemporel" | "epure")[], revising: Parameters<typeof resolveJourney>[1] = null, skin = "intemporel") {
  render(
    <PreviewFlushRegistryContext.Provider value={createPreviewFlushRegistry()}>
      <RouteJourneyProvider
        language="fr"
        snapshot={{ ...resolveJourney(PARTIAL, revising), ambianceChoice: offersAmbianceChoice(skin) }}
        skinVariant="light"
        collections={collections}
        builderPath="/builder/m-1"
      >
        <BuilderScreenNav />
      </RouteJourneyProvider>
    </PreviewFlushRegistryContext.Provider>,
  );
}

describe("« Style et ambiance » in the summary", () => {
  it("opens T08, and remembers the screen to come back to", async () => {
    renderNav(BOTH);
    fireEvent.click(screen.getByRole("button", { name: "Sommaire" }));
    fireEvent.click(screen.getByRole("button", { name: "Style et ambiance" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=reveal&rubrique=person&origine=continue..."));
    expect(routerPush).toHaveBeenCalledOnce();
  });

  // PO — « Ambiance » belongs to the collection that ships several.
  it.each([
    ["Intemporel, both collections", "intemporel", BOTH, "Style et ambiance"],
    ["Intemporel alone", "intemporel", ["intemporel"] as const, "Changer l'ambiance"],
    ["Épure, both collections", "epure", BOTH, "Changer de style"],
    ["Épure alone", "epure", ["epure"] as const, null],
    ["a skin outside the collections", "musulman", ["intemporel"] as const, null],
  ] as const)("%s: %s → %s", (_label, skin, collections, expected) => {
    renderNav(collections, null, skin);
    fireEvent.click(screen.getByRole("button", { name: "Sommaire" }));
    const offered = ["Style et ambiance", "Changer l'ambiance", "Changer de style"].filter(
      (name) => screen.queryByRole("button", { name }) !== null,
    );
    expect(offered).toEqual(expected === null ? [] : [expected]);
  });

  it("is not offered on T08 itself", () => {
    renderNav(BOTH, "reveal");
    fireEvent.click(screen.getByRole("button", { name: "Sommaire" }));
    expect(screen.queryByRole("button", { name: "Style et ambiance" })).toBeNull();
  });

  it("the server accepts T08 marked with any rubrique — and only a real one", () => {
    expect(resolveRevisionContext(PARTIAL, "reveal", "gallery")).toEqual({ screen: "reveal", section: "gallery" });
    expect(resolveRevisionContext(PARTIAL, "reveal", "nowhere")).toBeNull();
  });
});

describe("13-L2-R1 — AdoptCollectionLink", () => {
  function renderAdopt(collection?: "intemporel" | "epure") {
    render(
      <PreviewFlushRegistryContext.Provider value={createPreviewFlushRegistry()}>
        <RouteJourneyProvider
          language="fr"
          snapshot={resolveJourney(PARTIAL, null)}
          skinVariant="light"
          collections={BOTH}
          builderPath="/builder/m-1"
        >
          <AdoptCollectionLink collection={collection} />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
  }

  it("opens T08 from the Preview on the collection just compared", async () => {
    renderAdopt("epure");
    fireEvent.click(screen.getByRole("button", { name: "Choisir cette collection" }));
    await waitFor(() =>
      expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=reveal&rubrique=person&apercu=1&collection=epure"),
    );
    expect(routerPush).toHaveBeenCalledOnce();
  });

  it("without a compared collection, keeps the plain revision URL", async () => {
    renderAdopt();
    fireEvent.click(screen.getByRole("button", { name: "Choisir cette collection" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=reveal&rubrique=person&apercu=1"));
  });
});
