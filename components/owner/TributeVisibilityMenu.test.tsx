// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FamilyTribute } from "@/lib/owner/family-space";
import { TributeCard } from "./TributeCard";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const tribute: FamilyTribute = {
  id: "tribute",
  displayName: "Camille Durand",
  language: "fr",
  state: "published",
  years: "1948 – 2023",
  photo: null,
  publicSlug: "abc123def456",
  freeDeadlines: null,
};

function openWithdrawal() {
  const trigger = screen.getByRole("button", { name: "Visibilité de l’hommage de Camille Durand" });
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Retirer de la publication" }));
  return within(screen.getByRole("dialog", { name: "Rendre votre hommage privé ?" }));
}

beforeEach(() => {
  refresh.mockReset();
  // jsdom does not implement modal focus or the dialog top layer.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    } },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("tribute visibility controls", () => {
  it("only offers actions enabled by the server, on the matching card", () => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    const { rerender } = render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} />);
    expect(screen.queryByRole("button", { name: /Visibilité/ })).toBeNull();
    rerender(<TributeCard tribute={{ ...tribute, state: "in_preparation", publicSlug: null }} photo={null} language="fr" notes={[]} visibility={{ operation: "withdraw", submitAction }} />);
    expect(screen.queryByRole("button", { name: /Visibilité/ })).toBeNull();
    rerender(<TributeCard tribute={{ ...tribute, state: "voluntarily_withdrawn" }} photo={null} language="fr" notes={[]} visibility={{ operation: "restore", submitAction }} />);
    expect(screen.getByText("Privé")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Voir l’hommage" })).toBeNull();
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "/builder/tribute")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Visibilité/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remettre en ligne" }));
    expect(screen.getByRole("dialog", { name: "Remettre votre hommage en ligne ?" })).toBeTruthy();
  });

  it("closes on Escape or cancel and restores focus without submitting", () => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} visibility={{ operation: "withdraw", submitAction }} />);
    const trigger = screen.getByRole("button", { name: /Visibilité/ });
    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByRole("button", { name: "Retirer de la publication" }), { key: "Escape" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(openWithdrawal().getByRole("button", { name: "Annuler" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(submitAction).not.toHaveBeenCalled();
  });

  it("submits only once, waits for confirmation and reloads the server state after success", async () => {
    let confirm!: (value: "confirmed") => void;
    const submitAction = vi.fn(() => new Promise<"confirmed">((resolve) => { confirm = resolve; }));
    render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} visibility={{ operation: "withdraw", submitAction }} />);
    const button = openWithdrawal().getByRole("button", { name: "Rendre privé" });
    const form = button.closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(submitAction).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(button.hasAttribute("disabled")).toBe(true);
    await act(async () => confirm("confirmed"));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["unavailable", /La demande n’a pas pu être confirmée/],
    ["expired", /La période de publication est terminée/],
  ] as const)("shows %s without asserting success", async (status, message) => {
    const submitAction = vi.fn(async () => status);
    render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} visibility={{ operation: "withdraw", submitAction }} />);
    fireEvent.click(openWithdrawal().getByRole("button", { name: "Rendre privé" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(message);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });
});
