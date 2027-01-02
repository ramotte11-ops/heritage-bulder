// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runtime: vi.fn(), code: vi.fn(), set: vi.fn(),
  redirect: vi.fn((to: string) => { throw new Error(`NEXT_REDIRECT ${to}`); }), notFound: vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }),
}));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "", className: "" });
  return { Allura: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Playfair_Display: font, Inter: font };
});
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, notFound: mocks.notFound }));
vi.mock("next/headers", () => ({ cookies: async () => ({ set: mocks.set }) }));
vi.mock("@/lib/partners/runtime", () => ({ partnerRepositoryRuntime: mocks.runtime }));
const { default: Page } = await import("./page");
const { followPartnerLinkAction } = await import("./actions");
const show = async (code = "CAMILLE10", langue?: string) => render(await Page({ params: Promise.resolve({ code }), searchParams: Promise.resolve({ langue }) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("HERITAGE_PARTNERS", "enabled");
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.runtime.mockReturnValue({ code: mocks.code });
  mocks.code.mockResolvedValue({ outcome: "valid", code: "CAMILLE10", discount_basis_points: 1000, display_name: "Camille", referral_days: 90 });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

describe("INF-T03 — lien d'un partenaire", () => {
  it("l'ouvrir annonce la remise et la relation commerciale, sans rien écrire", async () => {
    await show();
    expect(document.body.textContent).toMatch(/Recommandé par Camille/);
    expect(document.body.textContent).toMatch(/10 % de remise/);
    expect(document.body.textContent).toMatch(/perçoit une commission/);
    expect(document.body.textContent).toMatch(/garde ce code pendant 90 jours/);
    // Refuser le dépôt est aussi simple que l'accepter.
    expect(screen.getByRole("link", { name: /Commencer sans garder ce code/ }).getAttribute("href")).toBe("/creer");
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("code inconnu, fermé ou base en panne : la création reste proposée, sans remise", async () => {
    mocks.code.mockResolvedValueOnce({ outcome: "unavailable" });
    await show("VIEUX");
    expect(screen.getByRole("link", { name: "Créer un hommage" }).getAttribute("href")).toBe("/creer");
    cleanup();
    mocks.code.mockRejectedValueOnce(new Error("db"));
    await show();
    expect(screen.getByRole("link", { name: "Créer un hommage" })).toBeTruthy();
    cleanup();
    await show("%3Cscript%3E");
    expect(document.body.textContent).not.toContain("script");
  });
  it("programme fermé : page introuvable", async () => {
    vi.stubEnv("HERITAGE_PARTNERS", "");
    await expect(show()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.runtime).not.toHaveBeenCalled();
  });
  it("le choix explicite dépose le seul code, puis ouvre la création ou l'espace", async () => {
    await expect(followPartnerLinkAction("camille10", "create")).rejects.toThrow("NEXT_REDIRECT /creer");
    expect(mocks.set).toHaveBeenCalledExactlyOnceWith("heritage_partner_code", expect.stringMatching(/^CAMILLE10\.\d{4}-\d{2}-\d{2}$/), expect.objectContaining({ httpOnly: true, sameSite: "lax", maxAge: 7_776_000 }));
    await expect(followPartnerLinkAction("camille10", "space")).rejects.toThrow("NEXT_REDIRECT /owner");
    mocks.code.mockResolvedValue({ outcome: "unavailable" });
    await expect(followPartnerLinkAction("VIEUX", "create")).rejects.toThrow("NEXT_REDIRECT /creer");
    expect(mocks.set).toHaveBeenCalledTimes(2);
  });
});
