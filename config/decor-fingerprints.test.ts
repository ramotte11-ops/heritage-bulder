import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DECOR_DERIVATIVES } from "./decor-derivatives";
import { DECOR_FINGERPRINTS } from "./decor-fingerprints";

const ROOT = process.cwd();
const PUBLIC_ROOT = path.join(ROOT, "public");
const FINGERPRINT_ROOT = path.join(PUBLIC_ROOT, "assets", "fingerprinted");
const ENTRIES = Object.values(DECOR_FINGERPRINTS);

function publicFile(src: string): string {
  return path.join(PUBLIC_ROOT, ...src.replace(/^\//, "").split("/"));
}

function sourceFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) return sourceFiles(absolute);
    return /\.(?:css|js|jsx|mjs|ts|tsx)$/.test(entry.name) ? [absolute] : [];
  });
}

describe("Mission 06-D — immutable decor fingerprints", () => {
  it("contains exactly the twelve audited resources and the twelve 13-L2 Épure Hero resources, the four 13-L2-R1 selector illustrations, the twenty-one 13-B.01 pilot resources, the eighty-four 13-B.03 cultural resources, the hundred 13-B.04 cultural Avis resources, the hundred 13-B.05 cultural Cérémonie resources, the seventy-five 13-B.06 cultural Récit de vie resources, the hundred and ten 13-B.07 cultural Traditions resources, the eighty-one 13-B.08 cultural Gallery resources, the hundred and ninety-six 13-B.10 cultural Symbolic gestures resources, the forty 13-B.11 cultural Video resources, the eighty-two 13-B.12 cultural Contributions resources, the COR-01 derivatives and no untracked immutable file", () => {
    expect(ENTRIES).toHaveLength(942);
    expect(new Set(ENTRIES.map((entry) => entry.src)).size).toBe(942);
    expect(new Set(ENTRIES.map((entry) => entry.sha256)).size).toBe(942);

    const files = readdirSync(FINGERPRINT_ROOT).sort();
    const declared = [...ENTRIES.map((entry) => entry.src), ...Object.values(DECOR_DERIVATIVES)].map((src) => path.basename(src)).sort();
    expect(files).toEqual(declared);
  });

  it.each(Object.entries(DECOR_FINGERPRINTS))(
    "%s keeps its original bytes and binds its URL to their complete SHA-256",
    (_key, entry) => {
      const original = readFileSync(publicFile(entry.originalSrc));
      const fingerprinted = readFileSync(publicFile(entry.src));
      const digest = createHash("sha256").update(fingerprinted).digest("hex");

      expect(fingerprinted.equals(original)).toBe(true);
      expect(fingerprinted.byteLength).toBe(entry.bytes);
      expect(digest).toBe(entry.sha256);
      expect(path.basename(entry.src)).toBe(`${entry.sha256}-${path.basename(entry.originalSrc)}`);
    },
  );

  it("leaves no runtime reference able to bypass the fingerprinted URLs", () => {
    const roots = ["app", "components", "config", "styles"].map((dir) => path.join(ROOT, dir));
    const manifest = path.join(ROOT, "config", "decor-fingerprints.ts");

    for (const file of roots.flatMap(sourceFiles)) {
      if (file === manifest) continue;
      const source = readFileSync(file, "utf8");
      const bypassed = ENTRIES.filter((entry) => source.includes(entry.originalSrc)).map((entry) => entry.originalSrc);
      expect(bypassed, `${path.relative(ROOT, file)} still references an original asset`).toEqual([]);
    }
  });

  it("scopes the one-year immutable header to the fingerprint directory only", () => {
    const netlify = readFileSync(path.join(ROOT, "netlify.toml"), "utf8");
    expect(netlify).toContain('for = "/assets/fingerprinted/*"');
    expect(netlify).toContain('Cache-Control = "public, max-age=31536000, immutable"');
    expect(netlify).not.toMatch(/for\s*=\s*["']\/assets\/\*["']/);
    expect(netlify.match(/max-age=31536000, immutable/g)).toHaveLength(1);
  });
});
