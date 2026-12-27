import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { deletionDigest, emptyDeletionDigest, sealDeletionReceipt } from "@/lib/owner/deletion-ledger";
import { consumeKeyWithJournal } from "./key-consumption";
import { claimKeyPath } from "./premium-journal";
import { copyOrigin, FORBIDDEN_PROJECTS, prepareRehearsal, recoverCopy, rehearsalSummary, rehearse, replaySql } from "./restore-rehearsal";
import { FakePremiumEngine } from "./testing/fake-engine";
import { memoryJournalStore } from "./testing/memory-store";

// QG-QUAL-01 — la répétition lit la production et n'y écrit jamais. Le parcours
// complet contre le vrai moteur est dans sql-integration.test.ts.

const COPY = "https://abcdefghijklmnopqrst.supabase.co";
const now = () => new Date("2026-12-27T10:00:00.000Z");

async function production(deletions = 2) {
  const { store, values, calls } = memoryJournalStore();
  const engine = new FakePremiumEngine(now);
  const owner = randomUUID(); const memorialId = randomUUID(); const entitlementId = randomUUID();
  const keyHash = createHash("sha256").update(entitlementId).digest("hex");
  engine.addKey(entitlementId, keyHash); engine.addMemorial(memorialId, owner);
  const backup = engine.snapshot();
  expect((await consumeKeyWithJournal({ store, engine, now }, { entitlementId, keyHash, ownerId: owner, target: { type: "convert", memorialId } })).status).toBe("confirmed");
  const epoch = randomUUID(); const key = createHash("sha256").update(epoch).digest();
  const envelopes: string[] = [];
  for (let rank = 1; rank <= deletions; rank += 1) {
    envelopes.push(sealDeletionReceipt(key, epoch, { id: randomUUID(), memorialId: randomUUID(), slug: "d'avant", deletedAt: now().toISOString(), rank,
      previousDigest: rank === 1 ? emptyDeletionDigest : deletionDigest(envelopes[rank - 2]), videoRefs: [] }));
  }
  const source = { journal: store, epoch, receiptKey: key.toString("hex"), register: { read: async (_epoch: string, rank: number) => envelopes[rank - 1] ?? null } };
  calls.write = 0;
  return { source, engine, backup, values, calls, envelopes, entitlementId, memorialId };
}

describe("répétition de restauration", () => {
  it("refuse la production, le projet historique et toute adresse inattendue", () => {
    expect(copyOrigin(`${COPY}/`)).toBe(COPY);
    for (const [ref, name] of Object.entries(FORBIDDEN_PROJECTS)) expect(() => copyOrigin(`https://${ref}.supabase.co`)).toThrow(name);
    for (const value of [undefined, "", "http://abcdefghijklmnopqrst.supabase.co", "https://abcdefghijklmnopqrst.supabase.co.exemple.fr", "https://hommages.netlify.app"]) {
      expect(() => copyOrigin(value)).toThrow("adresse de la copie attendue");
    }
  });

  it("rend le droit à la copie sans une seule écriture dans le journal de production", async () => {
    const p = await production();
    const before = JSON.stringify([...p.values]);
    const rehearsal = await prepareRehearsal(p.source, COPY);
    p.engine.restore(p.backup);
    const run = await recoverCopy(rehearsal, p.engine, p.source.receiptKey);
    expect(run).toMatchObject({ clean: true, report: { restored: [claimKeyPath(p.entitlementId)], anomalies: [] } });
    expect(p.engine.state.memorials.get(p.memorialId)!.level).toBe("complet");
    expect(rehearsalSummary(rehearsal, run)).toEqual({ reussie: true, suppressions_rejouees: 2, entrees_du_journal: rehearsal.entries,
      droits_rendus: { cles: 1, attributions: 0, echeances: 0, cadeaux: 0 }, hommages_supprimes_respectes: 0, anomalies: 0, non_resolues: 0 });
    expect(p.calls.write).toBe(0);
    expect(JSON.stringify([...p.values])).toBe(before);
  });

  it("arrête tout si la clé conservée n'ouvre pas les reçus ou si la chaîne est rompue", async () => {
    const p = await production();
    await expect(prepareRehearsal({ ...p.source, receiptKey: "a".repeat(64) }, COPY)).rejects.toThrow();
    await expect(prepareRehearsal({ ...p.source, receiptKey: undefined }, COPY)).rejects.toThrow("Deletion receipt key unavailable");
    await expect(prepareRehearsal({ ...p.source, register: { read: async (_e, rank) => p.envelopes[rank] ?? null } }, COPY)).rejects.toThrow();
  });

  it("le texte à coller exige le témoin de la copie avant toute écriture, et protège les apostrophes", async () => {
    const rehearsal = await prepareRehearsal((await production()).source, COPY);
    const sql = replaySql(rehearsal);
    expect(sql.indexOf(`storage.buckets where id = '${rehearsal.marker}'`)).toBeLessThan(sql.indexOf("set frozen = true"));
    expect(sql).toContain("d''avant");
    expect(sql).not.toContain(rehearsal.signedCut);
  });

  it("sans clé service_role de la copie, ne lit rien", async () => {
    const paste = vi.fn();
    await expect(rehearse({}, COPY, paste)).rejects.toThrow("SUPABASE_SERVICE_ROLE_KEY");
    expect(paste).not.toHaveBeenCalled();
  });

  it("l'outil se charge hors Next.js et refuse la production", () => {
    const cli = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", "--import", "./scripts/premium-journal/register.mjs",
      "scripts/premium-journal/restore-rehearsal.mjs"], { cwd: join(import.meta.dirname, "..", ".."), encoding: "utf8", timeout: 30_000,
      env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", NEXT_PUBLIC_SUPABASE_URL: `https://${Object.keys(FORBIDDEN_PROJECTS)[0]}.supabase.co` } });
    expect(cli.stderr.trim()).toBe("répétition : cette adresse est la production. Rien n'a été fait.");
    expect(cli.stdout).toBe("");
    expect(cli.status).toBe(2);
  });
});
