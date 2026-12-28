// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  const trigger = screen.getByRole("button", { name: "Gérer l’hommage de Camille Durand" });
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

describe("UX-B — tribute stage on the card", () => {
  it.each([
    ["in_preparation", "finished", "Terminé, non publié"],
    ["published", "publishedWithChanges", "Publié, avec des modifications à publier"],
  ] as const)("%s + %s", (state, stage, label) => {
    render(<TributeCard tribute={{ ...tribute, state }} photo={null} language="fr" notes={[]} stage={stage} />);
    expect(screen.getByText(label)).toBeTruthy();
  });
});

describe("tribute visibility controls", () => {
  it("only offers actions enabled by the server, on the matching card", () => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    const { rerender } = render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} />);
    expect(screen.queryByRole("button", { name: /Gérer l’hommage/ })).toBeNull();
    rerender(<TributeCard tribute={{ ...tribute, state: "in_preparation", publicSlug: null }} photo={null} language="fr" notes={[]} visibility={{ operation: "withdraw", submitAction }} />);
    expect(screen.queryByRole("button", { name: /Gérer l’hommage/ })).toBeNull();
    rerender(<TributeCard tribute={{ ...tribute, state: "voluntarily_withdrawn" }} photo={null} language="fr" notes={[]} visibility={{ operation: "restore", submitAction }} />);
    expect(screen.getByText("Privé")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Voir l’hommage" })).toBeNull();
    expect(screen.getAllByRole("link").some((link) => link.getAttribute("href") === "/builder/tribute?reprise=1")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /Gérer l’hommage/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remettre en ligne" }));
    expect(screen.getByRole("dialog", { name: "Remettre votre hommage en ligne ?" })).toBeTruthy();
  });

  it("14-T2 F1: a tribute kept private by its Premium conversion is labelled as such and can be put back online", () => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    const kept = { ...tribute, state: "kept_private_after_conversion" as const, publicSlug: null };
    render(<TributeCard tribute={kept} photo={null} language="fr" notes={[]} visibility={{ operation: "restore", submitAction }} />);
    expect(screen.getByText("Privé — Premium actif")).toBeTruthy();
    expect(screen.queryByText("Privé")).toBeNull();
    expect(screen.getByText(/Vous seuls décidez de le remettre en ligne/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Voir l’hommage" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Gérer l’hommage/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remettre en ligne" }));
    expect(screen.getByRole("dialog", { name: "Remettre votre hommage en ligne ?" })).toBeTruthy();
    cleanup();
    for (const [language, label] of [["en", "Private — Premium active"], ["es", "Privado — Premium activo"]] as const) {
      render(<TributeCard tribute={kept} photo={null} language={language} notes={[]} />);
      expect(screen.getByText(label)).toBeTruthy();
      cleanup();
    }
  });

  it("closes on Escape or cancel and restores focus without submitting", () => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]} visibility={{ operation: "withdraw", submitAction }} />);
    const trigger = screen.getByRole("button", { name: /Gérer l’hommage/ });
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
    expect(screen.getByRole("status").textContent).toBe("");
    expect(button.hasAttribute("disabled")).toBe(true);
    await act(async () => confirm("confirmed"));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Votre hommage est désormais privé.");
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
    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.getByRole("article").getAttribute("data-tribute-state")).toBe("published");
    expect(refresh).not.toHaveBeenCalled();
  });

  it.each([
    ["fr", "Gérer l’hommage de Camille Durand", "Remettre en ligne", "La dernière version publiée de votre hommage est de nouveau en ligne."],
    ["en", "Manage the tribute to Camille Durand", "Put back online", "Your last published tribute is back online."],
    ["es", "Gestionar el homenaje a Camille Durand", "Volver a mostrar en línea", "La última versión publicada de tu homenaje vuelve a estar en línea."],
  ] as const)("announces confirmed restoration in %s and keeps focus through a card refresh", async (language, name, action, message) => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    const { rerender } = render(<TributeCard tribute={{ ...tribute, state: "voluntarily_withdrawn" }}
      photo={null} language={language} notes={[]} visibility={{ operation: "restore", submitAction }} />);
    const trigger = screen.getByRole("button", { name });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: action }));
    await act(async () => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: action })));
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe(message);
    expect(document.activeElement).toBe(trigger);
    rerender(<TributeCard tribute={tribute} photo={null} language={language} notes={[]}
      visibility={{ operation: "withdraw", submitAction }} />);
    expect(screen.getByRole("button", { name })).toBe(trigger);
    expect(document.activeElement).toBe(trigger);
    expect(screen.getByRole("status").textContent).toBe(message);
  });

  it("09-Q: with its address, the same window confirms the return online; the card reloads once it is closed", async () => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    render(<TributeCard tribute={{ ...tribute, state: "voluntarily_withdrawn", sharing: { publicSlug: "abc123def456", state: "private", until: null, premium: false } }}
      photo={null} language="fr" notes={[]} visibility={{ operation: "restore", submitAction }} />);
    const trigger = screen.getByRole("button", { name: /Gérer l’hommage/ });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Remettre en ligne" }));
    await act(async () => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Remettre en ligne" })));
    const dialog = screen.getByRole("dialog", { name: "Votre hommage est de nouveau accessible à vos proches." });
    expect(document.activeElement?.textContent).toBe("Votre hommage est de nouveau accessible à vos proches.");
    expect([...dialog.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual(["/hommage/abc123def456", "/owner/hommages/tribute/partager"]);
    expect(within(dialog).queryByRole("button", { name: "Remettre en ligne" })).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Fermer" }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(trigger);
  });

  it("uses the card link as a focus fallback if the refreshed card offers no more actions", async () => {
    const submitAction = vi.fn(async () => "confirmed" as const);
    const { rerender } = render(<TributeCard tribute={tribute} photo={null} language="fr" notes={[]}
      visibility={{ operation: "withdraw", submitAction }} />);
    const confirm = openWithdrawal().getByRole("button", { name: "Rendre privé" });
    await act(async () => fireEvent.click(confirm));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Gérer l’hommage de Camille Durand" }));
    rerender(<TributeCard tribute={{ ...tribute, state: "voluntarily_withdrawn" }} photo={null} language="fr" notes={[]} />);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("link", { name: "Reprendre l’atelier" })));
  });
});
