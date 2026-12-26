// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KeyConversionView } from "@/lib/entitlement/key-conversion-view";

const font = () => ({ variable: "--font-mock", className: "" });
vi.mock("next/font/google", () => ({
  Allura: font, Cormorant_Garamond: font, EB_Garamond: font, Inter: font, La_Belle_Aurore: font, Playfair_Display: font,
}));
const { KeyConversionFlow, maskActivationKey } = await import("./KeyConversionFlow");

/** Chef 14, 14-T2 — le parcours « clé » parle la langue de l'écran (FR, EN, ES). */

afterEach(cleanup);

const target = { memorialId: "m-1", displayName: "Camille Durand", years: "1948 – 2023", photoUrl: null };

function flow(language: "fr" | "en" | "es", answer: KeyConversionView, publicHref: string | null = null) {
  const action = vi.fn(async () => answer);
  render(
    <KeyConversionFlow action={action} target={target} builderHref="/builder/m-1" spaceHref="/owner" publicHref={publicHref} language={language} />,
  );
  return action;
}

async function check(label: string, key = "HH1-ABCD1234-EFGH5678-JKMN9012-PQRS7QK2") {
  fireEvent.change(screen.getByRole("textbox"), { target: { value: key } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: label }));
  });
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
    expect(document.body.textContent).not.toContain("119");
    expect(document.body.textContent).toMatch(/(?:€0|0 €)/);
    expect(screen.getByText(validity)).toBeTruthy();
    expect(screen.getByRole("checkbox")).toBeTruthy();
  });

  it("A8: sits in the light ambiance, so the surface gives its olive primary action", () => {
    flow("fr", { step: "enter", notice: null });
    expect(document.querySelector("[data-key-conversion]")?.getAttribute("data-ambiance")).toBe("light");
  });

  it("UX14: leaving the key form from E returns to the same preview without consumption", () => {
    const action = vi.fn(async (): Promise<KeyConversionView> => ({ step: "enter", notice: null }));
    render(<KeyConversionFlow action={action} target={target} builderHref="/builder/m-1?apercu=1" spaceHref="/owner" language="fr" returnToPreview />);
    expect(screen.getByRole("link", { name: "Retour à l'atelier" }).getAttribute("href")).toBe("/builder/m-1?apercu=1");
    expect(action).not.toHaveBeenCalled();
    expect(screen.queryByText("Reste à payer")).toBeNull();
  });

  it("names the refusal of an authority-managed key in the screen's language", async () => {
    flow("en", { step: "enter", notice: "authority_required" });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "HH1-AAAA" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Check my key" }));
    });
    expect((await screen.findByRole("alert")).textContent).toContain("Your key has not been used.");
  });

  it("UX-03: once checked, the key is masked on screen but still travels with the confirmation", async () => {
    const action = flow("fr", { step: "confirm", stage: "draft", keyExpiresAt: null, notice: null });
    await check("Vérifier ma clé");
    await screen.findByRole("heading", { name: "Confirmez l’hommage à convertir" });
    expect(screen.queryByRole("textbox")).toBeNull();
    const holders = screen.queryAllByDisplayValue("HH1-ABCD1234-EFGH5678-JKMN9012-PQRS7QK2") as HTMLInputElement[];
    expect(holders.every((input) => input.type === "hidden")).toBe(true);
    expect(screen.getByText("HH1-••••-••••-7QK2")).toBeTruthy();
    const hidden = document.querySelector<HTMLInputElement>('input[type="hidden"][name="activationKey"]');
    expect(hidden?.value).toBe("HH1-ABCD1234-EFGH5678-JKMN9012-PQRS7QK2");
    // « Modifier la clé » rend la saisie, sans nouvel appel au serveur.
    fireEvent.click(screen.getByRole("button", { name: "Modifier la clé" }));
    expect(screen.getByRole("textbox")).toBeTruthy();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("UX-02: the ten years are stated once, with their real starting point", async () => {
    flow("fr", { step: "confirm", stage: "draft", keyExpiresAt: null, notice: null });
    await check("Vérifier ma clé");
    await screen.findByRole("heading", { name: "Confirmez l’hommage à convertir" });
    const text = document.body.textContent ?? "";
    expect(text.match(/dix années/gi)?.length).toBe(1);
    expect(text).toContain("à compter de sa première publication");
    expect(text).not.toContain("QR");
  });

  it.each([
    ["fr", "Votre hommage est désormais Premium", "Voir mon hommage"],
    ["en", "Your tribute is now Premium", "View my tribute"],
    ["es", "Su homenaje ya es Premium", "Ver mi homenaje"],
  ] as const)("UX-12 %s: success is titled, and an online tribute opens in a new tab", async (language, title, view) => {
    flow(language, { step: "done", stage: "online", completeUntil: "2036-12-18T10:00:00.000Z" }, "/hommage/rani-facteur");
    await check(language === "fr" ? "Vérifier ma clé" : language === "en" ? "Check my key" : "Verificar mi clave");
    expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
    const link = screen.getByRole("link", { name: new RegExp(view) });
    expect(link.getAttribute("href")).toBe("/hommage/rani-facteur");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(screen.getByRole("status").textContent).toContain("2036");
  });

  it("UX-12: a Premium draft says once when its ten years will begin, and returns to the Builder", async () => {
    flow("fr", { step: "done", stage: "draft", completeUntil: null }, null);
    await check("Vérifier ma clé");
    await screen.findByRole("heading", { name: "Votre hommage est désormais Premium" });
    const text = document.body.textContent ?? "";
    expect(text.match(/dix années/gi)?.length).toBe(1);
    expect(screen.queryByRole("link", { name: /Voir mon hommage/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Retour à l'atelier" }).getAttribute("href")).toBe("/builder/m-1");
  });

  it("masks keys without ever revealing more than the last four characters", () => {
    expect(maskActivationKey("hh1-abcd1234-efgh5678-jkmn9012-pqrs7qk2")).toBe("HH1-••••-••••-7QK2");
    expect(maskActivationKey("  HH1 ABCD 1234  ")).toBe("HH1-••••-••••-1234");
  });
});
