import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// S1/S2 — « aucun raccordement commercial actif ». Tant que les fonctions
// de la migration Codex (contrat S2-A §5.1 à §5.5) ne sont pas en base, aucun fichier exécuté par l'application (pages, routes,
// composants, fonctions Netlify, proxy, scripts, bibliothèque non-test)
// n'importe le journal indépendant ni les écritures conditionnelles Blobs.
// Les doubles et le banc de test ne sont importés que par des tests. Ce
// verrou est levé explicitement, en modifiant ce test, par la mission qui
// branchera le journal.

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

const importSpecifiers = (source: string) =>
  [...source.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g)].map((m) => m[1]);
const targetsJournal = (specifier: string) => /(^|\/)premium-journal(\/|$)/.test(specifier) ||
  /^\.\.?\/(premium-journal|key-consumption|recovery|admin-actions|blobs-store|supabase-engine|runtime|testing\/fake-engine)$/.test(specifier);
const targetsBlobs = (specifier: string) => /(^@\/lib\/blobs|(^|\/)lib\/blobs|^(\.\.\/)+blobs)(\/|$)/.test(specifier);
const targetsTesting = (specifier: string) => /(blobs|premium-journal)\/testing\/|^\.\/testing\//.test(specifier);

describe("S1 — le journal indépendant n'est branché sur aucun chemin runtime", () => {
  const files = scanned.flatMap((entry) => walk(join(root, entry)));
  const display = (file: string) => relative(root, file).split(sep).join("/");
  const inside = (file: string, folder: string) => display(file).startsWith(folder);

  it("le balayage couvre réellement le dépôt", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.map(display)).toEqual(expect.arrayContaining([
      "lib/premium-journal/premium-journal.ts", "lib/premium-journal/key-consumption.ts", "lib/premium-journal/recovery.ts",
      "lib/premium-journal/admin-actions.ts", "lib/premium-journal/runtime.ts", "lib/premium-journal/blobs-store.ts",
      "lib/blobs/write-decision.ts",
    ]));
  });

  it("aucun fichier non-test hors du journal n'importe le journal ou lib/blobs", () => {
    const offenders = files
      .filter((file) => !testFile.test(file) && !inside(file, "lib/premium-journal/") && !inside(file, "lib/blobs/"))
      .flatMap((file) => importSpecifiers(readFileSync(file, "utf8"))
        .filter((s) => targetsJournal(s) || targetsBlobs(s)).map((s) => `${display(file)} → ${s}`));
    expect(offenders).toEqual([]);
  });

  it("les doubles et bancs de test ne sont importés que par des tests", () => {
    const offenders = files
      .filter((file) => !testFile.test(file) && !/\/testing\//.test(display(file)))
      .flatMap((file) => importSpecifiers(readFileSync(file, "utf8"))
        .filter(targetsTesting).map((s) => `${display(file)} → ${s}`));
    expect(offenders).toEqual([]);
  });

  it("le module neutre d'écriture conditionnelle n'importe rien", () => {
    expect(readFileSync(join(root, "lib/blobs/write-decision.ts"), "utf8")).not.toMatch(/^\s*import\s/m);
  });

  it("le détecteur reconnaît les formes d'import interdites", () => {
    for (const s of ["@/lib/premium-journal/recovery", "@/lib/premium-journal/runtime", "../premium-journal/key-consumption",
      "./key-consumption", "./runtime"]) {
      expect(targetsJournal(s), s).toBe(true);
    }
    for (const s of ["@/lib/blobs/write-decision", "../../lib/blobs/write-decision", "../blobs/write-decision"]) {
      expect(targetsBlobs(s), s).toBe(true);
    }
    expect(targetsBlobs("@netlify/blobs")).toBe(false);
    expect(targetsTesting("@/lib/blobs/testing/blobs-emulator")).toBe(true);
    expect(targetsTesting("./testing/fake-engine")).toBe(true);
  });
});
