// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { throughA02 } from "@/lib/memorial/assembly/test-fixtures";
import { resolveJourney } from "./journey";
import { HOME, parseNavigation } from "./navigation";
import { readLastStep, rememberLastStep, resolveLastStep } from "./last-step";

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

const snapshot = resolveJourney(throughA02());
const opened = snapshot.sections.flatMap((section) => section.screens).filter((screen) => screen.accessible && screen.id !== snapshot.current);
const locked = snapshot.sections.flatMap((section) => section.screens).find((screen) => !screen.accessible);

describe("last step", () => {
  it("each tribute remembers its own, and never an answer", () => {
    rememberLastStep("a", { ...HOME, screen: opened[0].id });
    expect(resolveLastStep(readLastStep("a"), snapshot)?.screen).toBe(opened[0].id);
    expect(readLastStep("b")).toBeNull();
    expect(parseNavigation(Object.fromEntries(new URLSearchParams(readLastStep("a")!))).screen).toBe(opened[0].id);
  });

  it("back in the normal progression, nothing is left to remember", () => {
    rememberLastStep("a", { ...HOME, screen: opened[0].id });
    rememberLastStep("a", HOME);
    expect(readLastStep("a")).toBeNull();
  });

  it("falls back when the screen is the next one anyway, locked, unknown or unreadable", () => {
    const at = (screen: string) => new URLSearchParams({ etape: screen }).toString();
    expect(resolveLastStep(null, snapshot)).toBeNull();
    expect(resolveLastStep("%%%", snapshot)).toBeNull();
    expect(resolveLastStep(at("nowhere"), snapshot)).toBeNull();
    rememberLastStep("a", { ...HOME, screen: snapshot.current });
    expect(resolveLastStep(readLastStep("a"), snapshot)).toBeNull();
    if (locked) {
      rememberLastStep("a", { ...HOME, screen: locked.id });
      expect(resolveLastStep(readLastStep("a"), snapshot)).toBeNull();
    }
  });

  it("a refused storage never breaks the workshop", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("refused"); });
    expect(() => rememberLastStep("a", { ...HOME, screen: opened[0].id })).not.toThrow();
    expect(readLastStep("a")).toBeNull();
  });
});
