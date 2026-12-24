// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GuidedFlowPause } from "./GuidedFlowPause";
import { resolveJourney } from "@/lib/builder/guided-flow/journey";
import type { TributeStage } from "@/lib/builder/guided-flow/tribute-stage";
import type { MemorialContent } from "@/types/memorial";
import { JourneyContext, type JourneyNavigation } from "./journey/journey-context";
import { PreviewEntryContext, type PreviewEntryState } from "./preview/BuilderPreviewHost";

/**
 * QG 008 Lot 3 — the resting screen of the AUTHENTICATED Builder leads to
 * the private Preview (where « Publier » lives). The guest Builder and the
 * demo never pass `openPreview`: nothing changes for them.
 */

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-a", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-b", className: "" }),
  EB_Garamond: () => ({ variable: "--font-c", className: "" }),
  Playfair_Display: () => ({ variable: "--font-d", className: "" }),
  Inter: () => ({ variable: "--font-e", className: "" }),
}));

afterEach(cleanup);

const CTA = "Découvrir l'aperçu de mon hommage";

function entry(overrides: Partial<PreviewEntryState> = {}): PreviewEntryState {
  return { language: "fr", busy: false, unavailable: false, open: vi.fn(), registerButton: vi.fn(), ...overrides };
}

describe("GuidedFlowPause — openPreview (Lot 3)", () => {
  it("without openPreview (guest, demo): no Preview call-to-action, even inside a host", () => {
    render(
      <PreviewEntryContext.Provider value={entry()}>
        <GuidedFlowPause language="fr" progress={0.9} ownerSpace={false} />
      </PreviewEntryContext.Provider>,
    );
    expect(screen.queryByRole("button", { name: CTA })).toBeNull();
  });

  it("with openPreview inside a host: the call-to-action opens the Preview", () => {
    const state = entry();
    render(
      <PreviewEntryContext.Provider value={state}>
        <GuidedFlowPause language="fr" progress={0.9} openPreview />
      </PreviewEntryContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: CTA }));
    expect(state.open).toHaveBeenCalledOnce();
  });

  it("with openPreview but the Preview unavailable (no host value): nothing is rendered", () => {
    render(<GuidedFlowPause language="fr" progress={0.9} openPreview />);
    expect(screen.queryByRole("button", { name: CTA })).toBeNull();
  });

  it("while the Preview loads: the call-to-action is disabled and busy", () => {
    render(
      <PreviewEntryContext.Provider value={entry({ busy: true })}>
        <GuidedFlowPause language="fr" progress={0.9} openPreview />
      </PreviewEntryContext.Provider>,
    );
    const button = document.querySelector("[data-pause-preview]") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });
});

describe("GuidedFlowPause — UX-F, « Publier » at the end of the path", () => {
  const publishing = (stage: TributeStage | null, overrides: Partial<PreviewEntryState>, props: { ownerSpace?: boolean; openPreview?: boolean } = { openPreview: true }) => {
    const snapshot = { ...resolveJourney({} as MemorialContent), stage };
    render(
      <PreviewEntryContext.Provider value={entry(overrides)}>
        <JourneyContext.Provider value={{ language: "fr", snapshot, finishReview: vi.fn() } as unknown as JourneyNavigation}>
          <GuidedFlowPause language="fr" progress={1} {...props} />
        </JourneyContext.Provider>
      </PreviewEntryContext.Provider>,
    );
  };
  const action = () => document.querySelector<HTMLElement>("[data-pause-publish]");

  it.each([["finished", "Publier mon hommage"], ["publishedWithChanges", "Publier mes modifications"]] as const)("%s: « %s », first, without the Preview", (stage, label) => {
    const start = vi.fn();
    const open = vi.fn();
    publishing(stage, { publication: { start }, open });
    expect(action()!.textContent).toBe(label);
    expect(action()!.compareDocumentPosition(screen.getByRole("button", { name: CTA })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(action()!);
    expect(start).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it.each([["published", false], [null, false], ["finished", true]] as const)("stage %s, just published %s: nothing to publish", (stage, publishedNow) => {
    publishing(stage, { publication: { start: vi.fn() }, publishedNow });
    expect(action()).toBeNull();
    expect(screen.getByRole("button", { name: CTA })).toBeTruthy();
  });

  it("guest: a link to sign in, and nothing that publishes", () => {
    publishing("finished", { publication: { signedIn: false, signInHref: "/brouillon/sauvegarder?langue=fr" } }, { ownerSpace: false });
    expect(screen.getByRole("link", { name: "Me connecter pour publier" }).getAttribute("href")).toBe("/brouillon/sauvegarder?langue=fr");
    expect(screen.queryByRole("button", { name: CTA })).toBeNull();
  });
});

describe("GuidedFlowPause — Mission 04-G / L1.3: « Retour à mon espace »", () => {
  it("authenticated Builder: one link to /owner, with its label and no busy signal at rest", () => {
    render(<GuidedFlowPause language="fr" progress={0.9} />);
    const link = screen.getByRole("link", { name: "Retour à mon espace" });
    expect(link.getAttribute("href")).toBe("/owner");
    expect(link.querySelector("[role=status]")).toBeNull();
  });

  it("guest Builder: still no way to an owner space it does not have", () => {
    render(<GuidedFlowPause language="fr" progress={0.9} ownerSpace={false} />);
    expect(screen.queryByRole("link", { name: "Retour à mon espace" })).toBeNull();
  });
});
