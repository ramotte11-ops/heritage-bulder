// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { traditionsConfirmationAnswer } from "@/lib/builder/guided-flow/traditions-step";
import type { TraditionSuggestion } from "@/config/tradition-suggestions";

/**
 * Mission 042 — contract tests for A09 (Traditions & repères). Same
 * discipline as DeathNoticePrecisionsStep.test.tsx: STATE and RENDER
 * CONTRACTS. Fixtures used below (suggestion ids/texts) are deliberately
 * fictional — never a real tradition's name or content (mission brief
 * section 6).
 */

const { useRouter, routerRefresh } = vi.hoisted(() => {
  const refresh = vi.fn();
  return { routerRefresh: refresh, useRouter: vi.fn(() => ({ refresh })) };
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

const FIXTURE_SUGGESTION: TraditionSuggestion = {
  id: "fixture:lantern",
  labels: { en: "Fixture suggestion", fr: "Suggestion fictive", es: "Sugerencia ficticia" },
  texts: {
    en: "Fixture suggestion text.",
    fr: "Texte de suggestion fictif.",
    es: "Texto de sugerencia ficticio.",
  },
};

const { resolveAvailableTraditionSuggestions } = vi.hoisted(() => ({
  resolveAvailableTraditionSuggestions: vi.fn((): TraditionSuggestion[] => []),
}));
vi.mock("@/config/tradition-suggestions", () => ({ resolveAvailableTraditionSuggestions }));

const { TraditionsStep } = await import("./TraditionsStep");
const { JourneyContext } = await import("./journey/journey-context");
const { resolveJourney } = await import("@/lib/builder/guided-flow/journey");

afterEach(cleanup);

const CONTENT = {
  hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: null },
  guidedFlow: { A01: { status: "completed" }, A04: { status: "completed", answer: "no" } },
  traditions: { entries: [] },
};

function baseProps(overrides: Partial<Parameters<typeof TraditionsStep>[0]> = {}) {
  return {
    language: "fr" as const,
    content: CONTENT,
    skin: "intemporel" as const,
    persist: vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" }),
    ...overrides,
  } as Parameters<typeof TraditionsStep>[0];
}

beforeEach(() => {
  routerRefresh.mockClear();
  resolveAvailableTraditionSuggestions.mockReset();
  resolveAvailableTraditionSuggestions.mockReturnValue([]);
});

describe("TraditionsStep — rendering: catalogue vide", () => {
  it("shows the title/subtitle and no suggestion section when the catalog is empty", () => {
    render(<TraditionsStep {...baseProps()} />);

    expect(screen.getByText("Traditions & repères")).toBeTruthy();
    expect(
      screen.getByText("Souhaitez-vous partager une tradition, une pratique ou une consigne particulière avec les proches ?"),
    ).toBeTruthy();
    expect(screen.queryByText("Quelques suggestions")).toBeNull();
  });

  it("Continue starts disabled — nothing has been added yet", () => {
    render(<TraditionsStep {...baseProps()} />);
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", true);
  });

  it("Passer cette étape is always available", () => {
    render(<TraditionsStep {...baseProps()} />);
    expect(screen.getByRole("button", { name: "Passer cette étape" })).toHaveProperty("disabled", false);
  });

  it("shows the data-unavailable notice instead of the form when the stored Traditions list is corrupted", () => {
    const content = { ...CONTENT, traditions: { entries: "garbage" } };
    render(<TraditionsStep {...baseProps({ content: content as never })} />);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Traditions & repères")).toBeNull();
  });

  it("accepts guest Hero progress and Intemporel without changing the authenticated defaults", () => {
    const { container, rerender } = render(<TraditionsStep {...baseProps()} progress={0.73} />);
    expect(container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style")).toContain("73%");
    expect(resolveAvailableTraditionSuggestions).toHaveBeenLastCalledWith({ skin: "intemporel" });

    rerender(<TraditionsStep {...baseProps()} />);
    expect(container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style")).not.toContain("73%");
  });
});

describe("TraditionsStep — repère personnalisé", () => {
  it("the composer is closed by default — one action at a time", () => {
    render(<TraditionsStep {...baseProps()} />);
    expect(screen.queryByLabelText("Votre texte")).toBeNull();
    expect(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ })).toBeTruthy();
  });

  it("opens the composer, types text, and confirms — entry appears, Continue enables", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<TraditionsStep {...baseProps({ persist })} />);

    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    fireEvent.change(screen.getByLabelText("Votre texte"), {
      target: { value: "Nous souhaitons que chacun porte une touche de bleu." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    expect(screen.getByText("Nous souhaitons que chacun porte une touche de bleu.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", false);
    // The composer closes and never leaves a stray draft field behind.
    expect(screen.queryByLabelText("Votre texte")).toBeNull();
  });

  it("Annuler discards the draft without ever adding an entry", () => {
    render(<TraditionsStep {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Un brouillon jamais confirmé." } });
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));

    expect(screen.queryByText("Un brouillon jamais confirmé.")).toBeNull();
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", true);
  });

  it("the confirm action stays disabled while the draft text is blank", () => {
    render(<TraditionsStep {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    expect(screen.getByRole("button", { name: "Ajouter" })).toHaveProperty("disabled", true);
  });
});

describe("TraditionsStep — suggestions: jamais présélectionnées", () => {
  it("shows a suggestion card with its own explicit add action, never pre-added", () => {
    resolveAvailableTraditionSuggestions.mockReturnValue([FIXTURE_SUGGESTION]);
    render(<TraditionsStep {...baseProps()} />);

    expect(screen.getByText("Quelques suggestions")).toBeTruthy();
    expect(screen.getByText("Suggestion fictive")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ajouter cette suggestion" })).toBeTruthy();
    // No entry exists yet — merely showing the card confirms nothing.
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", true);
  });

  it("picking a suggestion opens the SAME editable composer, pre-filled — never an immediate silent add", () => {
    resolveAvailableTraditionSuggestions.mockReturnValue([FIXTURE_SUGGESTION]);
    render(<TraditionsStep {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: "Ajouter cette suggestion" }));

    const textField = screen.getByLabelText("Votre texte") as HTMLTextAreaElement;
    expect(textField.value).toBe("Texte de suggestion fictif.");
    // Still not confirmed — Continue stays disabled until "Ajouter".
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", true);
  });

  it("the family can edit the suggestion's text before confirming it", () => {
    resolveAvailableTraditionSuggestions.mockReturnValue([FIXTURE_SUGGESTION]);
    render(<TraditionsStep {...baseProps()} />);

    fireEvent.click(screen.getByRole("button", { name: "Ajouter cette suggestion" }));
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Texte modifié par la famille." } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));

    expect(screen.getByText("Texte modifié par la famille.")).toBeTruthy();
    expect(screen.queryByText("Texte de suggestion fictif.")).toBeNull();
  });
});

describe("TraditionsStep — modification / suppression", () => {
  const CONTENT_WITH_ENTRY = {
    ...CONTENT,
    traditions: {
      entries: [
        { id: "e1", origin: "custom" as const, suggestionId: null, title: "Premier", text: "Texte initial." },
      ],
    },
  };

  it("renders an already-confirmed entry with Modifier/Supprimer controls", () => {
    render(<TraditionsStep {...baseProps({ content: CONTENT_WITH_ENTRY })} />);

    expect(screen.getByText("Premier")).toBeTruthy();
    expect(screen.getByText("Texte initial.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Modifier" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Supprimer" })).toBeTruthy();
  });

  it("Modifier opens an inline edit, Enregistrer confirms the change", () => {
    render(<TraditionsStep {...baseProps({ content: CONTENT_WITH_ENTRY })} />);

    fireEvent.click(screen.getByRole("button", { name: "Modifier" }));
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Texte corrigé." } });
    fireEvent.click(screen.getByRole("button", { name: "Enregistrer" }));

    expect(screen.getByText("Texte corrigé.")).toBeTruthy();
    expect(screen.queryByText("Texte initial.")).toBeNull();
  });

  it("Supprimer removes the entry immediately", () => {
    render(<TraditionsStep {...baseProps({ content: CONTENT_WITH_ENTRY })} />);

    fireEvent.click(screen.getByRole("button", { name: "Supprimer" }));

    expect(screen.queryByText("Texte initial.")).toBeNull();
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", true);
  });
});

describe("TraditionsStep — passer → skipped, rien inventé", () => {
  it("clicking Passer cette étape with nothing entered marks A09 skipped, traditions untouched", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<TraditionsStep {...baseProps({ persist })} />);

    fireEvent.click(screen.getByRole("button", { name: "Passer cette étape" }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    const persistedContent = persist.mock.calls.at(-1)?.[0];
    expect(persistedContent.guidedFlow.A09).toEqual({ status: "skipped" });
    expect(persistedContent.traditions.entries).toEqual([]);
  });

  it("an already confirmed entry leaves no « Passer »: the step continues, the entry stays", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    const entry = {
      id: "entry-stable",
      origin: "custom" as const,
      suggestionId: null,
      title: null,
      text: "Repère conservé",
    };
    render(<TraditionsStep {...baseProps({
      persist,
      content: { ...CONTENT, traditions: { entries: [entry] } },
    })} />);

    expect(screen.queryByRole("button", { name: "Passer cette étape" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    const persistedContent = persist.mock.calls.at(-1)?.[0];
    expect(persistedContent.guidedFlow.A09).toMatchObject({ status: "completed" });
    expect(persistedContent.traditions.entries).toEqual([entry]);
  });
});

describe("TraditionsStep — continue avec un repère → completed", () => {
  it("Continue commits A09 as completed once an entry has been confirmed", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<TraditionsStep {...baseProps({ persist })} />);

    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Un texte de famille." } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    const persistedContent = persist.mock.calls.at(-1)?.[0];
    // Chef 03 / O03 — « Continuer » is the explicit confirmation (independence marker).
    expect(persistedContent.guidedFlow.A09).toEqual({
      status: "completed",
      answer: traditionsConfirmationAnswer(persistedContent),
    });
    expect(persistedContent.guidedFlow.A09.answer).toMatch(/^independent:[0-9a-f]{8}$/);
    expect(persistedContent.traditions.entries).toHaveLength(1);
    expect(persistedContent.traditions.entries[0].text).toBe("Un texte de famille.");
  });

  it("persist échoue → incomplete: shows an error, never refreshes", async () => {
    const persist = vi.fn().mockRejectedValue(new Error("network down"));
    render(<TraditionsStep {...baseProps({ persist })} />);

    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Un texte de famille." } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(screen.getByText(/une erreur est survenue/i)).toBeTruthy());
    expect(routerRefresh).not.toHaveBeenCalled();
  });
});

describe("TraditionsStep — B03: a repère being written is reported, never silently dropped", () => {
  it("reports pending input while the composer holds text, and stops once it is added or cancelled", async () => {
    const { createPendingInputRegistry, PendingInputRegistryContext } = await import("./journey/pending-input");
    const registry = createPendingInputRegistry();
    render(
      <PendingInputRegistryContext.Provider value={registry}>
        <TraditionsStep {...baseProps()} />
      </PendingInputRegistryContext.Provider>,
    );

    expect(registry.hasPending()).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    expect(registry.hasPending()).toBe(false); // an empty composer holds nothing
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Un repère pas encore ajouté." } });
    expect(registry.hasPending()).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    expect(registry.hasPending()).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Un autre." } });
    expect(registry.hasPending()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(registry.hasPending()).toBe(false);
  });
});

describe("Chef 03 / O05 — the full review never renews the confirmation by itself", () => {
  const ENTRY = { id: "entry-review", origin: "custom" as const, suggestionId: null, title: null, text: "Repère relu" };
  /** A00 = no, A09 resolved: confirmed (fingerprint) or not. */
  function reviewed(a09: Record<string, unknown>) {
    const base = {
      ...CONTENT,
      traditions: { entries: [ENTRY] },
      guidedFlow: { ...CONTENT.guidedFlow, A00: { status: "completed", answer: "no" } },
    };
    return { ...base, guidedFlow: { ...base.guidedFlow, A09: a09 } };
  }
  const confirmedAnswer = traditionsConfirmationAnswer(reviewed({ status: "skipped" }) as never)!;

  function renderInReview(content: Record<string, unknown>, persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" })) {
    const finishStep = vi.fn();
    const journey = {
      language: "fr",
      snapshot: { ...resolveJourney(content as never, "traditions", null), review: true },
      skinVariant: null,
      openScreen: vi.fn(),
      resume: vi.fn(),
      finishReview: vi.fn(),
      finishStep,
      hasPendingInput: () => false,
      backNavigationFailed: false,
    };
    render(
      <JourneyContext.Provider value={journey as never}>
        <TraditionsStep {...baseProps({ content: content as never, persist })} />
      </JourneyContext.Provider>,
    );
    return { persist, finishStep };
  }

  it("confirmed, unchanged: « Continuer » goes on WITHOUT writing — the confirmation stays exactly as it was", async () => {
    const { persist, finishStep } = renderInReview(reviewed({ status: "completed", answer: confirmedAnswer }));
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));
    await vi.waitFor(() => expect(finishStep).toHaveBeenCalled());
    expect(persist).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Confirmer mes repères pour l'hommage" })).toBeNull();
  });

  it("not confirmed (old draft), unchanged: « Continuer » writes nothing and confirms nothing; the explicit confirmation is offered", async () => {
    const { persist, finishStep } = renderInReview(reviewed({ status: "skipped" }));
    expect(screen.getByText("Non incluse dans l'hommage tant que vous n'avez pas confirmé vos repères avec « Continuer ».")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^continuer$/i }));
    await vi.waitFor(() => expect(finishStep).toHaveBeenCalled());
    expect(persist).not.toHaveBeenCalled();
  });

  it("the explicit « Confirmer mes repères pour l'hommage » is the only way to confirm them during the review", async () => {
    const { persist, finishStep } = renderInReview(reviewed({ status: "skipped" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer mes repères pour l'hommage" }));
    await vi.waitFor(() => expect(finishStep).toHaveBeenCalled());
    const saved = persist.mock.calls.at(-1)?.[0];
    expect(saved.guidedFlow.A09).toEqual({ status: "completed", answer: confirmedAnswer });
    expect(saved.traditions.entries).toEqual([ENTRY]);
  });

  it("a repère changed during the review: « Continuer » is the explicit confirmation of the new version", async () => {
    const { persist, finishStep } = renderInReview(reviewed({ status: "completed", answer: confirmedAnswer }));
    fireEvent.click(screen.getByRole("button", { name: /Ajouter un repère personnalisé/ }));
    fireEvent.change(screen.getByLabelText("Votre texte"), { target: { value: "Un repère ajouté pendant la relecture." } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter" }));
    fireEvent.click(screen.getByRole("button", { name: /^continuer$/i }));
    await vi.waitFor(() => expect(finishStep).toHaveBeenCalled());
    const saved = persist.mock.calls.at(-1)?.[0];
    expect(saved.traditions.entries).toHaveLength(2);
    expect(saved.guidedFlow.A09.answer).toBe(traditionsConfirmationAnswer(saved));
    expect(saved.guidedFlow.A09.answer).not.toBe(confirmedAnswer);
  });

  it("outside the review, « Continuer » keeps its meaning: it confirms", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<TraditionsStep {...baseProps({ content: reviewed({ status: "skipped" }) as never, persist })} />);
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));
    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(persist.mock.calls.at(-1)?.[0].guidedFlow.A09).toEqual({ status: "completed", answer: confirmedAnswer });
  });
});

