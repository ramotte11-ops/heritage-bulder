// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * Mission 044 — contract tests for the combined "Quelques mots sur la
 * personne" sheet (A10 + A11 + A12 as ONE Builder screen). Replaces
 * PersonWordsStep.test.tsx (Mission 043's own A10-only tests). Same
 * discipline as TraditionsStep.test.tsx/DeathNoticePrecisionsStep.test.tsx:
 * STATE and RENDER CONTRACTS. Every `text` fixture below is deliberately
 * fictional — never real family content.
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

const { PersonSheetStep } = await import("./PersonSheetStep");

afterEach(cleanup);

const CONTENT = {
  hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: null },
  guidedFlow: { A01: { status: "completed" }, A04: { status: "completed", answer: "no" }, A09: { status: "skipped" } },
  personWords: { text: null },
  lovedThings: { text: null },
  legacy: { text: null },
};

function baseProps(overrides: Partial<Parameters<typeof PersonSheetStep>[0]> = {}) {
  return {
    language: "fr" as const,
    content: CONTENT,
    persist: vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" }),
    ...overrides,
  } as Parameters<typeof PersonSheetStep>[0];
}

beforeEach(() => {
  routerRefresh.mockClear();
});

describe("PersonSheetStep — rendering", () => {
  it("shows the shared title and all three questions/helpers", () => {
    render(<PersonSheetStep {...baseProps()} />);

    expect(screen.getByText("Quelques mots sur la personne")).toBeTruthy();
    expect(screen.getByText("Comment aimeriez-vous présenter la personne qu'elle était ?")).toBeTruthy();
    expect(screen.getByText(/Quelques phrases suffisent/)).toBeTruthy();
    expect(screen.getByText("Qu'est-ce qu'elle aimait particulièrement ?")).toBeTruthy();
    expect(screen.getByText(/Une passion, un lieu, une musique/)).toBeTruthy();
    expect(screen.getByText("Qu'est-ce qu'elle laisse derrière elle ?")).toBeTruthy();
    expect(screen.getByText(/Une valeur, une expression, un geste/)).toBeTruthy();
  });

  it("accepts local Hero progress without changing the authenticated default", () => {
    const defaultView = render(<PersonSheetStep {...baseProps()} />);
    const defaultWidth = defaultView.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style");
    defaultView.unmount();

    const localView = render(<PersonSheetStep {...baseProps({ progress: 0.375 })} />);
    expect(localView.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain("37.5%");
    expect(defaultWidth).not.toBeNull();
    expect(defaultWidth).not.toContain("37.5%");
  });

  it("Continue starts disabled — nothing has been entered in any of the three fields", () => {
    render(<PersonSheetStep {...baseProps()} />);
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", true);
  });

  it("Passer cette étape is always available", () => {
    render(<PersonSheetStep {...baseProps()} />);
    expect(screen.getByRole("button", { name: "Passer cette étape" })).toHaveProperty("disabled", false);
  });

  it("seeds all three fields with their already-confirmed texts", () => {
    const content = {
      ...CONTENT,
      personWords: { text: "Elle avait toujours le mot pour rire." },
      lovedThings: { text: "Les dimanches en famille." },
      legacy: { text: "Toujours dire merci." },
    };
    render(<PersonSheetStep {...baseProps({ content })} />);

    const a10 = screen.getByLabelText("Comment aimeriez-vous présenter la personne qu'elle était ?") as HTMLTextAreaElement;
    const a11 = screen.getByLabelText("Qu'est-ce qu'elle aimait particulièrement ?") as HTMLTextAreaElement;
    const a12 = screen.getByLabelText("Qu'est-ce qu'elle laisse derrière elle ?") as HTMLTextAreaElement;
    expect(a10.value).toBe("Elle avait toujours le mot pour rire.");
    expect(a11.value).toBe("Les dimanches en famille.");
    expect(a12.value).toBe("Toujours dire merci.");
    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", false);
  });

  it("shows the data-unavailable notice instead of the form when any stored matière is corrupted", () => {
    const content = { ...CONTENT, personWords: { text: "x", title: "y" } };
    render(<PersonSheetStep {...baseProps({ content: content as never })} />);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Quelques mots sur la personne")).toBeNull();
  });
});

describe("PersonSheetStep — saisie", () => {
  it("typing in any single field enables Continue", () => {
    render(<PersonSheetStep {...baseProps()} />);

    fireEvent.change(screen.getByLabelText("Qu'est-ce qu'elle aimait particulièrement ?"), {
      target: { value: "Les longues promenades." },
    });

    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", false);
  });

  it("clearing every field back to blank disables Continue again", () => {
    const content = { ...CONTENT, personWords: { text: "Un texte déjà confirmé." } };
    render(<PersonSheetStep {...baseProps({ content })} />);

    fireEvent.change(screen.getByLabelText("Comment aimeriez-vous présenter la personne qu'elle était ?"), {
      target: { value: "   " },
    });

    expect(screen.getByRole("button", { name: /continuer/i })).toHaveProperty("disabled", true);
  });
});

describe("PersonSheetStep — passer → les trois skipped, rien inventé", () => {
  it("clicking Passer cette étape with nothing entered marks A10/A11/A12 skipped, none of the three matières touched", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<PersonSheetStep {...baseProps({ persist })} />);

    fireEvent.click(screen.getByRole("button", { name: "Passer cette étape" }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    const persistedContent = persist.mock.calls.at(-1)?.[0];
    expect(persistedContent.guidedFlow.A10).toEqual({ status: "skipped" });
    expect(persistedContent.guidedFlow.A11).toEqual({ status: "skipped" });
    expect(persistedContent.guidedFlow.A12).toEqual({ status: "skipped" });
    expect(persistedContent.personWords.text).toBe(null);
    expect(persistedContent.lovedThings.text).toBe(null);
    expect(persistedContent.legacy.text).toBe(null);
  });

  it("texts already typed are never « passed »; once erased on purpose, the step can be", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<PersonSheetStep {...baseProps({ persist })} />);
    const field = () => screen.getByLabelText("Qu'est-ce qu'elle laisse derrière elle ?") as HTMLTextAreaElement;

    fireEvent.change(field(), { target: { value: "Brouillon A12." } });
    expect(screen.queryByRole("button", { name: "Passer cette étape" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Effacer cette réponse" }));
    fireEvent.click(screen.getByRole("button", { name: "Effacer" }));
    expect(field().value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Passer cette étape" }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(persist.mock.calls.at(-1)?.[0].guidedFlow.A12).toEqual({ status: "skipped" });
  });
});

describe("PersonSheetStep — continue avec un ou plusieurs textes → completed", () => {
  it("Continue commits only the filled matières as completed, the rest as skipped", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<PersonSheetStep {...baseProps({ persist })} />);

    fireEvent.change(screen.getByLabelText("Qu'est-ce qu'elle aimait particulièrement ?"), {
      target: { value: "Les dimanches en famille." },
    });
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    const persistedContent = persist.mock.calls.at(-1)?.[0];
    expect(persistedContent.guidedFlow.A10).toEqual({ status: "skipped" });
    expect(persistedContent.guidedFlow.A11).toEqual({ status: "completed" });
    expect(persistedContent.guidedFlow.A12).toEqual({ status: "skipped" });
    expect(persistedContent.lovedThings.text).toBe("Les dimanches en famille.");
  });

  it("Continue commits all three as completed when all three are filled", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<PersonSheetStep {...baseProps({ persist })} />);

    fireEvent.change(screen.getByLabelText("Comment aimeriez-vous présenter la personne qu'elle était ?"), {
      target: { value: "Texte A10." },
    });
    fireEvent.change(screen.getByLabelText("Qu'est-ce qu'elle aimait particulièrement ?"), {
      target: { value: "Texte A11." },
    });
    fireEvent.change(screen.getByLabelText("Qu'est-ce qu'elle laisse derrière elle ?"), {
      target: { value: "Texte A12." },
    });
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    const persistedContent = persist.mock.calls.at(-1)?.[0];
    expect(persistedContent.guidedFlow.A10).toEqual({ status: "completed" });
    expect(persistedContent.guidedFlow.A11).toEqual({ status: "completed" });
    expect(persistedContent.guidedFlow.A12).toEqual({ status: "completed" });
  });

  it("persist échoue → incomplete: shows an error, never refreshes", async () => {
    const persist = vi.fn().mockRejectedValue(new Error("network down"));
    render(<PersonSheetStep {...baseProps({ persist })} />);

    fireEvent.change(screen.getByLabelText("Comment aimeriez-vous présenter la personne qu'elle était ?"), {
      target: { value: "Un texte de famille." },
    });
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(screen.getByText(/une erreur est survenue/i)).toBeTruthy());
    expect(routerRefresh).not.toHaveBeenCalled();
  });
});

describe("PersonSheetStep — 3 000 caractères par chapitre (13-B.06)", () => {
  const field = (id: string) => document.getElementById(id) as HTMLTextAreaElement;
  const count = (id: string) => document.getElementById(`${id}-count`)!.textContent!.replace(/\s/g, " ");
  const type = (id: string, value: string) => fireEvent.change(field(id), { target: { value } });
  const next = () => screen.getByRole("button", { name: /continuer/i }) as HTMLButtonElement;
  const text = (length: number) => `L’été, à l’aube.\n\n🌿${"é".repeat(length)}`.slice(0, length + 1);
  const saved = () => vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });

  it.each([
    ["fr", "0 / 3 000 caractères", "Lire la suite"],
    ["en", "0 / 3,000 characters", "Continue reading"],
    ["es", "0 / 3.000 caracteres", "Seguir leyendo"],
  ] as const)("%s : un compteur par chapitre, et une seule phrase sur les textes longs", (language, counter, more) => {
    const { container } = render(<PersonSheetStep {...baseProps({ language })} />);
    for (const id of ["person-sheet-a10", "person-sheet-a11", "person-sheet-a12"]) {
      expect(count(id)).toBe(counter);
      expect(field(id).getAttribute("aria-describedby")).toBe(`${id}-helper ${id}-count`);
      // Rien n'est coupé en silence par le navigateur.
      expect(field(id).maxLength).toBe(-1);
    }
    expect(container.textContent!.split(more)).toHaveLength(2);
    expect(container.textContent).not.toMatch(/240/);
  });

  it("trois chapitres de 3 000 caractères sont enregistrés à l'identique", async () => {
    const persist = saved();
    render(<PersonSheetStep {...baseProps({ persist })} />);
    const whole = text(3000);
    expect(Array.from(whole)).toHaveLength(3000);
    for (const id of ["person-sheet-a10", "person-sheet-a11", "person-sheet-a12"]) type(id, whole);
    expect(count("person-sheet-a11")).toBe("3 000 / 3 000 caractères");
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(next());
    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(persist.mock.calls.at(-1)?.[0]).toMatchObject({ personWords: { text: whole }, lovedThings: { text: whole }, legacy: { text: whole } });
  });

  it("3 001 : le texte reste à l'écran, l'excédent est dit, rien n'est enregistré avant qu'il soit raccourci", async () => {
    const persist = saved();
    render(<PersonSheetStep {...baseProps({ persist })} />);
    const over = text(3001);
    type("person-sheet-a10", over);
    expect(field("person-sheet-a10").value).toBe(over);
    expect(field("person-sheet-a10").getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent!.replace(/\s/g, " ")).toBe(
      "Ce texte dépasse 3 000 caractères. Raccourcissez-le de 1 pour qu’il soit enregistré.",
    );
    expect(next().disabled).toBe(true);
    // Jamais « Passer » devant un texte qui n'est pas enregistré.
    expect(screen.queryByRole("button", { name: /Passer cette étape/ })).toBeNull();
    fireEvent.submit(document.querySelector("form")!);
    expect(persist).not.toHaveBeenCalled();
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);

    type("person-sheet-a10", text(3000));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(next());
    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(persist.mock.calls.at(-1)?.[0].personWords.text).toBe(text(3000));
  });

  it("un texte plus long, écrit avant la limite, s'affiche entier et n'est jamais réécrit à l'ouverture ; il peut raccourcir", async () => {
    const persist = saved();
    const before = text(4000);
    render(<PersonSheetStep {...baseProps({ content: { ...CONTENT, legacy: { text: before } } as never, persist })} />);
    expect(field("person-sheet-a12").value).toBe(before);
    expect(screen.queryByRole("alert")).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(persist).not.toHaveBeenCalled();
    type("person-sheet-a12", `${before} Encore.`);
    expect(screen.getByRole("alert")).toBeTruthy();
    type("person-sheet-a12", text(3900));
    expect(screen.queryByRole("alert")).toBeNull();
    type("person-sheet-a10", "Un autre chapitre.");
    fireEvent.click(next());
    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(persist.mock.calls.at(-1)?.[0]).toMatchObject({ legacy: { text: text(3900) }, personWords: { text: "Un autre chapitre." } });
  });
});
