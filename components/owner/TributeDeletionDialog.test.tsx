// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DeletionAction } from "@/lib/owner/memorial-deletion";
import { FamilyDeletionNotice, type TributeDeletionControl } from "./TributeDeletionDialog";
import { TributeVisibilityMenu } from "./TributeVisibilityMenu";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const intent = "a02536c2-9fb5-4db8-a50d-bc259abc1a37";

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
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce());
    expect(screen.getByRole("status").textContent).toContain("purge");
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
    expect(document.activeElement).toBe(within(dialog).getByRole("heading"));
    fireEvent.change(code, { target: { value: "123456" } });
    fireEvent.click(within(dialog).getByRole("button", { name: next }));
    expect(await within(dialog).findByText(verified)).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
    expect(action.mock.calls).toEqual([["open"], ["send", intent, word], ["verify", intent, "123456"]]);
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
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(action).toHaveBeenLastCalledWith("cancel", intent);
    expect(refresh).not.toHaveBeenCalled();
  });
});
