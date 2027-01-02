import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

// S1/S2 — verrou anti-branchement. Il interdisait tout import du journal
// tant que les fonctions de la migration Codex (contrat S2-A §5.1 à §5.5)
// n'étaient pas livrées. S2 raccordement : la migration
// 20261221090000_chef10_s2b_premium_journal.sql est livrée et qualifiée sur
// base jetable ; le verrou est levé pour une liste FERMÉE de points de
// raccordement, qui n'importent que les façades runtime/wiring/read-model.
// Ces façades restent inertes tant que HERITAGE_PREMIUM_JOURNAL ≠ "enabled"
// (le drapeau n'est posé qu'après application distante de la migration et
// export initial). Tout autre import reste interdit ; les doubles et le banc
// de test ne sont importés que par des tests.

const RACCORDEMENTS: Record<string, readonly string[]> = {
  "lib/entitlement/activation-session.ts": ["runtime", "wiring"],
  "app/owner/hommages/[memorialId]/cle/actions.ts": ["runtime", "wiring"],
  "lib/admin/admin-session.ts": ["runtime", "wiring"],
  "lib/admin/premium-gifts-session.ts": ["runtime", "wiring"],
  "lib/commerce/stripe/runtime.ts": ["runtime", "wiring"],
  "lib/memorial/server-publication.ts": ["runtime", "wiring", "supabase-read-model"],
  "netlify/functions/commerce-reconcile.mts": ["runtime"],
  // Poste opérateur seulement (hors Netlify) : mise en service et retour arrière.
  "scripts/premium-journal/journal-operator.mjs": ["operator"],
  // Poste opérateur seulement : répétition de restauration sur une copie de la base.
  "scripts/premium-journal/restore-rehearsal.mjs": ["restore-rehearsal"],
  // COR-03, poste opérateur seulement : rejeu sur une copie, journal relu en mémoire. Jamais importé par le site.
  "lib/backup/command.ts": ["restore-rehearsal", "memory-journal", "supabase-engine"],
  "lib/backup/guard.ts": ["restore-rehearsal"],
};
const facade = (specifier: string) =>
  /(?:^@\/lib|(?:\.\.\/)+lib)\/premium-journal\/(runtime|wiring|supabase-read-model|operator|restore-rehearsal|memory-journal|supabase-engine)(?:\.ts)?$/.exec(specifier)?.[1] ?? null;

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
  /^\.\.?\/(premium-journal|key-consumption|recovery|admin-actions|blobs-store|gift-issue|supabase-engine|runtime|testing\/fake-engine)$/.test(specifier);
const targetsBlobs = (specifier: string) => /(^@\/lib\/blobs|(^|\/)lib\/blobs|^(\.\.\/)+blobs)(\/|$)/.test(specifier);
const targetsTesting = (specifier: string) => /(blobs|premium-journal)\/testing\/|^\.\/testing\//.test(specifier);

describe("S2 — le journal n'est branché que par les points de raccordement listés", () => {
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

  it("seuls les points de raccordement listés importent le journal, et seulement ses façades", () => {
    const offenders = files
      .filter((file) => !testFile.test(file) && !inside(file, "lib/premium-journal/") && !inside(file, "lib/blobs/"))
      .flatMap((file) => importSpecifiers(readFileSync(file, "utf8"))
        .filter((s) => targetsBlobs(s) || (targetsJournal(s) && !RACCORDEMENTS[display(file)]?.includes(facade(s) ?? "")))
        .map((s) => `${display(file)} → ${s}`));
    expect(offenders).toEqual([]);
  });

  it("chaque point de raccordement listé existe et importe bien le journal", () => {
    const byPath = new Map(files.map((file) => [display(file), file]));
    for (const [path, allowed] of Object.entries(RACCORDEMENTS)) {
      const file = byPath.get(path);
      expect(file, path).toBeDefined();
      const used = importSpecifiers(readFileSync(file!, "utf8")).map(facade).filter((f) => f !== null);
      expect(used.length, path).toBeGreaterThan(0);
      expect(used.every((f) => allowed.includes(f!)), path).toBe(true);
    }
  });

  it("le site n'importe jamais les outils de sauvegarde, sauf la lecture des registres, en pause", () => {
    const importers = files.filter((file) => !testFile.test(file) && !inside(file, "lib/backup/"))
      .filter((file) => importSpecifiers(readFileSync(file, "utf8")).some((s) => /(^|\/)lib\/backup\//.test(s))).map(display);
    expect(importers.sort()).toEqual(["netlify/functions-en-pause/backup-registers.mts", "scripts/backup/heritage-backup.mjs"]);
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
    expect(facade("@/lib/premium-journal/wiring")).toBe("wiring");
    expect(facade("../../lib/premium-journal/runtime")).toBe("runtime");
    for (const s of ["@/lib/premium-journal/recovery", "@/lib/premium-journal/testing/fake-engine", "./runtime"]) {
      expect(facade(s), s).toBeNull();
    }
  });
});
