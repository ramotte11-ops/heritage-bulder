// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";

vi.mock("@/components/builder/guest/GuestBuilderRuntime", () => ({
  GuestBuilderRuntime: ({ account }: { account: string }) => <p>atelier de {account}</p>,
}));
vi.mock("@/components/builder/BuilderOpening", () => ({ BuilderOpening: () => <p>ouverture</p> }));
vi.mock("@/components/builder/guest/GuestRecoveryScreen", () => ({
  GuestRecoveryScreen: ({ onAction }: { onAction: () => void }) => <button onClick={onAction}>réessayer</button>,
}));

const { AccountWorkshop } = await import("./AccountWorkshop");
const { useSameAccount } = await import("./use-same-account");

const answer = vi.fn();
const signedIn = (account: string | null) => answer.mockResolvedValue(Response.json({ account }));
beforeEach(() => vi.stubGlobal("fetch", answer));
afterEach(() => {
  cleanup();
  answer.mockReset();
  vi.unstubAllGlobals();
});
const root = document.documentElement;
const showAgain = () => act(async () => void document.dispatchEvent(new Event("visibilitychange")));

describe("UX-F (F09) — the workshop of one account", () => {
  it("opens nothing before the account is known to be the one signed in", async () => {
    let reply!: (response: Response) => void;
    answer.mockReturnValue(new Promise<Response>((resolve) => (reply = resolve)));
    render(<AccountWorkshop account="A" />);
    expect(screen.queryByText("atelier de A")).toBeNull();
    await act(async () => reply(Response.json({ account: "A" })));
    expect(screen.getByText("atelier de A")).toBeTruthy();
  });

  it("shown again, the page stays hidden until the answer; unverified, it stays hidden and mounted", async () => {
    signedIn("A");
    render(<AccountWorkshop account="A" />);
    await screen.findByText("atelier de A");
    answer.mockRejectedValue(new Error("offline"));
    await showAgain();
    const retry = await screen.findByText("réessayer");
    expect(root.style.visibility).toBe("hidden");
    expect(screen.getByText("atelier de A")).toBeTruthy();
    signedIn("A");
    fireEvent.click(retry);
    await waitFor(() => expect(root.style.visibility).toBe(""));
  });

  it.each([["another account", "B"], ["a signed-out browser", null]])("leaves the page for %s", async (_, account) => {
    signedIn("A");
    const leave = vi.fn();
    const { result } = renderHook(() => useSameAccount("A", true, leave));
    await waitFor(() => expect(result.current.state).toBe("same"));
    signedIn(account);
    await showAgain();
    await waitFor(() => expect(leave).toHaveBeenCalled());
    expect(result.current.state).toBe("checking");
  });

  it("asks nothing when there is nothing to protect", () => {
    renderHook(() => useSameAccount("A", false));
    expect(answer).not.toHaveBeenCalled();
  });
});
