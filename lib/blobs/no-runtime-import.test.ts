import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// CR-0.3 — vague 1 T5-B2 : « aucun branchement runtime ». Tant que la vague
// d'intégration n'est pas ouverte, aucun fichier exécuté par l'application
// (pages, routes, composants, fonctions Netlify, proxy, scripts, bibliothèque
// non-test) n'importe lib/blobs/**. Le banc lib/blobs/testing/** n'est
// importable que par des tests. Ce verrou est levé explicitement, en
// modifiant ce test, par la vague qui sera autorisée à brancher le module.
// Étendu en vague 2 aux modules HH1 sur Blobs (exigence 7), puis en vague 3
// aux puits S2/S3, aux ancrages Stripe, à l'orchestration, à la politique des
// opérations non résolues et aux textes de statut (restriction « aucun
// branchement runtime » maintenue).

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

// Vague 2 (exigence 7) : les modules HH1 sur Blobs ne sont importables que
// par des tests ou entre eux ; les harnais de test, que par des tests.
const wave2 = [
  "lib/entitlement/hh1-authority-blobs.ts", "lib/entitlement/hh1-keys.ts", "lib/entitlement/hh1-continuity.ts",
  "lib/entitlement/hh1-reconcile.ts", "lib/entitlement/hh1-sinks/blobs-sink.ts", "lib/blobs/deadline-fetch.ts",
  // Vague 3.
  "lib/entitlement/hh1-sinks/storage-sink.ts", "lib/entitlement/hh1-sinks/database-sink.ts",
  "lib/entitlement/hh1-sinks/stripe-anchor.ts", "lib/entitlement/hh1-secure.ts", "lib/entitlement/hh1-cut-witness.ts",
  "lib/entitlement/hh1-unresolved.ts", "lib/entitlement/hh1-family-status.ts", "lib/entitlement/hh1-capacity.ts",
  // Préparation vague 4 (arbitrages D-V3, époques, témoin tiers).
  "lib/entitlement/hh1-payment-facts.ts", "lib/entitlement/hh1-escalation.ts", "lib/entitlement/hh1-epoch.ts",
  "lib/entitlement/hh1-recovery.ts",
  "lib/entitlement/hh1-sinks/third-party-witness.ts",
];
const testOnly = ["lib/entitlement/hh1-sinks/memory-sink.ts", "lib/entitlement/testing/hh1-pg-harness.ts",
  "lib/entitlement/testing/hh1-fake-stores.ts"];
const moduleName = (file: string) => file.split("/").pop()!.replace(/\.ts$/, "");
const importsModule = (source: string, file: string) =>
  new RegExp(`(?:from\\s+|import\\s*\\(\\s*)["'][^"']*\\b${moduleName(file)}["']`).test(source);


describe("CR-0.3 — lib/blobs/** n'est branché sur aucun chemin runtime", () => {
  const files = scanned.flatMap((entry) => walk(join(root, entry)));
  const display = (file: string) => relative(root, file).split(sep).join("/");

  it("le balayage couvre réellement le dépôt", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.map(display)).toContain("lib/blobs/write-decision.ts");
  });

  it("aucun fichier non-test hors lib/blobs n'importe lib/blobs", () => {
    const offenders = files
      // Seuls les modules de la vague 2, eux-mêmes verrouillés ci-dessous, peuvent importer lib/blobs.
      .filter((file) => !testFile.test(file) && !display(file).startsWith("lib/blobs/") &&
        !wave2.includes(display(file)) && !testOnly.includes(display(file)))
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

  it("vague 2 : les modules HH1 sur Blobs ne sont importés que par des tests ou entre eux", () => {
    for (const file of [...wave2, ...testOnly]) expect(files.map(display), file).toContain(file);
    const offenders = files.filter((file) => !testFile.test(file) && !wave2.includes(display(file)) &&
      !testOnly.includes(display(file)))
      .flatMap((file) => {
        const source = readFileSync(file, "utf8");
        return wave2.filter((target) => importsModule(source, target)).map((target) => `${display(file)} → ${target}`);
      });
    expect(offenders).toEqual([]);
  });

  it("vague 2 : les harnais de test (puits mémoire, base jetable) ne sont importés que par des tests", () => {
    const offenders = files.filter((file) => !testFile.test(file))
      .flatMap((file) => {
        const source = readFileSync(file, "utf8");
        return testOnly.filter((target) => importsModule(source, target)).map((target) => `${display(file)} → ${target}`);
      });
    expect(offenders).toEqual([]);
  });

  it("le détecteur reconnaît bien les formes d'import interdites", () => {
    expect(importsModule('import { Hh1BlobsAuthority } from "@/lib/entitlement/hh1-authority-blobs";',
      "lib/entitlement/hh1-authority-blobs.ts")).toBe(true);
    expect(importsModule('import { MemorySink } from "./hh1-sinks/memory-sink";', "lib/entitlement/hh1-sinks/memory-sink.ts")).toBe(true);
    expect(importsModule('import { x } from "./hh1-authority-blobs-v2";', "lib/entitlement/hh1-authority-blobs.ts")).toBe(false);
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
