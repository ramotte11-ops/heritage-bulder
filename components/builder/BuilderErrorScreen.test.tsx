// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Component, type ReactNode } from "react";

vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { BuilderErrorScreen } = await import("./BuilderErrorScreen");
const { BuilderDocument, useDocumentLanguage } = await import("./BuilderDocument");
const { PendingActionLabel } = await import("./PendingActionLabel");
const { PrimaryButton } = await import("./PrimaryButton");
const { metadata: builderMetadata } = await import("@/app/builder/layout");
const { metadata: createMetadata } = await import("@/app/creer/layout");

const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
beforeEach(() => {
  warn.mockClear();
  document.documentElement.lang = "en";
});
afterEach(cleanup);

function Speaks({ language }: { language: "fr" | "en" | "es" }) {
  useDocumentLanguage(language);
  return null;
}

/** What a page translator does: every text node moved into <font><font>. */
function translatePage(root: Node) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  while (walker.nextNode()) texts.push(walker.currentNode as Text);
  for (const text of texts) {
    const outer = document.createElement("font");
    const inner = outer.appendChild(document.createElement("font"));
    text.parentNode!.replaceChild(outer, text);
    inner.textContent = `[${text.data}]`;
  }
}

describe("L7-B — the document around the Builder", () => {
  it.each(["fr", "en", "es"] as const)("declares %s on <html>, and gives the previous value back", (language) => {
    const { unmount } = render(<Speaks language={language} />);
    expect(document.documentElement.lang).toBe(language);
    unmount();
    expect(document.documentElement.lang).toBe("en");
  });

  it("switches external translation off on both Builder routes, and only while they are shown", () => {
    const { container, unmount } = render(<BuilderDocument><p>Texte</p></BuilderDocument>);
    expect(container.firstElementChild?.getAttribute("translate")).toBe("no");
    expect(document.documentElement.getAttribute("translate")).toBe("no");
    unmount();
    expect(document.documentElement.hasAttribute("translate")).toBe(false);
    for (const metadata of [builderMetadata, createMetadata]) expect(metadata.other).toEqual({ google: "notranslate" });
  });
});

describe("L7-B — controls survive a page rewritten by a translator", () => {
  it.each([
    ["a bare label", (pending: boolean) => <button><PendingActionLabel pending={pending} pendingLabel="Un instant…">Voir l’aperçu</PendingActionLabel></button>],
    ["the primary button", (pending: boolean) => <PrimaryButton pending={pending} pendingLabel="Un instant…">Continuer</PrimaryButton>],
  ])("%s goes pending and back without a DOM error", (_name, view) => {
    const { container, rerender } = render(view(false));
    translatePage(container);
    rerender(view(true));
    expect(screen.getByRole("status").textContent).toBe("Un instant…");
    translatePage(container);
    rerender(view(false));
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.textContent).toMatch(/Voir l’aperçu|Continuer/);
  });
});

describe("L7-B — the HERITAGE error screen", () => {
  it.each([
    ["fr", "Reprenons ensemble", "Réessayer"],
    ["es", undefined, undefined],
    ["en", undefined, undefined],
  ] as const)("speaks the language last shown (%s) and offers a retry and a reload", (language, title, retryLabel) => {
    render(<Speaks language={language} />).unmount();
    const retry = vi.fn();
    const { container } = render(<BuilderErrorScreen error={new Error("nom de famille")} retry={retry} />);
    expect(container.querySelector("main")?.lang).toBe(language);
    if (title) expect(screen.getByRole("heading").textContent).toBe(title);
    const [again, reload] = screen.getAllByRole("button");
    if (retryLabel) expect(again.textContent).toContain(retryLabel);
    fireEvent.click(again);
    expect(retry).toHaveBeenCalledOnce();
    expect(reload.textContent).not.toBe("");
  });

  it("reports a digest only, never the error's message", () => {
    render(<BuilderErrorScreen error={Object.assign(new Error("Madeleine Arnaud"), { digest: "123" })} retry={() => {}} />);
    expect(warn.mock.calls).toEqual([["[HERITAGE] screen recovery:", "123"]]);
  });

  it("puts away an opening veil the failure left behind, which would cover both ways forward", () => {
    const veil = document.body.appendChild(document.createElement("div"));
    veil.setAttribute("data-preview-loading", "");
    render(<BuilderErrorScreen error={new Error("x")} retry={() => {}} />);
    expect(veil.style.display).toBe("none");
    veil.remove();
  });

  it("gives the screen back once the retry succeeds", () => {
    let broken = true;
    const Screen = () => { if (broken) throw new Error("x"); return <p>Mon hommage</p>; };
    class Boundary extends Component<{ children: ReactNode }, { error: unknown }> {
      state = { error: null as unknown };
      static getDerivedStateFromError(error: unknown) { return { error }; }
      render() {
        return this.state.error === null
          ? this.props.children
          : <BuilderErrorScreen error={this.state.error} retry={() => { broken = false; this.setState({ error: null }); }} />;
      }
    }
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Boundary><Screen /></Boundary>);
    fireEvent.click(screen.getAllByRole("button")[0]);
    expect(screen.getByText("Mon hommage")).toBeTruthy();
    quiet.mockRestore();
  });
});
