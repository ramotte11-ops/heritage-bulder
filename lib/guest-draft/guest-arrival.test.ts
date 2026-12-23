// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readGuestArrival } from "./guest-arrival";

function arrive(type: string | null, { from = "", path = window.location.pathname } = {}) {
  vi.spyOn(performance, "getEntriesByType").mockReturnValue(
    type === null ? [] : [{ type, name: `${window.location.origin}${path}` } as unknown as PerformanceEntry],
  );
  vi.spyOn(document, "referrer", "get").mockReturnValue(from);
  return readGuestArrival();
}

afterEach(() => vi.restoreAllMocks());

describe("readGuestArrival", () => {
  it("an opened page is a return; a reload, Back and the save page are not", () => {
    expect(arrive("navigate")).toBe("return");
    expect(arrive("navigate", { from: "https://exemple.test/brouillon" })).toBe("return");
    expect(arrive("reload")).toBe("stay");
    expect(arrive("back_forward")).toBe("stay");
    expect(arrive("navigate", { from: `${window.location.origin}/brouillon` })).toBe("stay");
  });
  it("reached inside the site: a return; unknown: the screen is kept", () => {
    expect(arrive("reload", { path: "/owner" })).toBe("return");
    expect(arrive(null)).toBe("stay");
  });
});
