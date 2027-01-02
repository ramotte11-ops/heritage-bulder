import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bundle, unbundle } from "./code";
import { commerceGaps, type KnownOrder } from "./commerce";
import type { Statement } from "./manifest";
import { planReopening } from "./restore";

const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const memorial = (n: number, state: "public" | "withdrawn" | "deleted") => ({ id: id(n), state, revision: "4", since: state === "public" ? null : "2027-01-02T09:00:00Z" });
const statement = (changes: Partial<Statement> = {}): Statement => ({ format: "heritage-statement/1", origin: "b", takenAt: "2027-01-02T10:00:00Z", final: true,
  memorials: [memorial(1, "public"), memorial(2, "withdrawn"), memorial(3, "deleted"), memorial(5, "public"), memorial(6, "public")], deletions: { epoch: null, rank: 0, digest: "", envelopes: [] }, ...changes });
const incident = { backupAt: "2027-01-02T02:00:00Z", origin: "b", closed: [1, 2, 3, 4, 5, 6].map((n) => ({ id: id(n), revision: "3" })) };
const current = new Map([1, 2, 3, 4, 5].map((n) => [id(n), n === 5 ? "8" : "3"]));

describe("COR-03 — réouverture après restauration", () => {
  it("ne rouvre que ce que le relevé confirme ; un hommage retiré, supprimé, inconnu ou touché par sa famille reste tel quel", () => {
    const { script, ...plan } = planReopening(current, incident, statement(), false);
    expect(plan).toEqual({ reopened: [id(1)], keptWithdrawn: [id(2)], deletedSince: [id(3), id(6)], unknown: [id(4)], touchedByFamily: [id(5)] });
    expect(script).toHaveLength(2);
    expect(script[0]).toContain("voluntarily_withdrawn_at = null");
    expect(script[1]).toContain("voluntarily_withdrawn_at = '2027-01-02T09:00:00Z'::timestamptz");
  });
  it("refuse un relevé plus ancien que la sauvegarde, d'un autre projet, ou non final sans accord explicite", () => {
    expect(() => planReopening(current, incident, statement({ takenAt: "2027-01-02T01:00:00Z" }), true)).toThrow(/plus ancien/);
    expect(() => planReopening(current, incident, statement({ origin: "autre" }), true)).toThrow(/autre projet/);
    expect(() => planReopening(current, incident, statement({ final: false }), false)).toThrow(/reviendrait en ligne/);
    expect(planReopening(current, incident, statement({ final: false }), true).reopened).toEqual([id(1)]);
  });
});

describe("COR-03 — rapprochement Stripe", () => {
  const order = (ref: string, changes: Partial<KnownOrder> = {}): KnownOrder => ({ session: `cs_${ref}`, intent: `pi_${ref}`, collected: 11900, currency: "eur", created: "2027-01-01", ...changes });
  const session = (ref: string, changes = {}) => ({ id: `cs_${ref}`, livemode: false, payment_status: "paid", payment_intent: `pi_${ref}`, amount_total: 11900, currency: "eur", ...changes });
  it("nomme chaque écart, sans rien corriger", () => {
    const report = commerceGaps([order("a"), order("b", { collected: 0 }), order("c", { collected: 9900 }), order("z"), order("vieux", { created: "2025-01-01" })], new Set(["re_1"]), "test",
      { data: [session("a"), session("b"), session("c"), session("d"), session("e", { payment_status: "unpaid" })] },
      { data: [{ id: "re_1", status: "succeeded", amount: 1, currency: "eur" }, { id: "re_2", status: "succeeded", amount: 4000, currency: "eur" }, { id: "re_3", status: "failed", amount: 1, currency: "eur" }] }, "2026-12-01");
    expect(report.gaps.map(({ kind, ref }) => `${kind} ${ref}`)).toEqual(["paiement_absent cs_b", "montant_different cs_c", "commande_absente cs_d", "remboursement_absent re_2", "inconnu_de_stripe cs_z"]);
  });
  it("refuse un export partiel ou d'un autre environnement", () => {
    expect(() => commerceGaps([], new Set(), "test", { data: [], has_more: true }, { data: [] }, "")).toThrow(/incomplet/);
    expect(() => commerceGaps([], new Set(), "live", { data: [session("a")] }, { data: [] }, "")).toThrow(/autre environnement/);
  });
});

describe("COR-03 — code et Masters", () => {
  const git = (folder: string, ...args: string[]) => execFileSync("git", ["-C", folder, "-c", "user.name=t", "-c", "user.email=t@example.test", ...args], { encoding: "utf8" }).trim();
  it("copie tout, puis les ajouts, et rend le dépôt au commit exact ; refuse un clone partiel", async () => {
    const root = mkdtempSync(join(tmpdir(), "heritage-code-")), source = join(root, "source"), commit = (name: string) => {
      writeFileSync(join(source, name), name);
      git(source, "add", ".");
      git(source, "commit", "--quiet", "--no-gpg-sign", "-m", name);
      return git(source, "rev-parse", "HEAD");
    };
    execFileSync("git", ["init", "--quiet", "--initial-branch=main", source]);
    commit("un");
    const second = commit("deux"), files = [0, 1].map((n) => join(root, `${n}.bundle`));
    expect(await bundle(source, files[0], null)).toEqual({ commit: second, whole: true });
    expect(await bundle(source, files[1], second)).toBeNull();
    const third = commit("trois");
    expect(await bundle(source, files[1], second)).toEqual({ commit: third, whole: false });
    await unbundle(join(root, "repris"), files, third);
    expect(git(join(root, "repris"), "ls-tree", "-r", "HEAD")).toBe(git(source, "ls-tree", "-r", "HEAD"));
    execFileSync("git", ["clone", "--quiet", "--depth=1", `file://${source}`, join(root, "partiel")]);
    await expect(bundle(join(root, "partiel"), join(root, "p.bundle"), null)).rejects.toThrow(/clone partiel/);
  });
});
