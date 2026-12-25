// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ changePremiumGiftAction: vi.fn(), refresh: vi.fn() }));
vi.mock("./actions", () => ({ changePremiumGiftAction: mocks.changePremiumGiftAction, offerPremiumGiftAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));

const { ManageGift } = await import("./ManageGift");
const KEY = "HH1-00000000-11111111-22222222-33333333";
const ID = "c5000000-0000-4000-8000-000000000001";
const click = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole("button", { name, hidden: true })); });
const sent = () => Object.fromEntries(mocks.changePremiumGiftAction.mock.calls.at(-1)![0] as FormData);

beforeEach(() => {
  vi.resetAllMocks();
  // jsdom has no modal dialog.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event("close")); };
});
afterEach(cleanup);
const open = async () => {
  render(<ManageGift giftId={ID} createdAt="2026-12-25T10:00:00Z" expiresAt="2027-12-25T10:00:00Z" />);
  await click(/^Gérer le cadeau créé le 25 décembre 2026 à 11:00/);
};
const cancel = () => {
  const event = new Event("cancel", { cancelable: true });
  document.querySelector("dialog")!.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("ManageGift", () => {
  it("remplace une clé perdue, l’affiche une fois et ne la laisse pas fermer par erreur", async () => {
    mocks.changePremiumGiftAction.mockResolvedValueOnce({ status: "code_required" }).mockResolvedValueOnce({ status: "replaced", rawKey: KEY });
    await open();
    await click("Remplacer la clé");
    expect(mocks.changePremiumGiftAction).not.toHaveBeenCalled();
    expect(screen.getByText(/La date limite ne change pas/).textContent).toContain("25 déc. 2027");
    await click("Remplacer la clé");
    expect(cancel()).toBe(false);
    fireEvent.change(screen.getByLabelText("Code à six chiffres"), { target: { value: "123456" } });
    await click("Remplacer la clé");
    expect(sent()).toEqual({ giftId: ID, change: "replace", code: "123456" });
    expect(screen.getByText(KEY)).toBeTruthy();
    expect(cancel()).toBe(true);
    await click("J’ai conservé la clé");
    expect(document.body.textContent).not.toContain("HH1-");
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("révoque après une confirmation distincte, et explique un refus", async () => {
    mocks.changePremiumGiftAction.mockResolvedValueOnce({ status: "revoked" }).mockResolvedValueOnce({ status: "not_available" });
    await open();
    await click("Révoquer le cadeau");
    expect(screen.getByText(/Cette décision est définitive/)).toBeTruthy();
    await click("Révoquer définitivement");
    expect(sent()).toEqual({ giftId: ID, change: "revoke" });
    expect(screen.getByText("Cadeau révoqué")).toBeTruthy();
    await click("Fermer");

    await click(/^Gérer le cadeau/);
    await click("Révoquer le cadeau");
    await click("Révoquer définitivement");
    expect(screen.getByRole("alert", { hidden: true }).textContent).toContain("déjà utilisé, révoqué ou expiré");
    expect(screen.queryByRole("button", { name: "Révoquer définitivement", hidden: true })).toBeNull();
  });
});
