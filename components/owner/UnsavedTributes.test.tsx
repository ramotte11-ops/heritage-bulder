// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createGuestDraftV3 } from "@/lib/guest-draft/guest-draft-v3";

const push = vi.hoisted(() => vi.fn());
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
});

describe("UX-F (F09) — the tributes begun in this browser", () => {
  it("shows nothing without one", async () => {
    const listStarted = vi.fn(async () => []);
    const createStore = () => ({ listStarted, resume: vi.fn() });
    const { container } = render(<UnsavedTributes language="fr" createStore={createStore} />);
    await waitFor(() => expect(listStarted).toHaveBeenCalled());
    expect(container.innerHTML).toBe("");
  });

  it("names each of them and reopens the chosen one", async () => {
    const resume = vi.fn(async () => ({ ok: true as const }));
    const createStore = () => ({ listStarted: async () => [draft("a", "Rani Facteur"), draft("b", null)], resume });
    render(<UnsavedTributes language="fr" createStore={createStore} />);
    fireEvent.click(await screen.findByRole("button", { name: "Reprendre l'hommage à Rani Facteur" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/creer?espace=1"));
    expect(resume).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("says when one cannot be reopened, and stays", async () => {
    const createStore = () => ({ listStarted: async () => [draft("a", "Rani Facteur")], resume: async () => ({ ok: false as const }) });
    render(<UnsavedTributes language="fr" createStore={createStore} />);
    fireEvent.click(await screen.findByRole("button", { name: /Rani Facteur/ }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
});
