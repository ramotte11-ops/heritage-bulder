import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(`redirect:${path}`); } }));

describe("page racine", () => {
  it("mène à l'espace famille", async () => {
    const { default: HomePage } = await import("./page");
    expect(() => HomePage()).toThrow("redirect:/owner");
  });
});
