// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KeyConversionView } from "@/lib/entitlement/key-conversion-view";

const font = () => ({ variable: "--font-mock", className: "" });
vi.mock("next/font/google", () => ({
  Allura: font, Cormorant_Garamond: font, EB_Garamond: font, Inter: font, La_Belle_Aurore: font, Playfair_Display: font,
}));
const { KeyConversionFlow } = await import("./KeyConversionFlow");

/** Chef 14, 14-T2 — le parcours « clé » parle la langue de l'écran (FR, EN, ES). */

afterEach(cleanup);

const target = { memorialId: "m-1", displayName: "Camille Durand", years: "1948 – 2023", photoUrl: null };

function flow(language: "fr" | "en" | "es", answer: KeyConversionView) {
  const action = vi.fn(async () => answer);
  render(<KeyConversionFlow action={action} target={target} builderHref="/builder/m-1" spaceHref="/owner" language={language} />);
  return action;
}

describe("KeyConversionFlow", () => {
  it.each([
    ["fr", "Vérifier ma clé", "Confirmez l’hommage à convertir", "Reste à payer", "Clé valable jusqu’au 16 décembre 2027."],
    ["en", "Check my key", "Confirm the tribute to convert", "Left to pay", "Key valid until 16 December 2027."],
    ["es", "Verificar mi clave", "Confirme el homenaje que desea convertir", "Pendiente de pago", "Clave válida hasta el 16 de diciembre de 2027."],
  ] as const)("%s: entry then confirmation, entirely in that language", async (language, check, confirmTitle, remaining, validity) => {
    flow(language, { step: "confirm", stage: "private_after_expiry", keyExpiresAt: "2027-12-16T00:00:00.000Z", notice: null });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "HH1-AAAA" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: check }));
    });
    expect(await screen.findByRole("heading", { name: confirmTitle })).toBeTruthy();
    expect(screen.getByText(remaining)).toBeTruthy();
    expect(screen.getByText(validity)).toBeTruthy();
    expect(screen.getByRole("checkbox")).toBeTruthy();
  });

  it("names the refusal of an authority-managed key in the screen's language", async () => {
    flow("en", { step: "enter", notice: "authority_required" });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "HH1-AAAA" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check my key" }));
    });
    expect((await screen.findByRole("alert")).textContent).toContain("Your key has not been used.");
  });
});
