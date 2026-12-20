import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { canonical, type Decision, type Signed } from "../hh1-proof";
import { pgBin, S3_DRAFT, sqlLiteral, startHh1Database, type Hh1Database } from "../testing/hh1-pg-harness";
import { Hh1DatabaseSink } from "./database-sink";

// Vague 3, lot A — copie S3 : le BROUILLON de migration est appliqué dans une
// base PostgreSQL jetable, locale, après toutes les migrations du dépôt, puis
// détruite. Rien n'est appliqué ailleurs.

const environment = "isolated";

function recordAt(epoch: string, rank: number, operationId = randomUUID(), env = environment): string {
  const decision: Signed<Decision> = { value: { version: 1, environment: env, epoch, rank, previous: null, operationId, generation: 1,
    candidateDigest: "c".repeat(64), accepted: true, decidedAt: "2026-02-01T12:00:00.000Z", expiresAt: null }, signature: "s".repeat(128) };
  return canonical({ decision, receipt: "{\"header\":{}}" });
}

describe("S3 — le brouillon n'est pas une migration installée", () => {
  it("absent de supabase/migrations, présent dans supabase/drafts", () => {
    expect(existsSync(S3_DRAFT)).toBe(true);
    expect(readdirSync("supabase/migrations").some((file) => file.includes("hh1_s3_copies"))).toBe(false);
  });
});

describe.runIf(Boolean(pgBin))("S3 — copie append-only sur PostgreSQL local (base jetable)", () => {
  let database: Hh1Database;
  beforeAll(async () => { database = await startHh1Database("hh1_s3", { drafts: [S3_DRAFT] }); }, 300_000);
  afterAll(async () => { await database?.stop(); });
  beforeEach(async () => { await database.reset(); });

  it("contrat du puits : stored, exists-identical, conflict, lecture, rang maximal", async () => {
    const epoch = randomUUID();
    const sink = new Hh1DatabaseSink(database.copies, environment);
    const record = recordAt(epoch, 1);
    expect(await sink.put(epoch, 1, record)).toBe("stored");
    expect(await sink.put(epoch, 1, record)).toBe("exists-identical");
    expect(await sink.put(epoch, 1, recordAt(epoch, 1))).toBe("conflict");
    expect(await sink.read(epoch, 1)).toBe(record);
    expect(await sink.read(epoch, 2)).toBeNull();
    expect(await sink.maxRank(epoch)).toBe(1);
    expect(await sink.maxRank(randomUUID())).toBe(0);
  });

  it("une opération ne peut occuper deux rangs ; l'environnement et l'époque sont vérifiés par la base", async () => {
    const epoch = randomUUID();
    const operationId = randomUUID();
    expect(await database.copies.put(environment, epoch, 1, recordAt(epoch, 1, operationId))).toBe("stored");
    expect(await database.copies.put(environment, epoch, 2, recordAt(epoch, 2, operationId))).toBe("conflict");
    await expect(database.copies.put(environment, epoch, 3, recordAt(epoch, 3, randomUUID(), "production")))
      .rejects.toThrow("HH1 copy malformed");
    await expect(database.copies.put(environment, epoch, 4, recordAt(randomUUID(), 4))).rejects.toThrow("HH1 copy malformed");
    await expect(database.copies.put(environment, epoch, 5, "pas du json")).rejects.toThrow("HH1 copy malformed");
    expect(await database.copies.maxRank(environment, epoch)).toBe(1);
  });

  it("20 copies concurrentes de valeurs différentes au même rang (20 connexions) : une seule retenue", async () => {
    const epoch = randomUUID();
    const records = Array.from({ length: 20 }, () => recordAt(epoch, 7));
    const outcomes = await Promise.all(records.map((record) => database.copies.put(environment, epoch, 7, record)));
    expect(outcomes.filter((o) => o === "stored")).toHaveLength(1);
    expect(outcomes.filter((o) => o === "conflict")).toHaveLength(19);
    expect(await database.copies.read(environment, epoch, 7)).toBe(records[outcomes.indexOf("stored")]);
  });

  it("append-only : UPDATE, DELETE et TRUNCATE refusés, même par le propriétaire de la base", async () => {
    const epoch = randomUUID();
    await database.copies.put(environment, epoch, 1, recordAt(epoch, 1));
    const where = `where epoch=${sqlLiteral(epoch)}`;
    await expect(database.sql(`update heritage_hh1_copy.records set record='{}' ${where}`)).rejects.toThrow(/append-only/);
    await expect(database.sql(`delete from heritage_hh1_copy.records ${where}`)).rejects.toThrow(/append-only/);
    await expect(database.sql("truncate heritage_hh1_copy.records")).rejects.toThrow(/append-only/);
    expect(await database.copies.read(environment, epoch, 1)).not.toBeNull();
  });

  it("droits : service_role exécute les fonctions sans accès direct à la table ; anon et authenticated n'ont rien", async () => {
    const epoch = randomUUID();
    const put = `select public.hh1_copy_put_v1('isolated', ${sqlLiteral(epoch)}, 1, ${sqlLiteral(recordAt(epoch, 1))})`;
    for (const role of ["anon", "authenticated"]) {
      await expect(database.sql(`set role ${role}; ${put}`)).rejects.toThrow(/permission denied/);
      await expect(database.sql(`set role ${role}; select public.hh1_copy_read_v1('isolated', ${sqlLiteral(epoch)}, 1)`))
        .rejects.toThrow(/permission denied/);
    }
    await expect(database.sql("set role service_role; select count(*) from heritage_hh1_copy.records")).rejects.toThrow(/permission denied/);
    expect(await database.sql(`set role service_role; ${put}`)).toMatch(/stored$/);
    // Fonctions en SECURITY DEFINER, search_path vide.
    expect(await database.sql(`select string_agg(proname || ':' || prosecdef || ':' || array_to_string(proconfig, ','), ' ' order by proname)
      from pg_proc where proname like 'hh1_copy_%'`)).toBe(
      "hh1_copy_max_rank_v1:true:search_path=\"\" hh1_copy_put_v1:true:search_path=\"\" hh1_copy_read_v1:true:search_path=\"\"");
    expect(await database.sql("select relrowsecurity from pg_class where oid = 'heritage_hh1_copy.records'::regclass")).toBe("t");
  });
});
