// T5-B2 — vague 2. Harnais de test RÉSERVÉ AUX TESTS (verrou no-runtime-import) :
// base PostgreSQL jetable, locale, créée puis détruite par le test, migrations
// du dépôt rejouées dans cette seule base, et la vraie projection HH1
// (reserve, advance, project). Même procédé que hh1-durability.test.ts.
// Aucune base distante, aucun Supabase. Activé seulement avec HH1_TEST_PG_BIN.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { Hh1Projection } from "../hh1-durability";
import type { Hh1CopyDatabase } from "../hh1-sinks/database-sink";
import { canonical, type Request } from "../hh1-proof";

const exec = promisify(execFile);
export const pgBin = process.env.HH1_TEST_PG_BIN;
/** Vague 3 : brouillon (NON APPLIQUÉ) de la copie S3, appliqué seulement dans la base jetable des tests. */
export const S3_DRAFT = "supabase/drafts/20261220090000_chef14_t5b2_hh1_s3_copies.sql";
export const sqlLiteral = (value: string | null) => value === null ? "null" : `'${value.replaceAll("'", "''")}'`;
const pgTime = (value: string | null) => value === null ? null : new Date(value).toISOString();
const pathFor = (name: string) => join(pgBin ?? "", process.platform === "win32" ? `${name}.exe` : name);

async function localPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("Missing local database port");
  return address.port;
}

export type Hh1Database = {
  sql(statement: string): Promise<string>;
  /** Base remise à neuf depuis le gabarit migré, garde HH1 ouverte DANS CETTE BASE JETABLE uniquement. */
  reset(): Promise<void>;
  projection: Hh1Projection;
  /** Requêtes des opérations encore réservées (en attente de décision), pour le réconciliateur. */
  reserved(limit: number): Promise<Request[]>;
  /** Vague 3 : décisions déjà appliquées par la projection (témoin d'anti-retour), `{operationId, attestation}`. */
  applied(): Promise<{ operationId: string; attestation: string }[]>;
  /** Vague 3 : fonctions de copie S3 du brouillon, appelées comme le ferait service_role. */
  copies: Hh1CopyDatabase;
  stop(): Promise<void>;
};

/**
 * `drafts` : brouillons SQL (supabase/drafts) appliqués APRÈS les migrations,
 * dans le gabarit de cette base jetable uniquement.
 */
export async function startHh1Database(name: string, options: { drafts?: string[] } = {}): Promise<Hh1Database> {
  const directory = await mkdtemp(join(tmpdir(), `heritage-${name}-`));
  const port = await localPort();
  const db = `${name}_run`;
  const template = `${name}_template`;
  const pg = (database: string, args: string[]) => exec(pathFor("psql"), [
    "-X", "-qAt", "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", ...args,
  ], { env: { ...process.env, PGCLIENTENCODING: "UTF8", PGOPTIONS: "-c timezone=UTC -c lock_timeout=15000" }, timeout: 60_000 });
  const query = async (statement: string, database = db) => (await pg(database, ["-c", statement])).stdout.trim();
  const data = join(directory, "data");
  await exec(pathFor("initdb"), ["-D", data, "-U", "postgres", "-A", "trust", "--locale=C", "-E", "UTF8"], { timeout: 150_000 });
  await exec(pathFor("pg_ctl"), ["-D", data, "-l", join(directory, "postgres.log"), "-o", `-h 127.0.0.1 -p ${port}`, "-w", "start"],
    { timeout: 90_000 });
  const stop = async () => {
    await exec(pathFor("pg_ctl"), ["-D", data, "-m", "immediate", "-w", "stop"]).catch(() => undefined);
    await rm(directory, { recursive: true, force: true });
  };
  try {
    await query(`create database ${template}`, "postgres");
    const script = await readFile("scripts/db/test-local.sh", "utf8");
    const bootstrap = script.match(/\$DB <<'SQL'\r?\n([\s\S]*?)\r?\nSQL\r?\n/)?.[1];
    if (!bootstrap) throw new Error("Missing repository local Supabase stand-ins");
    await writeFile(join(directory, "standins.sql"), bootstrap, "utf8");
    await pg(template, ["-f", join(directory, "standins.sql")]);
    const folder = "supabase/migrations";
    for (const migration of (await readdir(folder)).filter((file) => file.endsWith(".sql")).sort()) {
      await pg(template, ["-f", join(folder, migration)]);
    }
    for (const draft of options.drafts ?? []) await pg(template, ["-f", draft]);
  } catch (error) {
    await stop();
    throw error;
  }
  const sql = (statement: string) => query(statement);

  const projection: Hh1Projection = {
    async reserve(request, candidateHash, replayPrior) {
      const { operationId, rightId, authorizationId, kind } = request;
      const fields = [operationId, authorizationId, rightId, kind, canonical(request), candidateHash].map(sqlLiteral);
      if (replayPrior) fields.push(String(replayPrior.priorRevision), sqlLiteral(replayPrior.priorHash),
        sqlLiteral(replayPrior.priorExpiry), sqlLiteral(replayPrior.priorOrigin), String(replayPrior.months));
      const row = JSON.parse(await sql(`select row_to_json(o) from heritage_hh1.reserve(${fields.join(",")}) o`));
      const months = request.policyVersion === null ? null : Number(await sql(
        `select months from heritage_hh1.policies where origin=${sqlLiteral(request.origin)} and version=${request.policyVersion}`));
      return {
        candidate: { request, priorHash: row.prior_hash, priorExpiry: pgTime(row.prior_expiry), priorRevision: row.prior_revision,
          priorOrigin: row.prior_origin, nextHash: row.next_hash, months },
        generation: row.authority_generation,
      };
    },
    async advance(operationId, generation) {
      await sql(`select heritage_hh1.advance_generation(${sqlLiteral(operationId)},${generation})`);
    },
    async apply(decision, attestationDigest) {
      const { operationId, generation, accepted, decidedAt, expiresAt } = decision;
      const args = [sqlLiteral(operationId), generation, sqlLiteral(attestationDigest), String(accepted), sqlLiteral(decidedAt),
        sqlLiteral(expiresAt)];
      const result = await sql(`select heritage_hh1.project(${args.join(",")})`);
      if (result !== "applied" && result !== "cancelled") throw new Error("Invalid SQL outcome");
      return result;
    },
  };

  // Appel des fonctions de copie sous le rôle service_role, comme le client Supabase serveur.
  const asService = async (statement: string) => {
    try {
      return await sql(`set role service_role; ${statement}`);
    } catch (error) {
      if (String((error as { stderr?: string }).stderr ?? "").includes("HH1 copy malformed")) throw new Error("HH1 copy malformed");
      throw error;
    }
  };
  const copies: Hh1CopyDatabase = {
    async put(environment, epoch, rank, record) {
      const out = await asService(`select public.hh1_copy_put_v1(${sqlLiteral(environment)},${sqlLiteral(epoch)},${rank},${sqlLiteral(record)})`);
      return out.split("\n").pop() as "stored" | "exists-identical" | "conflict";
    },
    async read(environment, epoch, rank) {
      const out = await asService(`select coalesce(public.hh1_copy_read_v1(${sqlLiteral(environment)},${sqlLiteral(epoch)},${rank}), '<null>')`);
      const value = out.split("\n").pop()!;
      return value === "<null>" ? null : value;
    },
    async maxRank(environment, epoch) {
      return Number((await asService(`select public.hh1_copy_max_rank_v1(${sqlLiteral(environment)},${sqlLiteral(epoch)})`)).split("\n").pop());
    },
  };

  return {
    sql,
    projection,
    copies,
    async applied() {
      const rows = await sql(`select coalesce(jsonb_agg(jsonb_build_object('operationId', id, 'attestation', proof_digest)
        order by id), '[]') from heritage_hh1.operations where state <> 'reserved'`);
      return JSON.parse(rows) as { operationId: string; attestation: string }[];
    },
    async reset() {
      await query(`drop database if exists ${db} with (force)`, "postgres");
      await query(`create database ${db} template ${template}`, "postgres");
      await sql("update heritage_hh1.gate set enabled=true");
    },
    async reserved(limit) {
      const rows = await sql(`select coalesce(jsonb_agg(parameters order by id), '[]') from (select id, parameters
        from heritage_hh1.operations where state='reserved' order by id limit ${Number(limit)}) o`);
      return JSON.parse(rows) as Request[];
    },
    stop,
  };
}
