// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { getRedirectError } from "next/dist/client/components/redirect";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountFormState } from "@/lib/auth/account-state";
import { translate } from "@/lib/i18n/translate";

const { accountAction } = vi.hoisted(() => ({
  accountAction: vi.fn<(prev: AccountFormState, data: FormData) => Promise<AccountFormState>>(),
}));
vi.mock("@/app/auth/actions", () => ({ accountAction }));

const { DurableSaveForm } = await import("./DurableSaveForm");
const { durableSaveAction } = await import("./durable-save-action");

const fr = (key: Parameters<typeof translate>[1]) => translate("fr", key);
const field = (key: Parameters<typeof translate>[1]) => screen.getByLabelText<HTMLInputElement>(fr(key));
const fill = (key: Parameters<typeof translate>[1], value: string) => fireEvent.change(field(key), { target: { value } });
const submit = (key: Parameters<typeof translate>[1]) =>
  act(async () => { fireEvent.click(screen.getByRole("button", { name: fr(key) })); });
const cut = new TypeError("Failed to fetch");

beforeEach(() => accountAction.mockReset());
afterEach(cleanup);

describe("the durable save, when the connection drops", () => {
  it("keeps the form and the address, never the password", async () => {
    accountAction.mockRejectedValueOnce(cut)
      .mockResolvedValueOnce({ step: "confirm", email: "famille@example.com", notice: "code_sent" });
    render(<DurableSaveForm language="fr" />);
    fill("account.email", "famille@example.com");
    fill("account.emailConfirm", "famille@example.com");
    fill("account.password", "les lilas du jardin");
    await submit("account.signupSubmit");
    expect(screen.getByRole("alert").textContent).toBe(fr("account.errorConnectionLost"));
    expect(field("account.email").value).toBe("famille@example.com");
    expect(field("account.emailConfirm").value).toBe("famille@example.com");
    expect(field("account.password").value).toBe("");
    expect(document.body.innerHTML).not.toContain("les lilas du jardin");
    fill("account.password", "les lilas du jardin");
    await submit("account.signupSubmit");
    expect(screen.getByText(fr("account.confirmTitle"))).toBeTruthy();
  });

  it("stays on the form the family had chosen, and on the code step", async () => {
    accountAction.mockRejectedValueOnce(cut)
      .mockResolvedValueOnce({ step: "confirm", email: "famille@example.com", sentAt: 1 })
      .mockRejectedValueOnce(cut);
    render(<DurableSaveForm language="fr" />);
    fireEvent.click(screen.getByRole("tab", { name: fr("account.tabSignin") }));
    fill("account.email", "famille@example.com");
    fill("account.password", "les lilas du jardin");
    await submit("account.signinSubmit");
    expect(field("account.email").value).toBe("famille@example.com");
    expect(screen.getByRole("button", { name: fr("account.signinSubmit") })).toBeTruthy();
    await submit("account.signinSubmit");
    fill("account.code", "012345");
    await submit("account.codeSubmit");
    expect(screen.getByText(fr("account.confirmTitle"))).toBeTruthy();
    expect(field("account.code").value).toBe("");
    expect(screen.getByRole("alert").textContent).toBe(fr("account.errorConnectionLost"));
  });

  it("returns neither secret, and tells two different addresses apart", async () => {
    accountAction.mockRejectedValueOnce(cut);
    const data = new FormData();
    for (const [name, value] of Object.entries({
      intent: "signup", email: "famille@example.com", emailConfirm: "famile@example.com", password: "secret", code: "012345",
    })) data.set(name, value);
    const state = await durableSaveAction({ step: "signup" }, data);
    expect(state).toEqual({ step: "signup", email: "famille@example.com", error: "emails_differ", notice: undefined });
  });

  it("leaves redirections and an outdated page to Next.js", async () => {
    for (const error of [getRedirectError("/brouillon/reprise", "push" as never), new UnrecognizedActionError("gone")]) {
      accountAction.mockRejectedValueOnce(error);
      await expect(durableSaveAction({ step: "signup" }, new FormData())).rejects.toBe(error);
    }
  });
});
