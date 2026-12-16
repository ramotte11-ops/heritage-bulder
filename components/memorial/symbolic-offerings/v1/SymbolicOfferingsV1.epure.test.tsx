// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SymbolicOfferingsV1 } from "./SymbolicOfferingsSceneV1";
import { OFFERINGS_EPURE_ASSETS, OFFERINGS_EPURE_TOKENS } from "@/config/symbolic-offerings-epure-tokens";
import { OFFERINGS_V1_TOKENS } from "@/config/symbolic-offerings-v1-tokens";

/**
 * 13-L5-B — Offrandes, habit Épure : MÊME moteur que l'Intemporel (états,
 * transmission, signature, retour aux cartes), composition Épure (cartes
 * ivoire dynamiques, Line Art, ornements du Master). L'Intemporel reste
 * strictement inchangé.
 */

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

afterEach(cleanup);

function mobile(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-testid="offerings-v1-mobile"]')!;
}

describe("Offrandes — habit Épure", () => {
  it("dessine les cartes ivoire dynamiques, le Line Art et les ornements, dans la portée Épure", () => {
    const { container } = render(<SymbolicOfferingsV1 skinVariant="light" dress="epure" reducedMotion />);
    const root = container.querySelector<HTMLElement>("[data-dress='epure']")!;
    expect(root).not.toBeNull();
    expect(container.querySelector("[data-heritage-skin='epure']")).not.toBeNull();
    const m = mobile(container);
    expect(m.querySelectorAll("[data-face]")).toHaveLength(3);
    const srcs = [...m.querySelectorAll("img")].map((i) => i.getAttribute("src"));
    expect(srcs).toEqual(expect.arrayContaining([expect.stringMatching(/-epure-offrandes-lys\.webp$/)]));
    expect(srcs).toEqual(expect.arrayContaining([expect.stringMatching(/-epure-offrandes-bougie\.webp$/)]));
    expect(srcs).toEqual(expect.arrayContaining([expect.stringMatching(/-epure-offrandes-mobile\.webp$/)]));
    expect(m.querySelector("[data-ornament='separator']")).not.toBeNull();
    expect(m.querySelector("[data-ornament='footer']")).not.toBeNull();
    // Lockup Épure : « HOMMAGE », sans « INTEMPOREL ».
    expect(m.textContent).toContain("HOMMAGE");
    expect(m.textContent).not.toContain("INTEMPOREL");
    // Aucune ressource Intemporel n'est chargée.
    expect(srcs.some((s) => s?.includes("/assets/offrandes/v1/"))).toBe(false);
  });

  it("garde les cartes-boutons du moteur (libellés, cibles de focus)", () => {
    render(<SymbolicOfferingsV1 skinVariant="light" dress="epure" reducedMotion />);
    const buttons = screen.getAllByRole("button", { name: /Allumer une bougie/ });
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons[0].getAttribute("data-focus")).toBe("card-bougie");
  });

  it("joue le même cycle : geste → scène confirmée (carte agrandie, calques de la bougie) → retour aux cartes", async () => {
    const { container } = render(<SymbolicOfferingsV1 skinVariant="light" dress="epure" reducedMotion />);
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: /Allumer une bougie/ })[0]);
    });
    const root = container.querySelector<HTMLElement>("[data-dress='epure']")!;
    expect(root.dataset.phase).toBe("scene");
    expect(root.dataset.status).toBe("confirmed");
    const m = mobile(container);
    expect(m.querySelector("[data-plate]")).not.toBeNull();
    const srcs = [...m.querySelectorAll("[data-a] , img")].map((i) => i.getAttribute("src")).filter(Boolean);
    expect(srcs).toEqual(expect.arrayContaining([expect.stringMatching(/-epure-offrandes-bougie-eteinte\.webp$/)]));
    expect(srcs).toEqual(expect.arrayContaining([expect.stringMatching(/-epure-offrandes-flamme\.webp$/)]));
    expect(srcs).toEqual(expect.arrayContaining([expect.stringMatching(/-epure-offrandes-rayons\.webp$/)]));
    expect(m.querySelector("[data-a='flame']")).not.toBeNull();
    expect(m.querySelector("[data-a='halo']")).not.toBeNull();
    // Pas d'ombre portée ni de lueur sur le Line Art.
    expect(m.querySelector("[data-a='shadowLarge']")).toBeNull();
    // Signature : même champ, même limite.
    const fields = screen.getAllByPlaceholderText(/Prénom|surnom/i);
    expect(fields[0].getAttribute("maxlength")).toBe("40");
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "Poursuivre la visite" })[0]);
    });
    expect(root.dataset.phase).toBe("cards");
  });

  it("le cœur Épure n'a pas de lueur masquée (Line Art sur ivoire)", async () => {
    const { container } = render(<SymbolicOfferingsV1 skinVariant="dark" dress="epure" reducedMotion initialOffering="coeur" />);
    expect(container.querySelector("[data-a='glow']")).toBeNull();
    expect(container.querySelector("[data-plate]")).not.toBeNull();
  });

  it("l'Intemporel reste inchangé (aucune carte dynamique, aucun ornement Épure)", () => {
    const { container } = render(<SymbolicOfferingsV1 skinVariant="light" reducedMotion />);
    expect(container.querySelector("[data-dress]")).toBeNull();
    expect(container.querySelector("[data-heritage-skin='intemporel']")).not.toBeNull();
    expect(container.querySelectorAll("[data-face]")).toHaveLength(0);
    expect(container.querySelector("[data-ornament]")).toBeNull();
    expect(container.textContent).toContain("HOMMAGE INTEMPOREL");
  });

  it("les jetons Épure restent dans leurs canevas, ressources servies présentes", () => {
    for (const layout of ["mobile", "desktop"] as const) {
      const C = OFFERINGS_EPURE_TOKENS[layout];
      for (const card of C.selection.cards) {
        const b = card.box;
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.left + b.width).toBeLessThanOrEqual(C.canvas.width);
        expect(b.top + b.height).toBeLessThanOrEqual(C.canvas.height);
        // L'illustration reste dans sa carte.
        const i = card.face!.illustration.box;
        expect(i.left).toBeGreaterThanOrEqual(b.left);
        expect(i.left + i.width).toBeLessThanOrEqual(b.left + b.width);
        expect(i.top).toBeGreaterThanOrEqual(b.top);
      }
      for (const scene of Object.values(C.scenes)) {
        const p = scene.plate!.box;
        expect(scene.box.left).toBeGreaterThanOrEqual(p.left);
        expect(scene.box.left + scene.box.width).toBeLessThanOrEqual(p.left + p.width);
        expect(scene.box.top + scene.box.height).toBeLessThanOrEqual(p.top + p.height);
        // Les actions passent sous la carte agrandie.
        expect(C.confirmationLayout.actionsTop).toBeGreaterThan(p.top + p.height);
      }
      // Même structure que l'Intemporel : mêmes trois gestes.
      expect(Object.keys(C.scenes).sort()).toEqual(Object.keys(OFFERINGS_V1_TOKENS.light[layout].scenes).sort());
    }
    for (const asset of OFFERINGS_EPURE_ASSETS) {
      expect(existsSync(join(process.cwd(), "public", asset)), asset).toBe(true);
    }
  });
});
