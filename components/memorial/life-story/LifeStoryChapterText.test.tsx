// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MemorialContent } from "@/types/memorial";

vi.mock("next/font/google", () => {
  const font = () => ({ variable: "", className: "" });
  return { Allura: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Playfair_Display: font, Inter: font };
});

const { RecitDeVieEpure } = await import("./epure/RecitDeVieEpure");
const { RecitDeVieV2 } = await import("./v2/RecitDeVieV2");

// jsdom n'ouvre pas les fenêtres modales natives.
const dialogProto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
dialogProto.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute("open", "");
};

afterEach(cleanup);

const LONG = `Elle avait le rire facile et la main sûre.\n\n${"Elle aimait la mer, le vent et les longues tablées. ".repeat(60)}\n${"anticonstitutionnellement".repeat(20)} Fin.`;
const content = (a10: string) => ({ personWords: { text: a10 }, lovedThings: { text: "Un café au soleil." }, legacy: { text: null } }) as unknown as MemorialContent;

const COLLECTIONS = [
  ["Intemporel clair", "bleuPetrole", (c: MemorialContent, l: "fr" | "en" | "es") => <RecitDeVieV2 content={c} language={l} skinVariant="light" />],
  ["Intemporel sombre", "ivoireChampagne", (c: MemorialContent, l: "fr" | "en" | "es") => <RecitDeVieV2 content={c} language={l} skinVariant="dark" />],
  ["Épure", "epure", (c: MemorialContent, l: "fr" | "en" | "es") => <RecitDeVieEpure content={c} language={l} skinVariant="light" />],
] as const;

describe.each(COLLECTIONS)("13-B.06 — un chapitre long, %s", (_name, dress, view) => {
  it("le Master montre l'extrait ; les chapitres courts restent entiers, sans « Lire la suite »", () => {
    const { container } = render(view(content(LONG), "fr"));
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Lire la suite"]);
    expect(buttons[0].getAttribute("aria-label")).toBe("Lire la suite — Son histoire, sa personnalité");
    const shown = container.querySelector('[data-matter="a10"] [data-life-story-excerpt] p')!.textContent!;
    expect(shown.length).toBeLessThanOrEqual(240);
    expect(shown.endsWith("…")).toBe(true);
    expect(screen.getByText("Un café au soleil.")).toBeTruthy();
  });

  it("« Lire la suite » ouvre le titre et le texte intégral, alinéas compris ; la fermeture rend la page telle quelle", () => {
    render(view(content(LONG), "fr"));
    const more = screen.getByRole("button", { name: /Lire la suite/ });
    document.body.style.overflow = "clip";
    fireEvent.click(more);
    const page = screen.getByRole("dialog", { name: "Son histoire, sa personnalité" });
    expect(page.getAttribute("data-dress")).toBe(dress);
    expect(page.getAttribute("data-collection")).toBe(dress === "epure" ? "epure" : "intemporel");
    // Le papier de la composition seulement : aucun motif culturel.
    expect(page.style.getPropertyValue("--m-symbol")).toBe("");
    expect(page.querySelector("p")!.textContent).toBe(LONG.trim());
    expect(document.body.style.overflow).toBe("hidden");
    const back = within(page).getByRole("button", { name: "Fermer" });
    expect(document.activeElement).toBe(back);

    fireEvent.click(back);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("clip");
    expect(document.activeElement).toBe(more);
    document.body.style.overflow = "";
  });

  it("Échap ferme la lecture seule, jamais l'aperçu dessous", () => {
    render(view(content(LONG), "fr"));
    let reached = false;
    const underneath = () => (reached = true);
    document.addEventListener("keydown", underneath);
    fireEvent.click(screen.getByRole("button", { name: /Lire la suite/ }));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(reached).toBe(false);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(reached).toBe(true);
    document.removeEventListener("keydown", underneath);
  });

  it.each([["en", "Continue reading"], ["es", "Seguir leyendo"]] as const)("%s", (language, label) => {
    render(view(content(LONG), language));
    expect(screen.getByRole("button", { name: new RegExp(label) }).textContent).toBe(label);
  });

  it.each([[239, false], [240, false], [241, true], [740, true], [2999, true], [3000, true]] as const)("%i caractères", (length, cut) => {
    const text = `${"L’été à Žilina, 🌿 cœur ".repeat(200)}`;
    const exact = `${Array.from(text).slice(0, length - 1).join("").replace(/ $/, "x")}é`;
    expect(Array.from(exact)).toHaveLength(length);
    render(view(content(exact), "fr"));
    const more = screen.queryByRole("button", { name: /Lire la suite/ });
    expect(more !== null).toBe(cut);
    if (more === null) {
      expect(screen.getByText(exact)).toBeTruthy();
      return;
    }
    fireEvent.click(more);
    expect(screen.getByRole("dialog").querySelector("p")!.textContent).toBe(exact);
  });
});
