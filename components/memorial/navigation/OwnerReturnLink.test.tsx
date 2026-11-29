// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch, ...props }: { href: string; children: ReactNode; prefetch?: boolean }) => {
    void prefetch;
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  },
}));

const { OwnerReturnLink } = await import("./OwnerReturnLink");

afterEach(cleanup);

describe("OwnerReturnLink", () => {
  it.each([
    ["fr", "Retour à mon espace"],
    ["en", "Back to my space"],
    ["es", "Volver a mi espacio"],
  ] as const)("uses the existing %s translation", (language, label) => {
    render(<OwnerReturnLink href="/owner?hommage=memorial-a" language={language} skinVariant="light" />);

    const link = screen.getByRole("link", { name: label });
    expect(link.textContent).toBe(label);
    expect(link.getAttribute("href")).toBe("/owner?hommage=memorial-a");
    expect(link.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("carries the memorial's visual variant without changing the memorial layout", () => {
    render(<OwnerReturnLink href="/owner" language="fr" skinVariant="dark" />);

    expect(screen.getByRole("link").getAttribute("data-variant")).toBe("dark");
    expect(screen.getByRole("link").getAttribute("data-owner-return")).toBe("");
  });

  it("is fixed out of flow, safe-area aware, and keeps a 44px touch target", () => {
    const css = readFileSync(path.join(import.meta.dirname, "OwnerReturnLink.module.css"), "utf8");

    expect(css).toMatch(/position:\s*fixed/);
    expect(css).toMatch(/safe-area-inset-top/);
    expect(css).toMatch(/safe-area-inset-left/);
    expect(css).toMatch(/min-width:\s*2\.75rem/);
    expect(css).toMatch(/min-height:\s*2\.75rem/);
  });
});
