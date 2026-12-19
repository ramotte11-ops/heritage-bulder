// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PublishedActions } from "./PublishedActions";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "share");
  Reflect.deleteProperty(navigator, "clipboard");
});

function setClipboard(writeText: ((text: string) => Promise<void>) | undefined) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: writeText ? { writeText } : undefined });
}

/** T2-UX lot 3 — UX-10: the success screen's ways out. */
describe("PublishedActions", () => {
  it("opens the public tribute in a new tab, keeps « Revenir à la création » and adds the family space", () => {
    const back = vi.fn();
    render(<PublishedActions language="fr" publicSlug="abc123def456" onBackToCreation={back} />);
    const view = screen.getByRole("link", { name: /Voir mon hommage/ });
    expect(view.getAttribute("href")).toBe("/hommage/abc123def456");
    expect(view.getAttribute("target")).toBe("_blank");
    expect(view.getAttribute("rel")).toBe("noopener noreferrer");
    expect(view.textContent).toContain("(s’ouvre dans un nouvel onglet)");
    expect(screen.getByRole("link", { name: "Retour à mon espace famille" }).getAttribute("href")).toBe("/owner");
    fireEvent.click(screen.getByRole("button", { name: "Revenir à la création" }));
    expect(back).toHaveBeenCalledOnce();
  });

  it("says « Adresse copiée » only once the clipboard write has resolved", async () => {
    let resolve: () => void = () => {};
    const writeText = vi.fn(() => new Promise<void>((done) => { resolve = done; }));
    setClipboard(writeText);
    const { container } = render(<PublishedActions language="fr" publicSlug="abc123def456" onBackToCreation={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Copier l’adresse" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/hommage/abc123def456`);
    expect(screen.queryByText("Adresse copiée.")).toBeNull();
    await act(async () => resolve());
    expect(screen.getByText("Adresse copiée.")).toBeTruthy();
    expect(container.querySelector("[data-published-address]")).toBeNull();
  });

  it("shows the address to select by hand when the clipboard refuses — never a false confirmation", async () => {
    setClipboard(vi.fn(() => Promise.reject(new Error("denied"))));
    const { container } = render(<PublishedActions language="en" publicSlug="abc123def456" onBackToCreation={() => {}} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy the address" })));
    expect(screen.queryByText("Address copied.")).toBeNull();
    expect(screen.getByText("Select the address below to copy it.")).toBeTruthy();
    expect((container.querySelector("[data-published-address]") as HTMLInputElement).value)
      .toBe(`${window.location.origin}/hommage/abc123def456`);
  });

  it("falls back to the selectable address without any clipboard", async () => {
    setClipboard(undefined);
    const { container } = render(<PublishedActions language="es" publicSlug="abc123def456" onBackToCreation={() => {}} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copiar la dirección" })));
    expect(screen.getByText("Seleccione la dirección a continuación para copiarla.")).toBeTruthy();
    expect(container.querySelector("[data-published-address]")).not.toBeNull();
  });

  it("offers « Partager » only where the device has a share sheet, and stays silent when it is dismissed", async () => {
    const first = render(<PublishedActions language="fr" publicSlug="abc123def456" onBackToCreation={() => {}} />);
    expect(screen.queryByRole("button", { name: "Partager" })).toBeNull();
    first.unmount();

    const share = vi.fn(() => Promise.reject(new DOMException("closed", "AbortError")));
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    render(<PublishedActions language="fr" publicSlug="abc123def456" onBackToCreation={() => {}} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Partager" })));
    expect(share).toHaveBeenCalledWith({ url: `${window.location.origin}/hommage/abc123def456` });
    expect(screen.queryByText(/Sélectionnez l’adresse/)).toBeNull();
  });

  it("without a confirmed public address yet: no link, no copy, the two ways back remain", () => {
    render(<PublishedActions language="fr" publicSlug={null} onBackToCreation={() => {}} />);
    expect(screen.queryByRole("link", { name: /Voir mon hommage/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Copier l’adresse" })).toBeNull();
    expect(screen.getByRole("link", { name: "Retour à mon espace famille" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revenir à la création" })).toBeTruthy();
  });
});
