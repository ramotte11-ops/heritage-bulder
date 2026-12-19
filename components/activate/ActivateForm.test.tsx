// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ActivateFormState } from "@/lib/entitlement/activate-form-state";

const state = vi.hoisted(() => ({ current: { status: "idle", message: "" } as ActivateFormState }));
vi.mock("@/app/activate/actions", () => ({ activateHeritageAccessAction: vi.fn(), startEtsyClaimAction: vi.fn() }));
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return { ...react, useActionState: () => [state.current, vi.fn(), false] };
});

const { ActivateForm } = await import("./ActivateForm");
const { EtsyClaimButton } = await import("./EtsyClaimButton");

afterEach(() => {
  cleanup();
  state.current = { status: "idle", message: "" };
});

/** T2-UX (UX-04) — the same forms, in the page's language. */
describe("/activate forms — FR / EN / ES", () => {
  it("keeps French by default, with the same single field", () => {
    const { container } = render(<ActivateForm />);
    expect(screen.getByText("Clé d’activation HERITAGE")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Activer mon accès" })).toBeTruthy();
    expect([...container.querySelectorAll("input")].map((input) => input.name)).toEqual(["activationKey"]);
  });

  it.each([
    ["en", "HERITAGE activation key", "Activate my access", "We could not confirm this access. Check your details and try again."],
    ["es", "Clave de activación HERITAGE", "Activar mi acceso", "No hemos podido confirmar este acceso. Compruebe sus datos e inténtelo de nuevo."],
  ] as const)("%s — label, button and the generic refusal", (language, label, button, refusal) => {
    state.current = { status: "error", message: "Nous n'avons pas pu confirmer cet accès.", code: "failed" };
    render(<ActivateForm language={language} />);
    expect(screen.getByText(label)).toBeTruthy();
    expect(screen.getByRole("button", { name: button })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(refusal);
  });

  it("an uncoded message keeps the server's own words", () => {
    state.current = { status: "error", message: "Message serveur" };
    render(<ActivateForm language="en" />);
    expect(screen.getByRole("alert").textContent).toBe("Message serveur");
  });

  it("the Etsy button and its refusal follow the language", () => {
    state.current = { status: "error", message: "La confirmation par Etsy n'est pas disponible.", code: "etsyUnavailable" };
    render(<EtsyClaimButton language="es" />);
    expect(screen.getByRole("button", { name: "Confirmar mi compra en Etsy" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Etsy no está disponible");
  });
});
