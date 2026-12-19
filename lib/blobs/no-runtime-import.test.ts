import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// CR-0.3 — vague 1 T5-B2 : « aucun branchement runtime ». Tant que la vague
// d'intégration n'est pas ouverte, aucun fichier exécuté par l'application
// (pages, routes, composants, fonctions Netlify, proxy, scripts, bibliothèque
// non-test) n'importe lib/blobs/**. Le banc lib/blobs/testing/** n'est
// importable que par des tests. Ce verrou est levé explicitement, en
// modifiant ce test, par la vague qui sera autorisée à brancher le module.

const root = join(import.meta.dirname, "..", "..");
const scanned = ["app", "components", "lib", "netlify", "scripts", "config", "types", "proxy.ts", "next.config.ts"];
const sourceFile = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const testFile = /\.test\.(ts|tsx|mts|js|mjs)$/;

function walk(path: string): string[] {
  const stats = statSync(path, { throwIfNoEntry: false });
  if (!stats) return [];
  if (stats.isFile()) return sourceFile.test(path) ? [path] : [];
  return readdirSync(path).filter((name) => name !== "node_modules" && !name.startsWith("."))
    .flatMap((name) => walk(join(path, name)));
}

const importsBlobsModule = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["'](?:@\/lib\/blobs|[./]*\/?blobs|(?:\.\.?\/)+(?:lib\/)?blobs)(?:\/[^"']*)?["']/;
const importsTestingHarness = /["'][^"']*blobs\/testing\/[^"']*["']|["']\.\/testing\/[^"']*["']/;

describe("CR-0.3 — lib/blobs/** n'est branché sur aucun chemin runtime", () => {
  const files = scanned.flatMap((entry) => walk(join(root, entry)));
  const display = (file: string) => relative(root, file).split(sep).join("/");

  it("le balayage couvre réellement le dépôt", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.map(display)).toContain("lib/blobs/write-decision.ts");
  });

  it("aucun fichier non-test hors lib/blobs n'importe lib/blobs", () => {
    const offenders = files
      .filter((file) => !testFile.test(file) && !display(file).startsWith("lib/blobs/"))
      .filter((file) => importsBlobsModule.test(readFileSync(file, "utf8")))
      .map(display);
    expect(offenders).toEqual([]);
  });

  it("le banc lib/blobs/testing n'est importé que par des tests", () => {
    const offenders = files
      .filter((file) => !testFile.test(file) && !display(file).startsWith("lib/blobs/testing/"))
      .filter((file) => importsTestingHarness.test(readFileSync(file, "utf8")))
      .map(display);
    expect(offenders).toEqual([]);
  });

  it("le module neutre n'importe rien (aucune dépendance de domaine ni d'infrastructure)", () => {
    const source = readFileSync(join(root, "lib/blobs/write-decision.ts"), "utf8");
    expect(source).not.toMatch(/^\s*import\s/m);
    expect(source).not.toMatch(/require\s*\(/);
  });

  it("le détecteur reconnaît bien les formes d'import interdites", () => {
    for (const line of [
      'import { writeDecision } from "@/lib/blobs/write-decision";',
      'import { writeDecision } from "../blobs/write-decision";',
      'import { writeDecision } from "../../lib/blobs/write-decision";',
      'const m = await import("@/lib/blobs/write-decision");',
    ]) expect(importsBlobsModule.test(line), line).toBe(true);
    expect(importsBlobsModule.test('import { getStore } from "@netlify/blobs";')).toBe(false);
    expect(importsTestingHarness.test('import { startBlobsEmulator } from "@/lib/blobs/testing/blobs-emulator";')).toBe(true);
  });
});
