import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Hh1AuthorityFixture } from "../../scripts/db/hh1-t1-authority-fixture";
import { hashActivationKey, parseActivationKey } from "./activation-key";
import { Hh1Durability, type Hh1Projection } from "./hh1-durability";
import { calendarExpiry, canonical, digest, openCandidate, sealCandidate, type Candidate, type Header, type Request } from "./hh1-proof";

const exec = promisify(execFile);
const right = () => randomUUID();
const issue = (rightId: string = right()): Request => ({
  operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId,
  kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null,
});
const change = (rightId: string, kind: Exclude<Request["kind"], "issue">, extendUntil: string | null = null): Request => ({
  ...issue(rightId), kind, origin: null, offerId: null, policyVersion: null, extendUntil,
});

it("reproduces canonical vectors and calendar boundaries", () => {
  const json = canonical({ z: [null, 1, "\n"], a: { c: false, b: "é" } });
  expect(json).toBe('{"a":{"b":"é","c":false},"z":[null,1,"\\n"]}');
  expect(digest(canonical({ b: 2, a: 1 }))).toBe("43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777");
  expect(() => canonical({ cost: 0.1 })).toThrow();
  expect(calendarExpiry("2024-02-29T12:34:56.789Z", 12)).toBe("2025-02-28T12:34:56.789Z");
  expect(calendarExpiry("2024-01-31T12:34:56.789Z", 1)).toBe("2024-02-29T12:34:56.789Z");
  expect(calendarExpiry("2026-12-31T23:59:59.999Z", 24)).toBe("2028-12-31T23:59:59.999Z");
});

it("authenticates envelope scope and refuses old authority generations", async () => {
  const fixture = new Hh1AuthorityFixture();
  const request = issue();
  const candidate: Candidate = {
    request, priorHash: null, priorExpiry: null, priorRevision: 0, priorOrigin: null, nextHash: "a".repeat(64), months: 12,
  };
  const header: Header = {
    version: 1, environment: fixture.environment, epoch: fixture.epoch, operationId: request.operationId,
    generation: 1, keyId: fixture.keyId, parametersDigest: digest(canonical(request)),
  };
  const text = sealCandidate(header, candidate, fixture.encryptionKey);
  expect(text).not.toContain(candidate.nextHash);
  expect(openCandidate(text, header, fixture.encryptionKey)).toEqual(candidate);
  expect(() => openCandidate(text, { ...header, generation: 2 }, fixture.encryptionKey)).toThrow();
  expect(() => openCandidate(text, header, Buffer.alloc(32, 4))).toThrow();
  await fixture.admit(header, request.authorizationId);
  await fixture.create(`${header.epoch}/${header.operationId}/1`, text);
  await fixture.admit({ ...header, generation: 2 }, request.authorizationId);
  await expect(fixture.confirm(header, digest(text), candidate, true)).rejects.toThrow("stale confirmation");
});

const bin = process.env.HH1_TEST_PG_BIN;
const enabled = Boolean(bin);
const sqlLiteral = (value: string | null) => value === null ? "null" : `'${value.replaceAll("'", "''")}'`;
const pgTime = (value: string | null) => value === null ? null : new Date(value).toISOString();
const pathFor = (name: string) => join(bin ?? "", process.platform === "win32" ? `${name}.exe` : name);

async function localPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("Missing local database port");
  return address.port;
}

describe.runIf(enabled)("HH1 PostgreSQL disposable database", () => {
  let directory = "";
  let port = 0;
  let started = false;
  const db = "hh1_t1_run";
  const template = "hh1_t1_template";

  function pg(database: string, args: string[]) {
    return exec(pathFor("psql"), [
      "-X", "-qAt", "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-d", database,
      "-v", "ON_ERROR_STOP=1", ...args,
    ], { env: { ...process.env, PGCLIENTENCODING: "UTF8", PGOPTIONS: "-c timezone=UTC -c lock_timeout=15000" }, timeout: 60_000 });
  }

  async function sql(statement: string, database = db) {
    return (await pg(database, ["-c", statement])).stdout.trim();
  }

  async function reset() {
    await sql(`drop database if exists ${db} with (force)`, "postgres");
    await sql(`create database ${db} template ${template}`, "postgres");
  }

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "heritage-hh1-t1-"));
    port = await localPort();
    const data = join(directory, "data");
    await exec(pathFor("initdb"), ["-D", data, "-U", "postgres", "-A", "trust", "--locale=C", "-E", "UTF8"], { timeout: 150_000 });
    // TCP only: the default socket directory is not writable by an ordinary user (GitHub runner).
    await exec(pathFor("pg_ctl"), [
      "-D", data, "-l", join(directory, "postgres.log"), "-o", `-h 127.0.0.1 -p ${port} -c unix_socket_directories=`, "-w", "start",
    ], { timeout: 90_000 });
    started = true;
    await sql(`create database ${template}`, "postgres");
    const script = await readFile("scripts/db/test-local.sh", "utf8");
    const bootstrap = script.match(/\$DB <<'SQL'\r?\n([\s\S]*?)\r?\nSQL\r?\n/)?.[1];
    if (!bootstrap) throw new Error("Missing repository local Supabase stand-ins");
    const bootstrapFile = join(directory, "standins.sql");
    await writeFile(bootstrapFile, bootstrap, "utf8");
    await pg(template, ["-f", bootstrapFile]);
    const folder = "supabase/migrations";
    for (const migration of (await readdir(folder)).filter((file) => file.endsWith(".sql")).sort()) {
      try {
        await pg(template, ["-f", join(folder, migration)]);
      } catch (error) {
        throw new Error(`Migration failed: ${migration}`, { cause: error });
      }
    }
    await reset();
  }, 480_000);

  afterAll(async () => {
    if (started) await exec(pathFor("pg_ctl"), ["-D", join(directory, "data"), "-m", "immediate", "-w", "stop"]);
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  const projection: Hh1Projection = {
    async reserve(request, candidateHash, replayPrior) {
      const { operationId, rightId, authorizationId, kind } = request;
      const fields = [operationId, authorizationId, rightId, kind, canonical(request), candidateHash].map(sqlLiteral);
      if (replayPrior) fields.push(String(replayPrior.priorRevision), sqlLiteral(replayPrior.priorHash),
        sqlLiteral(replayPrior.priorExpiry), sqlLiteral(replayPrior.priorOrigin), String(replayPrior.months));
      const result = await sql(`select row_to_json(o) from heritage_hh1.reserve(${fields.join(",")}) o`);
      const row = JSON.parse(result);
      const months = request.policyVersion === null ? null : Number(await sql(
        `select months from heritage_hh1.policies where origin=${sqlLiteral(request.origin)} and version=${request.policyVersion}`,
      ));
      return {
        candidate: { request, priorHash: row.prior_hash, priorExpiry: pgTime(row.prior_expiry),
          priorRevision: row.prior_revision, priorOrigin: row.prior_origin, nextHash: row.next_hash, months },
        generation: row.authority_generation,
      };
    },
    async advance(operationId, generation) {
      await sql(`select heritage_hh1.advance_generation(${sqlLiteral(operationId)},${generation})`);
    },
    async apply(decision, attestationDigest) {
      const { operationId, generation, accepted, decidedAt, expiresAt } = decision;
      const args = [sqlLiteral(operationId), generation, sqlLiteral(attestationDigest), String(accepted), sqlLiteral(decidedAt), sqlLiteral(expiresAt)];
      const result = await sql(`select heritage_hh1.project(${args.join(",")})`);
      if (result !== "applied" && result !== "cancelled") throw new Error("Invalid SQL outcome");
      return result;
    },
  };

  function engine(fixture: Hh1AuthorityFixture, adapter = projection) {
    return new Hh1Durability({
      environment: fixture.environment, epoch: fixture.epoch, keyId: fixture.keyId, encryptionKey: fixture.encryptionKey,
      authorityKey: fixture.authorityKey, authority: fixture, receipts: fixture, projection: adapter,
    });
  }

  const enableInFixture = () => sql("update heritage_hh1.gate set enabled=true");
  const id = (request: Request) => sqlLiteral(request.rightId);

  async function verifiedOwner(email: string): Promise<string> {
    const auth = randomUUID();
    const owner = await sql(`insert into public.owners(auth_user_id,email)
      values(${sqlLiteral(auth)},${sqlLiteral(email)}) returning id`);
    await sql(`set role service_role; select public.record_owner_email_verification_v1(
      ${sqlLiteral(auth)},${sqlLiteral(email)},'email_otp')`);
    return owner;
  }

  it("applies the additive migration with closed privileges and keeps historical redemption", async () => {
    expect(await sql("select enabled from heritage_hh1.gate")).toBe("f");
    // T1's five tables, plus the 14-T2 consumption journal: all under RLS.
    expect(await sql(`select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='heritage_hh1' and c.relkind='r' and c.relrowsecurity`)).toBe("6");
    expect(await sql(`select count(*) from pg_roles r where r.rolname in ('anon','authenticated','service_role')
      and (has_schema_privilege(r.oid,'heritage_hh1','USAGE') or
        exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='heritage_hh1' and has_function_privilege(r.oid,p.oid,'EXECUTE')))`)).toBe("0");
    // Gifts are deliberately open since 20261225120000 (writes_open); every other origin stays closed.
    for (const origin of ["stripe_direct", "paid_gift", "professional", "administrative"] as const) {
      const request: Request = { ...issue(), origin, provenanceRef: origin === "administrative" ? null : randomUUID(),
        policyVersion: ["stripe_direct", "administrative"].includes(origin) ? null : 1 };
      await expect(projection.reserve(request, "e".repeat(64)), origin).rejects.toThrow("writes closed");
    }
    expect((await projection.reserve(issue(), "e".repeat(64))).generation).toBe(1);
    const old = randomUUID();
    const owner = await verifiedOwner("fixture@example.invalid");
    await sql(`insert into public.entitlements(id,source,offer_id,access_level,activation_key_hash)
      values(${sqlLiteral(old)},'direct','intemporel','complet',repeat('a',64))`);
    expect(await sql(`set role service_role; select outcome from public.redeem_entitlement_with_activation_key(
      ${sqlLiteral(old)},repeat('a',64),${sqlLiteral(owner)},'person','intemporel','light')`)).toBe("redeemed");
    expect(await sql("select count(*) from heritage_hh1.rights")).toBe("0");
  });

  it("serializes replacement against historical consumption using two actual transactions", async () => {
    await enableInFixture();
    const old = randomUUID();
    const owner = await verifiedOwner("race@example.invalid");
    await sql(`insert into public.entitlements(id,source,offer_id,access_level,activation_key_hash)
      values(${sqlLiteral(old)},'direct','intemporel','complet',repeat('b',64))`);
    const request = change(old, "replace");
    const role = `set role service_role; select outcome from public.redeem_entitlement_with_activation_key(
      ${sqlLiteral(old)},repeat('b',64),${sqlLiteral(owner)},'person','intemporel','light')`;
    const reservation = [request.operationId, request.authorizationId, old, "replace", canonical(request), "c".repeat(64)].map(sqlLiteral);
    const first = sql(`begin; select id from heritage_hh1.reserve(${reservation.join(",")}); select pg_sleep(1.5); commit`);
    const deadline = Date.now() + 8_000;
    while (await sql("select count(*) from pg_stat_activity where wait_event='PgSleep'") === "0") {
      if (Date.now() > deadline) throw new Error("Reservation session did not acquire the lock");
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const second = expect(sql(role)).rejects.toThrow("HH1 operation pending");
    await Promise.all([first, second]);
    const fixture = new Hh1AuthorityFixture();
    expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
    expect(await sql(`select origin||':'||coalesce(expires_at::text,'legacy') from heritage_hh1.rights where id=${id(request)}`))
      .toBe("historical_unknown:legacy");
    await expect(sql(role)).rejects.toThrow("activation_key_superseded");
    await expect(sql(`set role service_role; select outcome from public.redeem_entitlement_with_activation_key(
      ${sqlLiteral(old)},repeat('c',64),${sqlLiteral(owner)},'person','intemporel','light')`)).rejects
      .toThrow("requires an independent decision");
  });

  it("observes historical consumption winning and preserves commercial evidence on refused replacement", async () => {
    const old = randomUUID();
    const owner = await verifiedOwner("first-consumption@example.invalid");
    await sql(`insert into public.entitlements(id,source,offer_id,access_level,activation_key_hash)
      values(${sqlLiteral(old)},'etsy','intemporel','complet',repeat('d',64))`);
    const redemption = sql(`begin; set local role service_role; select outcome from public.redeem_entitlement_with_activation_key(
      ${sqlLiteral(old)},repeat('d',64),${sqlLiteral(owner)},'person','intemporel','light'); select pg_sleep(1.5); commit`);
    const deadline = Date.now() + 8_000;
    while (await sql("select count(*) from pg_stat_activity where wait_event='PgSleep'") === "0") {
      if (Date.now() > deadline) throw new Error("Historical consumption did not acquire the lock");
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    const fixture = new Hh1AuthorityFixture();
    await Promise.all([
      expect(redemption).resolves.toContain("redeemed"),
      expect(engine(fixture).execute(change(old, "replace"))).rejects.toThrow("right unavailable"),
    ]);
    expect(fixture.chain).toHaveLength(0);
    expect(await sql(`select source||':'||status from public.entitlements where id=${sqlLiteral(old)}`)).toBe("etsy:redeemed");
    expect(await sql(`select count(*) from public.memorials where entitlement_id=${sqlLiteral(old)}`)).toBe("1");
  });

  it("keeps all origins distinct and applies validity only to new issuances", async () => {
    await reset();
    await enableInFixture();
    const fixture = new Hh1AuthorityFixture();
    const service = engine(fixture);
    const origins = ["stripe_direct", "paid_gift", "heritage_gift", "professional", "administrative"] as const;
    for (const origin of origins) {
      const request: Request = {
        ...issue(), origin, provenanceRef: ["stripe_direct", "paid_gift", "professional"].includes(origin) ? randomUUID() : null,
        policyVersion: ["stripe_direct", "administrative"].includes(origin) ? null : 1,
      };
      expect((await service.execute(request)).outcome).toBe("applied");
    }
    expect(await sql(`select string_agg(origin||':'||coalesce(expires_at::date::text,'-'),',' order by origin)
      from heritage_hh1.rights`)).toBe("administrative:-,heritage_gift:2027-01-31,paid_gift:2028-01-31,professional:2028-01-31,stripe_direct:-");
    await expect(sql("update heritage_hh1.policies set months=3 where origin='heritage_gift'")).rejects.toThrow("immutable");
    await sql("insert into heritage_hh1.policies values ('heritage_gift',2,18)");
    const newer: Request = { ...issue(), policyVersion: 2 };
    await service.execute(newer);
    expect(await sql(`select expires_at::date from heritage_hh1.rights where id=${id(newer)}`)).toBe("2027-07-31");
    expect(await sql("select expires_at::date from heritage_hh1.rights where origin='heritage_gift' and policy_version=1"))
      .toBe("2027-01-31");
    fixture.now = "2027-07-31T12:00:00.000Z";
    const expired = change(newer.rightId, "replace");
    await expect(service.execute(expired)).rejects.toThrow("replacement expired");
    await expect(service.execute(change(newer.rightId, "invalidate"), false)).rejects.toThrow("hh1_pending_right");
    expect(await service.execute(expired, false, 2)).toEqual({ outcome: "cancelled" });
    await reset();
    await enableInFixture();
    fixture.frozen = true;
    expect(await service.replay()).toBe(7);
    expect(await sql(`select expires_at::date from heritage_hh1.rights where id=${id(newer)}`)).toBe("2027-07-31");
    expect(await sql("select months from heritage_hh1.policies where origin='heritage_gift' and version=2")).toBe("18");
  });

  it("uses frozen policies, rejects double effect, then replays twice after actually dropping the database", async () => {
    await reset();
    await enableInFixture();
    const fixture = new Hh1AuthorityFixture();
    const service = engine(fixture);
    const request = issue();
    const first = await service.execute(request);
    expect(first.outcome).toBe("applied");
    const parsed = parseActivationKey(first.rawKey ?? "");
    if (!parsed.ok) throw new Error("Invalid delivered test key");
    expect(await sql(`select current_hash from heritage_hh1.rights where id=${id(request)}`)).toBe(hashActivationKey(parsed.key));
    expect(await service.execute(request)).toEqual({ outcome: "applied" });
    await expect(service.execute({ ...request, actorId: randomUUID() })).rejects.toThrow("parameters changed");
    await sql("insert into heritage_hh1.policies values ('heritage_gift',2,18)");
    expect(await sql(`select expires_at::date from heritage_hh1.rights where id=${id(request)}`)).toBe("2027-01-31");
    const replacement = change(request.rightId, "replace");
    expect((await service.execute(replacement)).outcome).toBe("applied");
    const extension = change(request.rightId, "extend", "2027-05-01T12:00:00.000Z");
    await service.execute(extension);
    await service.execute(change(request.rightId, "revoke"));
    expect(await sql(`select state||':'||revision||':'||expires_at::date from heritage_hh1.rights where id=${id(request)}`))
      .toBe("revoked:4:2027-05-01");
    expect([...fixture.objects.values()].join("").includes(first.rawKey ?? "")).toBe(false);
    const snapshots = "select jsonb_agg(to_jsonb(o) order by decided_at, id) from heritage_hh1.operations o";
    const before = await sql(snapshots);
    await reset();
    await enableInFixture();
    expect(await sql("select count(*) from heritage_hh1.operations")).toBe("0");
    await expect(service.replay()).rejects.toThrow("Invalid HH1 recovery head");
    fixture.frozen = true;
    expect(await service.replay()).toBe(4);
    expect(await sql(snapshots)).toBe(before);
    expect(await service.replay()).toBe(4);
    expect(await sql(snapshots)).toBe(before);
  });

  it("resolves interruptions on either side of storage, authority and SQL commit", async () => {
    await reset();
    await enableInFixture();
    const fixture = new Hh1AuthorityFixture();
    for (const point of ["before-object", "after-object", "before-confirm", "after-confirm"] as const) {
      const request = issue();
      const service = engine(fixture);
      fixture.failOnce = point;
      await expect(service.execute(request)).rejects.toThrow(point);
      expect(await sql(`select state from heritage_hh1.operations where id=${sqlLiteral(request.operationId)}`)).toBe("reserved");
      expect((await service.execute(request)).outcome).toBe("applied");
    }
    const before = issue();
    await expect(engine(fixture, { ...projection, apply: async () => { throw new Error("before SQL"); } }).execute(before))
      .rejects.toThrow("before SQL");
    const after = issue();
    await expect(engine(fixture, { ...projection, apply: async (...args) => {
      await projection.apply(...args);
      throw new Error("after SQL");
    } }).execute(after)).rejects.toThrow("after SQL");
    expect(await engine(fixture).execute(before)).toEqual({ outcome: "applied" });
    expect(await engine(fixture).execute(after)).toEqual({ outcome: "applied" });
    expect(await sql("select count(*) from heritage_hh1.rights")).toBe("6");
    const cancelled = issue();
    fixture.failOnce = "before-confirm";
    await expect(engine(fixture).execute(cancelled)).rejects.toThrow("before-confirm");
    expect(await engine(fixture).execute(cancelled, false, 2)).toEqual({ outcome: "cancelled" });
    expect(await engine(fixture).execute(cancelled)).toEqual({ outcome: "cancelled" });
    const lost = fixture.chain[0].value;
    fixture.objects.delete(`${lost.epoch}/${lost.operationId}/${lost.generation}`);
    await reset();
    await enableInFixture();
    fixture.frozen = true;
    await expect(engine(fixture).replay()).rejects.toThrow("receipt missing");
    expect(await sql("select count(*) from heritage_hh1.rights")).toBe("0");
  });
});
