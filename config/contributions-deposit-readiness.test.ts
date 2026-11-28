import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { CONTRIBUTIONS_DEPOSIT_BLOCKERS, CONTRIBUTIONS_DEPOSIT_PROVISIONAL_KEYS, CONTRIBUTIONS_DEPOSIT_PUBLIC_READY } from "./contributions-deposit-readiness";

function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? filesUnder(p) : /\.(tsx?|mts)$/.test(f) ? [p] : [];
  });
}

describe("M8-E4 — verrou du dépôt public (Q6, design, E6)", () => {
  it("le verrou est fermé et chaque réserve est nommée", () => {
    expect(CONTRIBUTIONS_DEPOSIT_PUBLIC_READY).toBe(false);
    const blockers = CONTRIBUTIONS_DEPOSIT_BLOCKERS.map((b) => b.id);
    expect(blockers).toEqual(expect.arrayContaining(["Q6-legal", "E6-form-secret", "A15-existing-public-contributions", "media-sweep"]));
    for (const resolved of ["E4-design", "Q6-withdrawal-contact", "E6-migrations"]) expect(blockers).not.toContain(resolved);
    // M8-Q6 : les mentions par type et la notice remplacent la mention générique provisoire.
    expect(CONTRIBUTIONS_DEPOSIT_PROVISIONAL_KEYS).toEqual(expect.arrayContaining(["contributionsPrivacy.mentionCondolence", "contributionsPrivacy.mentionStory", "contributionsPrivacy.mentionPhoto"]));
  });

  it("le verrou est aussi appliqué par les six actions publiques", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "..", "app", "hommage", "[slug]", "contribution-actions.ts"), "utf8");
    for (const fn of ["openContributionWindow", "depositContributionText", "beginContributionPhoto", "completeContributionPhoto", "loadContributions", "renewContributionPhotos"]) {
      const body = src.slice(src.indexOf(`export async function ${fn}`)).split("\nexport ")[0];
      expect(body, fn).toContain("withPublicContributionDeps(");
    }
    expect(src).toContain("if (!CONTRIBUTIONS_DEPOSIT_PUBLIC_READY) return");
  });

  it("M8-E6-F — la page publique ne lit la rubrique et ne transmet le dépôt que verrou ouvert", () => {
    const page = readFileSync(path.resolve(import.meta.dirname, "..", "app", "hommage", "[slug]", "page.tsx"), "utf8");
    expect(page).toMatch(/CONTRIBUTIONS_DEPOSIT_PUBLIC_READY && view\.assembled\.sections/);
    expect(page).toMatch(/const deposit = CONTRIBUTIONS_DEPOSIT_PUBLIC_READY\s*\?/);
  });

  it("verrou fermé : aucune page publique n'importe la fenêtre ni le transport réel", () => {
    const root = path.resolve(import.meta.dirname, "..", "app", "hommage");
    const offenders = filesUnder(root).filter((f) => /ContributionDepositWindow|use-contribution-deposit|createContributionDepositTransport/.test(readFileSync(f, "utf8")));
    if (!CONTRIBUTIONS_DEPOSIT_PUBLIC_READY) expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });
});
