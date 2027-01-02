// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const { seen } = vi.hoisted(() => ({ seen: [] as unknown[] }));
vi.mock("next/link", () => ({
  default: ({ prefetch, children, ...props }: { prefetch?: boolean | null; children: React.ReactNode; href: string }) => {
    seen.push(prefetch);
    return <a {...props}>{children}</a>;
  },
}));

const { default: IntentLink } = await import("./IntentLink");

afterEach(() => {
  cleanup();
  seen.length = 0;
});

describe("IntentLink", () => {
  it.each(["pointerEnter", "focus"] as const)("prepares nothing by being on screen, then the page on %s", (gesture) => {
    const own = vi.fn();
    render(<IntentLink href="/owner" onPointerEnter={own} onFocus={own}>Mon espace</IntentLink>);
    const link = screen.getByRole("link", { name: "Mon espace" });
    expect(link.getAttribute("href")).toBe("/owner");
    expect(seen).toEqual([false]);
    fireEvent[gesture](link);
    expect(seen.at(-1)).toBeNull();
    expect(own).toHaveBeenCalledTimes(1);
  });

  it("keeps an explicit choice", () => {
    render(<IntentLink href="/hommage/x" prefetch={false}>Voir</IntentLink>);
    fireEvent.pointerEnter(screen.getByRole("link"));
    expect(seen.every((value) => value === false)).toBe(true);
  });
});

/** Every private page is built on each request: a plain `next/link` there prepares all the links it shows. */
describe("the private screens, families' and partners'", () => {
  const root = join(import.meta.dirname, "../..");
  const files = ["components/owner", "components/builder", "components/commerce", "app/owner", "components/partners", "app/partenaire", "app/avec", "app/admin/partenaires"].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: "utf8" })
      .filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
      .map((name) => join(folder, name)),
  );

  it("never prepare a page before the family reaches for it", () => {
    const eager = files.filter((file) => {
      const source = readFileSync(join(root, file), "utf8");
      if (!/import Link\b.* from "next\/link"/.test(source)) return false;
      return (source.match(/<Link\b[^>]*>/g) ?? []).some((tag) => !tag.includes("prefetch={false}"));
    });
    expect(eager).toEqual([]);
  });
});
