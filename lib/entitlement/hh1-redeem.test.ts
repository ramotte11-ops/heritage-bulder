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
import { assertRequest, canonical, decisionExpiry, type Request } from "./hh1-proof";

/**
 * Chef 14, 14-T2 — the consumption of a managed HH1 right follows the T1
 * protocol: reservation under the database locks (every conversion rule
 * checked), independent confirmation, projection dated by the decision,
 * replay after a real restore. The authority here is the T1 TEST FIXTURE:
 * this proves the protocol junction, never an operational guarantee.
 */

const issue = (): Request => ({
  operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId: randomUUID(),
  kind: "issue", origin: "heritage_gift", provenanceRef: null, offerId: "intemporel", policyVersion: 1, extendUntil: null,
});
const redeem = (rightId: string, ownerId: string, memorialId: string): Request => ({
  operationId: randomUUID(), authorizationId: randomUUID(), actorId: ownerId, rightId,
  kind: "redeem", origin: null, provenanceRef: null, offerId: null, policyVersion: null, extendUntil: null, memorialId,
});

describe("HH1 redeem request shape (no database)", () => {
  it("keeps the canonical form of every other kind and requires the tribute only on redeem", () => {
    const issued = issue();
    expect(canonical(issued)).not.toContain("memorialId");
    expect(() => assertRequest(issued)).not.toThrow();
    expect(() => assertRequest({ ...issued, memorialId: randomUUID() })).toThrow("Invalid HH1 request");
    const consume = redeem(randomUUID(), randomUUID(), randomUUID());
    expect(() => assertRequest(consume)).not.toThrow();
    const withoutTribute: Request = { ...consume };
    delete withoutTribute.memorialId;
    expect(() => assertRequest(withoutTribute)).toThrow("Invalid HH1 request");
    expect(() => assertRequest({ ...consume, memorialId: "not-an-id" })).toThrow("Invalid HH1 request");
    expect(() => assertRequest({ ...consume, origin: "heritage_gift" })).toThrow("cannot reclassify");
  });

  it("never decides a consumption at or after the key expiry", () => {
    const candidate = {
      request: redeem(randomUUID(), randomUUID(), randomUUID()), priorHash: "a".repeat(64),
      priorExpiry: "2027-01-31T12:00:00.000Z", priorRevision: 1, priorOrigin: "heritage_gift" as const, nextHash: null, months: null,
    };
    expect(decisionExpiry(candidate, "2027-01-31T11:59:59.999Z")).toBe("2027-01-31T12:00:00.000Z");
    expect(() => decisionExpiry(candidate, "2027-01-31T12:00:00.000Z")).toThrow("redemption expired");
  });
});

const bin = process.env.HH1_TEST_PG_BIN;
const sqlLiteral = (value: string | null) => value === null ? "null" : `'${value.replaceAll("'", "''")}'`;
const pgTime = (value: string | null) => value === null ? null : new Date(value).toISOString();
const pathFor = (name: string) => join(bin ?? "", process.platform === "win32" ? `${name}.exe` : name);
const exec = promisify(execFile);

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

describe.runIf(Boolean(bin))("HH1 redeem on a disposable PostgreSQL (T1 test authority)", () => {
  let directory = "";
  let port = 0;
  let started = false;
  const db = "hh1_t2_run";
  const template = "hh1_t2_template";
  const snapshot = "hh1_t2_snapshot";

  function pg(database: string, args: string[]) {
    return exec(pathFor("psql"), [
      "-X", "-qAt", "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-d", database,
      "-v", "ON_ERROR_STOP=1", ...args,
    ], { env: { ...process.env, PGCLIENTENCODING: "UTF8", PGOPTIONS: "-c timezone=UTC -c lock_timeout=15000" }, timeout: 60_000 });
  }
  const sql = async (statement: string, database = db) => (await pg(database, ["-c", statement])).stdout.trim();
  async function recreate(from: string) {
    await sql(`drop database if exists ${db} with (force)`, "postgres");
    await sql(`create database ${db} template ${from}`, "postgres");
  }

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "heritage-hh1-t2-"));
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
  }, 480_000);

  afterAll(async () => {
    if (started) await exec(pathFor("pg_ctl"), ["-D", join(directory, "data"), "-m", "immediate", "-w", "stop"]);
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  /** The same projection adapter as the T1 suite: request as given, prior state as stored. */
  const projection: Hh1Projection = {
    async reserve(request, candidateHash, replayPrior) {
      const { operationId, rightId, authorizationId, kind } = request;
      const fields = [operationId, authorizationId, rightId, kind, canonical(request), candidateHash].map(sqlLiteral);
      if (replayPrior) fields.push(String(replayPrior.priorRevision), sqlLiteral(replayPrior.priorHash),
        sqlLiteral(replayPrior.priorExpiry), sqlLiteral(replayPrior.priorOrigin), String(replayPrior.months));
      const row = JSON.parse(await sql(`select row_to_json(o) from heritage_hh1.reserve(${fields.join(",")}) o`));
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

  const engine = (fixture: Hh1AuthorityFixture) => new Hh1Durability({
    environment: fixture.environment, epoch: fixture.epoch, keyId: fixture.keyId, encryptionKey: fixture.encryptionKey,
    authorityKey: fixture.authorityKey, authority: fixture, receipts: fixture, projection,
  });

  /** A fresh database with the disposable test gate open, and a decision clock that is the database's. */
  async function fresh(): Promise<Hh1AuthorityFixture> {
    await recreate(template);
    await sql("update heritage_hh1.gate set enabled=true");
    const fixture = new Hh1AuthorityFixture();
    await clock(fixture);
    return fixture;
  }

  /** The authority decides « now » by the database clock (never ahead of it). */
  async function clock(fixture: Hh1AuthorityFixture) {
    fixture.now = new Date(Date.parse(await sql("select to_json(clock_timestamp())#>>'{}'")) - 1000).toISOString();
    await new Promise((resolve) => setTimeout(resolve, 1100));
  }

  async function family(label: string): Promise<{ owner: string; auth: string; memorial: string }> {
    const auth = randomUUID();
    const email = `${label}-${auth.slice(0, 8)}@example.invalid`;
    const owner = await sql(`insert into public.owners(auth_user_id,email) values(${sqlLiteral(auth)},${sqlLiteral(email)}) returning id`);
    await sql(`set role service_role; select public.record_owner_email_verification_v1(${sqlLiteral(auth)},${sqlLiteral(email)},'email_otp')`);
    const memorial = await sql(`set role service_role; select memorial_id from public.create_free_memorial_v1(${sqlLiteral(owner)},'intemporel','light')`);
    return { owner, auth, memorial };
  }

  async function giftKey(fixture: Hh1AuthorityFixture): Promise<{ rightId: string; hash: string }> {
    const request = issue();
    const result = await engine(fixture).execute(request);
    const parsed = parseActivationKey(result.rawKey ?? "");
    if (result.outcome !== "applied" || !parsed.ok) throw new Error("issuance failed");
    return { rightId: request.rightId, hash: hashActivationKey(parsed.key) };
  }

  const directConversion = (f: { owner: string; auth: string; memorial: string }, hash: string) =>
    sql(`set role service_role; select public.convert_memorial_with_activation_key_v1(${sqlLiteral(f.owner)},${sqlLiteral(f.auth)},
      ${sqlLiteral(f.memorial)},${sqlLiteral(hash)},gen_random_uuid())->>'outcome'`);
  const level = (memorial: string) => sql(`select access_level from public.memorials where id=${sqlLiteral(memorial)}`);
  const rightState = (rightId: string) => sql(`select r.state||'|'||e.status||'|'||r.revision from heritage_hh1.rights r
    join public.entitlements e on e.id=r.id where r.id=${sqlLiteral(rightId)}`);
  const evidence = (memorial: string) => sql(`select json_build_object(
      'memorial', (select json_build_object('level',access_level,'changed',access_level_changed_at,'pending',complete_pending_publication,
        'started',complete_started_at,'until',complete_until,'private',conversion_kept_private_at,'withdrawn',voluntarily_withdrawn_at)
        from public.memorials where id=${sqlLiteral(memorial)}),
      'consumption', (select row_to_json(c) from heritage_hh1.consumptions c where c.memorial_id=${sqlLiteral(memorial)}),
      'events', (select json_agg(json_build_object('source',source,'ref',external_reference,'at',created_at))
        from public.memorial_access_events where memorial_id=${sqlLiteral(memorial)} and event='access.upgraded'),
      'right', (select json_build_object('state',r.state,'revision',r.revision,'hash',r.current_hash,'owner',e.owner_id,'redeemed',e.redeemed_at)
        from heritage_hh1.consumptions c join heritage_hh1.rights r on r.id=c.entitlement_id
        join public.entitlements e on e.id=r.id where c.memorial_id=${sqlLiteral(memorial)}))::text`);

  it("consumes a managed right only through reservation, independent confirmation and projection", async () => {
    const fixture = await fresh();
    const key = await giftKey(fixture);
    const f = await family("redeem");
    expect(await directConversion(f, key.hash)).toBe("authority_required");
    expect(await sql(`set role service_role; select public.preview_memorial_key_conversion_v1(${sqlLiteral(f.owner)},
      ${sqlLiteral(f.auth)},${sqlLiteral(f.memorial)},${sqlLiteral(key.hash)})->>'outcome'`)).toBe("authority_required");
    expect(await rightState(key.rightId)).toBe("available|available|1");

    const request = redeem(key.rightId, f.owner, f.memorial);
    await clock(fixture);
    expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
    const decidedAt = fixture.chain.at(-1)?.value.decidedAt;
    expect(await level(f.memorial)).toBe("complet");
    expect(await rightState(key.rightId)).toBe("redeemed|redeemed|2");
    expect(await sql(`select (access_level_changed_at=${sqlLiteral(decidedAt ?? null)}::timestamptz)::text||'|'||status||'|'||
      complete_pending_publication from public.memorials where id=${sqlLiteral(f.memorial)}`)).toBe("true|draft|true");
    expect(await sql(`select (c.consumed_at=${sqlLiteral(decidedAt ?? null)}::timestamptz)::text||'|'||c.managed||'|'||c.origin||'|'||
      (c.operation_id=${sqlLiteral(request.operationId)})::text||'|'||(c.attempt_id=${sqlLiteral(request.authorizationId)})::text||'|'||
      (e.owner_id=${sqlLiteral(f.owner)})::text from heritage_hh1.consumptions c join public.entitlements e on e.id=c.entitlement_id
      where c.entitlement_id=${sqlLiteral(key.rightId)}`)).toBe("true|true|heritage_gift|true|true|true");
    const once = await evidence(f.memorial);

    // Lost response: the same request replays the same projection, nothing twice.
    expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
    expect(await evidence(f.memorial)).toBe(once);
    await expect(engine(fixture).execute({ ...request, memorialId: randomUUID() })).rejects.toThrow("parameters changed");
    // The consumed right opens nothing else and T1 can no longer change it.
    const other = await family("other");
    await expect(engine(fixture).execute(redeem(key.rightId, other.owner, other.memorial))).rejects.toThrow("right unavailable");
    await expect(engine(fixture).execute({ ...issue(), rightId: key.rightId, kind: "revoke", origin: null, offerId: null, policyVersion: null }))
      .rejects.toThrow("right unavailable");
    expect(await level(other.memorial)).toBe("avis");
    // /activate leads the same family back to its converted tribute.
    expect(await sql(`set role service_role; select memorial_id||'|'||outcome from public.redeem_entitlement_with_activation_key(
      ${sqlLiteral(key.rightId)},${sqlLiteral(key.hash)},${sqlLiteral(f.owner)},'person','intemporel','light')`))
      .toBe(`${f.memorial}|already_redeemed`);
  });

  it("refuses an ineligible target at reservation, before any decision, and keeps the key", async () => {
    const fixture = await fresh();
    const key = await giftKey(fixture);
    const premium = await family("premium");
    await sql(`set role service_role; select outcome from public.upgrade_memorial_access_v1(${sqlLiteral(premium.memorial)},
      ${sqlLiteral(premium.owner)},'admin','t2-premium')`);
    const decisions = fixture.chain.length;
    await expect(engine(fixture).execute(redeem(key.rightId, premium.owner, premium.memorial)))
      .rejects.toThrow("redemption refused: already_premium");
    const stranger = await family("stranger");
    await expect(engine(fixture).execute(redeem(key.rightId, stranger.owner, premium.memorial)))
      .rejects.toThrow("redemption refused: refused");
    expect(fixture.chain.length).toBe(decisions);
    expect(await rightState(key.rightId)).toBe("available|available|1");
    expect(await sql("select count(*) from heritage_hh1.operations where kind='redeem'")).toBe("0");
  });

  it("holds the tribute while a consumption awaits its decision: Stripe and other keys never convert it twice", async () => {
    const fixture = await fresh();
    const key = await giftKey(fixture);
    const second = await giftKey(fixture);
    const f = await family("pending");
    const historical = randomUUID();
    await sql(`insert into public.entitlements(id,source,offer_id,access_level,activation_key_hash)
      values(${sqlLiteral(historical)},'direct','intemporel','complet',repeat('7',64))`);
    const request = redeem(key.rightId, f.owner, f.memorial);
    fixture.failOnce = "before-confirm";
    await expect(engine(fixture).execute(request)).rejects.toThrow("before-confirm");
    expect(await sql(`select state from heritage_hh1.operations where id=${sqlLiteral(request.operationId)}`)).toBe("reserved");
    await expect(sql(`set role service_role; select outcome from public.upgrade_memorial_access_v1(${sqlLiteral(f.memorial)},
      ${sqlLiteral(f.owner)},'direct_payment','stripe:cs_test_pending')`)).rejects.toThrow("conversion pending");
    expect(await directConversion(f, "7".repeat(64))).toBe("conversion_pending");
    await expect(engine(fixture).execute(redeem(second.rightId, f.owner, f.memorial))).rejects.toThrow("conversion_pending");
    expect(await level(f.memorial)).toBe("avis");
    await clock(fixture);
    expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
    expect(await sql(`set role service_role; select outcome from public.upgrade_memorial_access_v1(${sqlLiteral(f.memorial)},
      ${sqlLiteral(f.owner)},'direct_payment','stripe:cs_test_pending')`)).toBe("already_complete");
    expect(await sql(`select count(*) from public.memorial_access_events where memorial_id=${sqlLiteral(f.memorial)}
      and event='access.upgraded'`)).toBe("1");
    expect(await rightState(second.rightId)).toBe("available|available|1");
  });

  it("never consumes an expired key: the authority refuses to decide, the cancellation keeps the key", async () => {
    const fixture = await fresh();
    const key = await giftKey(fixture);
    const f = await family("expired");
    const request = redeem(key.rightId, f.owner, f.memorial);
    await clock(fixture);
    const live = fixture.now;
    fixture.now = new Date(Date.parse(live) + 400 * 86_400_000).toISOString();
    await expect(engine(fixture).execute(request)).rejects.toThrow("redemption expired");
    fixture.now = live;
    expect(await engine(fixture).execute(request, false, 2)).toEqual({ outcome: "cancelled" });
    expect(await rightState(key.rightId)).toBe("available|available|1");
    expect(await level(f.memorial)).toBe("avis");
  });

  /** What the key and the decision became: identical on every replay, whatever the tribute looks like. */
  const keyEvidence = (rightId: string) => sql(`select json_build_object(
      'right', (select json_build_object('state',r.state,'revision',r.revision,'hash',r.current_hash,'status',e.status,
        'owner',e.owner_id,'redeemed',e.redeemed_at) from heritage_hh1.rights r join public.entitlements e on e.id=r.id
        where r.id=${sqlLiteral(rightId)}),
      'consumption', (select row_to_json(c) from heritage_hh1.consumptions c where c.entitlement_id=${sqlLiteral(rightId)}),
      'operations', (select json_agg(json_build_object('id',id,'kind',kind,'state',state,'decided',decided_at,'proof',proof_digest)
        order by decided_at, id) from heritage_hh1.operations where right_id=${sqlLiteral(rightId)}))::text`);
  const close = (memorial: string, at: string) => sql(`set session_replication_role=replica;
    update public.memorials set permanently_deleted_at=${at}, status='archived' where id=${sqlLiteral(memorial)}`);

  it("an accepted decision on a tribute closed before it is terminal: the key is retained in incident, never cancelled nor reusable", async () => {
    const fixture = await fresh();
    const key = await giftKey(fixture);
    const f = await family("closed");
    const request = redeem(key.rightId, f.owner, f.memorial);
    fixture.failOnce = "before-confirm";
    await expect(engine(fixture).execute(request)).rejects.toThrow("before-confirm");
    // Definitive closure wins, whatever the pending consumption.
    await close(f.memorial, "clock_timestamp() - interval '1 hour'");
    await clock(fixture);
    expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
    expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
    expect(await rightState(key.rightId)).toBe("redeemed|redeemed|2");
    const decidedAt = fixture.chain.at(-1)?.value.decidedAt ?? null;
    expect(await sql(`select outcome||'|'||held_reason||'|'||(consumed_at=${sqlLiteral(decidedAt)}::timestamptz)::text
      from heritage_hh1.consumptions where entitlement_id=${sqlLiteral(key.rightId)}`)).toBe("held|memorial_closed|true");
    // No resurrection, no conversion, no access event.
    expect(await sql(`select access_level||'|'||status||'|'||(permanently_deleted_at is not null)::text
      from public.memorials where id=${sqlLiteral(f.memorial)}`)).toBe("avis|archived|true");
    expect(await sql(`select count(*) from public.memorial_access_events where memorial_id=${sqlLiteral(f.memorial)}
      and event='access.upgraded'`)).toBe("0");
    // The retained key opens nothing: not another tribute, not /activate, not T1.
    const other = await family("other-closed");
    expect(await directConversion(other, key.hash)).toBe("key_held");
    await expect(engine(fixture).execute(redeem(key.rightId, other.owner, other.memorial))).rejects.toThrow("right unavailable");
    expect(await level(other.memorial)).toBe("avis");
  });

  it("restore with a different state: the same decision gives the same business result", async () => {
    const operations = "select jsonb_agg(to_jsonb(o) order by decided_at, id) from heritage_hh1.operations o";

    // A. Snapshot taken WHILE the consumption is reserved; restored state then
    //    differs in a non-durable way (the family's email is no longer
    //    verified, which would refuse a NEW reservation): same conversion.
    {
      const fixture = await fresh();
      const key = await giftKey(fixture);
      const f = await family("restore-a");
      const request = redeem(key.rightId, f.owner, f.memorial);
      fixture.failOnce = "before-confirm";
      await expect(engine(fixture).execute(request)).rejects.toThrow("before-confirm");
      await sql(`drop database if exists ${snapshot} with (force)`, "postgres");
      await sql(`create database ${snapshot} template ${db}`, "postgres");
      await clock(fixture);
      expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
      const converted = await evidence(f.memorial);
      const decided = await sql(operations);
      await recreate(snapshot);
      await sql(`delete from public.owner_email_verifications where owner_id=${sqlLiteral(f.owner)}`);
      fixture.frozen = true;
      // Unresolved, not an outcome: nothing is projected, the key stays reserved.
      await expect(engine(fixture).replay()).rejects.toThrow("awaiting owner email verification");
      expect(await sql(`select state from heritage_hh1.operations where id=${sqlLiteral(request.operationId)}`)).toBe("reserved");
      expect(await rightState(key.rightId)).toBe("available|available|1");
      expect(await sql("select count(*) from heritage_hh1.consumptions")).toBe("0");
      expect(await level(f.memorial)).toBe("avis");
      await sql(`set role service_role; select public.record_owner_email_verification_v1(
        (select auth_user_id from public.owners where id=${sqlLiteral(f.owner)}),
        (select email from public.owners where id=${sqlLiteral(f.owner)}),'email_otp')`);
      expect(await engine(fixture).replay()).toBe(2);
      expect(await evidence(f.memorial)).toBe(converted);
      expect(await sql(operations)).toBe(decided);
    }

    // B. Converted, then definitively closed AFTER the decision. Restore before
    //    the consumption, closures replayed first with their original instant:
    //    still « converted » at the decided instant, the closed tribute is
    //    never written to (no resurrection).
    {
      const fixture = await fresh();
      const key = await giftKey(fixture);
      const f = await family("restore-b");
      await sql(`drop database if exists ${snapshot} with (force)`, "postgres");
      await sql(`create database ${snapshot} template ${db}`, "postgres");
      await clock(fixture);
      expect(await engine(fixture).execute(redeem(key.rightId, f.owner, f.memorial))).toEqual({ outcome: "applied" });
      const closedAt = await sql("select to_json(clock_timestamp())#>>'{}'");
      await close(f.memorial, `${sqlLiteral(closedAt)}::timestamptz`);
      const original = await keyEvidence(key.rightId);
      expect(await sql(`select outcome from heritage_hh1.consumptions where entitlement_id=${sqlLiteral(key.rightId)}`)).toBe("converted");
      await recreate(snapshot);
      await close(f.memorial, `${sqlLiteral(closedAt)}::timestamptz`);
      fixture.frozen = true;
      expect(await engine(fixture).replay()).toBe(2);
      expect(await keyEvidence(key.rightId)).toBe(original);
      expect(await sql(`select status||'|'||(permanently_deleted_at=${sqlLiteral(closedAt)}::timestamptz)::text
        from public.memorials where id=${sqlLiteral(f.memorial)}`)).toBe("archived|true");
      expect(await engine(fixture).replay()).toBe(2);
      expect(await keyEvidence(key.rightId)).toBe(original);
    }

    // C. Closed BEFORE the decision (retained in incident). Restore taken
    //    before the closure: closures replayed first -> retained again,
    //    identically; the key never becomes available again.
    {
      const fixture = await fresh();
      const key = await giftKey(fixture);
      const f = await family("restore-c");
      await sql(`drop database if exists ${snapshot} with (force)`, "postgres");
      await sql(`create database ${snapshot} template ${db}`, "postgres");
      const request = redeem(key.rightId, f.owner, f.memorial);
      fixture.failOnce = "before-confirm";
      await expect(engine(fixture).execute(request)).rejects.toThrow("before-confirm");
      const closedAt = await sql("select to_json(clock_timestamp() - interval '1 hour')#>>'{}'");
      await close(f.memorial, `${sqlLiteral(closedAt)}::timestamptz`);
      await clock(fixture);
      expect(await engine(fixture).execute(request)).toEqual({ outcome: "applied" });
      const original = await keyEvidence(key.rightId);
      const memorialBefore = await evidence(f.memorial);
      await recreate(snapshot);
      expect(await rightState(key.rightId)).toBe("available|available|1");
      await close(f.memorial, `${sqlLiteral(closedAt)}::timestamptz`);
      fixture.frozen = true;
      expect(await engine(fixture).replay()).toBe(2);
      expect(await keyEvidence(key.rightId)).toBe(original);
      expect(await evidence(f.memorial)).toBe(memorialBefore);
      expect(await rightState(key.rightId)).toBe("redeemed|redeemed|2");
    }
    await sql(`drop database if exists ${snapshot} with (force)`, "postgres");
  }, 60_000);

  it("replays the consumption after an actual restore, with identical dates, twice", async () => {
    const fixture = await fresh();
    const key = await giftKey(fixture);
    const f = await family("restore");
    // The backup: right issued, tribute free, nothing consumed.
    await sql(`drop database if exists ${snapshot} with (force)`, "postgres");
    await sql(`create database ${snapshot} template ${db}`, "postgres");
    await clock(fixture);
    expect(await engine(fixture).execute(redeem(key.rightId, f.owner, f.memorial))).toEqual({ outcome: "applied" });
    const converted = await evidence(f.memorial);
    const operations = "select jsonb_agg(to_jsonb(o) order by decided_at, id) from heritage_hh1.operations o";
    const decided = await sql(operations);

    await recreate(snapshot);
    expect(await level(f.memorial)).toBe("avis");
    expect(await rightState(key.rightId)).toBe("available|available|1");
    fixture.frozen = true;
    expect(await engine(fixture).replay()).toBe(2);
    expect(await evidence(f.memorial)).toBe(converted);
    expect(await sql(operations)).toBe(decided);
    expect(await engine(fixture).replay()).toBe(2);
    expect(await evidence(f.memorial)).toBe(converted);
    await sql(`drop database if exists ${snapshot} with (force)`, "postgres");
  });
});
