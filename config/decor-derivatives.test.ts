import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { DECOR_DERIVATIVES } from "./decor-derivatives";
import { DECOR_FINGERPRINTS } from "./decor-fingerprints";

interface Line {
  master: string;
  masterSha256: string;
  masterBytes: number;
  derivative: string;
  derivativeBytes: number;
  size: [number, number];
  /** `opaque`: a full alpha channel, kept (text smoothing depends on it). */
  alpha: "lossless" | "opaque" | null;
  quality: number;
  ssimulacra2: number;
}

const ROOT = process.cwd();
const MANIFEST = JSON.parse(readFileSync(path.join(ROOT, "scripts/decor-derivatives/manifest.json"), "utf8")) as Line[];
const file = (src: string) => path.join(ROOT, "public", ...src.slice(1).split("/"));
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
/** The address the page uses for a Master: its fingerprinted copy when it has one. */
const served = new Map<string, string>(Object.values(DECOR_FINGERPRINTS).map(({ originalSrc, src }) => [originalSrc, src]));

describe("COR-01 — the AVIF derivatives of the Studio Masters", () => {
  it("declares exactly the derivatives of the manifest, under the address each Master is used at", () => {
    expect(Object.entries(DECOR_DERIVATIVES)).toEqual(MANIFEST.map(({ master, derivative }) => [served.get(master) ?? master, derivative]));
    expect(new Set(Object.values(DECOR_DERIVATIVES)).size).toBe(MANIFEST.length);
  });

  it.each(MANIFEST)("$master: untouched, and its derivative keeps its size and its transparency", async (line) => {
    const master = readFileSync(file(line.master));
    const derivative = readFileSync(file(line.derivative));
    expect(sha256(master)).toBe(line.masterSha256);
    expect(path.basename(line.derivative).startsWith(`${sha256(derivative)}-`)).toBe(true);
    expect(derivative.byteLength).toBe(line.derivativeBytes);
    expect(derivative.byteLength).toBeLessThan(master.byteLength * 0.8);

    const [drawn, source] = await Promise.all([sharp(derivative).metadata(), sharp(master).metadata()]);
    expect([drawn.width, drawn.height]).toEqual([source.width, source.height]);
    expect(drawn.hasAlpha).toBe(source.hasAlpha);
    expect(drawn.hasAlpha).toBe(line.alpha !== null);
    // Visually lossless, on a light and on a dark ground.
    expect(line.ssimulacra2).toBeGreaterThanOrEqual(90);
  });

  it("keeps every address usable in CSS and in `srcset`", () => {
    for (const derivative of Object.values(DECOR_DERIVATIVES)) expect(derivative).toMatch(/^\/assets\/fingerprinted\/[0-9a-f]{64}-[\w.-]+\.avif$/);
  });
});
