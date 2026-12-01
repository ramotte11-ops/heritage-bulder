// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AccountFormState } from "@/lib/auth/account-state";
import { translate } from "@/lib/i18n/translate";

const { accountAction } = vi.hoisted(() => ({
  accountAction: vi.fn<(prev: AccountFormState, data: FormData) => Promise<AccountFormState>>(),
}));
vi.mock("@/app/auth/actions", () => ({ accountAction }));
vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { EmailVerificationStep } = await import("./EmailVerificationStep");
const { FirstSaveNotice } = await import("@/components/builder/FirstSaveNotice");

const fr = (key: Parameters<typeof translate>[1]) => translate("fr", key);
const sent = () => Object.fromEntries([...accountAction.mock.calls.at(-1)![1].entries()].map(([k, v]) => [k, String(v)]));

async function click(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

describe("EmailVerificationStep (QG 004-B)", () => {
  beforeEach(() => accountAction.mockReset());
  afterEach(cleanup);

  it("asks for a code for the signed-in account (no address typed), then checks it and reports success", async () => {
    const onVerified = vi.fn();
    accountAction
      .mockResolvedValueOnce({ step: "verify_email", email: "famille@example.com", notice: "code_sent", sentAt: Date.now() })
      .mockResolvedValueOnce({ step: "verified", email: "famille@example.com" });
    const view = render(<EmailVerificationStep language="fr" onVerified={onVerified} />);

    expect(screen.getByRole("heading", { name: fr("verify.heading") })).toBeTruthy();
    expect(screen.getByText(fr("verify.codeToAccount"))).toBeTruthy();
    await click(fr("verify.send"));
    expect(sent()).toEqual({ intent: "verify_email_send" });
    expect(screen.getByRole("status").textContent).toContain("famille@example.com");

    fireEvent.change(screen.getByLabelText(fr("account.code")), { target: { value: "123456" } });
    await click(fr("account.codeSubmit"));
    expect(sent()).toEqual({ intent: "verify_email_check", code: "123456" });
    expect(onVerified).toHaveBeenCalled();
    expect(view.container.querySelector('[data-email-verification="verified"]')).not.toBeNull();
  });

  it("shows a wrong code, and lets the family correct the address with its password", async () => {
    accountAction
      .mockResolvedValueOnce({ step: "verify_email", email: "famile@example.com", notice: "code_sent", sentAt: Date.now() })
      .mockResolvedValueOnce({ step: "verify_email", email: "famile@example.com", error: "invalid_or_expired_code" })
      .mockResolvedValueOnce({ step: "change_email_code", email: "famille@example.com", notice: "code_sent", sentAt: Date.now() });
    render(<EmailVerificationStep language="fr" onVerified={vi.fn()} />);
    await click(fr("verify.send"));
    fireEvent.change(screen.getByLabelText(fr("account.code")), { target: { value: "000000" } });
    await click(fr("account.codeSubmit"));
    expect(screen.getByRole("alert").textContent).toBe(fr("account.errorCode"));

    fireEvent.click(screen.getByRole("button", { name: fr("verify.notMyAddress") }));
    fireEvent.change(screen.getByLabelText(fr("verify.newEmail")), { target: { value: "famille@example.com" } });
    fireEvent.change(screen.getByLabelText(fr("verify.currentPassword")), { target: { value: "les lilas du jardin" } });
    await click(fr("verify.changeSubmit"));
    expect(sent()).toEqual({ intent: "change_email_send", newEmail: "famille@example.com", password: "les lilas du jardin" });
    expect(screen.getByRole("status").textContent).toContain("famille@example.com");
  });

  it("explains the locked address (anti-abuse rule) instead of failing silently", async () => {
    accountAction.mockResolvedValueOnce({ step: "change_email", email: "famile@example.com", error: "email_locked" });
    render(<EmailVerificationStep language="fr" onVerified={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: fr("verify.notMyAddress") }));
    fireEvent.change(screen.getByLabelText(fr("verify.newEmail")), { target: { value: "famille@example.com" } });
    fireEvent.change(screen.getByLabelText(fr("verify.currentPassword")), { target: { value: "x" } });
    await click(fr("verify.changeSubmit"));
    expect(screen.getByRole("alert").textContent).toBe(fr("verify.errorEmailLocked"));
  });
});

describe("EmailVerificationStep — 05-R2-B, interface B of « La dernière page »", () => {
  beforeEach(() => accountAction.mockReset());
  afterEach(cleanup);

  it("shows the account's address before any code is sent, without sending anything", () => {
    render(<EmailVerificationStep language="fr" onVerified={vi.fn()} accountEmail="famille@exemple.fr" />);
    expect(screen.getByText(fr("verify.accountAddress"))).toBeTruthy();
    expect(screen.getByText("famille@exemple.fr")).toBeTruthy();
    expect(screen.getByRole("button", { name: fr("verify.send") })).toBeTruthy();
    expect(accountAction).not.toHaveBeenCalled();
  });

  it("the code stays ONE field (name « code », 6 digits, one-time-code), read through six cells", async () => {
    accountAction.mockResolvedValueOnce({ step: "verify_email", email: "famille@exemple.fr", notice: "code_sent", sentAt: Date.now() });
    const view = render(<EmailVerificationStep language="fr" onVerified={vi.fn()} />);
    await click(fr("verify.send"));
    const inputs = view.container.querySelectorAll('input[name="code"]');
    expect(inputs).toHaveLength(1);
    const input = inputs[0] as HTMLInputElement;
    expect(input.getAttribute("autocomplete")).toBe("one-time-code");
    expect(input.getAttribute("inputmode")).toBe("numeric");
    expect(input.maxLength).toBe(6);
    fireEvent.change(input, { target: { value: "12a34" } });
    expect(input.value).toBe("1234");
    const cells = [...view.container.querySelectorAll("[aria-hidden] > span")].map((cell) => cell.textContent);
    expect(cells.slice(-6)).toEqual(["1", "2", "3", "4", "", ""]);
  });

  it.each(["en", "es"] as const)("%s — translated, no raw key", (language) => {
    const view = render(<EmailVerificationStep language={language} onVerified={vi.fn()} accountEmail="famille@exemple.fr" />);
    expect(view.container.textContent).not.toMatch(/verify\.|account\.|\{\w+\}/);
    expect(screen.getByRole("heading", { name: translate(language, "verify.heading") })).toBeTruthy();
  });
});

describe("FirstSaveNotice (QG 004-B)", () => {
  afterEach(cleanup);

  it("shows the PO's validated texts, then can be dismissed", () => {
    render(<FirstSaveNotice language="fr" />);
    expect(screen.getByText("Votre hommage est sauvegardé")).toBeTruthy();
    expect(screen.getByText("Vous pouvez revenir pour poursuivre sa création.")).toBeTruthy();
    expect(screen.getByText("Votre publication gratuite")).toBeTruthy();
    expect(screen.getByText("Vous disposez de 15 jours à compter de cette sauvegarde pour publier gratuitement votre hommage.")).toBeTruthy();
    expect(screen.getByText("Votre temps de préparation")).toBeTruthy();
    expect(screen.getByText("Votre brouillon reste disponible pendant 45 jours pour préparer votre hommage, à votre rythme.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: fr("firstSave.dismiss") }));
    expect(screen.queryByText("Votre hommage est sauvegardé")).toBeNull();
  });

  it("10-B2: 15 days to publish for free, the tribute (never « avis ») in FR, EN and ES", () => {
    for (const [language, free, prep] of [
      ["en", "You have 15 days from this save to publish your tribute for free.", "Your draft remains available for 45 days to prepare your tribute, at your own pace."],
      ["es", "Dispone de 15 días a partir de este guardado para publicar gratuitamente su homenaje.", "Su borrador sigue disponible durante 45 días para preparar su homenaje, a su ritmo."],
    ] as const) {
      render(<FirstSaveNotice language={language} />);
      expect(screen.getByText(free)).toBeTruthy();
      expect(screen.getByText(prep)).toBeTruthy();
      cleanup();
    }
    render(<FirstSaveNotice language="fr" />);
    expect(document.body.textContent).not.toMatch(/10 jours|votre avis|hommage complet/);
  });
});
