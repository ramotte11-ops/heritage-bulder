// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CreateGiftOutcome } from "@/lib/admin/premium-gifts";

const mocks = vi.hoisted(() => ({ offerPremiumGiftAction: vi.fn(), refresh: vi.fn() }));
vi.mock("./actions", () => ({ offerPremiumGiftAction: mocks.offerPremiumGiftAction, changePremiumGiftAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

const { OfferGift } = await import("./OfferGift");
const KEY = "HH1-00000000-11111111-22222222-33333333";
const CREATED: CreateGiftOutcome = { status: "created", rawKey: KEY, expiresAt: "2027-12-25T12:00:00Z" };
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => act(async () => { fireEvent.click(button(name)); });
const sentOperations = () => mocks.offerPremiumGiftAction.mock.calls.map(([form]) => (form as FormData).get("operationId"));

beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => { cleanup(); Reflect.deleteProperty(navigator, "clipboard"); });

describe("OfferGift", () => {
  it("demande une confirmation et n’envoie qu’une demande pour deux clics", async () => {
    let answer: (outcome: CreateGiftOutcome) => void = () => {};
    mocks.offerPremiumGiftAction.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    render(<OfferGift open months={12} />);
    await click("Offrir un hommage");
    expect(mocks.offerPremiumGiftAction).not.toHaveBeenCalled();
    expect(screen.getByText(/pendant 12 mois/)).toBeTruthy();

    const submit = button("Créer le cadeau");
    await act(async () => { fireEvent.click(submit); fireEvent.click(submit); });
    expect(mocks.offerPremiumGiftAction).toHaveBeenCalledOnce();
    expect(button("Création en cours…").hasAttribute("disabled")).toBe(true);

    await act(async () => { answer(CREATED); });
    expect(screen.getByText(KEY)).toBeTruthy();
  });

  it("copie la clé, avertit avant de quitter, puis l’oublie", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    mocks.offerPremiumGiftAction.mockResolvedValue(CREATED);
    const { rerender } = render(<OfferGift open months={12} />);
    await click("Offrir un hommage");
    await click("Créer le cadeau");
    await click("Copier la clé");
    expect(writeText).toHaveBeenCalledExactlyOnceWith(KEY);
    expect(screen.getByText("Clé copiée.")).toBeTruthy();
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    // A failed refresh behind the key must not take it away.
    rerender(<OfferGift open={false} months={0} />);
    expect(screen.getByText(KEY)).toBeTruthy();
    rerender(<OfferGift open months={12} />);

    await click("J’ai conservé la clé");
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toContain("HH1-");
    // A new gift is a new request.
    await click("Offrir un hommage");
    await click("Créer le cadeau");
    expect(new Set(sentOperations()).size).toBe(2);
  });

  it("reprend la même demande après un code ou une réponse perdue", async () => {
    mocks.offerPremiumGiftAction.mockResolvedValueOnce({ status: "code_required" })
      .mockRejectedValueOnce(new Error("network")).mockResolvedValueOnce({ status: "already_created" });
    render(<OfferGift open months={12} />);
    await click("Offrir un hommage");
    await click("Créer le cadeau");
    fireEvent.change(screen.getByLabelText("Code à six chiffres"), { target: { value: "123456" } });
    await click("Créer le cadeau");
    expect(screen.getByRole("alert").textContent).toContain("La réponse n’est pas arrivée.");
    fireEvent.change(screen.getByLabelText("Code à six chiffres"), { target: { value: "123456" } });
    await click("Créer le cadeau");
    expect(screen.getByRole("alert").textContent).toContain("il n’a pas été créé une seconde fois");
    expect(screen.queryByRole("button", { name: "Créer le cadeau" })).toBeNull();
    expect(new Set(sentOperations()).size).toBe(1);
  });
});
