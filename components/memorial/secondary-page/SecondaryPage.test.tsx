// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useRef } from "react";
import { SecondaryPage } from "./SecondaryPage";

afterEach(cleanup);

function Host({ open, onBack = () => {} }: { open: boolean; onBack?: () => void }) {
  const anchor = useRef<HTMLDivElement>(null);
  return (
    <div ref={anchor} style={{ ["--font-heritage-hero-script" as string]: "'Belle'" }} data-anchor="">
      {open ? (
        <SecondaryPage tone="dark" backLabel="Retour à l'hommage" onBack={onBack} anchor={anchor} data={{ "data-test-page": "" }}>
          <p data-album-content="">Album</p>
        </SecondaryPage>
      ) : null}
    </div>
  );
}

/** 13-L6 R03/R04/R05 — la page secondaire d'un hommage. */
describe("SecondaryPage", () => {
  it("s'ouvre hors de la pile (enfant de <body>), fige l'hommage, rend l'arrière-plan inerte", () => {
    const { container } = render(<Host open />);
    const page = document.querySelector<HTMLElement>("[data-test-page]")!;
    expect(page.parentElement).toBe(document.body);
    expect(container.contains(page)).toBe(false);
    expect(page.dataset.secondaryPage).toBe("dark");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.hasAttribute("data-secondary-page-open")).toBe(true);
    expect(container.hasAttribute("inert")).toBe(true);
    expect(page.hasAttribute("inert")).toBe(false);
  });

  it("07-MUSIQUE — la commande de la musique reste utilisable au-dessus de la page", () => {
    const place = document.createElement("div");
    place.setAttribute("data-memorial-music-place", "");
    document.body.prepend(place);
    const { rerender } = render(<Host open />);
    expect(place.hasAttribute("inert")).toBe(false);
    rerender(<Host open={false} />);
    place.remove();
  });

  it("« Retour à l'hommage » est un vrai bouton, visible au-dessus du contenu, sans bande", () => {
    const onBack = vi.fn();
    render(<Host open onBack={onBack} />);
    const back = document.querySelector<HTMLButtonElement>("[data-secondary-page-back]")!;
    expect(back.tagName).toBe("BUTTON");
    expect(back.type).toBe("button");
    expect(back.textContent).toBe("Retour à l'hommage");
    expect(back.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("recopie les variables de police de la rubrique d'origine (la page sort de l'arbre next/font)", () => {
    // jsdom ne calcule pas les propriétés personnalisées héritées : le navigateur, si.
    const real = window.getComputedStyle;
    const fake = (el: Element) => {
      const cs = real(el);
      if (!(el as HTMLElement).hasAttribute?.("data-anchor")) return cs;
      return { getPropertyValue: (name: string) => (name === "--font-heritage-hero-script" ? "'Belle'" : "") } as unknown as CSSStyleDeclaration;
    };
    const spies = [vi.spyOn(window, "getComputedStyle").mockImplementation(fake), vi.spyOn(globalThis, "getComputedStyle").mockImplementation(fake)];
    // jsdom ne conserve pas non plus les propriétés personnalisées en ligne : on observe l'écriture.
    const set = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
    render(<Host open />);
    for (const spy of spies) spy.mockRestore();
    expect(set).toHaveBeenCalledWith("--font-heritage-hero-script", "'Belle'");
    set.mockRestore();
  });

  it("à la fermeture : document rendu tel qu'il était, rien d'inerte, aucun défilement de la fenêtre", () => {
    const scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    document.body.style.overflow = "";
    const { container, rerender } = render(<Host open />);
    rerender(<Host open={false} />);
    expect(document.querySelector("[data-test-page]")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.hasAttribute("data-secondary-page-open")).toBe(false);
    expect(container.hasAttribute("inert")).toBe(false);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("le verrou ne touche pas le style de <html> (celui que la Visionneuse mémorise et rétablit)", () => {
    document.documentElement.style.overflow = "";
    const { rerender } = render(<Host open />);
    expect(document.documentElement.style.overflow).toBe("");
    // Une Visionneuse ouverte puis fermée par-dessus : elle rétablit son propre état de <html>.
    document.documentElement.style.overflow = "hidden";
    document.documentElement.style.overflow = "";
    expect(document.body.style.overflow).toBe("hidden");
    rerender(<Host open={false} />);
    expect(document.body.style.overflow).toBe("");
  });
});
