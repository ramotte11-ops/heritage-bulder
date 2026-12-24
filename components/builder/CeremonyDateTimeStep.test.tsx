// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const { useRouter, routerRefresh } = vi.hoisted(() => {
  const refresh = vi.fn();
  return { routerRefresh: refresh, useRouter: vi.fn(() => ({ refresh })) };
});
vi.mock("next/navigation", () => ({ useRouter }));

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
}));

const { CeremonyDateTimeStep } = await import("./CeremonyDateTimeStep");

afterEach(cleanup);
beforeEach(() => routerRefresh.mockClear());

const CONTENT = {
  hero: { displayName: "Jean Dupont", birth: null, death: null, shortPhrase: null, photo: null },
  guidedFlow: { A04: { status: "completed", answer: "yes" } },
  ceremony: { date: "2026-11-03", time: "14:00", venueName: null, address: null, access: null, note: null },
};

function baseProps(overrides: Partial<Parameters<typeof CeremonyDateTimeStep>[0]> = {}) {
  return {
    language: "fr" as const,
    content: CONTENT,
    persist: vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" }),
    ...overrides,
  } as Parameters<typeof CeremonyDateTimeStep>[0];
}

const hour = () => screen.getByLabelText("Heure") as HTMLSelectElement;
const minutes = () => screen.getByLabelText("Minutes") as HTMLSelectElement;
const shownTime = () => `${hour().value}:${minutes().value}`;
function chooseTime(value: string) {
  const [h, m] = value.split(":");
  fireEvent.change(hour(), { target: { value: h } });
  fireEvent.change(minutes(), { target: { value: m } });
}

describe("CeremonyDateTimeStep — l'heure (UX-F, « Définir » tronqué sur Android)", () => {
  it("never relies on the clock Android draws itself", () => {
    const { container } = render(<CeremonyDateTimeStep {...baseProps()} />);
    expect(container.querySelector('input[type="time"]')).toBeNull();
    expect(shownTime()).toBe("14:00");
    expect(hour().selectedOptions[0].textContent).toBe("14 h");
  });

  it("offers every minute, and an hour alone is already a whole time", () => {
    const content = { ...CONTENT, ceremony: { ...CONTENT.ceremony, time: null } };
    render(<CeremonyDateTimeStep {...baseProps({ content })} />);
    expect(minutes().disabled).toBe(true);
    fireEvent.change(hour(), { target: { value: "09" } });
    expect(shownTime()).toBe("09:00");
    expect(minutes().options).toHaveLength(60);
    fireEvent.change(hour(), { target: { value: "" } });
    expect(shownTime()).toBe(":");
  });

  it("keeps the minutes when only the hour changes", () => {
    const content = { ...CONTENT, ceremony: { ...CONTENT.ceremony, time: "10:42" } };
    render(<CeremonyDateTimeStep {...baseProps({ content })} />);
    fireEvent.change(hour(), { target: { value: "16" } });
    expect(shownTime()).toBe("16:42");
  });

  it.each([["en", "Time", "2 PM"], ["es", "Hora", "14"]] as const)("%s: the hour as the tribute writes it", (language, label, text) => {
    render(<CeremonyDateTimeStep {...baseProps({ language })} />);
    expect((screen.getByLabelText(label) as HTMLSelectElement).selectedOptions[0].textContent).toBe(text);
  });
});

describe("CeremonyDateTimeStep — modification et persistance", () => {
  it("persists an initially empty time selected during first creation", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    const content = { ...CONTENT, ceremony: { ...CONTENT.ceremony, date: null, time: null } };
    render(<CeremonyDateTimeStep {...baseProps({ content, persist })} />);

    chooseTime("09:15");
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(persist.mock.calls.at(-1)?.[0].ceremony.time).toBe("09:15");
  });

  it("persists an edited stored time before completing A05", async () => {
    const persist = vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    render(<CeremonyDateTimeStep {...baseProps({ persist })} />);

    chooseTime("16:45");
    fireEvent.click(screen.getByRole("button", { name: /continuer/i }));

    await vi.waitFor(() => expect(routerRefresh).toHaveBeenCalled());
    expect(persist).toHaveBeenCalledTimes(2);
    expect(persist.mock.calls[0][0].ceremony.time).toBe("16:45");
    expect(persist.mock.calls[0][0].guidedFlow.A05).toBeUndefined();
    expect(persist.mock.calls[1][0].ceremony.time).toBe("16:45");
    expect(persist.mock.calls[1][0].guidedFlow.A05).toEqual({ status: "completed" });
  });

  it("reloads the exact persisted time", () => {
    const { unmount } = render(<CeremonyDateTimeStep {...baseProps()} />);
    chooseTime("16:45");
    unmount();

    render(
      <CeremonyDateTimeStep
        {...baseProps({ content: { ...CONTENT, ceremony: { ...CONTENT.ceremony, time: "16:45" } } })}
      />,
    );

    expect(shownTime()).toBe("16:45");
  });
});
