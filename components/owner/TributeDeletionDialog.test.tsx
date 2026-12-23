// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeletionAction } from "@/lib/owner/memorial-deletion";
import { FamilyDeletionNotice, type TributeDeletionControl } from "./TributeDeletionDialog";
import { TributeVisibilityMenu } from "./TributeVisibilityMenu";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const intent = "a02536c2-9fb5-4db8-a50d-bc259abc1a37";
const nextIntent = "c951301a-b527-47c6-886c-3a1879437dba";

beforeEach(() => {
  refresh.mockClear();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
    this.querySelector<HTMLElement>("[autofocus],button")?.focus();
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function openMenu(control: TributeDeletionControl, language: "fr" | "en" | "es" = "fr") {
  render(<FamilyDeletionNotice language={language}>
    <TributeVisibilityMenu name="Camille" deletion={control} language={language} />
  </FamilyDeletionNotice>);
  const trigger = screen.getByRole("button", { expanded: false });
  fireEvent.click(trigger);
  return trigger;
}

/**
 * An answer reaches the screen in two renders: its message or its step, then —
 * the request over — the focus and the commands. A family can only act on the
 * second one, so the test waits for it as well.
 */
const focused = (element: Element) => waitFor(() => expect(document.activeElement).toBe(element));
const usable = (button: HTMLButtonElement) => waitFor(() => expect(button.disabled).toBe(false));

describe("11-C deletion confirmations", () => {
  it("opens a named draft confirmation without a word or code and refreshes after server closure", async () => {
    const action = vi.fn<DeletionAction>().mockResolvedValueOnce({ outcome: "opened", intent })
      .mockResolvedValueOnce({ outcome: "closed" });
    openMenu({ kind: "draft", act: action });
    fireEvent.click(screen.getByRole("button", { name: "Supprimer ce brouillon" }));
    const dialog = screen.getByRole("dialog", { name: "Supprimer ce brouillon ?" });
    expect(within(dialog).getByText("Camille")).toBeTruthy();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    const confirm = await within(dialog).findByRole("button", { name: "Supprimer" }) as HTMLButtonElement;
    await usable(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("purge"));
    expect(action.mock.calls).toEqual([["open"], ["confirm", intent]]);
  });

  it.each([
    ["fr", "Supprimer définitivement", "SUPPRIMER", "Continuer", "Identité vérifiée"],
    ["en", "Delete permanently", "DELETE", "Continue", "Identity verified"],
    ["es", "Eliminar definitivamente", "ELIMINAR", "Continuar", "Identidad verificada"],
  ] as const)("requires the full sequence in %s", async (language, remove, word, next, verified) => {
    const action = vi.fn<DeletionAction>().mockResolvedValueOnce({ outcome: "opened", intent })
      .mockResolvedValueOnce({ outcome: "sent" }).mockResolvedValueOnce({ outcome: "verified" })
      .mockResolvedValueOnce({ outcome: "closed" });
    openMenu({ kind: "published", act: action }, language);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: remove })));
    const dialog = screen.getByRole("dialog");
    expect((within(dialog).getByRole("button", { name: next }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: word } });
    fireEvent.click(within(dialog).getByRole("button", { name: next }));
    const code = await within(dialog).findByRole("textbox", { name: /code sent|code reçu|código enviado/i });
    await focused(within(dialog).getByRole("heading"));
    expect(code.getAttribute("inputmode")).toBe("numeric");
    expect(code.getAttribute("autocomplete")).toBe("one-time-code");
    expect(fireEvent.paste(code, { clipboardData: { getData: () => "012345" } })).toBe(true);
    fireEvent.change(code, { target: { value: "012345" } });
    await usable(within(dialog).getByRole<HTMLButtonElement>("button", { name: next }));
    fireEvent.click(within(dialog).getByRole("button", { name: next }));
    expect(await within(dialog).findByText(verified)).toBeTruthy();
    await focused(within(dialog).getByRole("heading"));
    expect(refresh).not.toHaveBeenCalled();
    expect(action.mock.calls).toEqual([["open"], ["send", intent, word], ["verify", intent, "012345"]]);
    await usable(within(dialog).getByRole<HTMLButtonElement>("button", { name: remove }));
    fireEvent.click(within(dialog).getByRole("button", { name: remove }));
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(action).toHaveBeenLastCalledWith("confirm", intent);
  });

  it("retains the dialog after a failure and returns focus on cancellation", async () => {
    const action = vi.fn<DeletionAction>().mockResolvedValueOnce({ outcome: "opened", intent })
      .mockResolvedValueOnce({ outcome: "refused" }).mockResolvedValueOnce({ outcome: "cancelled" });
    const trigger = openMenu({ kind: "draft", act: action }, "en");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete this draft" })));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    await usable(screen.getByRole<HTMLButtonElement>("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(action).toHaveBeenLastCalledWith("cancel", intent);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("announces a pending opening and can restart after an unavailable intent", async () => {
    let finish!: (value: { outcome: "unavailable" }) => void;
    const opening = new Promise<{ outcome: "unavailable" }>((resolve) => { finish = resolve; });
    const action = vi.fn<DeletionAction>().mockReturnValueOnce(opening)
      .mockResolvedValueOnce({ outcome: "opened", intent: nextIntent });
    openMenu({ kind: "draft", act: action });
    fireEvent.click(screen.getByRole("button", { name: "Supprimer ce brouillon" }));
    const dialog = screen.getByRole<HTMLDialogElement>("dialog");
    const modal = within(dialog);
    expect(modal.getByRole("status").textContent).toBe("Ouverture de la confirmation…");
    expect(modal.getByRole<HTMLButtonElement>("button", { name: "Supprimer" }).disabled).toBe(true);
    const cancel = new Event("cancel", { cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    await act(async () => finish({ outcome: "unavailable" }));
    expect(modal.getByRole("alert").textContent).toContain("Impossible d’ouvrir");
    const restart = modal.getByRole("button", { name: "Recommencer" });
    await focused(restart);
    fireEvent.click(restart);
    await waitFor(() => expect(modal.getByRole<HTMLButtonElement>("button", { name: "Supprimer" }).disabled).toBe(false));
    expect(action.mock.calls).toEqual([["open"], ["open"]]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("lets a refused code be corrected, preserves a valid entry on resend failure, and can restart", async () => {
    const action = vi.fn<DeletionAction>().mockResolvedValueOnce({ outcome: "opened", intent })
      .mockResolvedValueOnce({ outcome: "sent" })
      .mockResolvedValueOnce({ outcome: "refused" })
      .mockRejectedValueOnce(new Error("temporary resend failure"))
      .mockResolvedValueOnce({ outcome: "sent" })
      .mockResolvedValueOnce({ outcome: "opened", intent: nextIntent });
    openMenu({ kind: "published", act: action });
    fireEvent.click(screen.getByRole("button", { name: "Supprimer définitivement" }));
    const modal = within(screen.getByRole("dialog"));
    fireEvent.change(modal.getByRole("textbox"), { target: { value: "SUPPRIMER" } });
    const next = modal.getByRole<HTMLButtonElement>("button", { name: "Continuer" });
    await waitFor(() => expect(next.disabled).toBe(false));
    fireEvent.click(next);
    const code = await modal.findByRole<HTMLInputElement>("textbox", { name: /Code reçu/ });
    fireEvent.change(code, { target: { value: "000000" } });
    await usable(next);
    fireEvent.click(next);
    const alert = await modal.findByRole("alert");
    expect(alert.textContent).toContain("incorrect ou expiré");
    expect(code.getAttribute("aria-invalid")).toBe("true");
    expect(code.getAttribute("aria-describedby")).toBe(alert.id);
    await focused(code);
    fireEvent.change(code, { target: { value: "012345" } });
    fireEvent.click(modal.getByRole("button", { name: "Renvoyer le code" }));
    expect((await modal.findByRole("alert")).textContent).toContain("momentanément indisponible");
    expect(code.value).toBe("012345");
    await focused(code);
    fireEvent.click(modal.getByRole("button", { name: "Renvoyer le code" }));
    await waitFor(() => expect(code.value).toBe(""));
    await focused(code);
    expect(modal.getByRole("status").textContent).toBe("Un nouveau code a été envoyé.");
    fireEvent.click(modal.getByRole("button", { name: "Recommencer" }));
    expect(await modal.findByRole("heading", { name: "Supprimer définitivement cet hommage ?" })).toBeTruthy();
    expect(modal.getByRole<HTMLInputElement>("textbox").value).toBe("");
    expect(action.mock.calls).toEqual([
      ["open"], ["send", intent, "SUPPRIMER"], ["verify", intent, "000000"],
      ["send", intent, "SUPPRIMER"], ["send", intent, "SUPPRIMER"], ["open"],
    ]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("requires a fresh intention after an unconfirmed final action and never announces success", async () => {
    const action = vi.fn<DeletionAction>().mockResolvedValueOnce({ outcome: "opened", intent })
      .mockResolvedValueOnce({ outcome: "refused" })
      .mockResolvedValueOnce({ outcome: "opened", intent: nextIntent });
    openMenu({ kind: "draft", act: action });
    fireEvent.click(screen.getByRole("button", { name: "Supprimer ce brouillon" }));
    const modal = within(screen.getByRole("dialog"));
    const confirm = modal.getByRole<HTMLButtonElement>("button", { name: "Supprimer" });
    await waitFor(() => expect(confirm.disabled).toBe(false));
    fireEvent.submit(confirm.closest("form")!);
    fireEvent.submit(confirm.closest("form")!);
    expect((await modal.findByRole("alert")).textContent).toContain("n’a pas pu être confirmée");
    expect(confirm.disabled).toBe(true);
    const restart = modal.getByRole("button", { name: "Recommencer" });
    await focused(restart);
    expect(screen.queryByText(/La suppression a été confirmée/)).toBeNull();
    fireEvent.click(restart);
    await waitFor(() => expect(confirm.disabled).toBe(false));
    expect(action.mock.calls).toEqual([["open"], ["confirm", intent], ["open"]]);
    expect(refresh).not.toHaveBeenCalled();
  });
});
