// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createGuestDraftV3 } from "@/lib/guest-draft/guest-draft-v3";

const push = vi.hoisted(() => vi.fn());
const check = vi.hoisted(() => ({ state: "same" }));
vi.mock("./use-same-account", () => ({ useSameAccount: () => ({ state: check.state, check: () => {} }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { UnsavedTributes } = await import("./UnsavedTributes");

function draft(draftId: string, displayName: string | null) {
  const created = createGuestDraftV3({
    draftId,
    transferKey: `${draftId}-key`,
    now: "2026-12-24T09:00:00.000Z",
    content: { hero: { displayName, birth: null, death: null, shortPhrase: null, photo: null } } as never,
  });
  if (!created.ok) throw new Error(created.reason);
  return created.draft;
}

afterEach(() => {
  cleanup();
  push.mockReset();
  check.state = "same";
});

describe("UX-F (F09) — the tributes begun in this browser", () => {
  it("shows nothing without one", async () => {
    const listStarted = vi.fn(async () => []);
    const createStore = () => ({ listStarted, resume: vi.fn() });
    const { container } = render(<UnsavedTributes language="fr" account="account-a" createStore={createStore} />);
    await waitFor(() => expect(listStarted).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("names each of them and reopens the chosen one", async () => {
    const resume = vi.fn(async () => ({ ok: true as const }));
    const createStore = (account: string | null) => ({ listStarted: async () => (account === "account-a" ? [draft("a", "Rani Facteur"), draft("b", null)] : []), resume });
    render(<UnsavedTributes language="fr" account="account-a" createStore={createStore} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reprendre l'hommage à Rani Facteur" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/owner/creer"));
    expect(resume).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("says when one cannot be reopened, and stays", async () => {
    const createStore = (account: string | null) => ({ listStarted: async () => (account === "account-a" ? [draft("a", "Rani Facteur")] : []), resume: async () => ({ ok: false as const }) });
    render(<UnsavedTributes language="fr" account="account-a" createStore={createStore} />);
    fireEvent.click(await screen.findByRole("button", { name: /Rani Facteur/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it.each(["checking", "unreachable"])("names nothing while the account is « %s »", async (state) => {
    check.state = state;
    const listStarted = vi.fn(async () => [draft("a", "Rani Facteur")]);
    const createStore = (account: string | null) => ({ listStarted: account === null ? async () => [] : listStarted, resume: vi.fn() });
    const { container } = render(<UnsavedTributes language="fr" account="account-a" createStore={createStore} />);
    await waitFor(() => expect(listStarted).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("says a guest draft is there without its name, and attributes it to no one", async () => {
    const resume = vi.fn();
    const createStore = (account: string | null) => ({ listStarted: async () => (account === null ? [draft("g", "Rani Facteur")] : []), resume });
    const { container } = render(<UnsavedTributes language="fr" account="account-b" createStore={createStore} />);
    expect((await screen.findByRole("link")).getAttribute("href")).toBe("/creer");
    expect(container.textContent).not.toContain("Rani");
    expect(resume).not.toHaveBeenCalled();
  });
});
