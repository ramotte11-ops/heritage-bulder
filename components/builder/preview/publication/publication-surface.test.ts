import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guard: a Server Component that calls `surfaceClass()` imported
 * from the client module `publication-parts.tsx` renders a 500 ("Attempted to
 * call surfaceClass() from the server"). jsdom unit tests cannot see that
 * boundary, so the rule is checked on the sources.
 */
const root = join(__dirname, "..", "..", "..", "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

describe("publication surface — server-safe class names", () => {
  it("publication-surface.ts is not a client module", () => {
    expect(read("components/builder/preview/publication/publication-surface.ts")).not.toMatch(/^\s*["']use client["']/m);
  });

  it.each(["app/activate/page.tsx", "app/owner/cle/page.tsx"])("%s takes surfaceClass from the server-safe module", (page) => {
    const source = read(page);
    expect(source).not.toMatch(/^\s*["']use client["']/m);
    expect(source).toMatch(/import \{ surfaceClass \} from "@\/components\/builder\/preview\/publication\/publication-surface";/);
    expect(source).not.toMatch(/import \{[^}]*\bsurfaceClass\b[^}]*\} from "@\/components\/builder\/preview\/publication\/publication-parts";/);
  });
});
