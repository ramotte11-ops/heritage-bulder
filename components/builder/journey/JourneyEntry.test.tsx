// @vitest-environment jsdom
import { onScreen } from "@/lib/i18n/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { MemorialContent } from "@/types/memorial";
import { resolveJourney } from "@/lib/builder/guided-flow/journey";
import { fullAnnouncement, fullAnnouncementWithTraditions, throughA02, throughA03 } from "@/lib/memorial/assembly/test-fixtures";
import { commitA04 } from "@/lib/builder/guided-flow/ceremony-step";
import { lockedJourneyScreens } from "@/lib/builder/guided-flow/journey-locks";
import { commitA00 } from "@/lib/builder/guided-flow/announcement-choice-step";
import { commitA09 } from "@/lib/builder/guided-flow/traditions-step";
import { readGuidedFlowState } from "@/lib/builder/guided-flow/flow-state";
import { createPreviewFlushRegistry, PreviewFlushRegistryContext } from "@/lib/builder/preview-flush-registry";
import { DraftRevisionProvider, useDraftRevisionCoordinator } from "@/lib/builder/draft-revision";
import { DraftConflictNotice } from "@/components/builder/DraftConflictNotice";

const { routerPush, routerReplace, routerRefresh, useRouter } = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();
  const refresh = vi.fn();
  return {
    routerPush: push,
    routerReplace: replace,
    routerRefresh: refresh,
    useRouter: vi.fn(() => ({ push, replace, refresh })),
  };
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
const { ChangeAmbianceLink, FullReviewEntry } = await import("./JourneyEntry");
const { translate: translateI18n } = await import("@/lib/i18n/translate");
const translateFr = (key: Parameters<typeof translateI18n>[1]) => translateI18n("fr", key);
const { JourneyContext, RouteJourneyProvider, useStepDone } = await import("./journey-context");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  routerPush.mockClear();
  routerReplace.mockClear();
  routerRefresh.mockClear();
  document.body.style.overflow = "";
  // The history rank a mounted Builder leaves on jsdom's one entry.
  window.history.replaceState(null, "");
});

/** A03 current: the Hero and A01/A02 done, the ceremony upcoming. */
const PARTIAL: MemorialContent = throughA02();

function renderWithRoute(
  revising: Parameters<typeof resolveJourney>[1] = null,
  registry = createPreviewFlushRegistry(),
  language: "fr" | "en" | "es" = "fr",
  reviewingSection?: Parameters<typeof resolveJourney>[2],
) {
  render(
    <PreviewFlushRegistryContext.Provider value={registry}>
      <RouteJourneyProvider
        language={language}
        snapshot={resolveJourney(PARTIAL, revising, reviewingSection)}
        builderPath="/builder/m-1"
      >
        <BuilderScreenNav />
      </RouteJourneyProvider>
    </PreviewFlushRegistryContext.Provider>,
  );
}

const openPanel = () => fireEvent.click(screen.getByRole("button", { name: /^Sommaire$/ }));
const escapeRe = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A rubrique's header button — closed by default (PO). */
const blockToggle = (title: string) => screen.getByRole("button", { name: new RegExp(`^${escapeRe(title)}`) });
const openBlock = (title: string) => fireEvent.click(blockToggle(title));
const ALL_BLOCKS = ["Votre proche", "L'annonce de décès", "La cérémonie", "Traditions & repères", "Quelques mots sur la personne", "Vos souvenirs en images"];

function ConflictTrigger() {
  const coordinator = useDraftRevisionCoordinator();
  return (
    <button type="button" onClick={() => coordinator?.reportConflict(PARTIAL)}>
      Déclarer un conflit
    </button>
  );
}

function renderConflictedRoute({
  revising = null,
  visibility,
}: {
  revising?: Parameters<typeof resolveJourney>[1];
  visibility?: Parameters<typeof RouteJourneyProvider>[0]["visibility"];
} = {}) {
  render(
    <DraftRevisionProvider initialRevision={4} initialContent={PARTIAL}>
      <PreviewFlushRegistryContext.Provider value={createPreviewFlushRegistry()}>
        <RouteJourneyProvider
          language="fr"
          snapshot={resolveJourney(PARTIAL, revising)}
          visibility={visibility}
          builderPath="/builder/m-1"
        >
          <DraftConflictNotice language="fr" />
          <BuilderScreenNav />
          <ConflictTrigger />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>
    </DraftRevisionProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Déclarer un conflit" }));
}

describe("« Mon parcours » — the entry", () => {
  it("renders nothing outside a journey (T01, the Welcome)", () => {
    const { container } = render(<BuilderScreenNav />);
    expect(container.innerHTML).toBe("");
  });

  it("is a labelled button announcing a dialog, translated", () => {
    renderWithRoute(null, createPreviewFlushRegistry(), "es");
    const button = screen.getByRole("button", { name: /^Índice$/ });
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("opening the panel navigates nowhere and writes nothing", () => {
    renderWithRoute();
    openPanel();
    expect(screen.getByRole("dialog", { name: "Votre sommaire" })).toBeTruthy();
    expect(routerPush).not.toHaveBeenCalled();
    expect(routerReplace).not.toHaveBeenCalled();
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("closes with Escape and with « Fermer », giving focus back to the entry", () => {
    renderWithRoute();
    openPanel();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    openPanel();
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Sommaire$/ }));
  });
});

describe("« Mon parcours » — the panel's content", () => {
  it("lists the sections with family-readable titles and statuses", () => {
    renderWithRoute();
    openPanel();
    for (const title of ALL_BLOCKS) {
      expect(screen.getByRole("heading", { level: 3, name: new RegExp(`^${escapeRe(title)}`) })).toBeTruthy();
    }
    const row = (id: string) => document.querySelector(`[data-screen="${id}"]`) as HTMLElement;
    expect(row("identity").dataset.status).toBe("done");
    expect(row("announcementPreview").dataset.status).toBe("current");
    expect(row("ceremonyMoment").dataset.status).toBe("upcoming");
    expect(row("identity").textContent).toContain("Complétée");
    expect(row("announcementPreview").textContent).toContain("En cours");
    expect(row("ceremonyMoment").textContent).toContain("À compléter");
  });

  it("offers « Revoir » only on reached screens — never on a future one, nor on the current one", () => {
    renderWithRoute();
    openPanel();
    for (const title of ALL_BLOCKS) openBlock(title);
    expect(screen.getByRole("button", { name: "Modifier — Nom et dates" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Modifier — Le texte de l'annonce" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Modifier — L'aperçu de l'avis/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Modifier — Un moment est-il prévu/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Modifier — Vos souvenirs en images/ })).toBeNull();
  });
});

describe("« Mon parcours » — navigation", () => {
  it("reopens the active rubrique after a save and replaces the edit URL for another field", async () => {
    renderWithRoute(null, createPreviewFlushRegistry(), "fr", "person");

    expect(screen.getByRole("dialog", { name: "Votre sommaire" })).toBeTruthy();
    expect(blockToggle("Votre proche").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Terminer les modifications" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Modifier — Nom et dates" }));
    await waitFor(() =>
      expect(routerReplace).toHaveBeenCalledWith("/builder/m-1?etape=identity&rubrique=person"),
    );
    expect(routerPush).not.toHaveBeenCalled();
  });

  it("leaves rubrique revision only through « Terminer les modifications »", async () => {
    renderWithRoute(null, createPreviewFlushRegistry(), "fr", "person");
    fireEvent.click(screen.getByRole("button", { name: "Terminer les modifications" }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/builder/m-1"));
  });

  it.each([
    ["en", "Finish editing"],
    ["es", "Terminar las modificaciones"],
  ] as const)("translates the explicit rubrique exit (%s)", (language, label) => {
    renderWithRoute(null, createPreviewFlushRegistry(), language, "person");
    expect(screen.getByRole("button", { name: label })).toBeTruthy();
  });

  it("a declared conflict blocks Revoir and keeps the export action on the current screen", async () => {
    renderConflictedRoute();
    openPanel();
    openBlock("Votre proche");
    const review = screen.getByRole("button", { name: "Modifier — Nom et dates" });
    fireEvent.click(review);

    await waitFor(() => expect(review).toHaveProperty("disabled", false));
    expect(routerPush).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Télécharger mes modifications" })).toBeTruthy();
  });

  it("a declared conflict blocks Reprendre without reloading or discarding local values", async () => {
    renderConflictedRoute({ revising: "identity" });
    const resume = screen.getByRole("button", { name: "Reprendre où j'en étais" });
    fireEvent.click(resume);

    await waitFor(() => expect(resume).toHaveProperty("disabled", false));
    expect(routerPush).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Télécharger mes modifications" })).toBeTruthy();
  });

  it("shows feedback on the activated « Revoir » while the autosave drain is pending", async () => {
    let release: () => void = () => {};
    const registry = createPreviewFlushRegistry();
    registry.register(() => new Promise<void>((resolve) => (release = resolve)));
    renderWithRoute(null, registry);
    openPanel();
    openBlock("Votre proche");

    const review = screen.getByRole("button", { name: "Modifier — Nom et dates" });
    fireEvent.click(review);

    expect(within(review).getByRole("status").textContent).toBe("Un instant…");
    expect(review.getAttribute("aria-busy")).toBe("true");
    expect(review).toHaveProperty("disabled", true);

    await act(async () => release());
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=identity&rubrique=person"));
  });

  it("« Revoir » drains the autosave first, then opens ?etape= on the route's own path", async () => {
    const registry = createPreviewFlushRegistry();
    const order: string[] = [];
    registry.register(async () => {
      order.push("flush");
    });
    routerPush.mockImplementation(() => order.push("push"));
    renderWithRoute(null, registry);
    openPanel();
    openBlock("Votre proche");
    fireEvent.click(screen.getByRole("button", { name: "Modifier — Nom et dates" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=identity&rubrique=person"));
    expect(order).toEqual(["flush", "push"]);
    routerPush.mockReset();
  });

  it("a failed save keeps the family where they are, with a calm alert", async () => {
    const registry = createPreviewFlushRegistry();
    registry.register(() => Promise.reject(new Error("offline")));
    renderWithRoute(null, registry);
    openPanel();
    openBlock("Votre proche");
    fireEvent.click(screen.getByRole("button", { name: "Modifier — Nom et dates" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/pas encore enregistrées/));
    expect(routerPush).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("while revising: a notice, « Reprendre où j'en étais », and « Continuer ici » on the current screen", async () => {
    renderWithRoute("identity");
    expect(screen.getByText(/vous ramène à cette rubrique/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reprendre où j'en étais" }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/builder/m-1"));

    cleanup();
    routerReplace.mockClear();
    renderWithRoute("identity");
    openPanel();
    expect((document.querySelector('[data-screen="identity"]') as HTMLElement).textContent).toContain("En cours");
    openBlock("L'annonce de décès");
    fireEvent.click(screen.getByRole("button", { name: /^Continuer ici/ }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/builder/m-1"));
  });
});

describe("useStepDone — what a step does once its Continue is saved", () => {
  function Probe() {
    const done = useStepDone();
    return (
      <button type="button" onClick={done}>
        done
      </button>
    );
  }

  it("without a journey: the historical router.refresh()", () => {
    render(<Probe />);
    fireEvent.click(screen.getByRole("button", { name: "done" }));
    expect(routerRefresh).toHaveBeenCalledOnce();
  });

  it("on the normal route: router.refresh() — the route's gates move on", () => {
    render(
      <RouteJourneyProvider language="fr" snapshot={resolveJourney(PARTIAL)} builderPath="/builder/m-1">
        <Probe />
      </RouteJourneyProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "done" }));
    expect(routerRefresh).toHaveBeenCalledOnce();
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it("on a revised screen: returns to the same rubrique after the save", () => {
    render(
      <RouteJourneyProvider language="fr" snapshot={resolveJourney(PARTIAL, "identity")} builderPath="/builder/m-1">
        <Probe />
      </RouteJourneyProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "done" }));
    expect(routerReplace).toHaveBeenCalledWith("/builder/m-1?rubrique=person");
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("recette Builder V1 — T08 opened from the Preview: back to the Preview after the save (normal route, ?apercu=1)", () => {
    render(
      <RouteJourneyProvider language="fr" snapshot={resolveJourney(PARTIAL, "reveal")} builderPath="/builder/m-1" returnToPreview>
        <Probe />
      </RouteJourneyProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "done" }));
    expect(routerReplace).toHaveBeenCalledWith("/builder/m-1?apercu=1");
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("uses a custom provider's finishStep when one is given (the QG demo)", () => {
    const finishStep = vi.fn();
    render(
      <JourneyContext.Provider
        value={{
          language: "fr",
          snapshot: resolveJourney(PARTIAL),
          skinVariant: null,
          openScreen: async () => true,
          resume: async () => true,
          finishReview: async () => true,
          finishStep,
          hasPendingInput: () => false,
          backNavigationFailed: false,
        }}
      >
        <Probe />
      </JourneyContext.Provider>,
    );
    act(() => fireEvent.click(screen.getByRole("button", { name: "done" })));
    expect(finishStep).toHaveBeenCalledOnce();
    expect(routerRefresh).not.toHaveBeenCalled();
  });
});

describe("a real step opened for revision (A00: Oui → Plus tard)", () => {
  it("saves the new answer on top of the draft, keeps the notice, then goes back to the route", async () => {
    const { AnnouncementChoiceStep } = await import("../AnnouncementChoiceStep");
    const draft = throughA02(); // an old draft: notice written, yes derived from A01
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(
      <RouteJourneyProvider language="fr" snapshot={resolveJourney(draft, "announcementChoice")} builderPath="/builder/m-1">
        <AnnouncementChoiceStep language="fr" content={draft} persist={persist} />
      </RouteJourneyProvider>,
    );

    // The derived answer is preselected: the family sees what is in force.
    expect((screen.getByLabelText(/^Oui/) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText(/^Plus tard/));
    fireEvent.click(screen.getByRole("button", { name: /Continuer/ }));

    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/builder/m-1?rubrique=person"));
    const saved = persist.mock.calls[0][0] as { deathNotice: unknown; guidedFlow: Record<string, unknown> };
    expect(saved.guidedFlow.A00).toEqual({ status: "skipped", answer: "later" });
    expect(saved.deathNotice).toEqual((draft as { deathNotice: unknown }).deathNotice);
    expect(saved.guidedFlow.A01).toEqual((draft as { guidedFlow: Record<string, unknown> }).guidedFlow.A01);
    expect(routerRefresh).not.toHaveBeenCalled();
  });
});

describe("B03 — incomplete input: never a silent loss", () => {
  async function renderWithPending(
    revising: Parameters<typeof resolveJourney>[1] = null,
    registry = createPreviewFlushRegistry(),
  ) {
    const { usePendingInput } = await import("./pending-input");
    function Unfinished() {
      usePendingInput(true);
      return null;
    }
    render(
      <PreviewFlushRegistryContext.Provider value={registry}>
        <RouteJourneyProvider language="fr" snapshot={resolveJourney(PARTIAL, revising)} builderPath="/builder/m-1">
          <BuilderScreenNav />
          <Unfinished />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
  }

  it("« Revoir » asks first; « Rester pour la compléter » goes back to the screen without navigating", async () => {
    await renderWithPending();
    openPanel();
    openBlock("Votre proche");
    fireEvent.click(screen.getByRole("button", { name: "Modifier — Nom et dates" }));
    expect(screen.getByRole("alert").textContent).toMatch(/n'est pas terminée/);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Rester pour la compléter" }));
    fireEvent.click(screen.getByRole("button", { name: "Rester pour la compléter" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it("« Quitter sans cette réponse » then navigates, exactly as asked", async () => {
    await renderWithPending();
    openPanel();
    openBlock("Votre proche");
    fireEvent.click(screen.getByRole("button", { name: "Modifier — Nom et dates" }));
    fireEvent.click(screen.getByRole("button", { name: "Quitter sans cette réponse" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=identity&rubrique=person"));
  });

  it("the revision notice's « Reprendre où j'en étais » asks too", async () => {
    await renderWithPending("identity");
    fireEvent.click(screen.getByRole("button", { name: "Reprendre où j'en étais" }));
    expect(screen.getByRole("alert").textContent).toMatch(/n'est pas terminée/);
    expect(routerPush).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Quitter sans cette réponse" }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/builder/m-1"));
  });

  it("closing the tab with incomplete input triggers the browser's own warning; without, nothing", async () => {
    await renderWithPending();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    cleanup();

    renderWithRoute();
    const quiet = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);
  });

  it("browser Back keeps an incomplete answer on screen when the family cancels", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const forward = vi.spyOn(window.history, "forward").mockImplementation(() => {});
    await renderWithPending("identity");

    window.dispatchEvent(new PopStateEvent("popstate"));

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Quitter sans cette réponse"));
    expect(forward).toHaveBeenCalledOnce();
  });

  it("browser Back still drains an autosave after the family accepts abandoning an incomplete answer", async () => {
    let release: () => void = () => {};
    const registry = createPreviewFlushRegistry();
    const flush = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    registry.register(flush);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const forward = vi.spyOn(window.history, "forward").mockImplementation(() => {});
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    await renderWithPending("identity", registry);

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(forward).toHaveBeenCalledOnce();
    expect(back).not.toHaveBeenCalled();

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(flush).toHaveBeenCalledOnce();
    await act(async () => release());
    await waitFor(() => expect(back).toHaveBeenCalledOnce());
  });

  it("browser Back drains an in-flight autosave before replaying the navigation", async () => {
    let release: () => void = () => {};
    const registry = createPreviewFlushRegistry();
    registry.register(() => new Promise<void>((resolve) => (release = resolve)));
    const forward = vi.spyOn(window.history, "forward").mockImplementation(() => {});
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    renderWithRoute("identity", registry);

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(forward).toHaveBeenCalledOnce();
    expect(back).not.toHaveBeenCalled();

    window.dispatchEvent(new PopStateEvent("popstate"));
    await act(async () => release());
    await waitFor(() => expect(back).toHaveBeenCalledOnce());

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(forward).toHaveBeenCalledOnce();
  });

  it("browser Back stays on the form and reports a failed autosave", async () => {
    const registry = createPreviewFlushRegistry();
    registry.register(() => Promise.reject(new Error("offline")));
    vi.spyOn(window.history, "forward").mockImplementation(() => {});
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    renderWithRoute("identity", registry);

    window.dispatchEvent(new PopStateEvent("popstate"));
    window.dispatchEvent(new PopStateEvent("popstate"));

    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/pas encore enregistrées/));
    expect(back).not.toHaveBeenCalled();
  });

  it("browser Back stays on the form when a revision conflict is already declared", async () => {
    const forward = vi.spyOn(window.history, "forward").mockImplementation(() => {});
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    renderConflictedRoute({ revising: "identity" });

    window.dispatchEvent(new PopStateEvent("popstate"));
    window.dispatchEvent(new PopStateEvent("popstate"));

    await waitFor(() =>
      expect(screen.getByText(/Vos dernières modifications ne sont pas encore enregistrées/)).toBeTruthy(),
    );
    expect(forward).toHaveBeenCalledOnce();
    expect(back).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Télécharger mes modifications" })).toBeTruthy();
  });

  it("serializes repeated Back presses while autosave is pending without a loop or duplicate flush", async () => {
    let release: () => void = () => {};
    const registry = createPreviewFlushRegistry();
    const flush = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    registry.register(flush);
    const forward = vi.spyOn(window.history, "forward").mockImplementation(() => {});
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    renderWithRoute("identity", registry);

    window.dispatchEvent(new PopStateEvent("popstate"));
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(flush).toHaveBeenCalledOnce();

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(forward).toHaveBeenCalledTimes(2);
    expect(flush).toHaveBeenCalledOnce();

    await act(async () => release());
    expect(back).not.toHaveBeenCalled();
    window.dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() => expect(back).toHaveBeenCalledOnce());

    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(back).toHaveBeenCalledOnce();
    expect(forward).toHaveBeenCalledTimes(2);
  });
});

describe("B03 — A00 « Plus tard » reads « À décider »", () => {
  it("the notice section shows « À décider » with its note, never « Non prévue »", async () => {
    const { commitA00 } = await import("@/lib/builder/guided-flow/announcement-choice-step");
    const later = commitA00(PARTIAL, "later");
    if (!later.ok) throw new Error("fixture");
    render(
      <RouteJourneyProvider language="fr" snapshot={resolveJourney(later.content)} builderPath="/builder/m-1">
        <BuilderScreenNav />
      </RouteJourneyProvider>,
    );
    openPanel();
    const section = (title: string) => blockToggle(title).closest("li") as HTMLElement;
    expect(section("L'annonce de décès").dataset.status).toBe("deferred");
    expect(section("L'annonce de décès").textContent).toContain("À décider");
    expect(section("L'annonce de décès").textContent).not.toContain("Non prévue");
    expect(section("L'annonce de décès").textContent).toMatch(/Vous déciderez plus tard/);
  });

  it.each(["later", "no"] as const)(
    "Chef 03 / O03 — A00 = %s: « Traditions & repères » is never « À décider » nor « Non prévue »",
    async (answer) => {
      const { commitA00 } = await import("@/lib/builder/guided-flow/announcement-choice-step");
      const changed = commitA00(PARTIAL, answer);
      if (!changed.ok) throw new Error("fixture");
      render(
        <RouteJourneyProvider language="fr" snapshot={resolveJourney(changed.content)} builderPath="/builder/m-1">
          <BuilderScreenNav />
        </RouteJourneyProvider>,
      );
      openPanel();
      const traditions = blockToggle("Traditions & repères").closest("li") as HTMLElement;
      expect(["upcoming", "inProgress", "done"]).toContain(traditions.dataset.status);
      expect(traditions.textContent).not.toContain("À décider");
      expect(traditions.textContent).not.toContain("Non prévue");
      expect(traditions.querySelector('[data-screen="traditions"]')).not.toBeNull();
    },
  );

  it.each([
    ["en", "To decide"],
    ["es", "Por decidir"],
  ] as const)("is translated (%s)", async (language, label) => {
    const { commitA00 } = await import("@/lib/builder/guided-flow/announcement-choice-step");
    const later = commitA00(PARTIAL, "later");
    if (!later.ok) throw new Error("fixture");
    render(
      <RouteJourneyProvider language={language} snapshot={resolveJourney(later.content)} builderPath="/builder/m-1">
        <BuilderScreenNav />
      </RouteJourneyProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: language === "en" ? /^Contents$/ : /^Índice$/ }));
    // Chef 03 / O03 — only the death notice is « to decide » now.
    expect(screen.getAllByText(label).length).toBeGreaterThanOrEqual(1);
  });
});

describe("correction Light / Dark — the saved ambiance, and « Changer l'ambiance »", () => {
  const AFTER_IDENTITY = {
    hero: { displayName: "Jeanne Dupont", birth: null, death: null, shortPhrase: null, photo: null },
    guidedFlow: { T04: { status: "skipped" } },
  } as unknown as MemorialContent;

  function renderJourney(content: MemorialContent, skinVariant: "light" | "dark" | null, children = <BuilderScreenNav />, ambianceChoice = true) {
    render(
      <PreviewFlushRegistryContext.Provider value={createPreviewFlushRegistry()}>
        <RouteJourneyProvider language="fr" snapshot={{ ...resolveJourney(content), ambianceChoice }} skinVariant={skinVariant} builderPath="/builder/m-1">
          {children}
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
  }
  const revealRow = () => document.querySelector('[data-screen="reveal"]') as HTMLElement;

  it.each([
    ["light", "Ambiance : Claire"],
    ["dark", "Ambiance : Sombre"],
  ] as const)("T08 done: its row shows the saved ambiance (%s)", (variant, text) => {
    renderJourney(PARTIAL, variant);
    openPanel();
    expect(revealRow().textContent).toContain("L'ambiance de l'hommage");
    expect(revealRow().textContent).toContain(text);
    openBlock("Votre proche");
    expect(screen.getByRole("button", { name: "Modifier — L'ambiance de l'hommage" })).toBeTruthy();
  });

  it("UX-B — a collection with one ambiance: its row speaks of the style, never of an ambiance", () => {
    renderJourney(PARTIAL, "dark", undefined, false);
    openPanel();
    expect(revealRow().textContent).toContain("Le style de l'hommage");
    expect(screen.getByRole("dialog").textContent).not.toMatch(/ambiance/i);
  });

  it("T08 not reached yet: no ambiance shown (the default is not a family choice)", () => {
    renderJourney(AFTER_IDENTITY, "light");
    openPanel();
    expect(revealRow().textContent).not.toContain("Ambiance :");
  });

  it("« Changer l'ambiance » opens T08 for revision, after draining the autosave, marked as coming from the Preview", async () => {
    renderJourney(PARTIAL, "light", <ChangeAmbianceLink kind="ambiance" />);
    fireEvent.click(screen.getByRole("button", { name: "Changer l'ambiance" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=reveal&rubrique=person&apercu=1"));
    expect(routerPush).toHaveBeenCalledOnce();
  });

  it("recette Builder V1 — the click is acknowledged at once and the button stays busy (one navigation, never two)", async () => {
    let release!: () => void;
    const registry = createPreviewFlushRegistry();
    registry.register(() => new Promise<void>((resolve) => (release = resolve)));
    render(
      <PreviewFlushRegistryContext.Provider value={registry}>
        <RouteJourneyProvider language="fr" snapshot={resolveJourney(PARTIAL)} skinVariant="light" builderPath="/builder/m-1">
          <ChangeAmbianceLink kind="ambiance" />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
    const button = screen.getByRole("button", { name: "Changer l'ambiance" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button.textContent).toBe("Un instant…");
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
    await act(async () => release());
    await waitFor(() => expect(routerPush).toHaveBeenCalledOnce());
  });

  it("« Changer l'ambiance » asks first when the screen holds incomplete input", async () => {
    const { usePendingInput } = await import("./pending-input");
    function Unfinished() {
      usePendingInput(true);
      return null;
    }
    renderJourney(
      PARTIAL,
      "light",
      <>
        <ChangeAmbianceLink kind="ambiance" />
        <Unfinished />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Changer l'ambiance" }));
    expect(screen.getByRole("alert").textContent).toMatch(/n'est pas terminée/);
    expect(routerPush).not.toHaveBeenCalled();
  });

  it("is absent while T08 is not reopenable, and outside any journey", () => {
    renderJourney(AFTER_IDENTITY, "light", <ChangeAmbianceLink kind="ambiance" />);
    expect(screen.queryByRole("button", { name: "Changer l'ambiance" })).toBeNull();
    cleanup();
    render(<ChangeAmbianceLink kind="ambiance" />);
    expect(screen.queryByRole("button", { name: "Changer l'ambiance" })).toBeNull();
  });
});

describe("« Mon parcours » simplifié — rubriques repliables", () => {
  it("every rubrique is a closed block: a title and ONE status, its steps out of reach until opened", () => {
    renderWithRoute();
    openPanel();
    for (const title of ALL_BLOCKS) {
      expect(blockToggle(title).getAttribute("aria-expanded")).toBe("false");
    }
    expect(screen.queryByRole("button", { name: /^Modifier/ })).toBeNull();
    expect(blockToggle("Votre proche").textContent).toContain("Complétée");
    expect(blockToggle("La cérémonie").textContent).toContain("À compléter");
  });

  it("opening a block shows its steps with the existing « Revoir »; closing hides them again", () => {
    renderWithRoute();
    openPanel();
    openBlock("Votre proche");
    expect(blockToggle("Votre proche").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: "Modifier — Nom et dates" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Modifier — Le texte de l'annonce" })).toBeNull();
    openBlock("Votre proche");
    expect(screen.queryByRole("button", { name: "Modifier — Nom et dates" })).toBeNull();
  });

  it("a finished step does not repeat « Complétée » on screen — its ✓ says it, screen readers still hear it", () => {
    renderWithRoute();
    openPanel();
    openBlock("Votre proche");
    const row = document.querySelector('[data-screen="identity"]') as HTMLElement;
    const status = [...row.querySelectorAll("span")].find((el) => el.className.includes("srOnly") && el.textContent?.trim() === "Complétée") as HTMLElement;
    expect(status).toBeTruthy();
    expect(status.className).toMatch(/srOnly/);
    expect(row.textContent).toContain("✓");
  });
});

describe("« Gérer les rubriques visibles »", () => {
  const ENTRIES = [
    { sectionId: "deathNotice" as const, hidden: false, ready: true, archivable: true },
    { sectionId: "ceremony" as const, hidden: true, ready: true, archivable: true },
    { sectionId: "story" as const, hidden: false, ready: false, archivable: false },
    { sectionId: "gallery" as const, hidden: true, ready: true, archivable: false },
  ];

  function renderVisibility(save = vi.fn().mockResolvedValue(undefined), registry = createPreviewFlushRegistry()) {
    render(
      <PreviewFlushRegistryContext.Provider value={registry}>
        <RouteJourneyProvider
          language="fr"
          snapshot={resolveJourney(PARTIAL)}
          visibility={{ sections: ENTRIES, save }}
          builderPath="/builder/m-1"
        >
          <BuilderScreenNav />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
    openPanel();
    return save;
  }
  const manage = () => fireEvent.click(screen.getByRole("button", { name: "Gérer les rubriques visibles" }));
  const row = (id: string) => document.querySelector(`[data-visibility-section="${id}"]`) as HTMLElement;

  it("is a distinct entry of « Mon parcours », absent when the host does not provide it", () => {
    renderVisibility();
    expect(screen.getByRole("button", { name: "Gérer les rubriques visibles" })).toBeTruthy();
    cleanup();
    renderWithRoute();
    openPanel();
    expect(screen.queryByRole("button", { name: "Gérer les rubriques visibles" })).toBeNull();
  });

  it("lists the Hero as always visible, then each section with its state and one action", () => {
    renderVisibility();
    manage();
    expect(screen.getByRole("heading", { level: 2, name: "Rubriques visibles" })).toBeTruthy();
    expect(row("hero").textContent).toContain("Toujours visible");
    expect(row("hero").querySelector("button")).toBeNull();
    expect(row("deathNotice").textContent).toContain("Visible");
    expect(screen.getByRole("button", { name: "Masquer — L'annonce de décès" })).toBeTruthy();
    expect(row("ceremony").textContent).toContain("Masquée");
    expect(screen.getByRole("button", { name: "Réafficher — La cérémonie" })).toBeTruthy();
    expect(row("ceremony").textContent).toMatch(/lien discret/);
    expect(row("gallery").textContent).toMatch(/contenu est conservé/);
    expect(row("story").textContent).toMatch(/une fois complétée/);
  });

  it("« Masquer » drains the screen's autosave, saves (section, false), then refreshes the route", async () => {
    const registry = createPreviewFlushRegistry();
    const order: string[] = [];
    registry.register(async () => {
      order.push("flush");
    });
    const save = vi.fn().mockImplementation(async () => {
      order.push("save");
    });
    routerRefresh.mockImplementation(() => order.push("refresh"));
    renderVisibility(save, registry);
    manage();
    fireEvent.click(screen.getByRole("button", { name: "Masquer — L'annonce de décès" }));
    await waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith("deathNotice", false, 0);
    expect(order).toEqual(["flush", "save", "refresh"]);
    expect(routerPush).not.toHaveBeenCalled();
    routerRefresh.mockReset();
  });

  it("Offrandes symboliques (M3.1): one more row, masked and shown again like the others", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(
      <PreviewFlushRegistryContext.Provider value={createPreviewFlushRegistry()}>
        <RouteJourneyProvider
          language="fr"
          snapshot={resolveJourney(PARTIAL)}
          visibility={{
            sections: [...ENTRIES, { sectionId: "symbolicOfferings" as const, hidden: false, ready: true, archivable: false }],
            save,
          }}
          builderPath="/builder/m-1"
        >
          <BuilderScreenNav />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
    openPanel();
    manage();
    expect(row("symbolicOfferings").textContent).toContain("Les offrandes symboliques");
    expect(row("symbolicOfferings").textContent).toContain("Visible");
    fireEvent.click(screen.getByRole("button", { name: "Masquer — Les offrandes symboliques" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("symbolicOfferings", false, 0));
    routerRefresh.mockReset();
  });

  it("« Réafficher » saves (section, true)", async () => {
    const save = renderVisibility();
    manage();
    fireEvent.click(screen.getByRole("button", { name: "Réafficher — La cérémonie" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("ceremony", true, 0));
  });

  it("a declared conflict blocks visibility writes and never refreshes the route", async () => {
    const save = vi.fn();
    renderConflictedRoute({ visibility: { sections: ENTRIES, save } });
    openPanel();
    manage();
    const hide = screen.getByRole("button", { name: "Masquer — L'annonce de décès" });
    fireEvent.click(hide);

    await waitFor(() => expect(hide).toHaveProperty("disabled", false));
    expect(save).not.toHaveBeenCalled();
    expect(routerRefresh).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Télécharger mes modifications" })).toBeTruthy();
  });

  it("a failed save changes nothing and says so calmly", async () => {
    renderVisibility(vi.fn().mockRejectedValue(new Error("offline")));
    manage();
    fireEvent.click(screen.getByRole("button", { name: "Masquer — L'annonce de décès" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/n'a pas pu être enregistré/));
    expect(routerRefresh).not.toHaveBeenCalled();
  });

  it("« Retour à mon parcours » comes back to the blocks; a hidden section's block says « Masquée de l'hommage »", () => {
    renderVisibility();
    manage();
    fireEvent.click(screen.getByRole("button", { name: "Retour au sommaire" }));
    expect(screen.getByRole("heading", { level: 2, name: "Votre sommaire" })).toBeTruthy();
    expect(blockToggle("La cérémonie").textContent).toContain("Masquée de l'hommage");
    expect(blockToggle("Vos souvenirs en images").textContent).toContain("Masquée de l'hommage");
    expect(blockToggle("L'annonce de décès").textContent).not.toContain("Masquée de l'hommage");
  });

  it("is translated (en, es)", () => {
    for (const [language, label] of [
      ["en", "Manage visible sections"],
      ["es", "Gestionar las secciones visibles"],
    ] as const) {
      render(
        <RouteJourneyProvider
          language={language}
          snapshot={resolveJourney(PARTIAL)}
          visibility={{ sections: ENTRIES, save: vi.fn() }}
          builderPath="/builder/m-1"
        >
          <BuilderScreenNav />
        </RouteJourneyProvider>,
      );
      fireEvent.click(screen.getAllByRole("button")[0]);
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
      cleanup();
    }
  });
});

describe("recette Builder V1 — T08 opened from the Preview: the way back is the Preview", () => {
  function renderRevising(returnToPreview: boolean) {
    render(
      <PreviewFlushRegistryContext.Provider value={createPreviewFlushRegistry()}>
        <RouteJourneyProvider language="fr" snapshot={{ ...resolveJourney(PARTIAL, "reveal"), ambianceChoice: true }} builderPath="/builder/m-1" returnToPreview={returnToPreview}>
          <BuilderScreenNav />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
  }

  it("says where « Continuer » leads, and « Revenir à l'aperçu sans changer » goes back to it without any write", async () => {
    renderRevising(true);
    expect(screen.getByText("Votre choix est enregistré quand vous confirmez, puis l'aperçu s'ouvre à nouveau.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Revenir à l'aperçu sans changer" }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/builder/m-1?apercu=1"));
    expect(routerPush).not.toHaveBeenCalled();
  });

  it("a revision opened from « Mon parcours » keeps its notice and « Reprendre où j'en étais »", async () => {
    renderRevising(false);
    expect(screen.getByText(/vous ramène à cette rubrique/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reprendre où j'en étais" }));
    await waitFor(() => expect(routerReplace).toHaveBeenCalledWith("/builder/m-1"));
  });

  it.each([
    ["en", "Back to the preview without changes"],
    ["es", "Volver a la vista previa sin cambios"],
  ] as const)("%s: the way back is translated", (language, label) => {
    render(
      <PreviewFlushRegistryContext.Provider value={createPreviewFlushRegistry()}>
        <RouteJourneyProvider language={language} snapshot={resolveJourney(PARTIAL, "reveal")} builderPath="/builder/m-1" returnToPreview>
          <BuilderScreenNav />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
    expect(screen.getByRole("button", { name: label })).toBeTruthy();
  });
});

describe("Chef 03 / O03 — Traditions with repères not confirmed yet", () => {
  /** A00 = no, repères present, A09 resolved without a matching confirmation. */
  function unconfirmed(): MemorialContent {
    const no = commitA00(fullAnnouncementWithTraditions(), "no");
    if (!no.ok) throw new Error("fixture");
    return JSON.parse(
      JSON.stringify({ ...no.content, guidedFlow: { ...readGuidedFlowState(no.content), A09: { status: "completed" } } }),
    ) as MemorialContent;
  }
  function renderPanel(content: MemorialContent, language: "fr" | "en" | "es" = "fr") {
    render(
      <RouteJourneyProvider language={language} snapshot={resolveJourney(content)} builderPath="/builder/m-1">
        <BuilderScreenNav />
      </RouteJourneyProvider>,
    );
  }
  const row = () => document.querySelector('[data-screen="traditions"]') as HTMLElement;

  it("reads « À compléter », says why, and keeps « Revoir »", () => {
    renderPanel(unconfirmed());
    openPanel();
    openBlock("Traditions & repères");
    expect(row().dataset.status).toBe("toComplete");
    expect(row().textContent).toContain("À compléter");
    expect(row().textContent).toContain("Non incluse dans l'hommage tant que vous n'avez pas confirmé vos repères avec « Continuer ».");
    expect(within(row()).getByRole("button", { name: /Modifier/ })).toBeTruthy();
  });

  it("once confirmed: « Terminée », no note", () => {
    const confirmed = commitA09(unconfirmed());
    if (!confirmed.ok) throw new Error("fixture");
    renderPanel(confirmed.content);
    openPanel();
    openBlock("Traditions & repères");
    expect(row().dataset.status).toBe("done");
    expect(row().querySelector("[data-pending-confirmation]")).toBeNull();
  });

  it.each([
    ["en", /^Contents$/, "Not included in the tribute until you confirm your traditions with “Continue”."],
    ["es", /^Índice$/, "No se incluye en el homenaje hasta que confirme sus referencias con «Continuar»."],
  ] as const)("is translated (%s)", (language, entry, note) => {
    renderPanel(unconfirmed(), language);
    fireEvent.click(screen.getByRole("button", { name: entry }));
    expect(row().textContent).toContain(note);
  });
});

describe("Chef 03 / O04 — « Modifier mon choix », the ceremony « À décider », and locks after publication", () => {
  function withA00(content: MemorialContent, answer: "yes" | "no" | "later"): MemorialContent {
    const committed = commitA00(content, answer);
    if (!committed.ok) throw new Error("fixture");
    return committed.content;
  }
  function withA04(content: MemorialContent, answer: "yes" | "no" | "undecided"): MemorialContent {
    const committed = commitA04(content, answer);
    if (!committed.ok) throw new Error("fixture");
    return committed.content;
  }
  function renderPanel(
    content: MemorialContent,
    { language = "fr", locks = [] }: { language?: "fr" | "en" | "es"; locks?: readonly string[] } = {},
    registry = createPreviewFlushRegistry(),
  ) {
    render(
      <PreviewFlushRegistryContext.Provider value={registry}>
        <RouteJourneyProvider
          language={language}
          snapshot={resolveJourney(content, null, null, undefined, locks as never)}
          builderPath="/builder/m-1"
        >
          <BuilderScreenNav />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
  }
  const block = (title: string) => blockToggle(title).closest("li") as HTMLElement;

  it("A00 = no: « Non prévue », a clear note, and « Modifier mon choix » reopening A00 from this block", async () => {
    const persist = vi.fn();
    const registry = createPreviewFlushRegistry();
    registry.register(async () => persist());
    renderPanel(withA00(throughA03(), "no"), {}, registry);
    openPanel();
    openBlock("L'annonce de décès");
    const notice = block("L'annonce de décès");
    expect(notice.dataset.status).toBe("hidden");
    expect(notice.textContent).toContain("Non prévue");
    expect(notice.textContent).toContain("Aucune annonce de décès n'est prévue.");
    fireEvent.click(within(notice).getByRole("button", { name: "Modifier mon choix — L'annonce de décès" }));
    await waitFor(() =>
      expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=announcementChoice&rubrique=deathNotice"),
    );
    // Opening drains the current screen's autosave; it never writes an answer itself.
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("A00 = later: « À décider », its note, and the same « Modifier mon choix »", () => {
    renderPanel(withA00(throughA03(), "later"));
    openPanel();
    openBlock("L'annonce de décès");
    const notice = block("L'annonce de décès");
    expect(notice.dataset.status).toBe("deferred");
    expect(notice.textContent).toContain("À décider");
    expect(notice.textContent).toMatch(/Vous déciderez plus tard/);
    expect(within(notice).getByRole("button", { name: /Modifier mon choix/ })).toBeTruthy();
  });

  it("A00 = yes: no « Modifier mon choix » in the notice block (its steps are listed instead)", () => {
    renderPanel(withA00(throughA03(), "yes"));
    openPanel();
    openBlock("L'annonce de décès");
    expect(within(block("L'annonce de décès")).queryByRole("button", { name: /Modifier mon choix/ })).toBeNull();
    expect(block("L'annonce de décès").querySelector('[data-screen="announcementText"]')).not.toBeNull();
  });

  it("A04 = « Pas encore décidé »: the ceremony reads « À décider » with a note and « Modifier mon choix » (A04)", async () => {
    renderPanel(withA04(withA00(throughA03(), "yes"), "undecided"));
    openPanel();
    openBlock("La cérémonie");
    const ceremony = block("La cérémonie");
    expect(ceremony.dataset.status).toBe("deferred");
    expect(ceremony.textContent).toContain("Vous déciderez plus tard.");
    expect(ceremony.textContent).not.toContain("Non prévue");
    expect((ceremony.querySelector('[data-screen="ceremonyDateTime"]') as HTMLElement).dataset.status).toBe("deferred");
    expect(within(ceremony).getByRole("button", { name: "Modifier — Un moment est-il prévu ?" })).toBeTruthy();
    fireEvent.click(within(ceremony).getByRole("button", { name: "Modifier mon choix — La cérémonie" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=ceremonyMoment&rubrique=ceremony"));
  });

  it("A04 = « Non »: details « Non prévue », no note, no extra button — distinct from « Pas encore décidé »", () => {
    renderPanel(withA04(withA00(throughA03(), "yes"), "no"));
    openPanel();
    openBlock("La cérémonie");
    const ceremony = block("La cérémonie");
    expect(ceremony.dataset.status).toBe("done");
    expect((ceremony.querySelector('[data-screen="ceremonyDateTime"]') as HTMLElement).dataset.status).toBe("hidden");
    expect(within(ceremony).queryByRole("button", { name: /Modifier mon choix/ })).toBeNull();
    expect(ceremony.textContent).not.toContain("Vous déciderez plus tard");
  });

  it("after publication: identity, A00 and an unannounced ceremony stay locked", () => {
    renderPanel(withA00(fullAnnouncement(), "no"), { locks: lockedJourneyScreens({ status: "published" }) });
    openPanel();
    for (const title of ["Votre proche", "L'annonce de décès", "La cérémonie", "Traditions & repères", "Quelques mots sur la personne", "Vos souvenirs en images"]) {
      openBlock(title);
    }
    for (const id of ["identity", "announcementChoice", "ceremonyMoment", "ceremonyDateTime"]) {
      const row = document.querySelector(`[data-screen="${id}"]`) as HTMLElement;
      expect(within(row).queryByRole("button")).toBeNull();
      expect(row.querySelector('[data-icon="locked"]')).not.toBeNull();
      expect(row.textContent).toContain("Verrouillée");
    }
    // UX-C — the padlock is explained once per rubrique, in plain sight.
    for (const title of ["Votre proche", "La cérémonie"]) {
      const note = block(title).querySelectorAll("[data-locked-note]");
      expect(note).toHaveLength(1);
      expect(note[0].textContent).toBe("Les réponses marquées d'un cadenas ne peuvent plus être modifiées depuis la publication.");
    }
    expect(block("Traditions & repères").querySelector("[data-locked-note]")).toBeNull();
    // A00 locked: no « Modifier mon choix » that would end in a refused save.
    expect(within(block("L'annonce de décès")).queryByRole("button", { name: /Modifier mon choix/ })).toBeNull();
    for (const id of ["reveal", "traditions", "personSheet"]) {
      const row = document.querySelector(`[data-screen="${id}"]`) as HTMLElement;
      expect(within(row).getByRole("button", { name: /Modifier/ })).toBeTruthy();
    }
  });

  it("after publication: « Changer l'ambiance » opens the private T08 revision", async () => {
    render(
      <RouteJourneyProvider
        language="fr"
        snapshot={resolveJourney(fullAnnouncement(), null, null, undefined, lockedJourneyScreens({ status: "published" }))}
        builderPath="/builder/m-1"
      >
        <ChangeAmbianceLink kind="ambiance" />
      </RouteJourneyProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Changer l'ambiance" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=reveal&rubrique=person&apercu=1"));
  });

  it.each([
    ["en", /^Contents$/, "Change my choice", "No death announcement is planned.", "Answers marked with a padlock can no longer be changed since publication."],
    ["es", /^Índice$/, "Modificar mi elección", "No hay ningún anuncio de defunción previsto.", "Las respuestas marcadas con un candado ya no se pueden modificar desde la publicación."],
  ] as const)("is translated (%s)", (language, entry, change, note, locked) => {
    renderPanel(withA00(throughA03(), "no"), { language });
    fireEvent.click(screen.getByRole("button", { name: entry }));
    expect(screen.getAllByText(change).length).toBeGreaterThan(0);
    expect(document.body.textContent).toContain(note);
    cleanup();
    renderPanel(withA00(fullAnnouncement(), "no"), { language, locks: lockedJourneyScreens({ status: "published" }) });
    fireEvent.click(screen.getByRole("button", { name: entry }));
    expect(document.body.textContent).toContain(locked);
  });
});

describe("Chef 03 / O05 — « Reprendre mon parcours depuis le début »", () => {
  const DONE = (() => {
    const content = fullAnnouncement();
    return content;
  })();
  function StepDoneProbe() {
    const done = useStepDone();
    return (
      <button type="button" onClick={done}>
        step-done
      </button>
    );
  }
  function renderReview(
    snapshot: ReturnType<typeof resolveJourney>,
    language: "fr" | "en" | "es" = "fr",
    registry = createPreviewFlushRegistry(),
  ) {
    render(
      <PreviewFlushRegistryContext.Provider value={registry}>
        <RouteJourneyProvider language={language} snapshot={snapshot} builderPath="/builder/m-1">
          <FullReviewEntry />
          <BuilderScreenNav />
          <StepDoneProbe />
        </RouteJourneyProvider>
      </PreviewFlushRegistryContext.Provider>,
    );
  }

  it("on the resting screen: one explicit entry; it drains the autosave, then opens the review (a navigation, no write)", async () => {
    const order: string[] = [];
    const registry = createPreviewFlushRegistry();
    registry.register(async () => {
      order.push("flush");
    });
    routerPush.mockImplementation(() => order.push("push"));
    renderReview(resolveJourney(DONE), "fr", registry);
    fireEvent.click(screen.getByRole("button", { name: "Relire mon hommage" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?parcours=revue"));
    expect(order).toEqual(["flush", "push"]);
    routerPush.mockReset();
  });

  it("is absent while a screen is being revised, and outside any journey", () => {
    renderReview({ ...resolveJourney(DONE, "identity"), review: true });
    expect(screen.queryByRole("button", { name: "Relire mon hommage" })).toBeNull();
    cleanup();
    render(<FullReviewEntry />);
    expect(screen.queryByRole("button", { name: "Relire mon hommage" })).toBeNull();
  });

  it("during the review: the notice says so; a saved step goes on to the next one (?apres=)", async () => {
    renderReview({ ...resolveJourney(DONE, "phrase", null), review: true });
    expect(screen.getByText("Relecture")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "step-done" }));
    expect(routerPush).toHaveBeenCalledWith("/builder/m-1?parcours=revue&apres=phrase");
    expect(routerReplace).not.toHaveBeenCalled();
  });

  it("« Terminer la relecture » leaves the review for the normal route — nothing written", async () => {
    const persist = vi.fn();
    const registry = createPreviewFlushRegistry();
    registry.register(async () => persist());
    renderReview({ ...resolveJourney(DONE, "phrase", null), review: true }, "fr", registry);
    fireEvent.click(screen.getByRole("button", { name: "Terminer la relecture" }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1"));
    expect(persist).toHaveBeenCalledTimes(1); // the screen's own autosave drain, never a new answer
  });

  it("an unsaved answer is never lost: leaving the review asks first", async () => {
    const { usePendingInput } = await import("./pending-input");
    function Unfinished() {
      usePendingInput(true);
      return null;
    }
    render(
      <RouteJourneyProvider language="fr" snapshot={{ ...resolveJourney(DONE, "phrase", null), review: true }} builderPath="/builder/m-1">
        <Unfinished />
        <BuilderScreenNav />
      </RouteJourneyProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Terminer la relecture" }));
    expect(await screen.findByText(onScreen(translateFr("journey.pending")))).toBeTruthy();
    expect(routerPush).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "Reread my tribute", "End the review"],
    ["es", "Releer mi homenaje", "Terminar la revisión"],
  ] as const)("is translated (%s)", (language, start, finish) => {
    renderReview(resolveJourney(DONE), language);
    expect(screen.getByRole("button", { name: start })).toBeTruthy();
    cleanup();
    renderReview({ ...resolveJourney(DONE, "phrase", null), review: true }, language);
    expect(screen.getByRole("button", { name: finish })).toBeTruthy();
  });
});

describe("UX-C — where the family is, and the summary's lines", () => {
  const place = () => document.querySelector("[data-journey-place]") as HTMLElement;

  it("names the rubrique on every screen; modification and rereading are said, the normal path is not", () => {
    renderWithRoute();
    expect(place().textContent).toBe("L'annonce de décès");
    expect(place().dataset.journeyMode).toBe("create");
    cleanup();
    renderWithRoute("identity");
    expect(place().textContent).toBe("Votre procheModification");
  });

  it("names the rubrique as the summary does: the one opened, else the one listing the screen", () => {
    renderWithRoute("announcementChoice");
    expect(place().dataset.journeyPlace).toBe("person");
    cleanup();
    renderWithRoute("announcementChoice", undefined, "fr", "deathNotice");
    expect(place().dataset.journeyPlace).toBe("deathNotice");
  });

  it("the whole line of an answer opens it, says its state, and carries a pencil", async () => {
    renderWithRoute();
    openPanel();
    openBlock("Votre proche");
    const line = screen.getByRole("button", { name: "Modifier — Nom et dates" });
    expect(line.textContent).toContain("Nom et dates");
    expect(line.querySelector('[data-icon="edit"]')).not.toBeNull();
    expect(document.getElementById(line.getAttribute("aria-describedby")!)!.textContent).toContain("Complétée");
    fireEvent.click(line);
    await waitFor(() => expect(routerPush).toHaveBeenCalled());
  });
});
