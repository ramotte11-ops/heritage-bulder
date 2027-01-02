#!/usr/bin/env bash
#
# Local, account-free validation of the Mission 002 schema.
#
# Spins up a throwaway, vanilla PostgreSQL cluster (no Docker, no
# Supabase project, no network), applies every migration in
# supabase/migrations/ in order, then:
#   1. checks that the core integrity constraints actually reject bad
#      data (unique slug, unique entitlement<->memorial, enum/check
#      values, ...);
#   2. simulates Row Level Security isolation between two owners, and
#      between an owner and an anonymous visitor.
#
# IMPORTANT: this script creates a minimal STAND-IN for pieces Supabase
# normally provides for free on a real project — an `auth.uid()`
# function and the `anon`/`authenticated` roles with their default
# privileges. That stand-in is defined only in this script, never in
# supabase/migrations/, so it can never ship to a real Supabase project
# (which already has the real versions of both). See supabase/README.md.
#
# Usage: scripts/db/test-local.sh
# Requires: initdb, pg_ctl, psql, createdb (PostgreSQL 13+ client+server
# binaries — no Docker, no network, no account of any kind).

set -euo pipefail

# initdb refuses to run as root (by design — a PostgreSQL server should
# never run as the superuser OS account). If this script is invoked as
# root, re-exec it as the unprivileged `postgres` OS user created by the
# postgresql package instead of asking the caller to remember to do that.
if [ "$(id -u)" -eq 0 ]; then
  exec su postgres -c "bash '$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")'"
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MIGRATIONS_DIR="$REPO_ROOT/supabase/migrations"

# Locate the PostgreSQL server binaries (initdb/pg_ctl are not always on
# PATH on Debian/Ubuntu, which keeps them under /usr/lib/postgresql/<ver>/bin).
PG_BINDIR="$(dirname "$(command -v initdb 2>/dev/null || true)")"
if [ -z "$PG_BINDIR" ] || [ "$PG_BINDIR" = "." ]; then
  for d in /usr/lib/postgresql/*/bin; do
    if [ -x "$d/initdb" ]; then PG_BINDIR="$d"; fi
  done
fi
if [ -z "${PG_BINDIR:-}" ] || [ ! -x "$PG_BINDIR/initdb" ]; then
  echo "initdb not found. Install PostgreSQL server binaries to run this test." >&2
  exit 1
fi

PGDATA_DIR="$(mktemp -d)"
SOCKET_DIR="$PGDATA_DIR/socket"
mkdir -p "$SOCKET_DIR"
DB_NAME="heritage_mission002_test"
PASS=0
FAIL=0

cleanup() {
  "$PG_BINDIR/pg_ctl" -D "$PGDATA_DIR/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$PGDATA_DIR"
}
trap cleanup EXIT

echo "== Initializing throwaway PostgreSQL cluster in $PGDATA_DIR =="
"$PG_BINDIR/initdb" -D "$PGDATA_DIR/data" -U postgres --auth=trust >/dev/null

"$PG_BINDIR/pg_ctl" -D "$PGDATA_DIR/data" -o "-c listen_addresses='' -k $SOCKET_DIR" -l "$PGDATA_DIR/log" -w start

PSQL="psql -h $SOCKET_DIR -U postgres -v ON_ERROR_STOP=1 -X -q"

$PSQL -d postgres -c "create database $DB_NAME;"
DB="$PSQL -d $DB_NAME"

echo "== Creating Supabase stand-ins (auth.uid(), anon/authenticated roles) =="
$DB <<'SQL'
create schema auth;

-- Stand-in for Supabase's real auth.uid(): reads a session-local setting
-- this test script sets per simulated request. The real Supabase
-- implementation reads it from the request's verified JWT instead — the
-- RLS policies under test only call auth.uid(), never anything else, so
-- they behave identically against the real function.
create or replace function auth.uid() returns uuid
language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

create role anon nologin;
create role authenticated nologin;

-- Stand-in for Supabase's real `service_role`, the server-side
-- privileged role the redemption RPCs are called with. BYPASSRLS is the
-- property that matters and the real one has it. Defined only in this
-- script, never in supabase/migrations/, because a real project already
-- provides it.
create role service_role nologin bypassrls;

-- PostgREST connects as `authenticator` and SET ROLEs into one of the
-- three above, so it is a member of all three on a real project.
create role authenticator nologin;
grant anon, authenticated, service_role to authenticator;

-- C3 fidelity: a real Supabase project ships pgcrypto pre-installed in its
-- own `extensions` schema, so 20260829150000_extensions.sql
-- (`create extension if not exists pgcrypto`) is a no-op there. Without
-- this stand-in, a vanilla cluster would install pgcrypto INTO public and
-- every one of its functions would be callable by PUBLIC — a state that
-- exists on no real project and that the C3 client allowlist rightly
-- refuses. No migration and no check calls a pgcrypto function.
create schema extensions;
create extension pgcrypto with schema extensions;

grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- Mission 013C — THE FIDELITY FIX.
--
-- This script used to run
--   alter default privileges ... grant select, insert, update, delete
--     on tables to anon, authenticated, service_role;
-- and, after the migrations, a blanket
--   grant select, insert, update, delete on all tables in schema public
--     to anon, authenticated, service_role;
--
-- Between them they MANUFACTURED every privilege the HERITAGE
-- migrations never granted. That is why this suite was green for eleven
-- missions while the real project could not execute redeem_entitlement
-- at all. A harness that hands itself the privileges under test cannot
-- prove anything about them.
--
-- What replaces them reproduces what a read-only diagnostic actually
-- found on the real Supabase project: tables are created by `postgres`,
-- and the pg_default_acl entry that applies to objects created by
-- `postgres` grants the application roles everything EXCEPT the four DML
-- privileges. So they inherit REFERENCES, TRIGGER and TRUNCATE (plus
-- MAINTAIN on PostgreSQL 17+, which does not exist here — see the
-- version note in the Mission 013C checks) and no SELECT/INSERT/UPDATE/
-- DELETE whatsoever.
--
-- Starting from that state means the migrations must grant what the
-- application needs, and must revoke what the platform handed over. If
-- either stops happening, this suite goes red instead of quietly
-- passing.
-- ---------------------------------------------------------------------
-- Mission 030 stand-in: Supabase Storage's `storage` schema.
-- ---------------------------------------------------------------------
--
-- Same discipline as the auth.uid() stand-in above: defined ONLY here,
-- never in supabase/migrations/, so it can never ship to a real project
-- (which already has the genuine article, owned by
-- `supabase_storage_admin`).
--
-- It reproduces the two things Mission 030's migration actually touches
-- and the ones its assertions read:
--
--   * storage.buckets, with the `public`, `file_size_limit` and
--     `allowed_mime_types` columns the migration writes. This lets the
--     harness prove the bucket is genuinely created PRIVATE, with the
--     right ceiling and the right allowlist, rather than trusting that
--     the INSERT would have worked;
--   * storage.objects with RLS ENABLED and the client roles holding
--     table privileges. That combination is the fidelity that matters:
--     it is exactly the state a real Supabase project is in, and it is
--     what makes "no policy means no access" a measurable claim instead
--     of an assumption. If Mission 030 ever created a permissive policy
--     here, the assertions below would go green on access they should
--     refuse — so the harness starts from the permissive-grant state
--     and proves the policies are what close it.
--
-- Deliberately NOT reproduced: signed URL generation, the storage API,
-- object upload. Those are HTTP-layer behaviour with no SQL surface;
-- they are covered by the TypeScript suite against the port
-- (lib/adapters/media-object-store.ts).
create schema storage;

create table storage.buckets (
  id text primary key,
  name text not null unique,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now()
);

create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default now()
);

alter table storage.objects enable row level security;

-- The platform's own grants. Supabase hands the client roles table
-- privileges on storage.objects and relies on RLS policies as the only
-- gate — unlike HERITAGE's own tables, where Mission 013C made the
-- grant itself the first lock. Reproduced faithfully so the Mission 030
-- assertions measure the real question: with these privileges present,
-- does the absence of a policy actually deny?
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to anon, authenticated;
grant select on storage.buckets to anon, authenticated;
grant all on storage.objects to service_role;
grant all on storage.buckets to service_role;

alter default privileges in schema public
  grant references, trigger, truncate on tables
  to anon, authenticated, service_role;
SQL

# QG 008: a second throwaway database, cloned from the stand-ins and
# stopped at the last HERITAGE Direct M1-A migration. The read-only M1-A
# pre/postflights (supabase/verifications/m1a_*) grade THAT state, exactly as
# they would right after applying M1-A to a real project; QG 008's own
# checks grade the final state below. No check file is edited.
STANDINS_DB="heritage_standins_template"
$PSQL -d postgres -c "create database $STANDINS_DB template $DB_NAME;"
M1A_STATE_DB="heritage_m1a_state_test"
M1A_LAST_MIGRATION="20261024200000_heritage_direct_access_level_required.sql"
$PSQL -d postgres -c "create database $M1A_STATE_DB template $DB_NAME;"
DB_M1A="$PSQL -d $M1A_STATE_DB"

echo "== Applying migrations =="
for f in "$MIGRATIONS_DIR"/*.sql; do
  echo "  -> $(basename "$f")"
  $DB -f "$f"
  if [[ ! "$(basename "$f")" > "$M1A_LAST_MIGRATION" ]]; then
    $DB_M1A -f "$f" >/dev/null
  fi
done

echo "== 08-C: published snapshot update contract =="
$DB -f "$REPO_ROOT/scripts/db/republication-contract.sql"

echo "== 11-B: voluntary withdrawal after 10-B2 =="
$DB -f "$REPO_ROOT/scripts/db/voluntary-withdrawal-contract.sql"

echo "== 11-E.3-A: guarded purge and combined photo cleanup =="
$DB -f "$REPO_ROOT/scripts/db/deletion-register-fixture.sql"
# Chef 15 B3: copy of the register as the fixture leaves it (rank 0, qualified).
$PSQL -d postgres -c "create database heritage_register_requalify template $DB_NAME;" >/dev/null
$DB -f "$REPO_ROOT/scripts/db/deletion-register-contract.sql"
$DB -f "$REPO_ROOT/scripts/db/ordinary-cleanup-ack-contract.sql"
$PSQL -d postgres -c "create database heritage_register_concurrency template $DB_NAME;"
DB_REGISTER="$PSQL -d heritage_register_concurrency"
prepare_for_family() {
  local family="$1"
  $DB_REGISTER <<SQL
begin;
do \$test\$
declare
  subject uuid := gen_random_uuid();
  owner_id uuid;
  memorial uuid;
  intent uuid;
begin
  insert into public.owners(auth_user_id,email) values(subject,'b6-concurrent-$family@example.test') returning id into owner_id;
  select memorial_id into memorial from public.begin_guest_draft_transfer_v1(owner_id,gen_random_uuid()::text,0,'light','fr');
  intent := (public.owner_memorial_deletion_v1(memorial,owner_id,subject,'open','draft')->>'intent')::uuid;
  assert public.prepare_memorial_deletion_v2(memorial,owner_id,subject,'draft',intent,null,
    '9b1df332-5e14-4bf1-8c30-2a9619af9905',repeat('a',64))->>'outcome'='pending';
end;
\$test\$;
select pg_sleep(0.5);
commit;
SQL
}
prepare_for_family first & register_first=$!
prepare_for_family second & register_second=$!
wait "$register_first"
wait "$register_second"
$DB_REGISTER <<'SQL'
do $test$
declare
  epoch constant uuid := '9b1df332-5e14-4bf1-8c30-2a9619af9905';
  fingerprint constant text := repeat('a',64);
  first_receipt jsonb;
  envelope text;
begin
  assert (select count(*)=2 from public.memorial_deletion_operations where rank is null and finalized_at is null);
  assert not exists(select from public.memorial_deletion_queue);
  first_receipt := public.claim_memorial_deletion_receipt_v2(epoch,fingerprint);
  assert first_receipt->>'rank'='1';
  perform public.record_memorial_deletion_receipt_failure_v1(epoch,fingerprint,(first_receipt->>'id')::uuid,'unavailable');
  assert public.claim_memorial_deletion_receipt_v2(epoch,fingerprint)=first_receipt;
  assert (select count(*)=1 from public.memorial_deletion_operations where rank is null and finalized_at is null);
  envelope := public.seal_memorial_deletion_receipt_v1((first_receipt->>'id')::uuid,'fixture:concurrent');
  assert public.finish_memorial_deletion_receipt_v2(epoch,fingerprint,(first_receipt->>'id')::uuid,encode(sha256(convert_to(envelope,'UTF8')),'hex'));
  assert public.claim_memorial_deletion_receipt_v2(epoch,fingerprint)->>'rank'='2';
  assert (select count(*)=1 from public.memorial_deletion_queue);
  raise notice '11-E.3-B.6: two families, one unresolved rank, retry and second request preserved';
end;
$test$;
SQL
$PSQL -d postgres -c "drop database heritage_register_concurrency;"
source "$REPO_ROOT/scripts/db/deletion-requalification-contract.sh"
$DB -f "$REPO_ROOT/scripts/db/purge-hardening-contract.sql"
$DB -f "$REPO_ROOT/scripts/db/purge-consolidation-contract.sql"

# Nothing is granted here. Everything a role can do from this point on
# was decided by supabase/migrations/ — which is the entire point of
# Mission 013C. The privilege assertions immediately below run before
# any test-only grant, so they measure the migrations and nothing else.

check() {
  local desc="$1"; local expect="$2"; local actual="$3"
  if [ "$expect" = "$actual" ]; then
    echo "  [PASS] $desc"
    PASS=$((PASS + 1))
  else
    echo "  [FAIL] $desc (expected $expect, got $actual)"
    FAIL=$((FAIL + 1))
  fi
}

expect_error() {
  local desc="$1"; local sql="$2"
  if $DB -c "$sql" >/dev/null 2>"$PGDATA_DIR/last_error"; then
    echo "  [FAIL] $desc (expected an error, statement succeeded)"
    FAIL=$((FAIL + 1))
  else
    echo "  [PASS] $desc"
    PASS=$((PASS + 1))
  fi
}

echo ""
echo "== Mission 013C: the privilege model the migrations actually define =="

# These checks run BEFORE any other statement in this script touches a
# privilege. They therefore measure supabase/migrations/ and nothing
# else — which is exactly what eleven missions of green runs failed to
# do, because the bootstrap used to grant everything itself.

svc() {
  $DB -t -A -c "set role service_role; $*"
}

svc_expect_error() {
  local desc="$1"; local sql="$2"; local needle="$3"
  local out
  if out=$($DB -t -A -c "set role service_role; $sql" 2>&1); then
    echo "  [FAIL] $desc (expected an error, statement succeeded: $out)"
    FAIL=$((FAIL + 1))
  elif printf '%s' "$out" | grep -q "$needle"; then
    echo "  [PASS] $desc"
    PASS=$((PASS + 1))
  else
    echo "  [FAIL] $desc (errored, but not with '$needle': $(printf '%s' "$out" | tr '\n' ' '))"
    FAIL=$((FAIL + 1))
  fi
}

# --- PUBLIC holds nothing, anywhere -----------------------------------
for t in owners entitlements memorials memorial_drafts memorial_published_snapshots media messages; do
  HAS=$($DB -t -A -c "select coalesce((select true from aclexplode((select relacl from pg_class where oid='public.$t'::regclass)) a where a.grantee = 0 limit 1), false);")
  check "PUBLIC has no privilege on $t" "f" "$HAS"
done

# --- the platform's inherited non-DML privileges are gone --------------
# These are the ones nobody granted and nobody needs. TRUNCATE matters
# most: it is not filtered by row-level security, so a role holding it
# can empty a table it cannot even read.
PG_MAJOR=$($DB -t -A -c "select current_setting('server_version_num')::int / 10000;")
NON_DML="TRUNCATE REFERENCES TRIGGER"
if [ "$PG_MAJOR" -ge 17 ]; then
  NON_DML="$NON_DML MAINTAIN"
else
  echo "  [note] PostgreSQL $PG_MAJOR here: MAINTAIN does not exist yet and is not asserted."
  echo "         The real project runs 17+, where it does. 'revoke all privileges'"
  echo "         in 20260901190000 removes it there without naming it — but only a"
  echo "         remote postflight can prove that. This harness cannot."
fi
for t in owners entitlements memorials memorial_drafts memorial_published_snapshots media messages; do
  for role in anon authenticated service_role; do
    for p in $NON_DML; do
      HAS=$($DB -t -A -c "select has_table_privilege('$role','public.$t','$p');")
      check "$role has no $p on $t" "f" "$HAS"
    done
  done
done

# --- service_role: exactly the measured minimum, and no more ----------
expect_service_role() {
  local table="$1"; local privilege="$2"; local expected="$3"
  local has
  has=$($DB -t -A -c "select has_table_privilege('service_role','public.$table','$privilege');")
  check "service_role $privilege on $table" "$expected" "$has"
}
expect_service_role owners SELECT t
expect_service_role owners INSERT t
expect_service_role owners UPDATE f
expect_service_role owners DELETE f
expect_service_role entitlements SELECT t
expect_service_role entitlements INSERT t
expect_service_role entitlements UPDATE t
expect_service_role entitlements DELETE f
expect_service_role memorials SELECT t
expect_service_role memorials INSERT t
expect_service_role memorials UPDATE f
expect_service_role memorials DELETE f
# Not needed once create_memorial_draft() is SECURITY DEFINER — the
# invariant no longer depends on the inserting role's privileges.
expect_service_role memorial_drafts INSERT f
expect_service_role memorial_drafts SELECT f
# Mission 030: the media engine is wired, so `media` opens the four
# privileges its four operations need — and this is the assertion that
# keeps them to four.
#
#   SELECT  the owner's own media, finalization re-reading its
#           reservation, the sweep finding expired ones
#   INSERT  reserveMediaUpload writing the pending row
#   UPDATE  finalizeMediaUpload flipping pending -> ready
#   DELETE  deleteMedia, and the sweep reclaiming an abandoned upload
#
# DELETE is the one that differs from every other table here, where it
# is granted nowhere: a purchase record is history and must not be
# removable, but a photograph is something a family may take back, and
# an abandoned reservation MUST be removable or "zero orphans by
# design" cannot hold.
expect_service_role media SELECT t
expect_service_role media INSERT t
expect_service_role media UPDATE t
expect_service_role media DELETE t

# Tables whose features are not built: nothing is opened early.
for t in memorial_published_snapshots messages; do
  for p in SELECT INSERT UPDATE DELETE; do
    expect_service_role "$t" "$p" f
  done
done

# --- client roles: exactly what Mission 021B opened, and nothing else --
#
# Until Mission 021B every one of these was `f`: no client-role table
# privilege existed anywhere, because no wired code read these tables as
# `anon` or `authenticated`. The real Builder
# (app/builder/[memorialId]/page.tsx) is that reader, and
# 20260905160000_builder_owner_access.sql opens exactly three privileges
# for it. This block is the harness half of that decision: it measures
# the migrations, BEFORE this script grants anything of its own, so a
# fourth privilege appearing anywhere fails here.
expect_client() {
  local role="$1"; local table="$2"; local privilege="$3"; local expected="$4"
  local has
  has=$($DB -t -A -c "select has_table_privilege('$role','public.$table','$privilege');")
  check "$role $privilege on $table" "$expected" "$has"
}

# The three Mission 021B opened. Each is scoped further by an RLS policy
# resolving the caller's own owner id (proved in the RLS section below).
expect_client authenticated memorials SELECT t
expect_client authenticated memorial_drafts SELECT t
expect_client authenticated memorial_drafts UPDATE t

# Everything else on those two tables stays shut: no client INSERT on
# memorial_drafts (the SECURITY DEFINER trigger owns that invariant), no
# client write to `memorials` (the family's own choices are a later
# mission's Guided Flow), no DELETE anywhere.
expect_client authenticated memorials INSERT f
expect_client authenticated memorials UPDATE f
expect_client authenticated memorials DELETE f
expect_client authenticated memorial_drafts INSERT f
expect_client authenticated memorial_drafts DELETE f

# `anon` gained nothing at all: a visitor edits nothing.
for p in SELECT INSERT UPDATE DELETE; do
  expect_client anon memorials "$p" f
  expect_client anon memorial_drafts "$p" f
done

# memorial_published_snapshots stays closed to BOTH client roles. This is
# the assertion that keeps the Builder's read path narrow: the moment
# somebody reintroduces a composed read of all three memorial tables,
# they need this privilege, and this fails.
for role in anon authenticated; do
  for p in SELECT INSERT UPDATE DELETE; do
    expect_client "$role" memorial_published_snapshots "$p" f
  done
done

# The tables no client-facing feature touches yet.
for t in owners entitlements media messages; do
  for role in anon authenticated; do
    for p in SELECT INSERT UPDATE DELETE; do
      expect_client "$role" "$t" "$p" f
    done
  done
done

# --- Mission 035: exactly ONE more column-level grant, nothing wider --
#
# 20260910100000_builder_skin_variant_access.sql opens
# `UPDATE (skin_variant)` on `memorials` for `authenticated`, mirroring
# Missions 023/024's own `language`/`editorial_context` grants exactly.
# `has_table_privilege` above already proved `authenticated` holds no
# TABLE-WIDE UPDATE on `memorials` (line ~370) — this measures the
# COLUMN grant itself, before this script's own TEST-ONLY blanket UPDATE
# (below) would mask it. `language`/`editorial_context` are re-asserted
# here too, so a regression on either of Mission 023/024's own grants
# fails exactly where this mission's own grant is proved.
expect_column() {
  local role="$1"; local table="$2"; local column="$3"; local privilege="$4"; local expected="$5"
  local has
  has=$($DB -t -A -c "select has_column_privilege('$role','public.$table','$column','$privilege');")
  check "$role $privilege on $table.$column" "$expected" "$has"
}

expect_column authenticated memorials skin_variant UPDATE t
expect_column anon memorials skin_variant UPDATE f
expect_column authenticated memorials language UPDATE t
expect_column authenticated memorials editorial_context UPDATE t
# No other column widened by this mission's migration.
for col in owner_id entitlement_id memorial_type skin_id status slug enabled_sections created_at updated_at; do
  expect_column authenticated memorials "$col" UPDATE f
done

# --- Mission 019B: the Etsy seller credential store -------------------
#
# The strongest statement this harness can make about that table is that
# no client role holds ANY privilege on it. That is stronger than an RLS
# policy or a column-level revoke, and — unlike either — it keeps holding
# for every column a future migration adds.
SELLER_TABLE=$($DB -t -A -c "select count(*) from information_schema.tables where table_schema='public' and table_name='etsy_seller_credentials';")
if [ "$SELLER_TABLE" = "1" ]; then
  for role in anon authenticated; do
    for p in SELECT INSERT UPDATE DELETE TRUNCATE REFERENCES TRIGGER; do
      expect_client "$role" etsy_seller_credentials "$p" f
    done
  done

  # service_role gets exactly what the refresh algorithm needs and no
  # more. DELETE in particular is granted to nobody: losing this row
  # means re-bootstrapping the channel by hand, so no code path may be
  # able to remove it, not even by accident.
  expect_service_role etsy_seller_credentials SELECT t
  expect_service_role etsy_seller_credentials INSERT t
  expect_service_role etsy_seller_credentials UPDATE t
  expect_service_role etsy_seller_credentials DELETE f

  # RLS enabled with no policy at all — the second lock on a door the
  # grants already keep shut.
  SELLER_RLS=$($DB -t -A -c "select relrowsecurity from pg_class where oid='public.etsy_seller_credentials'::regclass;")
  check "etsy_seller_credentials has RLS enabled" "t" "$SELLER_RLS"
  SELLER_POLICIES=$($DB -t -A -c "select count(*) from pg_policies where schemaname='public' and tablename='etsy_seller_credentials';")
  check "etsy_seller_credentials carries no policy" "0" "$SELLER_POLICIES"

  # The singleton is enforced by the schema, not by the application: a
  # second row cannot be committed.
  $DB -c "insert into etsy_seller_credentials (refresh_token) values ('harness-token-1');" >/dev/null 2>&1
  SECOND_ROW=$($DB -t -A -c "insert into etsy_seller_credentials (refresh_token) values ('harness-token-2') on conflict do nothing returning 1;" 2>/dev/null)
  check "a second credential row cannot be inserted" "" "$SECOND_ROW"
  ROW_COUNT=$($DB -t -A -c "select count(*) from etsy_seller_credentials;")
  check "etsy_seller_credentials holds exactly one row" "1" "$ROW_COUNT"
  KEPT=$($DB -t -A -c "select refresh_token from etsy_seller_credentials;")
  check "the bootstrap never overwrote the stored credential" "harness-token-1" "$KEPT"
  $DB -c "delete from etsy_seller_credentials;" >/dev/null 2>&1
fi

# activation_key_hash is unreachable because the whole table is — which
# survives any column added later, unlike a column-level revoke.
HASH_COL=$($DB -t -A -c "select count(*) from information_schema.columns where table_schema='public' and table_name='entitlements' and column_name='activation_key_hash';")
if [ "$HASH_COL" = "1" ]; then
  for role in anon authenticated; do
    for p in SELECT UPDATE; do
      HAS=$($DB -t -A -c "select has_column_privilege('$role','public.entitlements','activation_key_hash','$p');")
      check "$role cannot $p entitlements.activation_key_hash" "f" "$HAS"
    done
  done
  SVC_HASH_READ=$($DB -t -A -c "select has_column_privilege('service_role','public.entitlements','activation_key_hash','SELECT');")
  check "service_role can read activation_key_hash (the engine needs it)" "t" "$SVC_HASH_READ"
fi

# --- functions: security mode, search_path, and who may execute -------
expect_function() {
  local fn="$1"; local secdef="$2"; local path="$3"
  local row
  row=$($DB -t -A -c "select p.prosecdef || ',' || coalesce(array_to_string(p.proconfig, ','), '(unset)') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$fn';")
  check "$fn is security_definer=${secdef}, ${path}" "$secdef,$path" "$row"
}
# prosecdef renders as true/false here because it is concatenated into
# text, unlike has_*_privilege() above which is compared as a bare bool.
expect_function current_owner_id true search_path=public
expect_function create_memorial_draft true search_path=public
expect_function set_updated_at false search_path=public
# C3 (20261111100000_c3_secure_public_acl.sql, applied on Supabase B) replaced
# this helper with an empty search_path — stricter than `public`, every
# reference inside is schema-qualified. The "C3" section below checks the rest.
expect_function public_memorial_publication_state true 'search_path=""'
expect_function redeem_entitlement false search_path=public

expect_execute() {
  local fn="$1"; local role="$2"; local expected="$3"
  local has
  has=$($DB -t -A -c "select has_function_privilege('$role', p.oid, 'EXECUTE') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$fn';")
  check "$role EXECUTE on $fn" "$expected" "$has"
}
# Only `authenticated` calls current_owner_id(): every policy whose
# expression uses it is declared TO authenticated. The two policies that
# also target anon call public_memorial_publication_state() instead, and
# service_role carries BYPASSRLS so no policy is ever evaluated for it.
expect_execute current_owner_id authenticated t
expect_execute current_owner_id anon f
expect_execute current_owner_id service_role f
# Trigger functions are invoked by the executor, never by a caller.
for role in anon authenticated service_role; do
  expect_execute create_memorial_draft "$role" f
  expect_execute set_updated_at "$role" f
done
expect_execute redeem_entitlement service_role t
expect_execute redeem_entitlement anon f
expect_execute redeem_entitlement authenticated f
expect_execute public_memorial_publication_state anon t
expect_execute public_memorial_publication_state authenticated t

for fn in current_owner_id create_memorial_draft set_updated_at redeem_entitlement; do
  PUB=$($DB -t -A -c "select coalesce((select true from aclexplode(p.proacl) a where a.grantee = 0 limit 1), false) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$fn';")
  check "PUBLIC has no EXECUTE on $fn" "f" "$PUB"
done

# --- QG 004-B bench fixture ---------------------------------------------
# Publication, the « complet » upgrade and Etsy redemption now require
# HERITAGE's e-mail proof (owner_email_verifications, written in production
# only by record_owner_email_verification_v1 after a Supabase code check).
# The bench predates that rule and publishes for ~40 owners: every LINKED
# owner it creates is therefore auto-verified for its current address by a
# fixture that lives OUTSIDE public (no effect on any public ACL/posture
# check). The QG 004-B section at the end removes proofs explicitly to test
# the refusals. Owners without an Auth account are never auto-verified.
$DB -q <<'SQL'
create schema bench_fixture;
create function bench_fixture.autoverify_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.auth_user_id is not null then
    insert into public.owner_email_verifications (owner_id, auth_user_id, email_normalized, method)
    values (new.id, new.auth_user_id, lower(btrim(new.email)), 'email_otp')
    on conflict (owner_id) do update
       set auth_user_id = excluded.auth_user_id, email_normalized = excluded.email_normalized;
  end if;
  return new;
end;
$$;
create trigger zz_bench_autoverify_owner after insert or update of auth_user_id on public.owners
  for each row execute function bench_fixture.autoverify_owner();
SQL

# --- QG 017 bench fixture -------------------------------------------------
# The migrations leave the production values (3 active free drafts per
# account, 300 MB free storage budget) — checked here, before anything else
# touches the settings. The historical sections below (M1-A B6, QG 008,
# Lot 2) exercise the SAME draft-limit code path with a limit of 1, as they
# were written; the QG 017 section at the end restores the migration's
# values and tests three drafts, the refused fourth and the shared deadlines.
check "QG 017: the migration sets 3 active free drafts per account and a 300 MB free storage budget" "3|314572800" \
  "$($DB -t -A -c "select free_active_drafts_per_owner || '|' || free_storage_bytes_per_owner from memorial_access_settings where id;")"
$DB -c "update memorial_access_settings set free_active_drafts_per_owner = 1 where id;" >/dev/null

# --- the parcours actually works with exactly these privileges --------
PM_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'privmodel@example.test') returning id;")
PM_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
PM_OUT=$(svc "select outcome from redeem_entitlement('$PM_ENT','$PM_OWNER','person','intemporel','light');")
check "redeem_entitlement succeeds as service_role with ONLY the granted privileges" "redeemed" "$PM_OUT"

PM_DRAFTS=$($DB -t -A -c "select count(*) from memorial_drafts d join memorials m on m.id = d.memorial_id where m.entitlement_id = '$PM_ENT';")
check "the SECURITY DEFINER trigger created exactly one draft, with no INSERT grant" "1" "$PM_DRAFTS"

PM_RETRY=$(svc "select outcome from redeem_entitlement('$PM_ENT','$PM_OWNER','person','intemporel','light');")
check "the idempotent retry works too (it needs SELECT on memorials)" "already_redeemed" "$PM_RETRY"

svc_expect_error "service_role still cannot DELETE an entitlement" \
  "delete from entitlements where id = '$PM_ENT';" "permission denied"

svc_expect_error "service_role still cannot TRUNCATE a table" \
  "truncate messages;" "permission denied"

$DB -c "delete from memorial_drafts where memorial_id in (select id from memorials where entitlement_id = '$PM_ENT'); delete from memorials where entitlement_id = '$PM_ENT'; delete from entitlements where id = '$PM_ENT'; delete from owners where id = '$PM_OWNER';" >/dev/null

# ----------------------------------------------------------------------
# TEST-ONLY GRANTS — never part of any migration
# ----------------------------------------------------------------------
# The migrations grant client roles nothing, because no wired code reads
# these tables as anon or authenticated yet. The RLS policies are in
# place regardless and their correctness still has to be proven, which
# needs the privilege they sit on top of.
#
# These grants exist ONLY in this script. Everything above has already
# asserted that no migration produced them, so they cannot mask a
# regression.
#
# Mission 021B: three of them are gone from this list because they are no
# longer test-only — `authenticated` now really holds SELECT on
# memorials and SELECT+UPDATE on memorial_drafts, from
# 20260905160000_builder_owner_access.sql, and the block above asserts
# exactly that. Re-granting them here would hide the day a migration
# stops granting them.
#
# memorial_published_snapshots is deliberately NOT granted to
# `authenticated` either, test-only or otherwise: nothing reads it as an
# owner (the Builder's read path never touches that table — Mission
# 021B), so a grant here would only manufacture a privilege the real
# system does not have.
$DB -c "grant select on table owners, media, messages to authenticated;" >/dev/null
$DB -c "grant update on table memorials, media, messages to authenticated;" >/dev/null
$DB -c "grant insert, delete on table media to authenticated;" >/dev/null
$DB -c "grant delete on table messages to authenticated;" >/dev/null
$DB -c "grant select on table memorial_published_snapshots to anon;" >/dev/null
$DB -c "grant insert on table messages to anon;" >/dev/null
# anon SELECT on memorials/memorial_drafts is granted here for one
# reason only: the RLS assertions further down prove that the POLICIES
# return zero rows to a visitor. Without the underlying privilege those
# assertions would degrade into "permission denied" — which proves the
# privilege model (already asserted above, before any grant) and stops
# proving the policies. Granting the privilege here keeps both proofs:
# the migrations grant nothing, AND the policies leak nothing if a
# future mission ever does grant it.
$DB -c "grant select on table memorials, memorial_drafts to anon;" >/dev/null
# Same reasoning for entitlements, with one addition: Mission 013's
# assertions prove that activation_key_hash stays unreachable even for a
# role that CAN read the row it belongs to. That is only a real test if
# the role can read the row. The grant below is the column allowlist a
# future owner-facing screen would need — deliberately NOT including
# activation_key_hash — so those assertions keep measuring the column
# boundary and the entitlements_select_own policy instead of collapsing
# into "permission denied".
$DB -c "grant select (id, source, offer_id, status, owner_id, redeemed_at, created_at, updated_at) on table entitlements to authenticated;" >/dev/null

echo "== Seeding local-only test fixtures (not real data, never used by the app) =="
OWNER_A=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'owner-a@example.test') returning id;")
OWNER_B=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'owner-b@example.test') returning id;")
AUTH_UID_A=$($DB -t -A -c "select auth_user_id from owners where id = '$OWNER_A';")
AUTH_UID_B=$($DB -t -A -c "select auth_user_id from owners where id = '$OWNER_B';")

ENT_A=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'etsy', 'intemporel') returning id;")
ENT_B=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'etsy', 'intemporel') returning id;")

MEM_A=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$OWNER_A', '$ENT_A', 'person', 'announcement', 'intemporel', 'light', 'en', 'test-memorial-a-1x2y3z', 'published') returning id;")
MEM_B=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$OWNER_B', '$ENT_B', 'person', 'remembrance', 'intemporel', 'light', 'en', 'test-memorial-b-4a5b6c', 'draft') returning id;")

$DB -c "insert into memorial_published_snapshots (memorial_id, content) values ('$MEM_A', '{\"hero\": {\"name\": \"Test\"}}');" >/dev/null

# Simulate a completed redemption for entitlement A (the future
# redemption flow's job, not built in Mission 002). No memorial_id to
# set on entitlements anymore (Mission 002 correction) — the link is
# memorials.entitlement_id alone.
$DB -c "update entitlements set status = 'redeemed', owner_id = '$OWNER_A', redeemed_at = now() where id = '$ENT_A';" >/dev/null

echo ""
echo "== Integrity constraint checks =="

expect_error "duplicate slug is rejected" \
  "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug) values ('$OWNER_A', '$ENT_A', 'person', 'announcement', 'intemporel', 'light', 'en', 'test-memorial-a-1x2y3z');"

expect_error "invalid status value is rejected" \
  "update memorials set status = 'not-a-real-status' where id = '$MEM_A';"

expect_error "invalid skin_id is rejected" \
  "update memorials set skin_id = 'not-a-real-skin' where id = '$MEM_A';"

expect_error "invalid offer_id is rejected" \
  "insert into entitlements (access_level, source, offer_id) values ('complet', 'etsy', 'not-a-real-offer');"

expect_error "entitlements.skin_id no longer exists (Mission 006: skin lives on memorials only)" \
  "select skin_id from entitlements limit 1;"

expect_error "invalid enabled_sections value is rejected" \
  "update memorials set enabled_sections = array['not-a-real-section'] where id = '$MEM_A';"

expect_error "a second memorial cannot claim the same entitlement (single source of truth: memorials.entitlement_id)" \
  "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug) values ('$OWNER_A', '$ENT_A', 'person', 'announcement', 'intemporel', 'light', 'en', 'test-memorial-a-collision');"

expect_error "memorial without an owner is rejected" \
  "insert into memorials (entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug) values ('$ENT_A', 'person', 'announcement', 'intemporel', 'light', 'en', 'test-memorial-no-owner');"

expect_error "invalid skin_variant is rejected" \
  "update memorials set skin_variant = 'not-a-real-variant' where id = '$MEM_A';"

# A fresh, still-unclaimed entitlement so this test's error can only come
# from the missing skin_variant itself — never from the entitlement_id
# collision the two tests above are already exercising.
ENT_NO_VARIANT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'etsy', 'intemporel') returning id;")
expect_error "missing skin_variant is rejected (NOT NULL, no DEFAULT — Mission 029B)" \
  "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, language, slug) values ('$OWNER_A', '$ENT_NO_VARIANT', 'person', 'announcement', 'intemporel', 'en', 'test-memorial-missing-variant');"

DRAFT_COUNT=$($DB -t -A -c "select count(*) from memorial_drafts where memorial_id in ('$MEM_A', '$MEM_B');")
check "a draft row was auto-created for every memorial" "2" "$DRAFT_COUNT"

# Mission 002 correction: entitlements no longer stores memorial_id at
# all — memorials.entitlement_id is the only pointer. Confirm the
# canonical lookup direction actually works.
FOUND_MEMORIAL=$($DB -t -A -c "select id from memorials where entitlement_id = '$ENT_A';")
check "entitlement A's memorial is found via memorials.entitlement_id (the single source of truth)" "$MEM_A" "$FOUND_MEMORIAL"

FOUND_MEMORIAL_B=$($DB -t -A -c "select id from memorials where entitlement_id = '$ENT_B';")
check "entitlement B's memorial is likewise found via memorials.entitlement_id" "$MEM_B" "$FOUND_MEMORIAL_B"

echo ""
echo "== Row Level Security checks =="

as_owner() {
  local auth_uid="$1"; shift
  $DB -t -A -c "set role authenticated; set local request.jwt.claim.sub = '$auth_uid'; $*"
}

as_anon() {
  $DB -t -A -c "set role anon; set local request.jwt.claim.sub = ''; $*"
}

RESULT=$(as_owner "$AUTH_UID_A" "select count(*) from memorials;")
check "owner A sees exactly their own 1 memorial (not owner B's)" "1" "$RESULT"

RESULT=$(as_owner "$AUTH_UID_A" "select id from memorials limit 1;")
check "owner A's visible memorial is their own" "$MEM_A" "$RESULT"

as_owner "$AUTH_UID_A" "update memorials set language = 'fr' where id = '$MEM_B';" >/dev/null
UPDATED=$($DB -t -A -c "select language from memorials where id = '$MEM_B';")
check "owner A's update to owner B's memorial silently affects 0 rows" "en" "$UPDATED"

# Mission 035 — the same `memorials_update_own` policy, exercised over
# `skin_variant` instead of `language`. Uses the same test-only blanket
# UPDATE grant as the block above (line ~545): the structural proof that
# ONLY `skin_variant` (plus the pre-existing `language`/
# `editorial_context`) is actually grantable already ran, before that
# blanket grant, in the "Mission 035" privilege block. This is the
# POLICY's own isolation, not the grant's shape.
$DB -c "update memorials set status = 'ready' where id = '$MEM_A';" >/dev/null
as_owner "$AUTH_UID_A" "update memorials set skin_variant = 'dark' where id = '$MEM_A';" >/dev/null
UPDATED_VARIANT_A=$($DB -t -A -c "select skin_variant from memorials where id = '$MEM_A';")
check "owner A can update their own memorial's skin_variant" "dark" "$UPDATED_VARIANT_A"

as_owner "$AUTH_UID_A" "update memorials set skin_variant = 'dark' where id = '$MEM_B';" >/dev/null
UPDATED_VARIANT_B=$($DB -t -A -c "select skin_variant from memorials where id = '$MEM_B';")
check "owner A's update to owner B's skin_variant silently affects 0 rows" "light" "$UPDATED_VARIANT_B"

# anon holds no UPDATE privilege on memorials at all (proved structurally
# above, before any grant) — confirmed here as an outright permission
# error, never a silent no-op, for the exact column T08 writes.
as_anon "update memorials set skin_variant = 'dark' where id = '$MEM_A';" >"$PGDATA_DIR/anon_skin_variant_out" 2>&1 && {
  echo "  [FAIL] anon cannot UPDATE memorials.skin_variant at all (statement unexpectedly succeeded)"
  FAIL=$((FAIL + 1))
} || {
  if grep -q "permission denied" "$PGDATA_DIR/anon_skin_variant_out"; then
    echo "  [PASS] anon cannot UPDATE memorials.skin_variant at all"
    PASS=$((PASS + 1))
  else
    echo "  [FAIL] anon cannot UPDATE memorials.skin_variant at all (errored, but not with 'permission denied': $(tr '\n' ' ' <"$PGDATA_DIR/anon_skin_variant_out"))"
    FAIL=$((FAIL + 1))
  fi
}
ANON_LEFT_VARIANT=$($DB -t -A -c "select skin_variant from memorials where id = '$MEM_A';")
check "anon's refused attempt left skin_variant untouched" "dark" "$ANON_LEFT_VARIANT"

# Reset MEM_A back to 'light' — later assertions in this script (e.g.
# the seeded-fixture shape checks) assume the original seeded value.
$DB -c "update memorials set skin_variant = 'light' where id = '$MEM_A';" >/dev/null

RESULT=$(as_owner "$AUTH_UID_A" "select count(*) from memorial_drafts;")
check "owner A sees exactly their own 1 draft (not owner B's)" "1" "$RESULT"

# Mission 007: prove the autosave foundation's actual write path — RLS
# already granted this (memorial_drafts_update_own), no migration
# needed, but nothing had exercised it as an UPDATE before this mission.
as_owner "$AUTH_UID_A" "update memorial_drafts set content = '{\"hero\": {\"title\": \"Autosaved\"}}' where memorial_id = '$MEM_A';" >/dev/null
DRAFT_CONTENT=$($DB -t -A -c "select content->'hero'->>'title' from memorial_drafts where memorial_id = '$MEM_A';")
check "owner A can autosave their own memorial's draft content" "Autosaved" "$DRAFT_CONTENT"

as_owner "$AUTH_UID_A" "update memorial_drafts set content = '{\"hero\": {\"title\": \"Hijacked\"}}' where memorial_id = '$MEM_B';" >/dev/null
DRAFT_CONTENT_B=$($DB -t -A -c "select content from memorial_drafts where memorial_id = '$MEM_B';")
check "owner A's attempt to autosave owner B's draft silently affects 0 rows" "{}" "$DRAFT_CONTENT_B"

# Mission 008: prove the read path (getDraftContent) at the RLS level,
# symmetrically to Mission 007's write-path proof above — RLS already
# granted this (memorial_drafts_select_own), no migration needed, but
# nothing had read draft *content* as the scoped owner role before now.
READ_OWN=$(as_owner "$AUTH_UID_A" "select content->'hero'->>'title' from memorial_drafts where memorial_id = '$MEM_A';")
check "owner A can read their own memorial's draft content" "Autosaved" "$READ_OWN"

READ_OTHERS=$(as_owner "$AUTH_UID_A" "select count(*) from memorial_drafts where memorial_id = '$MEM_B';")
check "owner A cannot read owner B's draft at all (0 rows, not an error)" "0" "$READ_OTHERS"

# The legacy RLS write checks above model prepublication. Restore the fixture's
# published status before exercising public snapshots and visitor messages.
$DB -c "update memorials set status = 'published', first_published_at = now() where id = '$MEM_A';" >/dev/null

RESULT=$(as_anon "select count(*) from memorial_published_snapshots;")
check "anonymous visitor sees the 1 published snapshot (memorial A)" "1" "$RESULT"

RESULT=$(as_anon "select count(*) from memorial_drafts;")
check "anonymous visitor never sees any draft row" "0" "$RESULT"

RESULT=$(as_anon "select count(*) from memorials;")
check "anonymous visitor sees no memorials rows directly (no public policy at all)" "0" "$RESULT"

RESULT=$(as_owner "$AUTH_UID_B" "select count(*) from owners;")
check "owner B sees exactly their own 1 owners row" "1" "$RESULT"

as_anon "insert into messages (memorial_id, message_type, author_name, content) values ('$MEM_A', 'condolence', 'A Visitor', 'Thinking of you.');" >/dev/null 2>"$PGDATA_DIR/last_error" || true
COND_COUNT=$($DB -t -A -c "select count(*) from messages where memorial_id = '$MEM_A';")
check "anonymous condolence is rejected while 'condolences' is not an enabled section" "0" "$COND_COUNT"

$DB -c "update memorials set enabled_sections = array['condolences'] where id = '$MEM_A';" >/dev/null
as_anon "insert into messages (memorial_id, message_type, author_name, content) values ('$MEM_A', 'condolence', 'A Visitor', 'Thinking of you.');" >/dev/null
COND_COUNT=$($DB -t -A -c "select count(*) from messages where memorial_id = '$MEM_A';")
check "anonymous condolence is accepted once 'condolences' is enabled on a published memorial" "1" "$COND_COUNT"
check "QG 008: the accepted condolence waits for moderation (visible = false)" "f" "$($DB -t -A -c "select bool_or(visible) from messages where memorial_id = '$MEM_A';")"

as_anon "insert into messages (memorial_id, message_type, author_name, content) values ('$MEM_B', 'condolence', 'A Visitor', 'Thinking of you.');" >/dev/null 2>"$PGDATA_DIR/last_error" || true
COND_COUNT=$($DB -t -A -c "select count(*) from messages where memorial_id = '$MEM_B';")
check "anonymous message is rejected on a non-published memorial" "0" "$COND_COUNT"

echo ""
echo "== Mission 011A: progressive memorial + atomic redemption =="

# The redemption RPC is only ever called by the server-side privileged
# role, never by a browser. Every call below therefore goes through
# `set role service_role` — the superuser connection this script runs on
# would bypass the very privilege model under test.
# svc() / svc_expect_error() are defined in the Mission 013C section above.

OWNER_C=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'owner-c@example.test') returning id;")
OWNER_D=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'owner-d@example.test') returning id;")

new_entitlement() {
  $DB -t -A -c "insert into entitlements (access_level, source, offer_id, status) values ('complet', 'direct', 'intemporel', '$1') returning id;"
}

ENT_NULLS=$(new_entitlement available)
ENT_NULLS2=$(new_entitlement available)
ENT_OK=$(new_entitlement available)
ENT_REVOKED=$(new_entitlement revoked)
ENT_ROLLBACK=$(new_entitlement available)
ENT_CONC=$(new_entitlement available)
ENT_LOCK=$(new_entitlement available)

# --- A: the minimal memorial a redemption creates -------------------
# editorial_context / language / slug are the family's decisions, made
# later in the Builder. The row must be creatable without them.
$DB -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant) values ('$OWNER_C', '$ENT_NULLS', 'person', 'intemporel', 'light');" >/dev/null
NULL_SHAPE=$($DB -t -A -c "select (editorial_context is null) || ',' || (language is null) || ',' || (slug is null) || ',' || status from memorials where entitlement_id = '$ENT_NULLS';")
check "A: a memorial is creatable with editorial_context/language/slug all NULL, status 'draft'" "true,true,true,draft" "$NULL_SHAPE"

# The CHECK constraints must survive the NOT NULL relaxation: NULL is
# allowed, but a bogus non-null value is still rejected.
expect_error "A: a non-null but invalid language is still rejected (CHECK survives DROP NOT NULL)" \
  "update memorials set language = 'zz' where entitlement_id = '$ENT_NULLS';"

expect_error "A: a non-null but invalid editorial_context is still rejected" \
  "update memorials set editorial_context = 'not-a-context' where entitlement_id = '$ENT_NULLS';"

# --- B: UNIQUE slug is NULLS DISTINCT -------------------------------
$DB -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant) values ('$OWNER_C', '$ENT_NULLS2', 'person', 'intemporel', 'light');" >/dev/null
NULL_SLUGS=$($DB -t -A -c "select count(*) from memorials where slug is null;")
check "B: several memorials coexist with slug NULL (PostgreSQL UNIQUE is NULLS DISTINCT)" "2" "$NULL_SLUGS"

NULLS_NOT_DISTINCT=$($DB -t -A -c "select indnullsnotdistinct from pg_index where indrelid = 'memorials'::regclass and indisunique and indexrelid::regclass::text like '%slug%';")
check "B: memorials' slug unique index is NULLS DISTINCT (not NULLS NOT DISTINCT)" "f" "$NULLS_NOT_DISTINCT"

$DB -c "update memorials set slug = 'real-slug-once-generated' where entitlement_id = '$ENT_NULLS';" >/dev/null
expect_error "B: two identical non-null slugs are still rejected" \
  "update memorials set slug = 'real-slug-once-generated' where entitlement_id = '$ENT_NULLS2';"

# --- privileges: who may call the primitive at all ------------------
expect_error "redeem_entitlement is NOT executable by 'authenticated'" \
  "set role authenticated; select * from redeem_entitlement('$ENT_OK', '$OWNER_C', 'person', 'intemporel', 'light');"

expect_error "redeem_entitlement is NOT executable by 'anon'" \
  "set role anon; select * from redeem_entitlement('$ENT_OK', '$OWNER_C', 'person', 'intemporel', 'light');"

# --- C: a normal redemption ----------------------------------------
REDEEM=$(svc "select outcome from redeem_entitlement('$ENT_OK', '$OWNER_C', 'person', 'intemporel', 'light');")
check "C: redeeming an available entitlement reports 'redeemed'" "redeemed" "$REDEEM"

MEM_OK=$($DB -t -A -c "select id from memorials where entitlement_id = '$ENT_OK';")
ENT_STATE=$($DB -t -A -c "select status || ',' || (owner_id = '$OWNER_C') || ',' || (redeemed_at is not null) from entitlements where id = '$ENT_OK';")
check "C: the entitlement is now redeemed, attached to the right owner, with redeemed_at set" "redeemed,true,true" "$ENT_STATE"

MEM_COUNT=$($DB -t -A -c "select count(*) from memorials where entitlement_id = '$ENT_OK';")
check "C: exactly one memorial exists for that entitlement" "1" "$MEM_COUNT"

MEM_SHAPE=$($DB -t -A -c "select memorial_type || ',' || skin_id || ',' || skin_variant || ',' || (owner_id = '$OWNER_C') || ',' || (editorial_context is null) || ',' || (language is null) || ',' || (slug is null) from memorials where id = '$MEM_OK';")
check "C: the created memorial carries type/skin/variant/owner and leaves the family's choices NULL" "person,intemporel,light,true,true,true,true" "$MEM_SHAPE"

# --- I: the existing draft trigger ran inside the same transaction --
DRAFT_OK=$($DB -t -A -c "select count(*) from memorial_drafts where memorial_id = '$MEM_OK';")
check "I: exactly one draft row was created by the existing trigger" "1" "$DRAFT_OK"

# --- F: idempotence — same owner retrying a lost response -----------
REDEEM2=$(svc "select outcome from redeem_entitlement('$ENT_OK', '$OWNER_C', 'person', 'intemporel', 'light');")
check "F: the same owner retrying gets 'already_redeemed' instead of an error" "already_redeemed" "$REDEEM2"

MEM_AGAIN=$(svc "select memorial_id from redeem_entitlement('$ENT_OK', '$OWNER_C', 'person', 'intemporel', 'light');")
check "F: the retry returns the very same memorial_id" "$MEM_OK" "$MEM_AGAIN"

MEM_COUNT=$($DB -t -A -c "select count(*) from memorials where entitlement_id = '$ENT_OK';")
check "F: retrying never created a second memorial" "1" "$MEM_COUNT"

# --- G: a different owner may never claim a consumed right ----------
svc_expect_error "G: another owner claiming the already-redeemed entitlement is refused" \
  "select * from redeem_entitlement('$ENT_OK', '$OWNER_D', 'person', 'intemporel', 'light');" \
  "entitlement_owned_by_another_owner"

MEM_COUNT=$($DB -t -A -c "select count(*) from memorials where entitlement_id = '$ENT_OK';")
OWNER_STILL=$($DB -t -A -c "select (owner_id = '$OWNER_C') from entitlements where id = '$ENT_OK';")
check "G: the refusal created no memorial and did not move the entitlement" "1,t" "$MEM_COUNT,$OWNER_STILL"

# --- E: revoked ------------------------------------------------------
svc_expect_error "E: a revoked entitlement is refused" \
  "select * from redeem_entitlement('$ENT_REVOKED', '$OWNER_C', 'person', 'intemporel', 'light');" \
  "entitlement_not_available:revoked"

REVOKED_STATE=$($DB -t -A -c "select status || ',' || coalesce(owner_id::text, 'null') || ',' || (select count(*) from memorials where entitlement_id = '$ENT_REVOKED') from entitlements where id = '$ENT_REVOKED';")
check "E: the revoked entitlement is untouched and has no memorial" "revoked,null,0" "$REVOKED_STATE"

svc_expect_error "an unknown entitlement id is refused" \
  "select * from redeem_entitlement('00000000-0000-0000-0000-000000000000', '$OWNER_C', 'person', 'intemporel', 'light');" \
  "entitlement_not_found"

# --- D + J: atomicity — a failure mid-transaction rolls back all of it
# An invalid memorial_type passes the function's own checks and reaches
# the INSERT, which the table's CHECK rejects. Because the entitlement
# was ALREADY updated to 'redeemed' at that point, this proves a real
# rollback of a write that had genuinely executed — not merely that a
# later statement never ran.
DRAFTS_BEFORE=$($DB -t -A -c "select count(*) from memorial_drafts;")
svc_expect_error "D: a memorial INSERT failing mid-transaction aborts the whole redemption" \
  "select * from redeem_entitlement('$ENT_ROLLBACK', '$OWNER_C', 'not-a-real-type', 'intemporel', 'light');" \
  "memorials_memorial_type_check"

ROLLBACK_STATE=$($DB -t -A -c "select status || ',' || coalesce(owner_id::text,'null') || ',' || coalesce(redeemed_at::text,'null') from entitlements where id = '$ENT_ROLLBACK';")
check "D: after rollback the entitlement is still available, unowned, never redeemed" "available,null,null" "$ROLLBACK_STATE"

ROLLBACK_MEM=$($DB -t -A -c "select count(*) from memorials where entitlement_id = '$ENT_ROLLBACK';")
check "D: after rollback no memorial exists" "0" "$ROLLBACK_MEM"

DRAFTS_AFTER=$($DB -t -A -c "select count(*) from memorial_drafts;")
check "J: after rollback no phantom draft row survives" "$DRAFTS_BEFORE" "$DRAFTS_AFTER"

# The same entitlement is still perfectly usable afterwards — the failed
# attempt left no trace that would block a legitimate retry.
RETRY_AFTER_ROLLBACK=$(svc "select outcome from redeem_entitlement('$ENT_ROLLBACK', '$OWNER_C', 'person', 'intemporel', 'light');")
check "D: the entitlement is still redeemable after the failed attempt" "redeemed" "$RETRY_AFTER_ROLLBACK"

# --- Mission 029B: an invalid skin_variant fails the SAME way, mid-
# transaction, through the SAME CHECK-constraint-on-INSERT mechanism as
# D above — never a decided business outcome, never a silent coercion.
ENT_BAD_VARIANT=$(new_entitlement available)
svc_expect_error "Mission 029B: an unknown skin_variant aborts the whole redemption" \
  "select * from redeem_entitlement('$ENT_BAD_VARIANT', '$OWNER_C', 'person', 'intemporel', 'sepia');" \
  "memorials_skin_variant_check"

BAD_VARIANT_STATE=$($DB -t -A -c "select status || ',' || coalesce(owner_id::text,'null') from entitlements where id = '$ENT_BAD_VARIANT';")
check "Mission 029B: after that rollback the entitlement is still available, unowned" "available,null" "$BAD_VARIANT_STATE"

BAD_VARIANT_MEM=$($DB -t -A -c "select count(*) from memorials where entitlement_id = '$ENT_BAD_VARIANT';")
check "Mission 029B: no memorial was created for the rejected variant" "0" "$BAD_VARIANT_MEM"

svc_expect_error "Mission 029B: a missing (NULL) skin_variant is likewise rejected, never silently 'light'" \
  "select * from redeem_entitlement('$ENT_BAD_VARIANT', '$OWNER_C', 'person', 'intemporel', null);" \
  "null value in column \"skin_variant\""

BAD_NULL_VARIANT_MEM=$($DB -t -A -c "select count(*) from memorials where entitlement_id = '$ENT_BAD_VARIANT';")
check "Mission 029B: no memorial was created for the missing variant either" "0" "$BAD_NULL_VARIANT_MEM"

# --- H1: the row lock genuinely serializes --------------------------
# A separate session holds FOR UPDATE on the entitlement for 3s. The
# redemption must BLOCK on it (hitting its 1s statement_timeout), not
# read past it. This proves the FOR UPDATE in the function is doing real
# work, deterministically — not inferred from a lucky race.
( $DB -c "begin; select id from entitlements where id = '$ENT_LOCK' for update; select pg_sleep(3); rollback;" >/dev/null 2>&1 ) &
LOCKER_PID=$!
sleep 0.5
if $DB -c "set role service_role; set local statement_timeout = '1000ms'; select * from redeem_entitlement('$ENT_LOCK', '$OWNER_C', 'person', 'intemporel', 'light');" >/dev/null 2>&1; then
  echo "  [FAIL] H1: redemption did NOT block on a concurrently held row lock"
  FAIL=$((FAIL + 1))
else
  echo "  [PASS] H1: redemption blocks on the entitlement's row lock (FOR UPDATE is real)"
  PASS=$((PASS + 1))
fi
wait $LOCKER_PID

LOCK_STATE=$($DB -t -A -c "select status || ',' || (select count(*) from memorials where entitlement_id = '$ENT_LOCK') from entitlements where id = '$ENT_LOCK';")
check "H1: the blocked attempt changed nothing (entitlement still available, no memorial)" "available,0" "$LOCK_STATE"

# --- H2: two genuinely concurrent redemptions -----------------------
# Two separate OS processes, two separate PostgreSQL backends, both
# racing for the same entitlement. The shared pg_sleep absorbs connection
# jitter so they reach the function within milliseconds of each other —
# this is a real race, not two sequential calls relabelled.
CONC_DIR="$PGDATA_DIR/concurrency"
mkdir -p "$CONC_DIR"
for i in 1 2; do
  CONC_OWNER=$([ "$i" = "1" ] && echo "$OWNER_C" || echo "$OWNER_D")
  (
    # `|| rc=$?` matters: under `set -e` the losing process would
    # otherwise abort on psql's non-zero exit and never record its
    # outcome, leaving the assertions below reading a missing file.
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from redeem_entitlement('$ENT_CONC', '$CONC_OWNER', 'person', 'intemporel', 'light');" \
      >"$CONC_DIR/$i.out" 2>"$CONC_DIR/$i.err" || rc=$?
    echo "$rc" >"$CONC_DIR/$i.rc"
  ) &
done
wait

CONC_WINNERS=$(cat "$CONC_DIR"/1.rc "$CONC_DIR"/2.rc | grep -c '^0$' || true)
check "H2: of two concurrent redemptions, exactly one succeeds" "1" "$CONC_WINNERS"

CONC_LOSER_REASON=$(cat "$CONC_DIR"/1.err "$CONC_DIR"/2.err | grep -c "entitlement_owned_by_another_owner" || true)
check "H2: the loser is refused as another owner's right, not by a crash" "1" "$CONC_LOSER_REASON"

CONC_MEMORIALS=$($DB -t -A -c "select count(*) from memorials where entitlement_id = '$ENT_CONC';")
check "H2: exactly one memorial exists after the race" "1" "$CONC_MEMORIALS"

CONC_COHERENT=$($DB -t -A -c "select e.status || ',' || (e.owner_id = m.owner_id) || ',' || (e.redeemed_at is not null) from entitlements e join memorials m on m.entitlement_id = e.id where e.id = '$ENT_CONC';")
check "H2: entitlement and memorial agree on the single winning owner" "redeemed,true,true" "$CONC_COHERENT"

CONC_DRAFTS=$($DB -t -A -c "select count(*) from memorial_drafts d join memorials m on m.id = d.memorial_id where m.entitlement_id = '$ENT_CONC';")
check "H2: exactly one draft row was created by the race" "1" "$CONC_DRAFTS"

# --- an owner may hold several entitlements and several memorials ----
# Excludes the raced entitlement on purpose: which owner wins it is
# genuinely non-deterministic, and this assertion is about the ownership
# model, not about the race.
OWNER_C_MEMORIALS=$($DB -t -A -c "select count(*) from memorials where owner_id = '$OWNER_C' and entitlement_id <> '$ENT_CONC';")
check "one owner legitimately holds several memorials (1 purchase = 1 right = 1 memorial, not 1 owner = 1 memorial)" "4" "$OWNER_C_MEMORIALS"

echo ""
echo "== Mission 029B / 11-D: draft and snapshot ambiance, independent from offers and Etsy =="

# The snapshot owns the public value. No entitlement, owner or sales
# mapping carries an ambiance.
SKIN_VARIANT_TABLES=$($DB -t -A -c "select string_agg(table_name, '|' order by table_name) from information_schema.columns where table_schema = 'public' and column_name = 'skin_variant';")
check "skin_variant exists on memorials and the public snapshot only" "memorial_published_snapshots|memorials" "$SKIN_VARIANT_TABLES"

OFFER_ID_ON_MEMORIALS=$($DB -t -A -c "select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'memorials' and column_name in ('offer_id','listing_id','channel');")
check "memorials carries no offer_id/listing_id/channel column for skin_variant to depend on" "0" "$OFFER_ID_ON_MEMORIALS"

POLICY_COUNT_UNCHANGED=$($DB -t -A -c "select count(*) from pg_policies where schemaname = 'public' and tablename = 'memorials';")
check "still exactly the two Mission 002/021B policies on memorials (select_own, update_own) — none added" "2" "$POLICY_COUNT_UNCHANGED"

echo ""
echo "== Mission 011B: owner resolution guarantees (schema level) =="

# lib/entitlement/resolve-owner.ts relies entirely on `owners`' existing
# unique indexes for its Case B concurrency safety: it attempts the
# insert and treats a unique violation as "somebody or something got
# there first", then re-reads. Those checks assume the indexes really do
# refuse. Proven here against the real schema rather than assumed.

B_AUTH=$($DB -t -A -c "select gen_random_uuid();")
$DB -c "insert into owners (auth_user_id, email) values ('$B_AUTH', 'race@example.test');" >/dev/null

expect_error "a second owner for the same auth_user_id is rejected (Case B concurrency guard)" \
  "insert into owners (auth_user_id, email) values ('$B_AUTH', 'other-address@example.test');"

expect_error "a second owner at the same email is rejected" \
  "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'race@example.test');"

# resolve-owner.ts lowercases before writing and looks up case-
# insensitively precisely because of this index. If it used a plain
# equality lookup it would miss the row this insert collides with.
expect_error "an email differing only in case is rejected (owners_email_key is lower(email))" \
  "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'RACE@Example.TEST');"

# Case C is only safe because an unlinked owner can exist at all: the row
# a future direct-sale/admin flow could create, which redemption must
# never take over on an email match.
$DB -c "insert into owners (email) values ('unlinked@example.test');" >/dev/null
UNLINKED=$($DB -t -A -c "select coalesce(auth_user_id::text, 'null') from owners where email = 'unlinked@example.test';")
check "an owner can exist with no auth_user_id at all (the Case C row)" "null" "$UNLINKED"

expect_error "an authenticated user cannot insert over that unlinked owner's email (Case C stays a conflict)" \
  "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'unlinked@example.test');"

# Several unlinked owners may coexist: the auth_user_id unique index is
# partial (where auth_user_id is not null), so NULL never collides.
$DB -c "insert into owners (email) values ('unlinked-two@example.test');" >/dev/null
UNLINKED_COUNT=$($DB -t -A -c "select count(*) from owners where auth_user_id is null;")
check "several owners may sit at auth_user_id NULL (the index is partial)" "2" "$UNLINKED_COUNT"

# Why lib/adapters/supabase/owner-repository.ts must not look owners up
# with a pattern operator. `%` and `_` are legal in an email's local part
# (RFC 5322 atext) AND are LIKE/ILIKE wildcards, so passing an address
# straight to ILIKE lets one person's address match another person's row
# — at an identity boundary. Demonstrated here against the real engine,
# so the reason for using exact equality is recorded where every other
# schema claim is proven.
$DB -c "insert into owners (email) values ('fooXbar@example.test');" >/dev/null

ILIKE_HITS=$($DB -t -A -c "select count(*) from owners where email ilike 'foo_bar@example.test';")
check "ILIKE would match a STRANGER's address (this is the risk, not the fix)" "1" "$ILIKE_HITS"

EXACT_HITS=$($DB -t -A -c "select count(*) from owners where lower(email) = lower('foo_bar@example.test');")
check "exact case-insensitive equality matches nobody, as it must" "0" "$EXACT_HITS"

CASE_HITS=$($DB -t -A -c "select count(*) from owners where lower(email) = lower('FOOXBAR@Example.TEST');")
check "exact case-insensitive equality still matches the same address in any case" "1" "$CASE_HITS"

# The redemption RPC is reached with an owner id the server resolved.
# Confirm end to end that a freshly created owner can redeem, so the
# 011B path (resolve owner -> redeem) is proven against the real schema.
B_OWNER=$($DB -t -A -c "select id from owners where auth_user_id = '$B_AUTH';")
B_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct', 'juif') returning id;")
B_OUTCOME=$(svc "select outcome from redeem_entitlement('$B_ENT', '$B_OWNER', 'person', 'juif', 'light');")
check "a newly created owner can redeem an entitlement (011B path, real schema)" "redeemed" "$B_OUTCOME"

B_MEM_SHAPE=$($DB -t -A -c "select memorial_type || ',' || skin_id || ',' || (owner_id = '$B_OWNER') from memorials where entitlement_id = '$B_ENT';")
check "the memorial carries the Offer-derived type and skin, owned by the resolved owner" "person,juif,true" "$B_MEM_SHAPE"

echo ""
echo "== Mission 013: activation keys =="

# The hash column is server-only BY PRIVILEGE. Mission 013's audit proved
# a column-level REVOKE alone is powerless while the role holds
# table-wide SELECT, so the migration revokes the table then grants the
# legitimate columns back. These checks are the permanent guard: if a
# future blanket GRANT (or an edited migration) ever hands the table back
# to client roles, this suite goes red instead of quietly leaking.

K_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'keys@example.test') returning id;")
K_AUTH=$($DB -t -A -c "select auth_user_id from owners where id = '$K_OWNER';")
K_HASH=$(printf 'a%.0s' $(seq 1 64))
K_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct','intemporel','$K_HASH') returning id;")
# Give this owner a redeemed right too: that is the only state in which
# entitlements_select_own matches a row at all, so it is the only state
# where a leak could actually happen.
K_ENT_MINE=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, status, owner_id, redeemed_at, activation_key_hash) values ('complet', 'direct','juif','redeemed','$K_OWNER',now(),'$(printf 'b%.0s' $(seq 1 64))') returning id;")

expect_error "authenticated CANNOT read activation_key_hash on its own entitlement" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; select activation_key_hash from entitlements where id = '$K_ENT_MINE';"

expect_error "authenticated CANNOT filter on activation_key_hash either" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; select id from entitlements where activation_key_hash = '$K_HASH';"

expect_error "authenticated CANNOT 'select *' on entitlements (PostgREST's default is blocked)" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; select * from entitlements;"

expect_error "anon CANNOT read entitlements at all" \
  "set role anon; select id from entitlements;"

LEGIT=$($DB -t -A -c "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; select offer_id from entitlements where id = '$K_ENT_MINE';")
check "authenticated CAN still read a legitimate column of its own entitlement" "juif" "$LEGIT"

RLS_STILL=$($DB -t -A -c "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; select count(*) from entitlements;")
check "RLS still scopes authenticated to its own rows (entitlements_select_own intact)" "1" "$RLS_STILL"

SVC_HASH=$(svc "select activation_key_hash from entitlements where id = '$K_ENT';")
check "service_role CAN read the hash (the redemption engine needs it)" "$K_HASH" "$SVC_HASH"

# --- defence in depth: no client role may WRITE a commercial right ----
# Today RLS already refuses these (no policy grants them), but that means
# one accidental `create policy` would open the table. After the REVOKE
# ALL these fail on privileges instead, so a policy alone grants nothing.
for role in anon authenticated; do
  for privilege in INSERT UPDATE DELETE TRUNCATE REFERENCES TRIGGER; do
    HAS=$($DB -t -A -c "select has_table_privilege('$role','public.entitlements','$privilege');")
    check "$role has no $privilege privilege on entitlements" "f" "$HAS"
  done
done

HASH_WRITABLE=$($DB -t -A -c "select has_column_privilege('authenticated','public.entitlements','activation_key_hash','UPDATE');")
check "authenticated cannot even be granted a write to activation_key_hash by a policy alone" "f" "$HASH_WRITABLE"

expect_error "authenticated CANNOT insert an entitlement (permission, not just RLS)" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','juif');"

expect_error "authenticated CANNOT update its own entitlement" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; update entitlements set status = 'available' where id = '$K_ENT_MINE';"

expect_error "authenticated CANNOT write activation_key_hash" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; update entitlements set activation_key_hash = null where id = '$K_ENT_MINE';"

expect_error "authenticated CANNOT delete an entitlement" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; delete from entitlements where id = '$K_ENT_MINE';"

expect_error "anon CANNOT insert an entitlement" \
  "set role anon; insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','juif');"

# --- PUBLIC must hold nothing, directly or by column grant ------------
PUBLIC_TABLE=$($DB -t -A -c "select coalesce((select true from aclexplode((select relacl from pg_class where oid='public.entitlements'::regclass)) a where a.grantee = 0 limit 1), false);")
check "PUBLIC has no table privilege on entitlements" "f" "$PUBLIC_TABLE"

PUBLIC_COLUMNS=$($DB -t -A -c "select count(*) from pg_attribute att join lateral aclexplode(att.attacl) a on true where att.attrelid = 'public.entitlements'::regclass and a.grantee = 0;")
check "PUBLIC has no column privilege on entitlements either" "0" "$PUBLIC_COLUMNS"

# --- service_role keeps everything the engine needs -------------------
# Mission 013 originally asserted DELETE here too. That was written under
# the pre-013B assumption that service_role held blanket DML; it never
# did, and nothing in the redemption engine deletes a commercial right.
# Mission 013C grants the three privileges the code actually exercises
# and asserts the fourth stays refused.
for privilege in SELECT INSERT UPDATE; do
  HAS=$($DB -t -A -c "select has_table_privilege('service_role','public.entitlements','$privilege');")
  check "service_role keeps $privilege on entitlements" "t" "$HAS"
done
SVC_DELETE=$($DB -t -A -c "select has_table_privilege('service_role','public.entitlements','DELETE');")
check "service_role is refused DELETE on entitlements (a right is revoked, never erased)" "f" "$SVC_DELETE"

# The column allowlist means any column added later is invisible until
# somebody deliberately grants it — secure by default, not by vigilance.
$DB -c "alter table entitlements add column future_column text;" >/dev/null
expect_error "a column added later is NOT automatically exposed to authenticated" \
  "set role authenticated; set local request.jwt.claim.sub = '$K_AUTH'; select future_column from entitlements;"
$DB -c "alter table entitlements drop column future_column;" >/dev/null

# --- the hash column's own integrity ---
expect_error "a non-sha256 activation_key_hash is rejected" \
  "insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct','intemporel','not-a-hash');"

expect_error "an uppercase hex activation_key_hash is rejected" \
  "insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct','intemporel','$(printf 'A%.0s' $(seq 1 64))');"

expect_error "two rights cannot share one activation key hash" \
  "insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct','intemporel','$K_HASH');"

NULL_KEYS=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel'),('complet', 'direct','musulman') returning 1;" | wc -l)
check "several rights may coexist with no activation key (partial unique index)" "2" "$NULL_KEYS"

# --- the wrapper's permissions ---
WRAPPER_SECDEF=$($DB -t -A -c "select prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='redeem_entitlement_with_activation_key';")
check "the wrapper is SECURITY INVOKER, not DEFINER" "f" "$WRAPPER_SECDEF"

WRAPPER_ACL=$($DB -t -A -c "select not exists (select 1 from aclexplode(proacl) a where a.grantee = 0) and proacl is not null from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='redeem_entitlement_with_activation_key';")
check "PUBLIC has no EXECUTE on the wrapper" "t" "$WRAPPER_ACL"

for role in anon authenticated; do
  HAS=$($DB -t -A -c "select has_function_privilege('$role', p.oid, 'EXECUTE') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='redeem_entitlement_with_activation_key';")
  check "$role has no EXECUTE on the wrapper" "f" "$HAS"
done
SVC_EXEC=$($DB -t -A -c "select has_function_privilege('service_role', p.oid, 'EXECUTE') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='redeem_entitlement_with_activation_key';")
check "service_role has EXECUTE on the wrapper" "t" "$SVC_EXEC"

# Mission 029B widened this signature by exactly one required parameter
# (p_skin_variant) — the keyless path itself (lock -> verify -> consume
# -> create -> commit) is otherwise untouched; see
# supabase/migrations/20260909130000_memorial_skin_variant.sql.
ELEVENA_WIDENED=$($DB -t -A -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='redeem_entitlement' and pg_get_function_identity_arguments(p.oid)='p_entitlement_id uuid, p_owner_id uuid, p_memorial_type text, p_skin_id text, p_skin_variant text';")
check "Mission 011A's redeem_entitlement carries Mission 029B's p_skin_variant, nothing else changed" "1" "$ELEVENA_WIDENED"

# --- concurrency / linearisation, scenarios A-F ---
new_keyed_entitlement() {
  $DB -t -A -c "insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct','intemporel','$1') returning id;"
}
HASH_A=$(printf '1%.0s' $(seq 1 64)); HASH_B=$(printf '2%.0s' $(seq 1 64))
HASH_C=$(printf '3%.0s' $(seq 1 64)); HASH_D=$(printf '4%.0s' $(seq 1 64))
HASH_E=$(printf '5%.0s' $(seq 1 64)); HASH_F=$(printf '6%.0s' $(seq 1 64))

# A: activation wins, then replacement must fail (right no longer available)
ENT_A=$(new_keyed_entitlement "$HASH_A")
OUT_A=$(svc "select outcome from redeem_entitlement_with_activation_key('$ENT_A','$HASH_A','$K_OWNER','person','intemporel','light');")
check "A: activation with the current key succeeds" "redeemed" "$OUT_A"
SWAPPED_A=$($DB -t -A -c "with u as (update entitlements set activation_key_hash='$HASH_B' where id='$ENT_A' and status='available' and activation_key_hash='$HASH_A' returning 1) select count(*) from u;")
check "A: replacing the key of an already-redeemed right matches 0 rows" "0" "$SWAPPED_A"

# B: replacement wins, then the OLD key must be refused
ENT_B=$(new_keyed_entitlement "$HASH_B")
$DB -c "update entitlements set activation_key_hash='$HASH_C' where id='$ENT_B';" >/dev/null
svc_expect_error "B: the superseded key is refused under the row lock" \
  "select * from redeem_entitlement_with_activation_key('$ENT_B','$HASH_B','$K_OWNER','person','intemporel','light');" \
  "activation_key_superseded"
B_STATE=$($DB -t -A -c "select status || ',' || (select count(*) from memorials where entitlement_id='$ENT_B') from entitlements where id='$ENT_B';")
check "B: the refusal created no memorial and left the right available" "available,0" "$B_STATE"
OUT_B=$(svc "select outcome from redeem_entitlement_with_activation_key('$ENT_B','$HASH_C','$K_OWNER','person','intemporel','light');")
check "B: the NEW key still works" "redeemed" "$OUT_B"

# C: invalidation wins before activation
ENT_C=$(new_keyed_entitlement "$HASH_D")
$DB -c "update entitlements set activation_key_hash=null where id='$ENT_C' and status='available' and activation_key_hash='$HASH_D';" >/dev/null
svc_expect_error "C: an invalidated key can no longer redeem" \
  "select * from redeem_entitlement_with_activation_key('$ENT_C','$HASH_D','$K_OWNER','person','intemporel','light');" \
  "activation_key_superseded"
C_MEM=$($DB -t -A -c "select count(*) from memorials where entitlement_id='$ENT_C';")
check "C: invalidation created no memorial, and the right itself is untouched" "0" "$C_MEM"
C_STATUS=$($DB -t -A -c "select status from entitlements where id='$ENT_C';")
check "C: invalidating a KEY did not revoke the RIGHT" "available" "$C_STATUS"

# D: revoked right
ENT_D=$(new_keyed_entitlement "$HASH_E")
$DB -c "update entitlements set status='revoked' where id='$ENT_D';" >/dev/null
svc_expect_error "D: a revoked right is refused by Mission 011A even with the current key" \
  "select * from redeem_entitlement_with_activation_key('$ENT_D','$HASH_E','$K_OWNER','person','intemporel','light');" \
  "entitlement_not_available:revoked"

# E: idempotent retry by the same owner, same current key
ENT_E=$(new_keyed_entitlement "$HASH_F")
MEM_E=$(svc "select memorial_id from redeem_entitlement_with_activation_key('$ENT_E','$HASH_F','$K_OWNER','person','intemporel','light');")
MEM_E2=$(svc "select memorial_id from redeem_entitlement_with_activation_key('$ENT_E','$HASH_F','$K_OWNER','person','intemporel','light');")
check "E: retrying with the same key returns the same memorial (011A idempotence preserved)" "$MEM_E" "$MEM_E2"
E_COUNT=$($DB -t -A -c "select count(*) from memorials where entitlement_id='$ENT_E';")
check "E: the retry created no second memorial" "1" "$E_COUNT"

# F: a different owner holding the same key
OTHER_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'other-keys@example.test') returning id;")
svc_expect_error "F: another owner presenting the same key is refused" \
  "select * from redeem_entitlement_with_activation_key('$ENT_E','$HASH_F','$OTHER_OWNER','person','intemporel','light');" \
  "entitlement_owned_by_another_owner"
F_COUNT=$($DB -t -A -c "select count(*) from memorials where entitlement_id='$ENT_E';")
check "F: still exactly one memorial for that right" "1" "$F_COUNT"

# The lock is real, not inferred: hold the row and show the wrapper waits.
ENT_LOCK=$(new_keyed_entitlement "$(printf '7%.0s' $(seq 1 64))")
( $DB -c "begin; select activation_key_hash from entitlements where id='$ENT_LOCK' for update; select pg_sleep(3); rollback;" >/dev/null 2>&1 ) &
LOCKER=$!
sleep 0.5
if $DB -c "set role service_role; set local statement_timeout='1000ms'; select * from redeem_entitlement_with_activation_key('$ENT_LOCK','$(printf '7%.0s' $(seq 1 64))','$K_OWNER','person','intemporel','light');" >/dev/null 2>&1; then
  echo "  [FAIL] the key-checked redemption did NOT block on the row lock"
  FAIL=$((FAIL + 1))
else
  echo "  [PASS] the key check happens under the same row lock as the redemption"
  PASS=$((PASS + 1))
fi
wait $LOCKER

echo ""
echo "== Mission 015B: audited Admin mutations =="

# A fresh, essentially-collision-free 64-hex sha256-shaped value per
# call — sidesteps hand-tracking which literal hash strings earlier
# sections already persisted (entitlements_activation_key_hash_key is a
# real UNIQUE index; reusing one by accident would fail for the wrong
# reason).
random_hash() {
  $DB -t -A -c "select encode(sha256(gen_random_uuid()::text::bytea), 'hex');"
}

ADMIN_1=$($DB -t -A -c "select gen_random_uuid();")
ADMIN_2=$($DB -t -A -c "select gen_random_uuid();")

# --- admin_audit_events: privileges are exactly the append-only doctrine
expect_service_role admin_audit_events SELECT t
expect_service_role admin_audit_events INSERT t
expect_service_role admin_audit_events UPDATE f
expect_service_role admin_audit_events DELETE f

for role in anon authenticated; do
  for p in SELECT INSERT UPDATE DELETE TRUNCATE REFERENCES TRIGGER; do
    HAS=$($DB -t -A -c "select has_table_privilege('$role','public.admin_audit_events','$p');")
    check "$role has no $p on admin_audit_events" "f" "$HAS"
  done
done

PUBLIC_AUDIT=$($DB -t -A -c "select coalesce((select true from aclexplode((select relacl from pg_class where oid='public.admin_audit_events'::regclass)) a where a.grantee = 0 limit 1), false);")
check "PUBLIC has no privilege on admin_audit_events" "f" "$PUBLIC_AUDIT"

RLS_AUDIT=$($DB -t -A -c "select relrowsecurity from pg_class where oid='public.admin_audit_events'::regclass;")
check "RLS is enabled on admin_audit_events" "t" "$RLS_AUDIT"

POLICY_COUNT=$($DB -t -A -c "select count(*) from pg_policies where schemaname='public' and tablename='admin_audit_events';")
check "admin_audit_events has zero RLS policies (service_role bypasses RLS; nobody else holds a privilege to policy)" "0" "$POLICY_COUNT"

HASH_COL_AUDIT=$($DB -t -A -c "select count(*) from information_schema.columns where table_schema='public' and table_name='admin_audit_events' and column_name in ('activation_key_hash','raw_activation_key','activation_key');")
check "admin_audit_events has no column that could carry a key or its hash" "0" "$HASH_COL_AUDIT"

# --- the two RPCs: SECURITY INVOKER, search_path pinned, EXECUTE -------
expect_function admin_mutate_activation_key false search_path=public
expect_function admin_revoke_entitlement false search_path=public

expect_execute admin_mutate_activation_key service_role t
expect_execute admin_mutate_activation_key anon f
expect_execute admin_mutate_activation_key authenticated f
expect_execute admin_revoke_entitlement service_role t
expect_execute admin_revoke_entitlement anon f
expect_execute admin_revoke_entitlement authenticated f

for fn in admin_mutate_activation_key admin_revoke_entitlement; do
  PUB=$($DB -t -A -c "select coalesce((select true from aclexplode(p.proacl) a where a.grantee = 0 limit 1), false) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$fn';")
  check "PUBLIC has no EXECUTE on $fn" "f" "$PUB"
done

# The effective privilege state above (service_role yes, everyone else
# no) is already reachable by a migration that only ever wrote
# `revoke ... from public` — PostgreSQL's own inheritance from PUBLIC
# makes the two forms behave identically at runtime, so has_function_
# privilege() cannot by itself distinguish "named explicitly" from
# "relied on PUBLIC membership". What CAN be proven at runtime is that
# the ACL is minimal: no grantee besides the function's own OWNER (whose
# privileges come from ownership, not from any ACL entry, and who is
# always present once an object's ACL is anything other than the
# catalog's implicit NULL default — REVOKE/GRANT materialises it) holds
# anything but service_role, EXECUTE only. That the migration's own SQL
# text names every role rather than leaning on PUBLIC inheritance
# (Mission 013C's doctrine, applied here after review) is a property of
# the migration file itself, checked directly against it below.
for fn in admin_mutate_activation_key admin_revoke_entitlement; do
  ACL_GRANTEES=$($DB -t -A -c "select count(distinct a.grantee) from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join lateral aclexplode(p.proacl) a where n.nspname='public' and p.proname='$fn' and a.grantee <> p.proowner;")
  check "$fn's ACL has exactly one grantee besides its owner" "1" "$ACL_GRANTEES"

  ACL_GRANTEE_NAME=$($DB -t -A -c "select a.grantee::regrole::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join lateral aclexplode(p.proacl) a where n.nspname='public' and p.proname='$fn' and a.grantee <> p.proowner;")
  check "$fn's sole non-owner grantee is service_role" "service_role" "$ACL_GRANTEE_NAME"

  ACL_PRIVS=$($DB -t -A -c "select string_agg(distinct a.privilege_type, ',') from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join lateral aclexplode(p.proacl) a where n.nspname='public' and p.proname='$fn' and a.grantee <> p.proowner;")
  check "$fn's sole non-owner grant is EXECUTE, nothing else" "EXECUTE" "$ACL_PRIVS"
done

MIGRATION_FILE="$MIGRATIONS_DIR/20260904100000_admin_audit_and_mutations.sql"
for fn in admin_mutate_activation_key admin_revoke_entitlement; do
  if grep -Pzoq "revoke all on function ${fn}\([^)]*\)\s*\n\s*from public, anon, authenticated, service_role;" "$MIGRATION_FILE"; then
    echo "  [PASS] the migration's own SQL text revokes $fn explicitly from public, anon, authenticated AND service_role by name"
    PASS=$((PASS + 1))
  else
    echo "  [FAIL] the migration's own SQL text does NOT explicitly name every role in $fn's REVOKE"
    FAIL=$((FAIL + 1))
  fi
done

# --- action/target_type: a FORMAT constraint, not a closed enum --------
expect_error "admin_audit_events rejects an empty action" \
  "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id) values ('$ADMIN_1', '', 'entitlement', gen_random_uuid());"

expect_error "admin_audit_events rejects an uppercase action" \
  "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id) values ('$ADMIN_1', 'Entitlement.Revoked', 'entitlement', gen_random_uuid());"

FORMAT_OK=$($DB -t -A -c "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id) values ('$ADMIN_1', 'a_future_action.taken', 'x', gen_random_uuid()) returning 1;")
check "admin_audit_events accepts a well-formed action/target_type it has never seen — no closed enum" "1" "$FORMAT_OK"
$DB -c "delete from admin_audit_events where action = 'a_future_action.taken';" >/dev/null

# --- context: must be a JSON OBJECT, never an array/scalar/null --------
expect_error "admin_audit_events rejects a context that is a JSON array" \
  "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id, context) values ('$ADMIN_1', 'a.b', 'x', gen_random_uuid(), '[1,2,3]');"

expect_error "admin_audit_events rejects a context that is a JSON scalar (string)" \
  "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id, context) values ('$ADMIN_1', 'a.b', 'x', gen_random_uuid(), '\"oops\"');"

expect_error "admin_audit_events rejects a context that is a JSON scalar (number)" \
  "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id, context) values ('$ADMIN_1', 'a.b', 'x', gen_random_uuid(), '42');"

expect_error "admin_audit_events rejects a context that is JSON null" \
  "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id, context) values ('$ADMIN_1', 'a.b', 'x', gen_random_uuid(), 'null');"

CONTEXT_DEFAULT=$($DB -t -A -c "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id) values ('$ADMIN_1', 'a.b', 'x', gen_random_uuid()) returning context::text;")
check "admin_audit_events' default context ('{}') satisfies the object constraint" "{}" "$CONTEXT_DEFAULT"

CONTEXT_OBJECT_OK=$($DB -t -A -c "insert into admin_audit_events (admin_auth_user_id, action, target_type, target_id, context) values ('$ADMIN_1', 'a.b', 'x', gen_random_uuid(), '{\"had_activation_key\": true}') returning 1;")
check "admin_audit_events accepts a genuine JSON object context" "1" "$CONTEXT_OBJECT_OK"
$DB -c "delete from admin_audit_events where action = 'a.b';" >/dev/null

# --- replace: an available, already-keyed right -------------------------
AA_HASH=$(random_hash)
AA_ENT=$(new_keyed_entitlement "$AA_HASH")
NEW_HASH_1=$(random_hash)
REPL_OUT=$(svc "select outcome from admin_mutate_activation_key('$AA_ENT','$ADMIN_1','$AA_HASH','$NEW_HASH_1');")
check "replace: outcome is 'replaced'" "replaced" "$REPL_OUT"
REPL_HASH=$($DB -t -A -c "select activation_key_hash from entitlements where id='$AA_ENT';")
check "replace: the new hash is actually persisted" "$NEW_HASH_1" "$REPL_HASH"
REPL_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AA_ENT' and action='activation_key.replaced';")
check "replace: exactly one audit row" "1" "$REPL_AUDIT"
REPL_ATTR=$($DB -t -A -c "select admin_auth_user_id::text from admin_audit_events where target_id='$AA_ENT' and action='activation_key.replaced';")
check "replace: the audit row is attributed to the calling admin" "$ADMIN_1" "$REPL_ATTR"
REPL_CTX=$($DB -t -A -c "select context->>'had_activation_key' from admin_audit_events where target_id='$AA_ENT' and action='activation_key.replaced';")
check "replace: context records had_activation_key=true (it already had one)" "true" "$REPL_CTX"
REPL_CTX_TEXT=$($DB -t -A -c "select context::text from admin_audit_events where target_id='$AA_ENT' and action='activation_key.replaced';")
if printf '%s' "$REPL_CTX_TEXT" | grep -qF "$NEW_HASH_1"; then
  echo "  [FAIL] replace: the new hash leaked into the audit context"
  FAIL=$((FAIL + 1))
else
  echo "  [PASS] replace: the new hash never appears in the audit context"
  PASS=$((PASS + 1))
fi

# --- a "replacement" by the SAME hash the right already holds is refused,
# not silently accepted as a no-op success. AA_ENT currently holds
# NEW_HASH_1 (the successful replace just above).
AA_UPDATED_AT_BEFORE=$($DB -t -A -c "select updated_at from entitlements where id='$AA_ENT';")
AA_AUDIT_BEFORE=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AA_ENT';")
SAME_OUT=$(svc "select outcome from admin_mutate_activation_key('$AA_ENT','$ADMIN_1','$NEW_HASH_1','$NEW_HASH_1');")
check "replace by the same hash it already holds is refused as same_activation_key" "same_activation_key" "$SAME_OUT"
AA_HASH_AFTER=$($DB -t -A -c "select activation_key_hash from entitlements where id='$AA_ENT';")
check "same_activation_key refusal: the hash is unchanged" "$NEW_HASH_1" "$AA_HASH_AFTER"
AA_UPDATED_AT_AFTER=$($DB -t -A -c "select updated_at from entitlements where id='$AA_ENT';")
check "same_activation_key refusal: updated_at is untouched (no UPDATE statement ran at all)" "$AA_UPDATED_AT_BEFORE" "$AA_UPDATED_AT_AFTER"
AA_AUDIT_AFTER=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AA_ENT';")
check "same_activation_key refusal: no new audit row" "$AA_AUDIT_BEFORE" "$AA_AUDIT_AFTER"

# --- invalidate: an available, already-keyed right -----------------------
AB_HASH=$(random_hash)
AB_ENT=$(new_keyed_entitlement "$AB_HASH")
INV_OUT=$(svc "select outcome from admin_mutate_activation_key('$AB_ENT','$ADMIN_1','$AB_HASH', null);")
check "invalidate: outcome is 'invalidated'" "invalidated" "$INV_OUT"
INV_HASH=$($DB -t -A -c "select coalesce(activation_key_hash, 'NULL') from entitlements where id='$AB_ENT';")
check "invalidate: the hash is now NULL" "NULL" "$INV_HASH"
INV_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AB_ENT' and action='activation_key.invalidated';")
check "invalidate: exactly one audit row" "1" "$INV_AUDIT"

# --- replace works even on a right that never had a key -----------------
AC_ENT=$(new_entitlement available)
NOKEY_HASH=$(random_hash)
NOKEY_OUT=$(svc "select outcome from admin_mutate_activation_key('$AC_ENT','$ADMIN_1', null,'$NOKEY_HASH');")
check "replace succeeds even when the right never had a key" "replaced" "$NOKEY_OUT"
NOKEY_CTX=$($DB -t -A -c "select context->>'had_activation_key' from admin_audit_events where target_id='$AC_ENT' and action='activation_key.replaced';")
check "context correctly records had_activation_key=false" "false" "$NOKEY_CTX"

# --- invalidate is REFUSED (never a no-op success) when there is no key
# already to invalidate. Without this check, NULL-current vs NULL-expected
# passes the compare-and-swap trivially and the RPC would UPDATE NULL to
# NULL, fire entitlements_set_updated_at for nothing, and write a SUCCESS
# audit row for an action that never actually happened.
AM_ENT=$(new_entitlement available)
AM_BEFORE_UPDATED_AT=$($DB -t -A -c "select updated_at from entitlements where id='$AM_ENT';")
AM_OUT=$(svc "select outcome from admin_mutate_activation_key('$AM_ENT','$ADMIN_1', null, null);")
check "invalidate on a right with no key is refused as no_activation_key" "no_activation_key" "$AM_OUT"
AM_HASH=$($DB -t -A -c "select coalesce(activation_key_hash,'NULL') from entitlements where id='$AM_ENT';")
check "invalidate refusal: the hash stays NULL" "NULL" "$AM_HASH"
AM_UPDATED_AT=$($DB -t -A -c "select updated_at from entitlements where id='$AM_ENT';")
check "invalidate refusal: updated_at is untouched (no UPDATE statement ran at all)" "$AM_BEFORE_UPDATED_AT" "$AM_UPDATED_AT"
AM_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AM_ENT';")
check "invalidate refusal: zero audit rows" "0" "$AM_AUDIT"

# --- recovery: a lost response must never block a second rotation -------
# Each rotation here reads the CURRENT state for itself as its expected
# hash — exactly what SupabaseAdminEntitlementRepository.mutateActivationKey
# does — which is precisely why a lost first response never blocks a
# second, SEQUENTIAL attempt: it is not a concurrent race, so the second
# call's own fresh read always matches what the first call just wrote.
AJ_ENT=$(new_entitlement available)
AJ_HASH_1=$(random_hash)
AJ_HASH_2=$(random_hash)
AJ_OUT_1=$(svc "select outcome from admin_mutate_activation_key('$AJ_ENT','$ADMIN_1', null,'$AJ_HASH_1');")
check "recovery: a first rotation succeeds" "replaced" "$AJ_OUT_1"
AJ_OUT_2=$(svc "select outcome from admin_mutate_activation_key('$AJ_ENT','$ADMIN_1','$AJ_HASH_1','$AJ_HASH_2');")
check "recovery: a SECOND rotation succeeds too — support never needs the lost raw key to try again" "replaced" "$AJ_OUT_2"
AJ_FINAL=$($DB -t -A -c "select activation_key_hash from entitlements where id='$AJ_ENT';")
check "recovery: the entitlement carries only the LATEST hash" "$AJ_HASH_2" "$AJ_FINAL"

# --- a REDEEMED right refuses both key mutation and revocation ----------
AD_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'admin015b-redeemed@example.test') returning id;")
AD_ENT=$(new_entitlement available)
svc "select outcome from redeem_entitlement('$AD_ENT','$AD_OWNER','person','intemporel','light');" >/dev/null

AD_REPL=$(svc "select outcome from admin_mutate_activation_key('$AD_ENT','$ADMIN_1', null,'$(random_hash)');")
check "replace on a REDEEMED right is refused as not_available" "not_available" "$AD_REPL"
AD_REPL_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AD_ENT';")
check "the refused replace on a redeemed right writes zero audit rows" "0" "$AD_REPL_AUDIT"

AD_REV=$(svc "select outcome || ',' || blocking_status from admin_revoke_entitlement('$AD_ENT','$ADMIN_1');")
check "revoke on a REDEEMED right is refused; blocking_status=redeemed" "not_available,redeemed" "$AD_REV"
AD_REV_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AD_ENT' and action='entitlement.revoked';")
check "the refused revoke on a redeemed right writes zero audit rows" "0" "$AD_REV_AUDIT"
AD_STATUS=$($DB -t -A -c "select status from entitlements where id='$AD_ENT';")
check "the redeemed right's status is untouched by the refused revoke" "redeemed" "$AD_STATUS"

# --- revoke: available -> revoked, key cleared, one audit row -----------
AE_HASH=$(random_hash)
AE_ENT=$(new_keyed_entitlement "$AE_HASH")
AE_REV=$(svc "select outcome from admin_revoke_entitlement('$AE_ENT','$ADMIN_1');")
check "revoke: outcome is 'revoked'" "revoked" "$AE_REV"
AE_STATE=$($DB -t -A -c "select status || ',' || coalesce(activation_key_hash,'NULL') from entitlements where id='$AE_ENT';")
check "revoke: status becomes revoked AND the key hash becomes NULL, together" "revoked,NULL" "$AE_STATE"
AE_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AE_ENT' and action='entitlement.revoked';")
check "revoke: exactly one audit row" "1" "$AE_AUDIT"
AE_CTX=$($DB -t -A -c "select (context->>'had_activation_key') || ',' || (context->>'from_status') || ',' || (context->>'to_status') from admin_audit_events where target_id='$AE_ENT' and action='entitlement.revoked';")
check "revoke: context records had_activation_key=true, from_status=available, to_status=revoked" "true,available,revoked" "$AE_CTX"
AE_LOOKUP=$($DB -t -A -c "select count(*) from entitlements where activation_key_hash = '$AE_HASH';")
check "revoke: the dead key hash resolves to nothing at all afterwards" "0" "$AE_LOOKUP"

# --- revoked -> revoked is refused, never a second audit row -----------
AE_REV2=$(svc "select outcome || ',' || blocking_status from admin_revoke_entitlement('$AE_ENT','$ADMIN_2');")
check "revoke: a second revoke on an already-revoked right is refused; blocking_status=revoked" "not_available,revoked" "$AE_REV2"
AE_AUDIT2=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AE_ENT' and action='entitlement.revoked';")
check "revoke: the refused second attempt writes no second audit row" "1" "$AE_AUDIT2"

# --- not_found, both RPCs, zero audit rows ------------------------------
UNKNOWN_ENT_ID="00000000-0000-0000-0000-000000000000"
NF_MUT=$(svc "select outcome from admin_mutate_activation_key('$UNKNOWN_ENT_ID','$ADMIN_1', null,'$(random_hash)');")
check "mutate: unknown entitlement id -> not_found" "not_found" "$NF_MUT"
NF_REV=$(svc "select outcome from admin_revoke_entitlement('$UNKNOWN_ENT_ID','$ADMIN_1');")
check "revoke: unknown entitlement id -> not_found" "not_found" "$NF_REV"
NF_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$UNKNOWN_ENT_ID';")
check "not_found writes zero audit rows on either RPC" "0" "$NF_AUDIT"

# --- a NULL admin identity is an invariant failure, never silently audited
svc_expect_error "a NULL admin_auth_user_id is refused by admin_mutate_activation_key" \
  "select * from admin_mutate_activation_key('$AC_ENT', null, null, '$(random_hash)');" \
  "admin_auth_user_id_required"
svc_expect_error "a NULL admin_auth_user_id is refused by admin_revoke_entitlement" \
  "select * from admin_revoke_entitlement('$AC_ENT', null);" \
  "admin_auth_user_id_required"

# --- atomicity: if the audit INSERT cannot happen, the mutation aborts --
AF_HASH=$(random_hash)
AF_ENT=$(new_keyed_entitlement "$AF_HASH")
$DB -c "revoke insert on admin_audit_events from service_role;" >/dev/null
svc_expect_error "atomicity: mutate — if the audit INSERT cannot happen, the whole mutation aborts" \
  "select * from admin_mutate_activation_key('$AF_ENT','$ADMIN_1','$AF_HASH','$(random_hash)');" \
  "permission denied"
AF_STATE=$($DB -t -A -c "select activation_key_hash from entitlements where id='$AF_ENT';")
check "atomicity: mutate — the entitlement's key is UNCHANGED after the aborted mutation" "$AF_HASH" "$AF_STATE"

AG_HASH=$(random_hash)
AG_ENT=$(new_keyed_entitlement "$AG_HASH")
svc_expect_error "atomicity: revoke — if the audit INSERT cannot happen, the revoke aborts too" \
  "select * from admin_revoke_entitlement('$AG_ENT','$ADMIN_1');" \
  "permission denied"
AG_STATE=$($DB -t -A -c "select status || ',' || activation_key_hash from entitlements where id='$AG_ENT';")
check "atomicity: revoke — the entitlement's status AND key are unchanged after the aborted revoke" "available,$AG_HASH" "$AG_STATE"

$DB -c "grant insert on admin_audit_events to service_role;" >/dev/null

# The privilege model doctrine still holds once restored: not a
# permanent, accidental lockout — the exact grant Mission 015B's own
# migration establishes.
AF_RETRY_HASH=$(random_hash)
AF_RETRY=$(svc "select outcome from admin_mutate_activation_key('$AF_ENT','$ADMIN_1','$AF_HASH','$AF_RETRY_HASH');")
check "atomicity: the entitlement is normally mutable again once the privilege is restored" "replaced" "$AF_RETRY"

# --- concurrency: two racing revokes on the same right, one winner -----
AH_ENT=$(new_entitlement available)
CONC_DIR_015B="$PGDATA_DIR/concurrency-015b"
mkdir -p "$CONC_DIR_015B"
for i in 1 2; do
  ADMIN_RACE=$([ "$i" = "1" ] && echo "$ADMIN_1" || echo "$ADMIN_2")
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from admin_revoke_entitlement('$AH_ENT','$ADMIN_RACE');" \
      >"$CONC_DIR_015B/$i.out" 2>"$CONC_DIR_015B/$i.err" || rc=$?
    echo "$rc" >"$CONC_DIR_015B/$i.rc"
  ) &
done
wait

CONC_OUTS="$(cat "$CONC_DIR_015B/1.out" "$CONC_DIR_015B/2.out")"
REVOKED_COUNT=$(printf '%s\n' "$CONC_OUTS" | grep -c '^revoked$' || true)
check "concurrency: exactly one of two racing revokes succeeds" "1" "$REVOKED_COUNT"
NOTAVAIL_COUNT=$(printf '%s\n' "$CONC_OUTS" | grep -c '^not_available$' || true)
check "concurrency: the loser is refused as not_available, not by a crash" "1" "$NOTAVAIL_COUNT"
AH_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AH_ENT' and action='entitlement.revoked';")
check "concurrency: exactly one audit row survives the race" "1" "$AH_AUDIT"

# --- CAS concurrency: two rotations that captured the SAME expected hash
#
# This is the correction the Opus/GPT review asked for: `status =
# 'available'` alone is not enough, because neither replace nor
# invalidate changes status, so a second caller re-reading after the
# first commits would still see 'available' and could overwrite the
# first's fresh hash. p_expected_activation_key_hash closes that: both
# processes below believe (correctly, at the moment they read it) that
# AK_HASH is current; only whichever actually holds the row lock when it
# checks may proceed, and the other's re-read under the lock no longer
# matches.
AK_HASH=$(random_hash)
AK_ENT=$(new_keyed_entitlement "$AK_HASH")
AK_NEXT_1=$(random_hash)
AK_NEXT_2=$(random_hash)
CONC_DIR_CAS="$PGDATA_DIR/concurrency-015b-cas"
mkdir -p "$CONC_DIR_CAS"
for i in 1 2; do
  CAS_NEXT=$([ "$i" = "1" ] && echo "$AK_NEXT_1" || echo "$AK_NEXT_2")
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from admin_mutate_activation_key('$AK_ENT','$ADMIN_1','$AK_HASH','$CAS_NEXT');" \
      >"$CONC_DIR_CAS/$i.out" 2>"$CONC_DIR_CAS/$i.err" || rc=$?
    echo "$rc" >"$CONC_DIR_CAS/$i.rc"
  ) &
done
wait

CAS_OUTS="$(cat "$CONC_DIR_CAS/1.out" "$CONC_DIR_CAS/2.out")"
CAS_REPLACED_COUNT=$(printf '%s\n' "$CAS_OUTS" | grep -c '^replaced$' || true)
check "CAS concurrency: of two rotations sharing the same expected hash, exactly one succeeds" "1" "$CAS_REPLACED_COUNT"
CAS_MISMATCH_COUNT=$(printf '%s\n' "$CAS_OUTS" | grep -c '^key_mismatch$' || true)
check "CAS concurrency: the loser is refused as key_mismatch, not by a crash" "1" "$CAS_MISMATCH_COUNT"

AK_FINAL=$($DB -t -A -c "select activation_key_hash from entitlements where id='$AK_ENT';")
if [ "$AK_FINAL" = "$AK_NEXT_1" ] || [ "$AK_FINAL" = "$AK_NEXT_2" ]; then
  echo "  [PASS] CAS concurrency: the final hash is exactly one of the two candidates, never a corrupted mix"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] CAS concurrency: final hash '$AK_FINAL' matches neither candidate"
  FAIL=$((FAIL + 1))
fi

AK_AUDIT=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AK_ENT' and action='activation_key.replaced';")
check "CAS concurrency: exactly one audit row for the race" "1" "$AK_AUDIT"

# --- CAS concurrency: a replace racing an invalidate, same expected hash
AL_HASH=$(random_hash)
AL_ENT=$(new_keyed_entitlement "$AL_HASH")
AL_NEXT=$(random_hash)
CONC_DIR_CAS2="$PGDATA_DIR/concurrency-015b-cas2"
mkdir -p "$CONC_DIR_CAS2"
(
  rc=0
  $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from admin_mutate_activation_key('$AL_ENT','$ADMIN_1','$AL_HASH','$AL_NEXT');" \
    >"$CONC_DIR_CAS2/1.out" 2>"$CONC_DIR_CAS2/1.err" || rc=$?
  echo "$rc" >"$CONC_DIR_CAS2/1.rc"
) &
(
  rc=0
  $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from admin_mutate_activation_key('$AL_ENT','$ADMIN_2','$AL_HASH', null);" \
    >"$CONC_DIR_CAS2/2.out" 2>"$CONC_DIR_CAS2/2.err" || rc=$?
  echo "$rc" >"$CONC_DIR_CAS2/2.rc"
) &
wait

CAS2_OUTS="$(cat "$CONC_DIR_CAS2/1.out" "$CONC_DIR_CAS2/2.out")"
CAS2_WIN_COUNT=$(printf '%s\n' "$CAS2_OUTS" | grep -cE '^(replaced|invalidated)$' || true)
check "CAS concurrency (replace vs invalidate): exactly one of the two succeeds" "1" "$CAS2_WIN_COUNT"
CAS2_MISMATCH_COUNT=$(printf '%s\n' "$CAS2_OUTS" | grep -c '^key_mismatch$' || true)
check "CAS concurrency (replace vs invalidate): the loser is refused as key_mismatch" "1" "$CAS2_MISMATCH_COUNT"

AL_AUDIT_TOTAL=$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$AL_ENT';")
check "CAS concurrency (replace vs invalidate): exactly one audit row total" "1" "$AL_AUDIT_TOTAL"

# --- the row lock is real, not inferred -------------------------------
AI_ENT=$(new_entitlement available)
( $DB -c "begin; select status from entitlements where id='$AI_ENT' for update; select pg_sleep(3); rollback;" >/dev/null 2>&1 ) &
LOCKER_015B=$!
sleep 0.5
if $DB -c "set role service_role; set local statement_timeout='1000ms'; select * from admin_mutate_activation_key('$AI_ENT','$ADMIN_1', null,'$(random_hash)');" >/dev/null 2>&1; then
  echo "  [FAIL] admin_mutate_activation_key did NOT block on a concurrently held row lock"
  FAIL=$((FAIL + 1))
else
  echo "  [PASS] admin_mutate_activation_key blocks on the entitlement's row lock (FOR UPDATE is real)"
  PASS=$((PASS + 1))
fi
wait $LOCKER_015B
AI_STATE=$($DB -t -A -c "select coalesce(activation_key_hash,'NULL') from entitlements where id='$AI_ENT';")
check "the blocked mutate attempt changed nothing" "NULL" "$AI_STATE"

# --- no raw key material anywhere in the ledger -------------------------
RAW_LEAK=$($DB -t -A -c "select count(*) from admin_audit_events where context::text like '%HH1-%' or action like '%HH1-%';")
check "no raw HH1- key material ever appears in the audit ledger" "0" "$RAW_LEAK"

echo ""
echo "== Mission 018: one Etsy purchase can only ever become one right =="

# lib/integration/etsy/provision-purchase.ts is idempotent by
# construction, not by inspection: it never asks "does this order exist?"
# before writing. Its whole safety argument rests on
# entitlements_external_order_unique (source, external_order_id) actually
# refusing the second row — including when both attempts are in flight at
# once, which is precisely the case a SELECT-then-INSERT cannot cover.
# Proven here against the real engine rather than assumed by the unit
# tests' in-memory stand-in.

ET_ORDER="etsy-receipt-$(date +%s%N)"
ET_HASH=$(random_hash)
ET_FIRST=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, external_order_id, activation_key_hash) values ('complet', 'etsy','intemporel','$ET_ORDER','$ET_HASH') returning id;")
check "a first Etsy provisioning inserts one right" "1" "$($DB -t -A -c "select count(*) from entitlements where source='etsy' and external_order_id='$ET_ORDER';")"

expect_error "a replay of the same receipt is refused by the unique index (no second right)" \
  "insert into entitlements (access_level, source, offer_id, external_order_id, activation_key_hash) values ('complet', 'etsy','intemporel','$ET_ORDER','$(random_hash)');"

expect_error "a replay is refused even when it resolves to a DIFFERENT offer" \
  "insert into entitlements (access_level, source, offer_id, external_order_id, activation_key_hash) values ('complet', 'etsy','juif','$ET_ORDER','$(random_hash)');"

# The constraint is on the PAIR, not on the order reference alone: the
# same string arriving through a different sales channel is a different
# order and must still be provisionable.
$DB -c "insert into entitlements (access_level, source, offer_id, external_order_id) values ('complet', 'direct','intemporel','$ET_ORDER');" >/dev/null
check "the same reference under another source is a different order (the key is the PAIR)" "1" \
  "$($DB -t -A -c "select count(*) from entitlements where source='direct' and external_order_id='$ET_ORDER';")"

# --- two genuinely concurrent deliveries of one receipt ---------------
# Two OS processes, two backends, the same receipt. The shared pg_sleep
# absorbs connection jitter so both reach the INSERT within milliseconds
# of each other — a real race, not two sequential inserts relabelled.
ET_RACE_ORDER="etsy-receipt-race-$(date +%s%N)"
CONC_DIR_018="$PGDATA_DIR/concurrency-018"
mkdir -p "$CONC_DIR_018"
for i in 1 2; do
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); insert into entitlements (access_level, source, offer_id, external_order_id, activation_key_hash) values ('complet', 'etsy','intemporel','$ET_RACE_ORDER','$(random_hash)') returning id;" \
      >"$CONC_DIR_018/$i.out" 2>"$CONC_DIR_018/$i.err" || rc=$?
    echo "$rc" >"$CONC_DIR_018/$i.rc"
  ) &
done
wait

ET_WINNERS=$(cat "$CONC_DIR_018"/1.rc "$CONC_DIR_018"/2.rc | grep -c '^0$' || true)
check "of two concurrent provisionings of one receipt, exactly one succeeds" "1" "$ET_WINNERS"

ET_LOSER_REASON=$(cat "$CONC_DIR_018"/1.err "$CONC_DIR_018"/2.err | grep -c "entitlements_external_order_unique" || true)
check "the loser is refused by entitlements_external_order_unique, not by a crash" "1" "$ET_LOSER_REASON"

ET_RACE_ROWS=$($DB -t -A -c "select count(*) from entitlements where source='etsy' and external_order_id='$ET_RACE_ORDER';")
check "exactly one right exists after the race" "1" "$ET_RACE_ROWS"

# The unit tests assert the adapter recognises a duplicate by SQLSTATE
# 23505, never by parsing a message. That code is what PostgreSQL really
# raises here.
ET_SQLSTATE=$($DB -t -A -c "do \$\$ begin insert into entitlements (access_level, source, offer_id, external_order_id) values ('complet', 'etsy','intemporel','$ET_RACE_ORDER'); exception when others then raise notice 'SQLSTATE=%', sqlstate; end \$\$;" 2>&1 | grep -c "SQLSTATE=23505" || true)
check "a duplicate order raises SQLSTATE 23505 (what the adapter branches on)" "1" "$ET_SQLSTATE"

# Mission 018 provisions a right and stops: no owner, no memorial, no
# redemption. The schema must allow exactly that resting state.
ET_RESTING=$($DB -t -A -c "select status || ',' || coalesce(owner_id::text,'null') || ',' || coalesce(redeemed_at::text,'null') from entitlements where id='$ET_FIRST';")
check "a freshly provisioned Etsy right rests available, unowned, unredeemed" "available,null,null" "$ET_RESTING"

ET_NO_MEMORIAL=$($DB -t -A -c "select count(*) from memorials where entitlement_id='$ET_FIRST';")
check "provisioning creates no memorial (Mission 018 stops at the right)" "0" "$ET_NO_MEMORIAL"

ET_RAW_LEAK=$($DB -t -A -c "select count(*) from entitlements where activation_key_hash like 'HH1-%';")
check "no raw HH1- key material is ever stored on a right" "0" "$ET_RAW_LEAK"

echo ""
echo "== Mission 019C: activation rate limiting =="

# --- privileges: exactly SELECT/INSERT/UPDATE for service_role, nothing
#     for anyone else, same doctrine as every other table since 013C ----
expect_service_role activation_rate_limits SELECT t
expect_service_role activation_rate_limits INSERT t
expect_service_role activation_rate_limits UPDATE t
expect_service_role activation_rate_limits DELETE f

for role in anon authenticated; do
  for p in SELECT INSERT UPDATE DELETE TRUNCATE REFERENCES TRIGGER; do
    HAS=$($DB -t -A -c "select has_table_privilege('$role','public.activation_rate_limits','$p');")
    check "$role has no $p on activation_rate_limits" "f" "$HAS"
  done
done

PUBLIC_RATE_LIMIT=$($DB -t -A -c "select coalesce((select true from aclexplode((select relacl from pg_class where oid='public.activation_rate_limits'::regclass)) a where a.grantee = 0 limit 1), false);")
check "PUBLIC has no privilege on activation_rate_limits" "f" "$PUBLIC_RATE_LIMIT"

RLS_RATE_LIMIT=$($DB -t -A -c "select relrowsecurity from pg_class where oid='public.activation_rate_limits'::regclass;")
check "RLS is enabled on activation_rate_limits" "t" "$RLS_RATE_LIMIT"

RATE_LIMIT_POLICIES=$($DB -t -A -c "select count(*) from pg_policies where schemaname='public' and tablename='activation_rate_limits';")
check "activation_rate_limits has zero RLS policies (service_role bypasses RLS; nobody else holds a privilege to policy)" "0" "$RATE_LIMIT_POLICIES"

RATE_LIMIT_KEY_COLUMNS=$($DB -t -A -c "select count(*) from information_schema.columns where table_schema='public' and table_name='activation_rate_limits' and column_name in ('activation_key','raw_activation_key','activation_key_hash');")
check "activation_rate_limits has no column that could carry a key or its hash" "0" "$RATE_LIMIT_KEY_COLUMNS"

RATE_LIMIT_COLUMNS=$($DB -t -A -c "select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='activation_rate_limits';")
check "activation_rate_limits carries only identity + counters, no email/IP/user-agent" "auth_user_id,window_started_at,attempt_count,updated_at" "$RATE_LIMIT_COLUMNS"

expect_function record_heritage_activation_attempt false search_path=public
expect_execute record_heritage_activation_attempt service_role t
expect_execute record_heritage_activation_attempt anon f
expect_execute record_heritage_activation_attempt authenticated f

RATE_LIMIT_FN_PUBLIC=$($DB -t -A -c "select coalesce((select true from aclexplode(p.proacl) a where a.grantee = 0 limit 1), false) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='record_heritage_activation_attempt';")
check "PUBLIC has no EXECUTE on record_heritage_activation_attempt" "f" "$RATE_LIMIT_FN_PUBLIC"

RL_AUTH_1=$($DB -t -A -c "select gen_random_uuid();")
RL_AUTH_2=$($DB -t -A -c "select gen_random_uuid();")

# --- a NULL identity is an invariant failure, never silently counted ----
svc_expect_error "a NULL auth_user_id is refused by record_heritage_activation_attempt" \
  "select * from record_heritage_activation_attempt(null);" \
  "auth_user_id_required"
NULL_ID_ROWS=$($DB -t -A -c "select count(*) from activation_rate_limits where auth_user_id is null;")
check "no row is ever written for a NULL identity" "0" "$NULL_ID_ROWS"

# --- the first five attempts in a window are allowed, the sixth is not -
for i in 1 2 3 4 5; do
  OUT=$(svc "select allowed from record_heritage_activation_attempt('$RL_AUTH_1');")
  check "attempt $i of 5 is allowed" "t" "$OUT"
done
SIXTH=$(svc "select allowed from record_heritage_activation_attempt('$RL_AUTH_1');")
check "the 6th attempt within the window is refused" "f" "$SIXTH"
SIXTH_RETRY=$(svc "select (retry_after_seconds > 0) from record_heritage_activation_attempt('$RL_AUTH_1');")
check "a refused attempt reports a positive retry_after_seconds" "t" "$SIXTH_RETRY"

RL_COUNT_1=$($DB -t -A -c "select attempt_count from activation_rate_limits where auth_user_id='$RL_AUTH_1';")
check "the counter reflects every attempt made, including the refused ones" "7" "$RL_COUNT_1"

# --- limiting is per-identity: a second auth user has an independent
#     budget, unaffected by the first user's exhausted window -----------
OTHER_FIRST=$(svc "select allowed from record_heritage_activation_attempt('$RL_AUTH_2');")
check "a second identity's first attempt is allowed even though another identity is blocked" "t" "$OTHER_FIRST"

# --- a fresh window is granted once the old one has fully elapsed ------
$DB -c "update activation_rate_limits set window_started_at = now() - interval '901 seconds' where auth_user_id = '$RL_AUTH_1';" >/dev/null
AFTER_WINDOW=$(svc "select allowed from record_heritage_activation_attempt('$RL_AUTH_1');")
check "an attempt after the window has elapsed is allowed again" "t" "$AFTER_WINDOW"
RL_COUNT_1_RESET=$($DB -t -A -c "select attempt_count from activation_rate_limits where auth_user_id='$RL_AUTH_1';")
check "a fresh window resets the counter to 1, not to a running total" "1" "$RL_COUNT_1_RESET"

# --- concurrency: many simultaneous attempts from ONE identity must not
#     let more than the configured budget through. Real OS processes,
#     real backends racing the same row — proves the single
#     INSERT ... ON CONFLICT ... RETURNING statement really does
#     serialize on the row, the same property Mission 011A/015B already
#     proved for their own row locks. -----------------------------------
RL_AUTH_RACE=$($DB -t -A -c "select gen_random_uuid();")
CONC_DIR_019C="$PGDATA_DIR/concurrency-019c"
mkdir -p "$CONC_DIR_019C"
for i in $(seq 1 8); do
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.3); select allowed from record_heritage_activation_attempt('$RL_AUTH_RACE');" \
      >"$CONC_DIR_019C/$i.out" 2>"$CONC_DIR_019C/$i.err" || rc=$?
    echo "$rc" >"$CONC_DIR_019C/$i.rc"
  ) &
done
wait

RACE_ALLOWED=$(cat "$CONC_DIR_019C"/*.out | grep -c '^t$' || true)
check "concurrency: of 8 simultaneous attempts from one identity, at most 5 are allowed" "5" "$RACE_ALLOWED"
RACE_TOTAL_COUNT=$($DB -t -A -c "select attempt_count from activation_rate_limits where auth_user_id='$RL_AUTH_RACE';")
check "concurrency: the counter reflects exactly the 8 racing attempts (no lost update, no double count)" "8" "$RACE_TOTAL_COUNT"


# ======================================================================
# MISSION 030 — the secure media storage foundation
# ======================================================================
#
# What is proved here is the half of Mission 030 that lives in
# PostgreSQL and Storage: the bucket's privacy, the policy surface, the
# privileges, the constraints, and the ownership/lifecycle behaviour of
# the `media` table. The TypeScript suite proves the domain half
# (validation, paths, replacement ordering) — neither substitutes for
# the other, which is exactly why both exist.

echo ""
echo "== Mission 030: the media storage foundation =="

# --- the bucket: exactly one, and PRIVATE ----------------------------
#
# The single most important assertion in this mission. A `true` here
# would mean every family's original photographs are readable by anyone
# with a URL.
BUCKET_PUBLIC=$($DB -t -A -c "select public from storage.buckets where id = 'memorial-media';")
check "the memorial-media bucket exists" "f" "${BUCKET_PUBLIC:-MISSING}"

BUCKET_COUNT=$($DB -t -A -c "select count(*) from storage.buckets;")
check "exactly one bucket is created (no forest of buckets)" "1" "$BUCKET_COUNT"

# No bucket anywhere in the project is public. Written over the whole
# table rather than over our own row so that a public bucket introduced
# by any other means also fails here.
PUBLIC_BUCKETS=$($DB -t -A -c "select count(*) from storage.buckets where public;")
check "no public bucket exists at all" "0" "$PUBLIC_BUCKETS"

# The ceiling Storage itself enforces, in bytes. Must equal
# MAX_MEDIA_BYTES in config/media.ts (5 MiB since COR-02) —
# config/media.test.ts asserts the other direction, against the text of
# migration 20270102090000.
BUCKET_LIMIT=$($DB -t -A -c "select file_size_limit from storage.buckets where id = 'memorial-media';")
check "the bucket enforces a 5 MiB ceiling of its own" "5242880" "$BUCKET_LIMIT"

# The allowlist Storage applies to the declared content-type. A filter,
# never proof — but it is the layer that refuses an unacceptable type
# while the transfer is still in flight.
BUCKET_MIMES=$($DB -t -A -c "select array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'memorial-media';")
# 07-MUSIQUE adds one type to this same private bucket, so that the existing
# permanent-deletion purge covers the song without a second storage system.
check "the bucket admits exactly JPEG, PNG, WebP, and the song's MP3 (07-MUSIQUE)" "image/jpeg,image/png,image/webp,audio/mpeg" "$BUCKET_MIMES"

# The formats that must never be accepted, each named individually so a
# regression says WHICH one came back.
for forbidden in image/svg+xml image/heic image/heif image/avif image/gif video/mp4 video/quicktime application/pdf; do
  HAS_FORBIDDEN=$($DB -t -A -c "select '$forbidden' = any(allowed_mime_types) from storage.buckets where id = 'memorial-media';")
  check "the bucket refuses $forbidden" "f" "$HAS_FORBIDDEN"
done

# --- Storage policies: none, which IS the model -----------------------
#
# Mission 030 chose model B: no client-role access to storage.objects at
# all, every operation through a server primitive that proves ownership
# first. Under RLS, a bucket named by no policy is a bucket no client
# role can touch — so the assertion is that the policy count is zero.
#
# This also catches the genuine risk that model B carries: storage
# policies are written against ONE shared table, so a permissive policy
# added by the dashboard, a quickstart or another feature would apply to
# this bucket too. Here that would show up as a non-zero count.
STORAGE_POLICIES=$($DB -t -A -c "select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects';")
check "no policy exists on storage.objects (model B: nothing for client roles)" "0" "$STORAGE_POLICIES"

# RLS is enabled on storage.objects. Without this, "no policy" would
# mean "no restriction" rather than "no access" — the assertion above
# would be measuring nothing.
STORAGE_RLS=$($DB -t -A -c "select relrowsecurity from pg_class where oid = 'storage.objects'::regclass;")
check "row-level security is enabled on storage.objects" "t" "$STORAGE_RLS"

# The proof that the two facts above combine into actual denial.
#
# The client roles DO hold table privileges on storage.objects here (the
# harness grants them, reproducing what Supabase does), so this is not
# testing a missing grant — it is testing that RLS with no policy denies
# a role that is otherwise fully privileged. That is the entire security
# argument of model B, executed rather than asserted.
$DB -c "insert into storage.buckets (id, name, public) values ('probe-bucket','probe-bucket',false) on conflict do nothing;" >/dev/null
$DB -c "insert into storage.objects (bucket_id, name) values ('memorial-media','probe/seed.jpg');" >/dev/null

for role in anon authenticated; do
  READ_COUNT=$($DB -t -A -c "set role $role; select count(*) from storage.objects;")
  check "$role can read no object at all (RLS, no policy)" "0" "$READ_COUNT"

  expect_error "$role cannot write an object" \
    "set role $role; insert into storage.objects (bucket_id, name) values ('memorial-media','$role/forged.jpg');"

  DELETED=$($DB -t -A -c "set role $role; with d as (delete from storage.objects returning 1) select count(*) from d;")
  check "$role can delete no object" "0" "$DELETED"
done

# service_role is the only role that reaches objects, and only ever
# behind lib/auth/memorial-access.ts.
SVC_OBJECTS=$($DB -t -A -c "set role service_role; select count(*) from storage.objects;")
check "service_role reaches objects (it is the engine's only route)" "1" "$SVC_OBJECTS"

$DB -c "delete from storage.objects;" >/dev/null
$DB -c "delete from storage.buckets where id = 'probe-bucket';" >/dev/null

# --- the media table: client roles still hold nothing -----------------
#
# Mission 030 opened service_role's four privileges (asserted in the
# Mission 013C block above, which runs before this script grants
# anything of its own) and opened NOTHING for a browser session.
#
# Earlier sections of this harness granted themselves test-only
# privileges on `media` to simulate RLS, so the production state has to
# be restored before it can be asserted again here. That revoke is what
# the migrations leave behind; everything this section grants below is
# taken away again at its end.
$DB -c "revoke all privileges on table media from anon, authenticated;" >/dev/null

for role in anon authenticated; do
  for p in SELECT INSERT UPDATE DELETE; do
    expect_client "$role" media "$p" f
  done
done

# PUBLIC too — a privilege granted to PUBLIC is held by every role,
# including future ones nobody remembers to check.
for p in SELECT INSERT UPDATE DELETE TRUNCATE REFERENCES TRIGGER; do
  PUB_MEDIA=$($DB -t -A -c "select has_table_privilege('public','public.media','$p');")
  check "PUBLIC has no $p on media" "f" "$PUB_MEDIA"
done

# RLS is on, and the Mission 002 owner policy is still there — inert
# while no client grant exists, and a genuine second lock the day one
# is opened.
MEDIA_RLS=$($DB -t -A -c "select relrowsecurity from pg_class where oid = 'public.media'::regclass;")
check "row-level security is enabled on media" "t" "$MEDIA_RLS"

MEDIA_POLICY=$($DB -t -A -c "select count(*) from pg_policies where schemaname='public' and tablename='media' and policyname='media_all_own';")
check "the Mission 002 owner policy on media is preserved" "1" "$MEDIA_POLICY"

# --- the lifecycle columns and their constraints ----------------------
#
# Fixtures: two owners, two memorials. Owner A must never be able to
# reach Owner B's media, and the RLS simulation below is where that is
# proved against PostgreSQL rather than against a mock.
M030_AUTH_A=$($DB -t -A -c "select gen_random_uuid();")
M030_AUTH_B=$($DB -t -A -c "select gen_random_uuid();")
M030_OWNER_A=$($DB -t -A -c "insert into owners (email, auth_user_id) values ('m030-a@heritage.test','$M030_AUTH_A') returning id;")
M030_OWNER_B=$($DB -t -A -c "insert into owners (email, auth_user_id) values ('m030-b@heritage.test','$M030_AUTH_B') returning id;")
M030_ENT_A=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
M030_ENT_B=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
M030_MEM_A=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug) values ('$M030_OWNER_A','$M030_ENT_A','person','remembrance','intemporel','light','fr','m030-memorial-a') returning id;")
M030_MEM_B=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug) values ('$M030_OWNER_B','$M030_ENT_B','person','remembrance','intemporel','light','fr','m030-memorial-b') returning id;")

# A reservation: pending, and size genuinely unknown because the file
# does not exist yet. This is the row that makes an abandoned upload a
# known object rather than an orphan.
M030_MEDIA_A=$($DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/original.jpg','photo','image/jpeg','hero','pending') returning id;")
check "a reservation may be recorded with no size yet (pending)" "1" "$($DB -t -A -c "select count(*) from media where id='$M030_MEDIA_A' and size_bytes is null;")"

# The constraint that makes the NULL above safe: a media may not become
# usable while its size is unknown.
expect_error "a media cannot become ready while its size is unknown" \
  "update media set status='ready' where id='$M030_MEDIA_A';"

$DB -c "update media set status='ready', size_bytes=2048 where id='$M030_MEDIA_A';" >/dev/null
check "a media becomes ready once its measured size is recorded" "ready" "$($DB -t -A -c "select status from media where id='$M030_MEDIA_A';")"

# updated_at moves on finalization, via the same helper every other
# HERITAGE table uses.
check "updated_at is maintained by the shared trigger" "t" "$($DB -t -A -c "select updated_at > created_at from media where id='$M030_MEDIA_A';")"

# The closed vocabularies. Both are CHECK constraints rather than
# conventions, so a typo or an unreviewed new value fails at write time.
expect_error "an unknown purpose is refused" \
  "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/x/original.jpg','photo','image/jpeg','banner','ready',10);"

expect_error "an unknown status is refused" \
  "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/y/original.jpg','photo','image/jpeg','hero','published',10);"

# No video reaches this foundation at the schema level either. The
# allowlist in the bucket is one layer; media_type is another, and it
# has admitted exactly one value since Mission 002.
expect_error "no video may be recorded in this foundation" \
  "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/v/original.mp4','video','video/mp4','gallery','ready',10);"

# A path is unique across the whole table, so two media can never
# resolve to the same object — the property that lets replacement work
# without locking.
expect_error "two media cannot share one object path" \
  "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M030_MEM_B','$M030_OWNER_B','$M030_MEM_A/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/original.jpg','photo','image/jpeg','hero','ready',10);"

# A media cannot exist without a memorial to belong to.
expect_error "a media must belong to a real memorial" \
  "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values (gen_random_uuid(),'$M030_OWNER_A','$M030_MEM_A/z/original.jpg','photo','image/jpeg','hero','ready',10);"

# --- Hero and Gallery are ONE engine ----------------------------------
#
# Same table, same constraints, same policy, same bucket, same path
# shape — the only difference is the value in `purpose`. Proved by
# storing both and observing they differ in nothing else.
M030_GALLERY=$($DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/original.webp','photo','image/webp','gallery','ready',4096) returning id;")
check "hero and gallery media live in the same table" "2" "$($DB -t -A -c "select count(*) from media where memorial_id='$M030_MEM_A';")"
check "hero and gallery media share one memorial and one owner" "1" "$($DB -t -A -c "select count(distinct owner_id) from media where memorial_id='$M030_MEM_A';")"
check "purpose is the only thing that distinguishes them" "2" "$($DB -t -A -c "select count(distinct purpose) from media where memorial_id='$M030_MEM_A';")"

# Replacement requires two ready hero media to coexist for an instant —
# so the schema must NOT forbid it. This asserts the deliberate absence
# of a "one ready hero" unique index: forbidding the overlap would make
# it impossible to keep the old photograph until the new one is proven.
M030_HERO_2=$($DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/cccccccc-cccc-4ccc-8ccc-cccccccccccc/original.jpg','photo','image/jpeg','hero','ready',3072) returning id;")
check "two ready heroes may coexist, so replacement never loses the old one" "2" "$($DB -t -A -c "select count(*) from media where memorial_id='$M030_MEM_A' and purpose='hero' and status='ready';")"
$DB -c "delete from media where id='$M030_HERO_2';" >/dev/null

# --- cross-owner isolation, proved against PostgreSQL -----------------
#
# The Mission 002 policy is inert in production because `authenticated`
# holds no grant on media — which is a stronger guarantee than the
# policy, not a weaker one. But the policy is the second lock, and a
# second lock that has never been tested is a decoration. This block
# grants the client role a temporary SELECT so the policy can actually
# be exercised, then takes it away again.
#
# The grant is made HERE, in the test, and never in a migration —
# nothing about the production privilege model changes.
M030_MEDIA_B=$($DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M030_MEM_B','$M030_OWNER_B','$M030_MEM_B/dddddddd-dddd-4ddd-8ddd-dddddddddddd/original.png','photo','image/png','hero','ready',1024) returning id;")

$DB -c "grant select, update, delete on media to authenticated;" >/dev/null

as_owner() {
  local auth_uid="$1"; shift
  $DB -t -A -c "set role authenticated; set local request.jwt.claim.sub = '$auth_uid'; $*"
}

check "Owner A sees exactly their own media" "2" "$(as_owner "$M030_AUTH_A" "select count(*) from media;")"
check "Owner B sees exactly their own media" "1" "$(as_owner "$M030_AUTH_B" "select count(*) from media;")"
check "Owner A cannot see Owner B's media by its id" "0" "$(as_owner "$M030_AUTH_A" "select count(*) from media where id='$M030_MEDIA_B';")"
check "Owner B cannot see Owner A's media by its id" "0" "$(as_owner "$M030_AUTH_B" "select count(*) from media where id='$M030_MEDIA_A';")"

# Reading is not the interesting half. These are the ones that would
# let one family vandalise another's memorial.
check "Owner A cannot overwrite Owner B's media" "0" "$(as_owner "$M030_AUTH_A" "with u as (update media set storage_path='hijacked' where id='$M030_MEDIA_B' returning 1) select count(*) from u;")"
check "Owner A cannot delete Owner B's media" "0" "$(as_owner "$M030_AUTH_A" "with d as (delete from media where id='$M030_MEDIA_B' returning 1) select count(*) from d;")"
check "Owner B's media is intact after Owner A's attempts" "1" "$($DB -t -A -c "select count(*) from media where id='$M030_MEDIA_B' and storage_path <> 'hijacked';")"

# The path is the thing an attacker would forge, so the policy must not
# be fooled by one that merely LOOKS like it belongs elsewhere.
check "Owner A cannot reach Owner B's media by guessing its path" "0" "$(as_owner "$M030_AUTH_A" "select count(*) from media where storage_path like '$M030_MEM_B/%';")"

# --- anon: nothing, at any layer --------------------------------------
#
# A visitor has no session, so current_owner_id() is NULL and the owner
# policy matches nothing. Asserted even though anon also holds no grant,
# because these are two independent locks and the mission requires both.
$DB -c "grant select on media to anon;" >/dev/null
ANON_MEDIA=$($DB -t -A -c "set role anon; select count(*) from media;")
check "anon can read no media at all" "0" "$ANON_MEDIA"
ANON_PENDING=$($DB -t -A -c "set role anon; select count(*) from media where status='pending';")
check "anon can read no reservation either" "0" "$ANON_PENDING"
$DB -c "revoke select on media from anon;" >/dev/null

$DB -c "revoke all privileges on table media from anon, authenticated;" >/dev/null

# The temporary grants are gone; the production model is back exactly
# where the migrations left it. Re-asserted so a future edit to this
# block cannot silently leave a privilege open.
for role in anon authenticated; do
  for p in SELECT INSERT UPDATE DELETE; do
    expect_client "$role" media "$p" f
  done
done

# --- the sweep's view of an abandoned upload --------------------------
#
# The sweep looks for pending rows older than MEDIA_PENDING_TTL_MS,
# which is THREE HOURS (config/media.ts). That number is derived, not
# chosen: Supabase keeps a signed upload permission valid for two hours
# and offers no way to shorten it, so reclaiming sooner would delete a
# row and its object while the browser could still complete its upload
# — producing an object no row records. The queries below use the same
# three-hour window the application does.
#
# What must also be impossible is for the sweep to see a `ready` row —
# a finalized photograph reclaimed as garbage would be the worst bug
# this foundation could have.

# Older than the TTL: genuinely abandoned.
$DB -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, created_at) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/original.jpg','photo','image/jpeg','gallery','pending', now() - interval '4 hours');" >/dev/null

SWEEPABLE=$($DB -t -A -c "select count(*) from media where status='pending' and created_at < now() - interval '3 hours';")
check "a reservation older than 3h is visible to the sweep" "1" "$SWEEPABLE"

SWEEPABLE_READY=$($DB -t -A -c "select count(*) from media where status='ready' and created_at < now() - interval '3 hours';")
check "no ready media is ever sweepable, however old" "0" "$SWEEPABLE_READY"

# THE regression fixture for the bug the QG caught: 2h30 old, so the
# upload permission may well still be valid. Under the old one-hour TTL
# this row was sweepable, and completing its upload afterwards would
# have left an orphan.
$DB -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, created_at) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/11111111-2222-4333-8444-555555555555/original.jpg','photo','image/jpeg','gallery','pending', now() - interval '2 hours 30 minutes');" >/dev/null

STILL_PERMITTED=$($DB -t -A -c "select count(*) from media where status='pending' and created_at < now() - interval '3 hours';")
check "a 2h30 reservation is NOT sweepable (its upload permission may still be valid)" "1" "$STILL_PERMITTED"

OLD_TTL_WOULD_HAVE_TAKEN=$($DB -t -A -c "select count(*) from media where status='pending' and created_at < now() - interval '1 hour';")
check "the abandoned 1h window would have taken 2 rows — which is exactly the bug" "2" "$OLD_TTL_WOULD_HAVE_TAKEN"

# A fresh reservation is protected: reclaiming a path while its upload
# is still in flight would turn a slow success into a mystery failure.
$DB -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status) values ('$M030_MEM_A','$M030_OWNER_A','$M030_MEM_A/ffffffff-ffff-4fff-8fff-ffffffffffff/original.jpg','photo','image/jpeg','gallery','pending');" >/dev/null
FRESH_SWEEPABLE=$($DB -t -A -c "select count(*) from media where status='pending' and created_at < now() - interval '3 hours';")
check "a reservation younger than the TTL is left alone" "1" "$FRESH_SWEEPABLE"

# The partial index the sweep reads, and the fact that it covers only
# pending rows.
SWEEP_INDEX=$($DB -t -A -c "select count(*) from pg_indexes where tablename='media' and indexname='media_pending_created_at_idx';")
check "the sweep has a partial index over pending rows" "1" "$SWEEP_INDEX"

# --- deleting a memorial takes its media with it ----------------------
#
# ON DELETE CASCADE from Mission 002. Worth asserting in this mission
# because it is now load-bearing for orphans: a memorial removed
# without its media rows would leave objects in the bucket that nothing
# references and nobody can attribute.
$DB -c "delete from memorials where id='$M030_MEM_B';" >/dev/null
check "removing a memorial removes its media rows with it" "0" "$($DB -t -A -c "select count(*) from media where memorial_id='$M030_MEM_B';")"

$DB -c "delete from media where memorial_id='$M030_MEM_A';" >/dev/null
$DB -c "delete from memorials where id='$M030_MEM_A';" >/dev/null
$DB -c "delete from entitlements where id in ('$M030_ENT_A','$M030_ENT_B');" >/dev/null
$DB -c "delete from owners where id in ('$M030_OWNER_A','$M030_OWNER_B');" >/dev/null



# --- Security V1 lot 2: atomic memorial edit persistence ---------------

echo ""
echo "== Security V1 lot 2: CAS, publication race and append-only audit =="

S2_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'security-v1-lot2@example.test') returning id;")
S2_OTHER_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'security-v1-lot2-other@example.test') returning id;")
S2_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
S2_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$S2_OWNER','$S2_ENT','person','announcement','intemporel','light','fr','security-v1-lot2','editing',now() - interval '1 day') returning id;")

S2_RESULT=$(svc "select updated_at is not null, revision from commit_memorial_draft_edit_v1('$S2_MEM','$S2_OWNER',0,'editing',(select first_published_at from memorials where id='$S2_MEM'),'{\"personWords\":{\"text\":\"Correction\"}}','content.saved',array['content.personWords.text']);")
check "atomic content save increments revision exactly once" "t|1" "$S2_RESULT"
check "post-publication save appends one audit event" "1" "$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$S2_MEM' and operation='content.saved' and mutation_targets=array['content.personWords.text'];")"
check "audit stores structural paths, not memorial text" "0" "$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$S2_MEM' and array_to_string(mutation_targets,',') like '%Correction%';")"

svc_expect_error \
  "a stale autosave revision is rejected" \
  "select * from commit_memorial_draft_edit_v1('$S2_MEM','$S2_OWNER',0,'editing',(select first_published_at from memorials where id='$S2_MEM'),'{\"personWords\":{\"text\":\"Stale\"}}','content.saved',array['content.personWords.text']);" \
  "memorial draft changed"
check "the stale autosave did not overwrite the winner" "Correction" "$($DB -t -A -c "select content->'personWords'->>'text' from memorial_drafts where memorial_id='$S2_MEM';")"

svc_expect_error \
  "the RPC repeats ownership instead of trusting the Server Action" \
  "select * from commit_memorial_draft_edit_v1('$S2_MEM','$S2_OTHER_OWNER',1,'editing',(select first_published_at from memorials where id='$S2_MEM'),'{\"personWords\":{\"text\":\"Hijacked\"}}','content.saved',array['content.personWords.text']);" \
  "memorial edit refused"

S2_VIS_RESULT=$(svc "select revision from commit_memorial_draft_edit_v1('$S2_MEM','$S2_OWNER',1,'editing',(select first_published_at from memorials where id='$S2_MEM'),'{\"personWords\":{\"text\":\"Correction\"},\"presentation\":{\"hiddenSections\":[\"gallery\"]}}','visibility.changed',array['visibility.gallery']);")
check "a visibility save wins with the same draft CAS" "2" "$S2_VIS_RESULT"
svc_expect_error \
  "an autosave based on the pre-visibility revision cannot revert visibility" \
  "select * from commit_memorial_draft_edit_v1('$S2_MEM','$S2_OWNER',1,'editing',(select first_published_at from memorials where id='$S2_MEM'),'{\"personWords\":{\"text\":\"Late autosave\"}}','content.saved',array['content.personWords.text']);" \
  "memorial draft changed"
check "the visibility winner remains stored" "gallery" "$($DB -t -A -c "select content->'presentation'->'hiddenSections'->>0 from memorial_drafts where memorial_id='$S2_MEM';")"

S2_PREPUB_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
S2_PREPUB_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$S2_OWNER','$S2_PREPUB_ENT','person','announcement','intemporel','light','fr','security-v1-lot2-prepub','ready') returning id;")
svc "select commit_memorial_configuration_edit_v1('$S2_PREPUB_MEM','$S2_OWNER','ready',null,'language','fr','en',array['configuration.language']);" >/dev/null
check "a configuration edit persists its checked value" "en" "$($DB -t -A -c "select language from memorials where id='$S2_PREPUB_MEM';")"
svc_expect_error \
  "a stale configuration value is rejected" \
  "select commit_memorial_configuration_edit_v1('$S2_PREPUB_MEM','$S2_OWNER','ready',null,'language','fr','es',array['configuration.language']);" \
  "memorial configuration changed"
check "the stale configuration edit did not overwrite the winner" "en" "$($DB -t -A -c "select language from memorials where id='$S2_PREPUB_MEM';")"
$DB -c "update memorials set status='published', first_published_at=now() where id='$S2_PREPUB_MEM';" >/dev/null
svc_expect_error \
  "a save authorized before publication cannot commit after publication" \
  "select * from commit_memorial_draft_edit_v1('$S2_PREPUB_MEM','$S2_OWNER',0,'ready',null,'{\"hero\":{\"displayName\":\"Too late\"}}','content.saved',array['content.hero.displayName']);" \
  "memorial lifecycle changed"
check "the publication-race loser leaves Hero untouched" "{}" "$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$S2_PREPUB_MEM';")"

S2_REVISION_BEFORE=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$S2_MEM';")
svc_expect_error \
  "an invalid/auditless request cannot mutate the draft" \
  "select * from commit_memorial_draft_edit_v1('$S2_MEM','$S2_OWNER',$S2_REVISION_BEFORE,'editing',(select first_published_at from memorials where id='$S2_MEM'),'{\"personWords\":{\"text\":\"No audit\"}}','content.saved',array[]::text[]);" \
  "invalid memorial edit request"
check "a failed atomic request leaves the revision unchanged" "$S2_REVISION_BEFORE" "$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$S2_MEM';")"

for role in anon authenticated; do
  CAN_DRAFT_RPC=$($DB -t -A -c "select has_function_privilege('$role','public.commit_memorial_draft_edit_v1(uuid,uuid,bigint,text,timestamptz,jsonb,text,text[])','EXECUTE');")
  check "$role cannot execute the privileged draft RPC" "f" "$CAN_DRAFT_RPC"
done
PUBLIC_DRAFT_RPC=$($DB -t -A -c "select exists (select 1 from aclexplode((select proacl from pg_proc where oid='public.commit_memorial_draft_edit_v1(uuid,uuid,bigint,text,timestamptz,jsonb,text,text[])'::regprocedure)) where grantee=0 and privilege_type='EXECUTE');")
check "PUBLIC cannot execute the privileged draft RPC" "f" "$PUBLIC_DRAFT_RPC"
check "service_role can execute the privileged draft RPC" "t" "$($DB -t -A -c "select has_function_privilege('service_role','public.commit_memorial_draft_edit_v1(uuid,uuid,bigint,text,timestamptz,jsonb,text,text[])','EXECUTE');")"
for role in anon authenticated; do
  CAN_CONFIG_RPC=$($DB -t -A -c "select has_function_privilege('$role','public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])','EXECUTE');")
  check "$role cannot execute the privileged configuration RPC" "f" "$CAN_CONFIG_RPC"
done
PUBLIC_CONFIG_RPC=$($DB -t -A -c "select exists (select 1 from aclexplode((select proacl from pg_proc where oid='public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])'::regprocedure)) where grantee=0 and privilege_type='EXECUTE');")
check "PUBLIC cannot execute the privileged configuration RPC" "f" "$PUBLIC_CONFIG_RPC"
check "service_role can execute the privileged configuration RPC" "t" "$($DB -t -A -c "select has_function_privilege('service_role','public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])','EXECUTE');")"
for role in anon authenticated service_role; do
  for privilege in SELECT INSERT UPDATE DELETE TRUNCATE; do
    check "$role has no direct $privilege on memorial_edit_audit_events" "f" "$($DB -t -A -c "select has_table_privilege('$role','public.memorial_edit_audit_events','$privilege');")"
  done
done
PUBLIC_AUDIT_ACL=$($DB -t -A -c "select exists (select 1 from aclexplode((select relacl from pg_class where oid='public.memorial_edit_audit_events'::regclass)) where grantee=0);")
check "PUBLIC has no privilege on memorial_edit_audit_events" "f" "$PUBLIC_AUDIT_ACL"

# --- Security V1 publication foundation -------------------------------

echo ""
echo "== Security V1 publication: atomic snapshot and Hero-retirement lease =="

PUB_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'publication-owner@example.test') returning id;")
PUB_OTHER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'publication-other@example.test') returning id;")
PUB_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
PUB_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$PUB_OWNER','$PUB_ENT','person','announcement','intemporel','light','fr','publication-foundation','ready') returning id;")
$DB -c "update memorial_drafts set content='{\"hero\":{\"displayName\":\"Jeanne\",\"photo\":null}}' where memorial_id='$PUB_MEM';" >/dev/null

svc_expect_error \
  "a foreign owner cannot publish the memorial" \
  "select * from commit_memorial_publication_v1('$PUB_MEM','$PUB_OTHER',0,'ready',null,'fr','intemporel','light','publication-foundation','{\"hero\":{\"displayName\":\"Jeanne\",\"photo\":null}}');" \
  "memorial publication refused"
check "the foreign attempt creates no public snapshot" "0" "$($DB -t -A -c "select count(*) from memorial_published_snapshots where memorial_id='$PUB_MEM';")"

PUB_MEDIA=$($DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$PUB_MEM','$PUB_OWNER','$PUB_MEM/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/original.jpg','photo','image/jpeg','hero','ready',1024) returning id;")
PUB_LEASE=$(svc "select lease_id from reserve_hero_media_retirement_v1('$PUB_MEM','$PUB_OWNER','$PUB_MEDIA',0);")
svc_expect_error \
  "publication is refused while a Hero retirement lease is active" \
  "select * from commit_memorial_publication_v1('$PUB_MEM','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','publication-foundation','{\"hero\":{\"displayName\":\"Jeanne\",\"photo\":null}}');" \
  "hero media retirement in progress"
check "the blocked publication changes neither status nor first date" "ready|null" "$($DB -t -A -c "select status || '|' || coalesce(first_published_at::text,'null') from memorials where id='$PUB_MEM';")"
svc "select finish_hero_media_retirement_v1('$PUB_MEM','$PUB_OWNER','$PUB_LEASE','cancelled');" >/dev/null

PUB_FIRST=$(svc "select published_at || '|' || first_published_at || '|' || revision from commit_memorial_publication_v1('$PUB_MEM','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','publication-foundation','{\"hero\":{\"displayName\":\"Jeanne\",\"photo\":null}}');")
PUB_FIRST_AT=$(echo "$PUB_FIRST" | cut -d'|' -f2)
check "first publication atomically stores status and first date" "published|$PUB_FIRST_AT" "$($DB -t -A -c "select status || '|' || first_published_at from memorials where id='$PUB_MEM';")"
check "first publication snapshots the exact draft" "Jeanne" "$($DB -t -A -c "select content->'hero'->>'displayName' from memorial_published_snapshots where memorial_id='$PUB_MEM';")"
svc_expect_error \
  "a save that started before publication cannot write after publication wins" \
  "select * from commit_memorial_draft_edit_v1('$PUB_MEM','$PUB_OWNER',0,'ready',null,'{\"hero\":{\"displayName\":\"Stale overwrite\"}}','content.saved',array['content.hero.displayName']);" \
  "memorial lifecycle changed"
check "publication winning the race preserves its exact snapshot" "Jeanne" "$($DB -t -A -c "select content->'hero'->>'displayName' from memorial_published_snapshots where memorial_id='$PUB_MEM';")"

$DB -c "update memorials set status='editing' where id='$PUB_MEM'; update memorial_drafts set content='{\"hero\":{\"displayName\":\"Jeanne Martin\",\"photo\":null}}', revision=1 where memorial_id='$PUB_MEM';" >/dev/null
PUB_REPUBLISHED=$(svc "select first_published_at from commit_memorial_publication_v1('$PUB_MEM','$PUB_OWNER',1,'editing','$PUB_FIRST_AT','fr','intemporel','light','publication-foundation','{\"hero\":{\"displayName\":\"Jeanne Martin\",\"photo\":null}}');")
check "republication preserves the immutable first publication date" "$PUB_FIRST_AT" "$PUB_REPUBLISHED"
check "republication replaces the live snapshot with the exact new draft" "Jeanne Martin" "$($DB -t -A -c "select content->'hero'->>'displayName' from memorial_published_snapshots where memorial_id='$PUB_MEM';")"

PUB_STALE_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
PUB_STALE=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$PUB_OWNER','$PUB_STALE_ENT','person','announcement','intemporel','light','fr','publication-stale','ready') returning id;")
svc "select * from commit_memorial_draft_edit_v1('$PUB_STALE','$PUB_OWNER',0,'ready',null,'{\"hero\":{\"displayName\":\"Fresh save\"}}','content.saved',array['content.hero.displayName']);" >/dev/null
svc_expect_error \
  "a publication based on the pre-save revision is rejected" \
  "select * from commit_memorial_publication_v1('$PUB_STALE','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','publication-stale','{}');" \
  "memorial draft changed"
check "the stale publication leaves the memorial unpublished" "ready|0" "$($DB -t -A -c "select status || '|' || (select count(*) from memorial_published_snapshots where memorial_id='$PUB_STALE') from memorials where id='$PUB_STALE';")"

PUB_CONFIG_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
PUB_CONFIG=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$PUB_OWNER','$PUB_CONFIG_ENT','person','announcement','intemporel','light','fr','publication-config-race','ready') returning id;")
$DB -c "update memorial_drafts set content='{\"hero\":{\"displayName\":\"Configuration race\",\"photo\":null}}' where memorial_id='$PUB_CONFIG'; update memorials set skin_variant='dark' where id='$PUB_CONFIG';" >/dev/null
svc_expect_error \
  "publication refuses a skin variant changed after validation" \
  "select * from commit_memorial_publication_v1('$PUB_CONFIG','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','publication-config-race','{\"hero\":{\"displayName\":\"Configuration race\",\"photo\":null}}');" \
  "memorial publication configuration changed"
check "the configuration conflict creates no false publication" "ready|dark|0" "$($DB -t -A -c "select status || '|' || skin_variant || '|' || (select count(*) from memorial_published_snapshots where memorial_id='$PUB_CONFIG') from memorials where id='$PUB_CONFIG';")"

PUB_EXPIRED_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
PUB_EXPIRED_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$PUB_OWNER','$PUB_EXPIRED_ENT','person','announcement','intemporel','light','fr','publication-expired-lease','ready') returning id;")
$DB -c "update memorial_drafts set content='{\"hero\":{\"displayName\":\"Lease recovery\",\"photo\":null}}' where memorial_id='$PUB_EXPIRED_MEM';" >/dev/null
PUB_EXPIRED_MEDIA=$($DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$PUB_EXPIRED_MEM','$PUB_OWNER','$PUB_EXPIRED_MEM/bbbbbbbb-cccc-4ddd-8eee-ffffffffffff/original.jpg','photo','image/jpeg','hero','ready',1024) returning id;")
PUB_EXPIRED_LEASE=$(svc "select lease_id from reserve_hero_media_retirement_v1('$PUB_EXPIRED_MEM','$PUB_OWNER','$PUB_EXPIRED_MEDIA',0);")
$DB -c "update hero_media_retirement_leases set reserved_at=clock_timestamp() - interval '2 seconds', expires_at=clock_timestamp() - interval '1 second' where id='$PUB_EXPIRED_LEASE';" >/dev/null
svc_expect_error \
  "an expired retirement cannot be silently replaced by a new reservation" \
  "select * from reserve_hero_media_retirement_v1('$PUB_EXPIRED_MEM','$PUB_OWNER','$PUB_EXPIRED_MEDIA',0);" \
  "hero retirement reconciliation required"
svc_expect_error \
  "an interrupted expired retirement cannot later confirm Storage deletion" \
  "select finish_hero_media_retirement_v1('$PUB_EXPIRED_MEM','$PUB_OWNER','$PUB_EXPIRED_LEASE','completed');" \
  "hero retirement lease expired"
svc_expect_error \
  "an expired unfinished retirement remains a durable publication block" \
  "select * from commit_memorial_publication_v1('$PUB_EXPIRED_MEM','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','publication-expired-lease','{\"hero\":{\"displayName\":\"Lease recovery\",\"photo\":null}}');" \
  "hero media retirement in progress"
svc "select finish_hero_media_retirement_v1('$PUB_EXPIRED_MEM','$PUB_OWNER','$PUB_EXPIRED_LEASE','cancelled');" >/dev/null
svc "select * from commit_memorial_publication_v1('$PUB_EXPIRED_MEM','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','publication-expired-lease','{\"hero\":{\"displayName\":\"Lease recovery\",\"photo\":null}}');" >/dev/null
check "explicit reconciliation releases an interrupted retirement" "published" "$($DB -t -A -c "select status from memorials where id='$PUB_EXPIRED_MEM';")"

for forbidden_status in draft published archived; do
  PUB_BAD_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
  PUB_BAD=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$PUB_OWNER','$PUB_BAD_ENT','person','announcement','intemporel','light','fr','publication-$forbidden_status','$forbidden_status',case when '$forbidden_status' in ('published','archived') then now() else null end) returning id;")
  svc_expect_error \
    "publication refuses the forbidden $forbidden_status transition" \
    "select * from commit_memorial_publication_v1('$PUB_BAD','$PUB_OWNER',0,'$forbidden_status',(select first_published_at from memorials where id='$PUB_BAD'),'fr','intemporel','light','publication-$forbidden_status','{}');" \
    "memorial publication transition refused"
done

PUB_FAIL_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
PUB_FAIL=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$PUB_OWNER','$PUB_FAIL_ENT','person','announcement','intemporel','light','fr','publication-rollback','ready') returning id;")
$DB -c "create function test_fail_publication_snapshot() returns trigger language plpgsql as \$\$ begin if new.memorial_id='$PUB_FAIL' then raise exception 'forced snapshot failure'; end if; return new; end; \$\$; create trigger test_fail_publication_snapshot before insert or update on memorial_published_snapshots for each row execute function test_fail_publication_snapshot();" >/dev/null
svc_expect_error \
  "a snapshot failure rolls the complete publication back" \
  "select * from commit_memorial_publication_v1('$PUB_FAIL','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','publication-rollback','{}');" \
  "forced snapshot failure"
check "snapshot failure leaves status, first date and snapshot untouched" "ready|null|0" "$($DB -t -A -c "select status || '|' || coalesce(first_published_at::text,'null') || '|' || (select count(*) from memorial_published_snapshots where memorial_id='$PUB_FAIL') from memorials where id='$PUB_FAIL';")"
$DB -c "drop trigger test_fail_publication_snapshot on memorial_published_snapshots; drop function test_fail_publication_snapshot();" >/dev/null

for role in anon authenticated; do
  check "$role cannot execute publication" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.commit_memorial_publication_v1(uuid,uuid,bigint,text,timestamptz,text,text,text,text,jsonb)','EXECUTE');")"
  check "$role cannot reserve Hero retirement" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.reserve_hero_media_retirement_v1(uuid,uuid,uuid,bigint)','EXECUTE');")"
  check "$role cannot finish Hero retirement" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.finish_hero_media_retirement_v1(uuid,uuid,uuid,text)','EXECUTE');")"
done
check "service_role alone can execute publication" "t" "$($DB -t -A -c "select has_function_privilege('service_role','public.commit_memorial_publication_v1(uuid,uuid,bigint,text,timestamptz,text,text,text,text,jsonb)','EXECUTE');")"
check "service_role alone can reserve Hero retirement" "t" "$($DB -t -A -c "select has_function_privilege('service_role','public.reserve_hero_media_retirement_v1(uuid,uuid,uuid,bigint)','EXECUTE');")"
check "service_role alone can finish Hero retirement" "t" "$($DB -t -A -c "select has_function_privilege('service_role','public.finish_hero_media_retirement_v1(uuid,uuid,uuid,text)','EXECUTE');")"
PUBLIC_PUBLICATION_ACL=$($DB -t -A -c "select exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('commit_memorial_publication_v1','reserve_hero_media_retirement_v1','finish_hero_media_retirement_v1') and a.grantee=0 and a.privilege_type='EXECUTE');")
check "PUBLIC has no execute privilege on publication functions" "f" "$PUBLIC_PUBLICATION_ACL"
for role in anon authenticated service_role; do
  for privilege in SELECT INSERT UPDATE DELETE TRUNCATE; do
    check "$role has no direct $privilege on hero_media_retirement_leases" "f" "$($DB -t -A -c "select has_table_privilege('$role','public.hero_media_retirement_leases','$privilege');")"
  done
done
PUBLIC_RETIREMENT_ACL=$($DB -t -A -c "select exists (select 1 from aclexplode((select relacl from pg_class where oid='public.hero_media_retirement_leases'::regclass)) where grantee=0);")
check "PUBLIC has no privilege on hero_media_retirement_leases" "f" "$PUBLIC_RETIREMENT_ACL"

# --- Security V1 media operations ------------------------------------

echo ""
echo "== Security V1 media: locked upload lifecycle and durable retirement =="

M3_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
M3_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$PUB_OWNER','$M3_ENT','person','announcement','intemporel','light','fr','media-security-v1','ready') returning id;")
M3_HERO=$(svc "select gen_random_uuid();")
M3_GALLERY=$(svc "select gen_random_uuid();")
M3_FOREIGN=$(svc "select gen_random_uuid();")
M3_POST_HERO=$(svc "select gen_random_uuid();")
check "owner can reserve Hero before publication" "$M3_HERO" "$(svc "select id from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_HERO','$M3_MEM/$M3_HERO/original.jpg','hero','image/jpeg');")"
check "owner can reserve Gallery before publication" "$M3_GALLERY" "$(svc "select id from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_GALLERY','$M3_MEM/$M3_GALLERY/original.jpg','gallery','image/jpeg');")"
svc_expect_error \
  "foreign owner cannot reserve media" \
  "select * from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OTHER','$M3_FOREIGN','$M3_MEM/$M3_FOREIGN/original.jpg','gallery','image/jpeg');" \
  "media reservation refused"
check "owner can finalize Gallery before publication" "ready|gallery" "$(svc "select status || '|' || purpose from finalize_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_GALLERY','gallery','image/jpeg',100,1200,1600);")"

M3_CLEANUP_FIRST=$(svc "select gen_random_uuid();")
svc "select id from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_CLEANUP_FIRST','$M3_MEM/$M3_CLEANUP_FIRST/original.jpg','gallery','image/jpeg');" >/dev/null
M3_CLEANUP_CLAIM=$(svc "select claim_id from reserve_pending_media_cleanup_v1('$M3_MEM','$PUB_OWNER','$M3_CLEANUP_FIRST',null);")
check "a repeated pending cleanup reuses its durable claim" "$M3_CLEANUP_CLAIM" "$(svc "select claim_id from reserve_pending_media_cleanup_v1('$M3_MEM','$PUB_OWNER','$M3_CLEANUP_FIRST',null);")"
svc_expect_error \
  "a cleanup claim blocks pending media finalization" \
  "select * from finalize_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_CLEANUP_FIRST','gallery','image/jpeg',100,1200,1600);" \
  "pending media cleanup already reserved"
svc "select finish_pending_media_cleanup_v1('$M3_MEM','$PUB_OWNER','$M3_CLEANUP_CLAIM');" >/dev/null
check "confirmed pending cleanup removes only the pending row and closes its claim" "0|1" "$($DB -t -A -c "select (select count(*) from media where id='$M3_CLEANUP_FIRST') || '|' || (select count(*) from pending_media_cleanup_claims where id='$M3_CLEANUP_CLAIM' and completed_at is not null);")"

M3_FINALIZE_FIRST=$(svc "select gen_random_uuid();")
svc "select id from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_FINALIZE_FIRST','$M3_MEM/$M3_FINALIZE_FIRST/original.jpg','gallery','image/jpeg');" >/dev/null
svc "select status from finalize_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_FINALIZE_FIRST','gallery','image/jpeg',100,1200,1600);" >/dev/null
svc_expect_error \
  "a completed finalization prevents a stale pending cleanup claim" \
  "select * from reserve_pending_media_cleanup_v1('$M3_MEM','$PUB_OWNER','$M3_FINALIZE_FIRST',null);" \
  "pending media cleanup conflict"
check "the finalization winner remains ready" "ready" "$($DB -t -A -c "select status from media where id='$M3_FINALIZE_FIRST';")"

M3_PENDING_HERO=$(svc "select gen_random_uuid();")
svc "select id from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_PENDING_HERO','$M3_MEM/$M3_PENDING_HERO/original.jpg','hero','image/jpeg');" >/dev/null
M3_PENDING_HERO_CLAIM=$(svc "select claim_id from reserve_pending_media_cleanup_v1('$M3_MEM','$PUB_OWNER','$M3_PENDING_HERO',null);")
svc_expect_error \
  "an active pending Hero cleanup claim blocks publication" \
  "select * from commit_memorial_publication_v1('$M3_MEM','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','media-security-v1','{}');" \
  "pending Hero cleanup in progress"
svc "select finish_pending_media_cleanup_v1('$M3_MEM','$PUB_OWNER','$M3_PENDING_HERO_CLAIM');" >/dev/null

svc "select * from commit_memorial_publication_v1('$M3_MEM','$PUB_OWNER',0,'ready',null,'fr','intemporel','light','media-security-v1','{}');" >/dev/null
svc_expect_error \
  "Hero reserved before publication cannot finalize after publication" \
  "select * from finalize_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_HERO','hero','image/jpeg',100,1200,1600);" \
  "media finalization lifecycle refused"
check "11-D: an owner can reserve a new private Hero after publication" "$M3_POST_HERO" \
  "$(svc "select id from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_POST_HERO','$M3_MEM/$M3_POST_HERO/original.jpg','hero','image/jpeg');")"
check "11-D: the private Hero can finalize without replacing the snapshot" "ready" \
  "$(svc "select status from finalize_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_POST_HERO','hero','image/jpeg',100,1200,1600);")"
M3_POST_GALLERY=$(svc "select gen_random_uuid();")
check "Gallery remains reservable after publication" "$M3_POST_GALLERY" "$(svc "select id from reserve_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_POST_GALLERY','$M3_MEM/$M3_POST_GALLERY/original.jpg','gallery','image/jpeg');")"
check "Gallery remains finalizable after publication" "ready" "$(svc "select status from finalize_memorial_media_upload_v1('$M3_MEM','$PUB_OWNER','$M3_POST_GALLERY','gallery','image/jpeg',100,1200,1600);")"

$DB -c "update memorial_published_snapshots set content=jsonb_build_object('gallery',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('mediaId','$M3_POST_GALLERY','caption',null)))) where memorial_id='$M3_MEM';" >/dev/null
svc_expect_error \
  "Gallery media referenced by the published snapshot is physically retained" \
  "select * from reserve_gallery_media_retirement_v1('$M3_MEM','$PUB_OWNER','$M3_POST_GALLERY',0);" \
  "gallery media retained for published snapshot"
check "retained published Gallery media row remains present" "1" "$($DB -t -A -c "select count(*) from media where id='$M3_POST_GALLERY';")"

M3_RET_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
M3_RET_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$PUB_OWNER','$M3_RET_ENT','person','announcement','intemporel','light','fr','media-retirement-v1','ready') returning id;")
M3_RET_MEDIA=$($DB -t -A -c "insert into media (memorial_id,owner_id,storage_path,media_type,mime_type,purpose,status,size_bytes) values ('$M3_RET_MEM','$PUB_OWNER','$M3_RET_MEM/cccccccc-cccc-4ccc-8ccc-cccccccccccc/original.jpg','photo','image/jpeg','hero','ready',100) returning id;")
M3_LEASE_ONE=$(svc "select lease_id from reserve_hero_media_retirement_v1('$M3_RET_MEM','$PUB_OWNER','$M3_RET_MEDIA',0);")
M3_LEASE_TWO=$(svc "select lease_id from reserve_hero_media_retirement_v1('$M3_RET_MEM','$PUB_OWNER','$M3_RET_MEDIA',0);")
check "double Hero retirement request reuses the active durable lease" "$M3_LEASE_ONE" "$M3_LEASE_TWO"
svc "select finish_hero_media_retirement_v1('$M3_RET_MEM','$PUB_OWNER','$M3_LEASE_ONE','completed');" >/dev/null
M3_RET_CLEANUP=$(svc "select claim_id from reserve_pending_media_cleanup_v1('$M3_RET_MEM','$PUB_OWNER','$M3_RET_MEDIA',null);")
check "logical Hero retirement hides the row and transfers the durable block" "pending|1|1" "$($DB -t -A -c "select (select status from media where id='$M3_RET_MEDIA') || '|' || (select count(*) from hero_media_retirement_leases where id='$M3_LEASE_ONE' and completed_at is not null) || '|' || (select count(*) from pending_media_cleanup_claims where id='$M3_RET_CLEANUP' and completed_at is null);")"
expect_error \
  "a logically retired media cannot be referenced again while its upload token ages out" \
  "update memorial_drafts set content=jsonb_build_object('hero',jsonb_build_object('photo',jsonb_build_object('mediaId','$M3_RET_MEDIA'))) where memorial_id='$M3_RET_MEM';"
svc "select finish_pending_media_cleanup_v1('$M3_RET_MEM','$PUB_OWNER','$M3_RET_CLEANUP');" >/dev/null
check "confirmed post-expiry cleanup removes the traceable row and closes its claim" "0|1" "$($DB -t -A -c "select (select count(*) from media where id='$M3_RET_MEDIA') || '|' || (select count(*) from pending_media_cleanup_claims where id='$M3_RET_CLEANUP' and completed_at is not null);")"

for role in public anon authenticated; do
  check "$role cannot reserve a media upload RPC" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.reserve_memorial_media_upload_v1(uuid,uuid,uuid,text,text,text)','EXECUTE');")"
  check "$role cannot finalize a media upload RPC" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.finalize_memorial_media_upload_v1(uuid,uuid,uuid,text,text,bigint,integer,integer)','EXECUTE');")"
  check "$role cannot reserve Gallery retirement" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.reserve_gallery_media_retirement_v1(uuid,uuid,uuid,bigint)','EXECUTE');")"
  check "$role cannot reserve pending media cleanup" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.reserve_pending_media_cleanup_v1(uuid,uuid,uuid,timestamptz)','EXECUTE');")"
  check "$role cannot finish pending media cleanup" "f" "$($DB -t -A -c "select has_function_privilege('$role','public.finish_pending_media_cleanup_v1(uuid,uuid,uuid)','EXECUTE');")"
done
check "service_role can reserve media only through the protected RPC" "t" "$($DB -t -A -c "select has_function_privilege('service_role','public.reserve_memorial_media_upload_v1(uuid,uuid,uuid,text,text,text)','EXECUTE');")"
check "service_role can reserve pending media cleanup through the protected RPC" "t" "$($DB -t -A -c "select has_function_privilege('service_role','public.reserve_pending_media_cleanup_v1(uuid,uuid,uuid,timestamptz)','EXECUTE');")"
for role in anon authenticated service_role; do
  for privilege in SELECT INSERT UPDATE DELETE TRUNCATE; do
    check "$role has no direct $privilege on gallery_media_retirement_leases" "f" "$($DB -t -A -c "select has_table_privilege('$role','public.gallery_media_retirement_leases','$privilege');")"
  done
  for privilege in SELECT INSERT UPDATE DELETE TRUNCATE; do
    check "$role has no direct $privilege on pending_media_cleanup_claims" "f" "$($DB -t -A -c "select has_table_privilege('$role','public.pending_media_cleanup_claims','$privilege');")"
  done
done

# --- the preflight/postflight the QG will hand to the PO ---------------
#
# supabase/checks/*.sql is SQL a human pastes into the Supabase SQL
# Editor on the real project. Until now nothing executed those files at
# all, so a typo in one would only be discovered by the person running
# it against production — the worst possible place to find it.
#
# Both are read-only, so running them here costs nothing and proves two
# things: that they parse and execute, and — for the postflight — that
# the migration this harness just applied actually satisfies every
# assertion the QG will be reading.

if $DB -f "$REPO_ROOT/supabase/checks/030_preflight.sql" >/dev/null 2>"$PGDATA_DIR/preflight_error"; then
  echo "  [PASS] 030_preflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] 030_preflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/preflight_error")"
  FAIL=$((FAIL + 1))
fi

if $DB -f "$REPO_ROOT/supabase/checks/030_postflight.sql" >/dev/null 2>"$PGDATA_DIR/postflight_error"; then
  echo "  [PASS] 030_postflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] 030_postflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/postflight_error")"
  FAIL=$((FAIL + 1))
fi

# The postflight grades itself. Every row carries OK / ECHEC / INFO, so
# the strongest possible assertion is simply that it reports no ECHEC
# against a database built from these migrations.
#
# 07-MUSIQUE: the audit file is historical and never edited. Since the song's
# MP3 type joined the bucket, its one line listing the three photo types is
# the only ECHEC allowed, with this exact found value. Any other one fails.
#
# COR-02: the bucket is read with the ceiling Mission 030 left (15 MiB), put
# back inside a transaction that is rolled back; 5 MiB is checked further down.
POSTFLIGHT_FAILURES=$($DB -t -A -c "begin;" -c "update storage.buckets set file_size_limit = 15728640 where id = 'memorial-media';" -f "$REPO_ROOT/supabase/checks/030_postflight.sql" -c "rollback;" 2>/dev/null | grep "ECHEC" || true)
check "030_postflight.sql reports nothing but the song's MP3 type (07-MUSIQUE, COR-02)" \
  "A bis. limites bucket|allowed_mime_types = JPEG/PNG/WebP|image/jpeg,image/png,image/webp|image/jpeg,image/png,image/webp,audio/mpeg|ECHEC" "$POSTFLIGHT_FAILURES"

# --- Mission 029B's own preflight/postflight, same doctrine -----------
#
# The postflight asserts real, migration-only privileges on `memorials`
# — but this harness granted `memorials` a test-only, table-wide UPDATE
# to `authenticated` (and SELECT to `anon`) way back in the "TEST-ONLY
# GRANTS" section, to exercise RLS deeper in this script, and never
# revoked it (unlike `media`, which Mission 030's own block already
# resets — see its two `revoke all privileges on table media` calls
# above). Reset `memorials` the same way, back to exactly what the real
# migrations grant, before the postflight reads it.
$DB -c "revoke all privileges on table memorials from anon, authenticated;" >/dev/null
$DB -c "grant select on table memorials to authenticated;" >/dev/null
$DB -c "grant update (language) on table memorials to authenticated;" >/dev/null
$DB -c "grant update (editorial_context) on table memorials to authenticated;" >/dev/null

if $DB -f "$REPO_ROOT/supabase/checks/029b_preflight.sql" >/dev/null 2>"$PGDATA_DIR/preflight_error"; then
  echo "  [PASS] 029b_preflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] 029b_preflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/preflight_error")"
  FAIL=$((FAIL + 1))
fi

if $DB -f "$REPO_ROOT/supabase/checks/029b_postflight.sql" >/dev/null 2>"$PGDATA_DIR/postflight_error"; then
  echo "  [PASS] 029b_postflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] 029b_postflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/postflight_error")"
  FAIL=$((FAIL + 1))
fi

POSTFLIGHT_029B_FAILURES=$($DB -t -A -f "$REPO_ROOT/supabase/checks/029b_postflight.sql" 2>/dev/null | grep -c "ECHEC" || true)
check "029b_postflight.sql reports zero ECHEC against these migrations" "0" "$POSTFLIGHT_029B_FAILURES"


# --- Offrandes symboliques V1 — C1 -----------------------------------

echo ""
echo "== Offrandes symboliques C1: anonymous gestures, closed-by-default lock, ceilings =="

SO_FN='public.record_symbolic_offering_v1(text,text,uuid)'
SO_TABLES="symbolic_offerings symbolic_offering_eligibility symbolic_offering_settings symbolic_offering_rate_limits"

# Privileges: nothing for anyone, except the owner's RLS-filtered read.
for t in $SO_TABLES; do
  check "RLS is enabled on $t" "t" "$($DB -t -A -c "select relrowsecurity from pg_class where oid='public.$t'::regclass;")"
  check "PUBLIC has no privilege on $t" "f" "$($DB -t -A -c "select exists (select 1 from aclexplode((select relacl from pg_class where oid='public.$t'::regclass)) where grantee=0);")"
  for role in anon authenticated service_role; do
    for privilege in SELECT INSERT UPDATE DELETE TRUNCATE REFERENCES TRIGGER; do
      expected="f"
      # Lot 2 (20261116120000): the owner's read moved to COLUMN privileges (the idempotency key is no
      # longer readable by families) — no TABLE-level privilege remains for any client role; the column
      # grants are asserted in the Lot 2 section below.
      check "$role $privilege on $t" "$expected" "$($DB -t -A -c "select has_table_privilege('$role','public.$t','$privilege');")"
    done
  done
done
for role in anon authenticated; do
  check "$role cannot execute record_symbolic_offering_v1" "f" "$($DB -t -A -c "select has_function_privilege('$role','$SO_FN','EXECUTE');")"
done
check "service_role alone can execute record_symbolic_offering_v1" "t" "$($DB -t -A -c "select has_function_privilege('service_role','$SO_FN','EXECUTE');")"
check "PUBLIC has no execute privilege on record_symbolic_offering_v1" "f" "$($DB -t -A -c "select exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a where p.oid='$SO_FN'::regprocedure and a.grantee=0 and a.privilege_type='EXECUTE');")"
check "record_symbolic_offering_v1 is SECURITY DEFINER with an empty search_path" "true|search_path=\"\"" "$($DB -t -A -c "select prosecdef || '|' || array_to_string(proconfig, ',') from pg_proc where oid='$SO_FN'::regprocedure;")"

# Anonymity by construction: the exact column set, nothing about a visitor.
# Lot 2 adds exactly one visitor field, the OPTIONAL signature (and its timestamp), private to the family.
check "symbolic_offerings carries no visitor data beyond the Lot 2 optional signature (exact column set)" "created_at,id,idempotency_key,kind,memorial_id,read_at,signature,signed_at" "$($DB -t -A -c "select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema='public' and table_name='symbolic_offerings';")"

# Configurable, provisional ceilings.
check "provisional ceilings are seeded (30 per hour, 200 per day)" "30|200" "$($DB -t -A -c "select max_per_hour || '|' || max_per_day from symbolic_offering_settings;")"
expect_error "a second settings row is rejected" "insert into symbolic_offering_settings (id, max_per_hour, max_per_day) values (false, 1, 1);"
expect_error "an hourly ceiling above the daily one is rejected" "update symbolic_offering_settings set max_per_hour = 300;"
expect_error "a zero ceiling is rejected" "update symbolic_offering_settings set max_per_day = 0;"

# Fixtures: one owner with a published Intemporel memorial, one stranger.
SO_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'offrandes-owner@example.test') returning id;")
SO_OTHER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'offrandes-other@example.test') returning id;")
SO_AUTH=$($DB -t -A -c "select auth_user_id from owners where id='$SO_OWNER';")
SO_OTHER_AUTH=$($DB -t -A -c "select auth_user_id from owners where id='$SO_OTHER';")

so_memorial() {
  # $1 slug, $2 status, $3 snapshot content (empty = no snapshot)
  local ent mem
  ent=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
  mem=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$SO_OWNER','$ent','person','announcement','intemporel','light','fr','$1','$2',case when '$2' in ('published','editing','archived') then now() else null end) returning id;")
  if [ -n "$3" ]; then
    $DB -c "insert into memorial_published_snapshots (memorial_id, content) values ('$mem', '$3');" >/dev/null
  fi
  echo "$mem"
}
so_open() {
  # QG 016: a first published snapshot already opens the lock (trigger) — open or re-open it explicitly here.
  $DB -c "insert into symbolic_offering_eligibility (memorial_id, opens_at) values ('$1', now() - interval '1 minute') on conflict (memorial_id) do update set opens_at = excluded.opens_at, closes_at = null;" >/dev/null
}
so_record() {
  # $1 slug, $2 kind, $3 idempotency key
  svc "select outcome from record_symbolic_offering_v1('$1','$2','$3');"
}
so_count() {
  $DB -t -A -c "select count(*) from symbolic_offerings where memorial_id='$1';"
}
SNAP='{"hero":{"displayName":"Jeanne"}}'

SO_MEM=$(so_memorial offrandes-c1 published "$SNAP")

# QG 016: the first published snapshot opens the lock; WITHOUT an eligibility row, refusal stays the default.
check "QG 016: the eligibility lock holds rows only for published snapshots" "0" "$($DB -t -A -c "select count(*) from symbolic_offering_eligibility e where not exists (select 1 from memorial_published_snapshots s where s.memorial_id = e.memorial_id);")"
check "QG 016: the first published snapshot opened this memorial (open-ended)" "1|true" "$($DB -t -A -c "select count(*) || '|' || bool_and(closes_at is null) from symbolic_offering_eligibility where memorial_id='$SO_MEM';")"
$DB -c "delete from symbolic_offering_eligibility where memorial_id='$SO_MEM';" >/dev/null
check "a published memorial with no eligibility row refuses a gesture" "refused" "$(so_record offrandes-c1 bougie "$(svc "select gen_random_uuid();")")"
check "the closed refusal stores no gesture" "0" "$(so_count "$SO_MEM")"
check "the closed refusal never charges the memorial's counter" "0" "$($DB -t -A -c "select count(*) from symbolic_offering_rate_limits where memorial_id='$SO_MEM';")"

# Opened: recorded once, idempotently.
so_open "$SO_MEM"
SO_KEY=$(svc "select gen_random_uuid();")
check "an eligible published memorial records a gesture" "recorded" "$(so_record offrandes-c1 bougie "$SO_KEY")"
check "the gesture is stored anonymous, unread, with its kind" "bougie|true" "$($DB -t -A -c "select kind || '|' || (read_at is null) from symbolic_offerings where memorial_id='$SO_MEM';")"
check "the same idempotency key is reported as a duplicate" "duplicate" "$(so_record offrandes-c1 bougie "$SO_KEY")"
check "a duplicate stores nothing new" "1" "$(so_count "$SO_MEM")"
check "a duplicate is not counted against the ceilings" "1|1" "$($DB -t -A -c "select hour_count || '|' || day_count from symbolic_offering_rate_limits where memorial_id='$SO_MEM';")"
check "each kind is accepted (lys)" "recorded" "$(so_record offrandes-c1 lys "$(svc "select gen_random_uuid();")")"
check "each kind is accepted (coeur)" "recorded" "$(so_record offrandes-c1 coeur "$(svc "select gen_random_uuid();")")"

# Concurrent retries of one gesture: exactly one row.
SO_RACE_KEY=$(svc "select gen_random_uuid();")
for i in 1 2 3 4 5; do
  (so_record offrandes-c1 coeur "$SO_RACE_KEY" > "$PGDATA_DIR/so_race_$i") &
done
wait
SO_RACE_OUTCOMES=$(cat "$PGDATA_DIR"/so_race_* | sort | uniq -c | awk '{print $2 "=" $1}' | tr '\n' ' ' | sed 's/ $//')
check "five concurrent retries of one gesture: one recorded, four duplicates" "duplicate=4 recorded=1" "$SO_RACE_OUTCOMES"
check "five concurrent retries store exactly one gesture" "1" "$($DB -t -A -c "select count(*) from symbolic_offerings where idempotency_key='$SO_RACE_KEY';")"

# Malformed calls raise (a server wiring bug, never a visitor answer).
svc_expect_error "an unknown kind is rejected" "select * from record_symbolic_offering_v1('offrandes-c1','rose',gen_random_uuid());" "invalid symbolic offering request"
svc_expect_error "a missing idempotency key is rejected" "select * from record_symbolic_offering_v1('offrandes-c1','lys',null);" "invalid symbolic offering request"
svc_expect_error "a blank slug is rejected" "select * from record_symbolic_offering_v1('  ','lys',gen_random_uuid());" "invalid symbolic offering request"
check "an unknown slug is refused" "refused" "$(so_record offrandes-inconnu lys "$(svc "select gen_random_uuid();")")"

# Only a published memorial, only what the live snapshot shows.
for st in draft ready editing archived; do
  m=$(so_memorial "offrandes-c1-$st" "$st" "$SNAP")
  so_open "$m"
  check "a $st memorial refuses a gesture even when eligible" "refused" "$(so_record "offrandes-c1-$st" lys "$(svc "select gen_random_uuid();")")"
  check "the $st refusal stores nothing" "0" "$(so_count "$m")"
done
SO_NOSNAP=$(so_memorial offrandes-c1-sans-instantane published "")
so_open "$SO_NOSNAP"
check "a published memorial without a live snapshot refuses" "refused" "$(so_record offrandes-c1-sans-instantane lys "$(svc "select gen_random_uuid();")")"
SO_HIDDEN=$(so_memorial offrandes-c1-masquees published '{"hero":{"displayName":"Jeanne"},"presentation":{"hiddenSections":["story","symbolicOfferings"]}}')
so_open "$SO_HIDDEN"
check "Offrandes hidden in the published snapshot refuse a gesture" "refused" "$(so_record offrandes-c1-masquees lys "$(svc "select gen_random_uuid();")")"
$DB -c "update memorial_drafts set content='{\"presentation\":{\"hiddenSections\":[\"symbolicOfferings\"]}}' where memorial_id='$SO_MEM';" >/dev/null
check "hiding them in the draft only does not close the published memorial" "recorded" "$(so_record offrandes-c1 lys "$(svc "select gen_random_uuid();")")"
SO_MALFORMED=$(so_memorial offrandes-c1-malformee published '{"hero":{"displayName":"Jeanne"},"presentation":{"hiddenSections":"symbolicOfferings"}}')
so_open "$SO_MALFORMED"
check "a malformed hiddenSections counts as nothing hidden (same rule as the app)" "recorded" "$(so_record offrandes-c1-malformee lys "$(svc "select gen_random_uuid();")")"
SO_OTHER_SKIN_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','juif') returning id;")
SO_OTHER_SKIN=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$SO_OWNER','$SO_OTHER_SKIN_ENT','person','announcement','juif','light','fr','offrandes-c1-juif','published',now()) returning id;")
$DB -c "insert into memorial_published_snapshots (memorial_id, content) values ('$SO_OTHER_SKIN', '$SNAP');" >/dev/null
so_open "$SO_OTHER_SKIN"
check "a memorial of another skin refuses (the rubrique exists for Intemporel only)" "refused" "$(so_record offrandes-c1-juif lys "$(svc "select gen_random_uuid();")")"

# Eligibility window.
SO_FUTURE=$(so_memorial offrandes-c1-futur published "$SNAP")
$DB -c "update symbolic_offering_eligibility set opens_at = now() + interval '1 day', closes_at = null where memorial_id='$SO_FUTURE';" >/dev/null
check "an eligibility that has not opened yet refuses" "refused" "$(so_record offrandes-c1-futur lys "$(svc "select gen_random_uuid();")")"
expect_error "an eligibility closing before it opens is rejected" "update symbolic_offering_eligibility set closes_at = opens_at - interval '1 second' where memorial_id='$SO_FUTURE';"

# The end of the right: no new gesture, nothing received is deleted.
SO_BEFORE_END=$(so_count "$SO_MEM")
$DB -c "update symbolic_offering_eligibility set opens_at = now() - interval '2 days', closes_at = now() - interval '1 second' where memorial_id='$SO_MEM';" >/dev/null
check "after the right has ended, a new gesture is refused" "refused" "$(so_record offrandes-c1 coeur "$(svc "select gen_random_uuid();")")"
check "after the right has ended, every gesture received is kept" "$SO_BEFORE_END" "$(so_count "$SO_MEM")"
check "after the right has ended, the owner still reads every gesture" "$SO_BEFORE_END" "$(as_owner "$SO_AUTH" "select count(*) from symbolic_offerings where memorial_id='$SO_MEM';")"
check "no trigger exists on the Offrandes tables (nothing deletes on expiry)" "0" "$($DB -t -A -c "select count(*) from pg_trigger where not tgisinternal and tgrelid in ('public.symbolic_offerings'::regclass,'public.symbolic_offering_eligibility'::regclass,'public.symbolic_offering_settings'::regclass,'public.symbolic_offering_rate_limits'::regclass);")"

# Owner-only reads.
check "the owner reads the gestures of their memorials" "t" "$(as_owner "$SO_AUTH" "select count(*) > 0 from symbolic_offerings;")"
check "another owner reads none of them" "0" "$(as_owner "$SO_OTHER_AUTH" "select count(*) from symbolic_offerings;")"
expect_error "a visitor cannot read gestures" "set role anon; select count(*) from symbolic_offerings;"
expect_error "a visitor cannot insert a gesture directly" "set role anon; insert into symbolic_offerings (memorial_id, kind, idempotency_key) values ('$SO_MEM','bougie',gen_random_uuid());"
expect_error "a visitor cannot call the recording function" "set role anon; select * from record_symbolic_offering_v1('offrandes-c1','bougie',gen_random_uuid());"
expect_error "the owner cannot insert a gesture directly" "set role authenticated; set local request.jwt.claim.sub = '$SO_AUTH'; insert into symbolic_offerings (memorial_id, kind, idempotency_key) values ('$SO_MEM','bougie',gen_random_uuid());"
expect_error "the owner cannot mark a gesture read in C1" "set role authenticated; set local request.jwt.claim.sub = '$SO_AUTH'; update symbolic_offerings set read_at = now() where memorial_id='$SO_MEM';"
expect_error "the owner cannot delete a gesture" "set role authenticated; set local request.jwt.claim.sub = '$SO_AUTH'; delete from symbolic_offerings where memorial_id='$SO_MEM';"
expect_error "the owner cannot open eligibility" "set role authenticated; set local request.jwt.claim.sub = '$SO_AUTH'; insert into symbolic_offering_eligibility (memorial_id) values ('$SO_FUTURE');"
expect_error "service_role cannot open eligibility directly" "set role service_role; insert into symbolic_offering_eligibility (memorial_id) values ('$SO_NOSNAP');"
expect_error "service_role cannot loosen the ceilings" "set role service_role; update symbolic_offering_settings set max_per_hour = 1000, max_per_day = 1000;"

# Table-level integrity.
expect_error "an unknown kind cannot be stored" "insert into symbolic_offerings (memorial_id, kind, idempotency_key) values ('$SO_MEM','rose',gen_random_uuid());"
expect_error "one idempotency key cannot be stored twice for a memorial" "insert into symbolic_offerings (memorial_id, kind, idempotency_key) values ('$SO_MEM','lys','$SO_KEY');"
expect_error "read_at cannot precede created_at" "insert into symbolic_offerings (memorial_id, kind, idempotency_key, created_at, read_at) values ('$SO_MEM','lys',gen_random_uuid(), now(), now() - interval '1 day');"

# Ceilings: configurable, per memorial, refusals never counted.
$DB -c "update symbolic_offering_settings set max_per_hour = 2, max_per_day = 3;" >/dev/null
SO_RATE=$(so_memorial offrandes-c1-plafond published "$SNAP")
so_open "$SO_RATE"
check "ceiling: 1st gesture of the hour" "recorded" "$(so_record offrandes-c1-plafond bougie "$(svc "select gen_random_uuid();")")"
check "ceiling: 2nd gesture of the hour" "recorded" "$(so_record offrandes-c1-plafond lys "$(svc "select gen_random_uuid();")")"
check "ceiling: the hourly ceiling refuses the 3rd" "rate_limited" "$(so_record offrandes-c1-plafond coeur "$(svc "select gen_random_uuid();")")"
check "ceiling: the refusal stores nothing and is not counted" "2|2|2" "$($DB -t -A -c "select (select count(*) from symbolic_offerings where memorial_id='$SO_RATE') || '|' || hour_count || '|' || day_count from symbolic_offering_rate_limits where memorial_id='$SO_RATE';")"
check "ceiling: another memorial keeps its own budget" "recorded" "$(so_record offrandes-c1-malformee coeur "$(svc "select gen_random_uuid();")")"
$DB -c "update symbolic_offering_rate_limits set hour_window_started_at = now() - interval '61 minutes' where memorial_id='$SO_RATE';" >/dev/null
check "ceiling: a new hour reopens the hourly budget" "recorded" "$(so_record offrandes-c1-plafond coeur "$(svc "select gen_random_uuid();")")"
$DB -c "update symbolic_offering_rate_limits set hour_window_started_at = now() - interval '61 minutes' where memorial_id='$SO_RATE';" >/dev/null
check "ceiling: the daily ceiling still refuses in a fresh hour" "rate_limited" "$(so_record offrandes-c1-plafond coeur "$(svc "select gen_random_uuid();")")"
$DB -c "update symbolic_offering_rate_limits set day_window_started_at = now() - interval '25 hours' where memorial_id='$SO_RATE';" >/dev/null
check "ceiling: a new day reopens the daily budget" "recorded" "$(so_record offrandes-c1-plafond coeur "$(svc "select gen_random_uuid();")")"
$DB -c "delete from symbolic_offering_settings;" >/dev/null
check "without a settings row every gesture is refused (fail closed)" "refused" "$(so_record offrandes-c1-plafond lys "$(svc "select gen_random_uuid();")")"
$DB -c "insert into symbolic_offering_settings (max_per_hour, max_per_day) values (30, 200);" >/dev/null
check "the provisional ceilings are restored for the rest of the suite" "30|200" "$($DB -t -A -c "select max_per_hour || '|' || max_per_day from symbolic_offering_settings;")"

# =====================================================================
# HERITAGE Direct M1-A — free / complete access foundation
# =====================================================================
echo ""
echo "== HERITAGE Direct M1-A: free / complete access foundation =="

# --- A. Backfill, settings, D12 (no implicit level) ---
check "every existing memorial carries an explicit access level" "0" "$($DB -t -A -c "select count(*) from memorials where access_level is null;")"
check "every fixture right declares its level explicitly" "0" "$($DB -t -A -c "select count(*) from entitlements where access_level is null;")"
# QG 008, durations 10-B2 (Chef 10): 15 d free window, 45 d preparation,
# no correction window, 45 d public, 45 d private keeping after the public
# end, 12-month quota and cycle, 6 published photos, no avis cap; drafts
# keep their 7 d recovery through the separate setting.
check "settings hold the 10-B2 durations (360 h, 1080 h, none, 1080 h, 1080 h) and quotas" \
  "360:00:00|1080:00:00|-|1080:00:00|1080:00:00|1 year|1 year|1|1|6|-" \
  "$($DB -t -A -c "select free_publish_window || '|' || free_draft_retention || '|' || coalesce(free_correction_window::text, '-') || '|' || free_public_duration || '|' || free_private_extension || '|' || free_publication_quota_window || '|' || free_window_cycle || '|' || free_publications_per_owner || '|' || free_active_drafts_per_owner || '|' || avis_gallery_limit || '|' || coalesce(avis_gallery_rows_cap::text, '-') from memorial_access_settings;")"

M1A_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-owner@example.test') returning id;")
M1A_OTHER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-other@example.test') returning id;")

M1A_RIGHTS_BEFORE=$($DB -t -A -c "select count(*) from entitlements;")
check "a right cannot even be written without a level (D12, NOT NULL — correctif 2)" "23502" \
  "$($DB -v VERBOSITY=verbose -c "set role service_role; insert into entitlements (source, offer_id, external_order_id) values ('etsy','intemporel','m1a-nolevel');" 2>&1 | grep -o 'ERROR:  [0-9A-Z]\{5\}' | head -1 | sed 's/ERROR:  //' || true)"
check "that refusal writes nothing" "$M1A_RIGHTS_BEFORE" "$($DB -t -A -c "select count(*) from entitlements;")"
check "entitlements.access_level is NOT NULL" "t" "$($DB -t -A -c "select attnotnull from pg_attribute where attrelid='public.entitlements'::regclass and attname='access_level';")"
# Backstop kept: even with NOT NULL lifted inside a rolled-back
# transaction, a right without a level creates no memorial (HD500).
M1A_NOLEVEL_ENT=$($DB -t -A -c "select gen_random_uuid();")
check "redeem_entitlement refuses a right without a level, nothing implicit (HD500 backstop)" "1" \
  "$($DB -c "begin; alter table entitlements alter column access_level drop not null; insert into entitlements (id, source, offer_id) values ('$M1A_NOLEVEL_ENT','direct','intemporel'); set role service_role; select * from redeem_entitlement('$M1A_NOLEVEL_ENT','$M1A_OWNER','person','intemporel','light');" 2>&1 | grep -c 'memorial access level missing' || true)"
check "and nothing of it survives" "0|t" "$($DB -t -A -c "select count(*) from entitlements where id='$M1A_NOLEVEL_ENT';")|$($DB -t -A -c "select attnotnull from pg_attribute where attrelid='public.entitlements'::regclass and attname='access_level';")"

expect_error "an Etsy right can never be a free one" \
  "insert into entitlements (access_level, source, offer_id) values ('avis','etsy','intemporel');"
expect_error "a free right carries no activation key" \
  "insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('avis','direct','intemporel','$(printf 'c%.0s' $(seq 1 64))');"
expect_error "a free right carries no order reference" \
  "insert into entitlements (access_level, source, offer_id, external_order_id) values ('avis','direct','intemporel','order-1');"
expect_error "an unknown level is refused" \
  "insert into entitlements (access_level, source, offer_id) values ('premium','direct','intemporel');"

M1A_COMPLETE_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet','direct','intemporel') returning id;")
expect_error "a memorial cannot claim a level different from its right" \
  "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant, access_level) values ('$M1A_OWNER','$M1A_COMPLETE_ENT','person','intemporel','light','avis');"
M1A_FORCED=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant, free_anchor_at, free_publish_until, free_draft_until) values ('$M1A_OWNER','$M1A_COMPLETE_ENT','person','intemporel','light', now(), now() + interval '1 day', now() + interval '2 days') returning id;")
check "free deadlines can never be supplied at insertion" "complet|true" "$($DB -t -A -c "select access_level || '|' || (free_anchor_at is null and free_publish_until is null and free_draft_until is null) from memorials where id='$M1A_FORCED';")"

# --- B. Etsy non-regression through the unchanged redemption ---
M1A_ETSY_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, external_order_id) values ('complet','etsy','intemporel','m1a-etsy-order') returning id;")
M1A_ETSY_MEM=$(svc "select memorial_id from redeem_entitlement('$M1A_ETSY_ENT','$M1A_OWNER','person','intemporel','light');")
check "an Etsy redemption creates a complete memorial, with no free deadline" "complet|true|redeemed" \
  "$($DB -t -A -c "select m.access_level || '|' || (m.free_anchor_at is null and m.free_public_until is null) || '|' || e.status from memorials m join entitlements e on e.id = m.entitlement_id where m.id='$M1A_ETSY_MEM';")"

# --- C. create_free_memorial_v1 and B6 (one active free draft) ---
svc_expect_error "a free memorial is Intemporel only at launch (D8)" \
  "select * from create_free_memorial_v1('$M1A_OWNER','juif','light');" "invalid free memorial request"
check "an unknown owner is refused, as a value" "refused" "$(svc "select outcome from create_free_memorial_v1(gen_random_uuid(),'intemporel','light');")"
M1A_FREE=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$M1A_OWNER','intemporel','light');")
M1A_FREE_MEM=$(echo "$M1A_FREE" | cut -d'|' -f2)
check "a free draft is created" "created" "$(echo "$M1A_FREE" | cut -d'|' -f1)"
check "the free memorial is an unanchored draft at level avis" "avis|draft|true" "$($DB -t -A -c "select access_level || '|' || status || '|' || (free_anchor_at is null) from memorials where id='$M1A_FREE_MEM';")"
check "its right is a redeemed, keyless, direct free right" "avis|direct|redeemed|true" "$($DB -t -A -c "select e.access_level || '|' || e.source || '|' || e.status || '|' || (e.activation_key_hash is null and e.external_order_id is null) from entitlements e join memorials m on m.entitlement_id = e.id where m.id='$M1A_FREE_MEM';")"
check "its draft row exists, like every memorial" "1" "$($DB -t -A -c "select count(*) from memorial_drafts where memorial_id='$M1A_FREE_MEM';")"
check "the creation is journaled" "free.created" "$($DB -t -A -c "select string_agg(event, ',') from memorial_access_events where memorial_id='$M1A_FREE_MEM';")"
M1A_RIGHTS_BEFORE=$($DB -t -A -c "select count(*) from entitlements;")
check "B6: a second active free draft is refused" "free_draft_limit" "$(svc "select outcome from create_free_memorial_v1('$M1A_OWNER','intemporel','light');")"
check "B6: the refusal writes nothing" "$M1A_RIGHTS_BEFORE" "$($DB -t -A -c "select count(*) from entitlements;")"

# --- D. anchor_free_memorial_v1 (B1, B14) ---
check "a foreign owner cannot anchor the draft" "refused" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_FREE_MEM','$M1A_OTHER');")"
check "a complete memorial has no free anchor" "not_free" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_ETSY_MEM','$M1A_OWNER');")"
check "the first confirmation anchors the draft" "anchored" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_FREE_MEM','$M1A_OWNER');")"
check "B14: real durations from the anchor (15 days, 45 days, +7 days recovery), never rounded" "360|1080|1248" \
  "$($DB -t -A -c "select extract(epoch from (free_publish_until - free_anchor_at))::bigint / 3600 || '|' || extract(epoch from (free_draft_until - free_anchor_at))::bigint / 3600 || '|' || extract(epoch from (free_draft_recovery_until - free_anchor_at))::bigint / 3600 from memorials where id='$M1A_FREE_MEM';")"
M1A_ANCHOR=$($DB -t -A -c "select free_anchor_at || '|' || free_publish_until || '|' || free_draft_until from memorials where id='$M1A_FREE_MEM';")
check "a second confirmation never moves the anchor" "already_anchored" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_FREE_MEM','$M1A_OWNER');")"
check "the deadlines are unchanged after the second confirmation" "$M1A_ANCHOR" "$($DB -t -A -c "select free_anchor_at || '|' || free_publish_until || '|' || free_draft_until from memorials where id='$M1A_FREE_MEM';")"
check "anchoring is journaled once" "1" "$($DB -t -A -c "select count(*) from memorial_access_events where memorial_id='$M1A_FREE_MEM' and event='free.anchored';")"

# --- E. Privileges ---
for col in access_level access_level_changed_at free_anchor_at free_publish_until free_draft_until free_corrections_until free_public_until free_private_until; do
  check "authenticated cannot write memorials.$col" "f" "$($DB -t -A -c "select has_column_privilege('authenticated','memorials','$col','UPDATE');")"
done
check "service_role cannot update memorials directly (only through functions)" "f" "$($DB -t -A -c "select has_table_privilege('service_role','memorials','UPDATE');")"
for t in memorial_access_settings memorial_access_events; do
  for r in anon authenticated service_role; do
    check "$r has no privilege on $t" "f" "$($DB -t -A -c "select has_table_privilege('$r','$t','SELECT') or has_table_privilege('$r','$t','INSERT') or has_table_privilege('$r','$t','UPDATE') or has_table_privilege('$r','$t','DELETE') or has_table_privilege('$r','$t','TRUNCATE');")"
  done
  check "$t has RLS enabled" "t" "$($DB -t -A -c "select relrowsecurity from pg_class where oid='public.$t'::regclass;")"
done
for f in "create_free_memorial_v1(uuid,text,text)" "anchor_free_memorial_v1(uuid,uuid)" "upgrade_memorial_access_v1(uuid,uuid,text,text)"; do
  check "$f executable by service_role only" "false|false|true" "$($DB -t -A -c "select has_function_privilege('anon','public.$f','EXECUTE') || '|' || has_function_privilege('authenticated','public.$f','EXECUTE') || '|' || has_function_privilege('service_role','public.$f','EXECUTE');")"
done

# --- F. First free publication guard ---
m1a_ready() {
  # $1 memorial, $2 slug
  $DB -c "update memorials set language='fr', slug='$2', status='ready' where id='$1'; update memorial_drafts set content='{\"hero\":{\"displayName\":\"Avis\",\"photo\":null}}' where memorial_id='$1';" >/dev/null
}
m1a_publish() {
  # $1 memorial, $2 owner, $3 slug — returns the outcome on stdout, errors on stderr
  svc "select first_published_at from commit_memorial_publication_v1('$1','$2',0,'ready',null,'fr','intemporel','light','$3','{\"hero\":{\"displayName\":\"Avis\",\"photo\":null}}');"
}
m1a_publish_sql() {
  echo "select * from commit_memorial_publication_v1('$1','$2',0,'ready',null,'fr','intemporel','light','$3','{\"hero\":{\"displayName\":\"Avis\",\"photo\":null}}');"
}

# F1. No confirmed e-mail: no free publication.
M1A_NOANCHOR_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-noanchor@example.test') returning id;")
M1A_NOANCHOR_MEM=$(svc "select memorial_id from create_free_memorial_v1('$M1A_NOANCHOR_OWNER','intemporel','light');")
m1a_ready "$M1A_NOANCHOR_MEM" "m1a-no-anchor"
svc_expect_error "a free publication requires a confirmed e-mail (anchor)" "$(m1a_publish_sql "$M1A_NOANCHOR_MEM" "$M1A_NOANCHOR_OWNER" m1a-no-anchor)" "requires a confirmed e-mail"
check "the refused publication leaves no snapshot and no first date" "0|ready|true" "$($DB -t -A -c "select (select count(*) from memorial_published_snapshots where memorial_id='$M1A_NOANCHOR_MEM') || '|' || status || '|' || (first_published_at is null) from memorials where id='$M1A_NOANCHOR_MEM';")"

# F2. Window closed: no free publication, even never published.
M1A_LATE_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-late@example.test') returning id;")
M1A_LATE_MEM=$(svc "select memorial_id from create_free_memorial_v1('$M1A_LATE_OWNER','intemporel','light');")
svc "select outcome from anchor_free_memorial_v1('$M1A_LATE_MEM','$M1A_LATE_OWNER');" >/dev/null
$DB -c "update memorials set free_anchor_at = now() - interval '11 days', free_publish_until = now() - interval '1 day', free_draft_until = now() + interval '34 days' where id='$M1A_LATE_MEM';" >/dev/null
m1a_ready "$M1A_LATE_MEM" "m1a-late"
svc_expect_error "after the free window the free publication is refused" "$(m1a_publish_sql "$M1A_LATE_MEM" "$M1A_LATE_OWNER" m1a-late)" "free publication window closed"
check "the draft stays editable-state draft/ready and unpublished" "ready|true" "$($DB -t -A -c "select status || '|' || (first_published_at is null) from memorials where id='$M1A_LATE_MEM';")"

# F3. Within the window: published, deadlines posed from the real first publication.
m1a_ready "$M1A_FREE_MEM" "m1a-free"
M1A_FIRST=$(m1a_publish "$M1A_FREE_MEM" "$M1A_OWNER" m1a-free)
check "a free publication inside the window succeeds" "published" "$($DB -t -A -c "select status from memorials where id='$M1A_FREE_MEM';")"
check "B14: no correction window (L06), 45 days public, 45 days private keeping (10-B2), real durations from the first publication" "-|1080|1080" \
  "$($DB -t -A -c "select coalesce(free_corrections_until::text, '-') || '|' || extract(epoch from (free_public_until - first_published_at))::bigint / 3600 || '|' || extract(epoch from (free_private_until - free_public_until))::bigint / 3600 from memorials where id='$M1A_FREE_MEM';")"
check "the deadlines start at the exact first publication" "$M1A_FIRST" "$($DB -t -A -c "select first_published_at from memorials where id='$M1A_FREE_MEM';")"
check "the first free publication is journaled" "1" "$($DB -t -A -c "select count(*) from memorial_access_events where memorial_id='$M1A_FREE_MEM' and event='free.first_published';")"

# F4. B6: one free publication per owner (e-mail) over 12 months.
# QG 008 correction: the quota limits FREE PUBLICATION only, never the Builder.
M1A_F4=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$M1A_OWNER','intemporel','light');")
check "after a free publication, the Builder is never blocked: a new draft is created" "created" "$(echo "$M1A_F4" | cut -d'|' -f1)"
check "... but its anchoring opens no free window for 12 months (quota used)" "anchored_without_free_publication" \
  "$(svc "select outcome from anchor_free_memorial_v1('$(echo "$M1A_F4" | cut -d'|' -f2)','$M1A_OWNER');")"
$DB -c "update memorials set status='archived' where id='$(echo "$M1A_F4" | cut -d'|' -f2)';" >/dev/null
# Backstop: the publication guard refuses a second free publication by
# itself, whatever path produced an anchored avis draft.
M1A_SECOND_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, status, owner_id, redeemed_at) values ('avis','direct','intemporel','redeemed','$M1A_OWNER', now()) returning id;")
M1A_SECOND_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant) values ('$M1A_OWNER','$M1A_SECOND_ENT','person','intemporel','light') returning id;")
$DB -c "update memorials set free_anchor_at = now(), free_publish_until = now() + interval '7 days', free_draft_until = now() + interval '45 days' where id='$M1A_SECOND_MEM';" >/dev/null
m1a_ready "$M1A_SECOND_MEM" "m1a-second"
svc_expect_error "B6: a second free publication within 12 months is refused" "$(m1a_publish_sql "$M1A_SECOND_MEM" "$M1A_OWNER" m1a-second)" "free publication quota reached"
check "the refused second publication changes nothing" "ready|true|0" "$($DB -t -A -c "select status || '|' || (first_published_at is null) || '|' || (select count(*) from memorial_published_snapshots where memorial_id='$M1A_SECOND_MEM') from memorials where id='$M1A_SECOND_MEM';")"
$DB -c "update memorial_access_events set created_at = created_at - interval '13 months' where owner_id='$M1A_OWNER' and event='free.first_published';" >/dev/null
M1A_SECOND_FIRST=$(m1a_publish "$M1A_SECOND_MEM" "$M1A_OWNER" m1a-second)
check "B6: after 12 months a new free publication is allowed" "published" "$($DB -t -A -c "select status from memorials where id='$M1A_SECOND_MEM';")"

# F5. A complete memorial is untouched by the free guard.
M1A_COMPLETE_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant, language, slug, status) values ('$M1A_OTHER', (select id from entitlements where id='$M1A_COMPLETE_ENT' and not exists (select 1 from memorials where entitlement_id='$M1A_COMPLETE_ENT')), 'person','intemporel','light','fr','m1a-complete','ready') returning id;" 2>/dev/null || true)
if [ -z "$M1A_COMPLETE_MEM" ]; then
  M1A_COMPLETE_ENT2=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet','direct','intemporel') returning id;")
  M1A_COMPLETE_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant, language, slug, status) values ('$M1A_OTHER','$M1A_COMPLETE_ENT2','person','intemporel','light','fr','m1a-complete','ready') returning id;")
fi
$DB -c "update memorial_drafts set content='{\"hero\":{\"displayName\":\"Avis\",\"photo\":null}}' where memorial_id='$M1A_COMPLETE_MEM';" >/dev/null
m1a_publish "$M1A_COMPLETE_MEM" "$M1A_OTHER" m1a-complete >/dev/null
check "a complete memorial publishes without anchor nor free deadline" "published|true|0" "$($DB -t -A -c "select status || '|' || (free_public_until is null) || '|' || (select count(*) from memorial_access_events where memorial_id='$M1A_COMPLETE_MEM') from memorials where id='$M1A_COMPLETE_MEM';")"

# F6. Concurrency: two free first publications of one owner, at once.
M1A_RACE_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-race@example.test') returning id;")
M1A_RACE_A=$(svc "select memorial_id from create_free_memorial_v1('$M1A_RACE_OWNER','intemporel','light');")
M1A_RACE_B_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, status, owner_id, redeemed_at) values ('avis','direct','intemporel','redeemed','$M1A_RACE_OWNER', now()) returning id;")
M1A_RACE_B=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant) values ('$M1A_RACE_OWNER','$M1A_RACE_B_ENT','person','intemporel','light') returning id;")
for m in "$M1A_RACE_A" "$M1A_RACE_B"; do
  svc "select outcome from anchor_free_memorial_v1('$m','$M1A_RACE_OWNER');" >/dev/null
done
m1a_ready "$M1A_RACE_A" "m1a-race-a"; m1a_ready "$M1A_RACE_B" "m1a-race-b"
M1A_CONC="$PGDATA_DIR/concurrency-m1a-publication"; mkdir -p "$M1A_CONC"
i=0
for pair in "$M1A_RACE_A:m1a-race-a" "$M1A_RACE_B:m1a-race-b"; do
  i=$((i + 1)); mem=${pair%%:*}; slug=${pair##*:}
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); $(m1a_publish_sql "$mem" "$M1A_RACE_OWNER" "$slug")" >"$M1A_CONC/$i.out" 2>"$M1A_CONC/$i.err" || rc=$?
    echo "$rc" >"$M1A_CONC/$i.rc"
  ) &
done
wait
check "B6 under concurrency: exactly one of two simultaneous free publications succeeds" "1" "$(cat "$M1A_CONC"/1.rc "$M1A_CONC"/2.rc | grep -c '^0$' || true)"
check "the loser is refused by the quota, not by a crash" "1" "$(cat "$M1A_CONC"/1.err "$M1A_CONC"/2.err | grep -c 'free publication quota reached' || true)"
check "exactly one free publication is journaled for the owner" "1" "$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$M1A_RACE_OWNER' and event='free.first_published';")"
check "the second draft inherited the address's anchor and deadlines" "1|1" "$($DB -t -A -c "select count(distinct (free_anchor_at, free_publish_until, free_draft_until)) || '|' || (select count(*) from memorial_access_events where owner_id='$M1A_RACE_OWNER' and event='free.window_opened') from memorials where id in ('$M1A_RACE_A','$M1A_RACE_B');")"

# F7. One free window per verified e-mail address (correctif 1).
m1a_age() {
  # $1 owner, $2 interval — moves the owner's whole free history back in time.
  # Chef 10 J: the shift runs in UTC so that a calendar interval ('50 days',
  # '13 months') is a uniform translation in absolute time. Under a DST session
  # timezone (e.g. Europe/Paris), a window straddling a DST change would
  # otherwise gain or lose one hour (240 h -> 239 h) and stop matching the
  # exact-hour shapes the 10-B2 checks prove.
  $DB -c "set timezone = 'UTC'; update memorial_access_events set created_at = created_at - interval '$2' where owner_id='$1'; update memorials set free_anchor_at = free_anchor_at - interval '$2', free_publish_until = free_publish_until - interval '$2', free_draft_until = free_draft_until - interval '$2', free_draft_recovery_until = free_draft_recovery_until - interval '$2', first_published_at = first_published_at - interval '$2', free_corrections_until = free_corrections_until - interval '$2', free_public_until = free_public_until - interval '$2', free_private_until = free_private_until - interval '$2' where owner_id='$1';" >/dev/null
}
m1a_avis_draft() {
  # $1 owner — an avis draft made outside create_free_memorial_v1
  local ent
  ent=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, status, owner_id, redeemed_at) values ('avis','direct','intemporel','redeemed','$1', now()) returning id;")
  $DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, skin_id, skin_variant) values ('$1','$ent','person','intemporel','light') returning id;"
}
M1A_BYP_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-bypass@example.test') returning id;")
M1A_BYP_D1=$(svc "select memorial_id from create_free_memorial_v1('$M1A_BYP_OWNER','intemporel','light');")
check "the first confirmation opens the address's free window" "anchored|1" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_BYP_D1','$M1A_BYP_OWNER');")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$M1A_BYP_OWNER' and event='free.window_opened';")"
$DB -c "update memorials set status='archived' where id='$M1A_BYP_D1';" >/dev/null
M1A_BYP_D2=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$M1A_BYP_OWNER','intemporel','light');")
check "inside the window, an abandoned draft may be replaced" "created" "$(echo "$M1A_BYP_D2" | cut -d'|' -f1)"
M1A_BYP_D2=$(echo "$M1A_BYP_D2" | cut -d'|' -f2)
check "the replacement inherits the address's anchor: no new 15 days" "anchored|t" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_BYP_D2','$M1A_BYP_OWNER');")|$($DB -t -A -c "select (a.free_anchor_at = b.free_anchor_at and a.free_publish_until = b.free_publish_until and a.free_draft_until = b.free_draft_until) from memorials a, memorials b where a.id='$M1A_BYP_D1' and b.id='$M1A_BYP_D2';")"
check "the window is opened once per cycle" "1" "$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$M1A_BYP_OWNER' and event='free.window_opened';")"

m1a_age "$M1A_BYP_OWNER" '15 days'
$DB -c "update memorials set status='archived' where id='$M1A_BYP_D2';" >/dev/null
M1A_BYP_D3=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$M1A_BYP_OWNER','intemporel','light');")
check "after the 15 days (10-B2), the Builder is never blocked: a new draft is created" "created" "$(echo "$M1A_BYP_D3" | cut -d'|' -f1)"
M1A_BYP_D3=$(echo "$M1A_BYP_D3" | cut -d'|' -f2)
check "outside the window, it is anchored with NO free window and no new window is opened" "anchored_without_free_publication|1|t" \
  "$(svc "select outcome from anchor_free_memorial_v1('$M1A_BYP_D3','$M1A_BYP_OWNER');")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$M1A_BYP_OWNER' and event='free.window_opened';")|$($DB -t -A -c "select free_publish_until = free_anchor_at from memorials where id='$M1A_BYP_D3';")"
check "re-anchoring it does not open a window either" "already_anchored" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_BYP_D3','$M1A_BYP_OWNER');")"
m1a_ready "$M1A_BYP_D3" "m1a-bypass-3"
svc_expect_error "and it cannot be published for free" "$(m1a_publish_sql "$M1A_BYP_D3" "$M1A_BYP_OWNER" m1a-bypass-3)" "free publication window closed"
$DB -c "update memorials set status='archived' where id='$M1A_BYP_D3';" >/dev/null

m1a_age "$M1A_BYP_OWNER" '12 months'
M1A_BYP_D4=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$M1A_BYP_OWNER','intemporel','light');")
check "renewal: 12 months later, without free publication, a new draft may be created" "created" "$(echo "$M1A_BYP_D4" | cut -d'|' -f1)"
M1A_BYP_D4=$(echo "$M1A_BYP_D4" | cut -d'|' -f2)
check "renewal: the new confirmation opens a new window, now" "anchored|2|t" "$(svc "select outcome from anchor_free_memorial_v1('$M1A_BYP_D4','$M1A_BYP_OWNER');")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$M1A_BYP_OWNER' and event='free.window_opened';")|$($DB -t -A -c "select free_anchor_at > now() - interval '1 minute' from memorials where id='$M1A_BYP_D4';")"
m1a_ready "$M1A_BYP_D4" "m1a-bypass-4"
m1a_publish "$M1A_BYP_D4" "$M1A_BYP_OWNER" m1a-bypass-4 >/dev/null
check "renewal: the new cycle's free publication succeeds" "published" "$($DB -t -A -c "select status from memorials where id='$M1A_BYP_D4';")"

# A cycle older than 12 months does not reopen while the last free
# publication is younger than 12 months: never two free publications
# less than 12 months apart.
M1A_PUB_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-publisher@example.test') returning id;")
M1A_PUB_D1=$(svc "select memorial_id from create_free_memorial_v1('$M1A_PUB_OWNER','intemporel','light');")
svc "select outcome from anchor_free_memorial_v1('$M1A_PUB_D1','$M1A_PUB_OWNER');" >/dev/null
m1a_ready "$M1A_PUB_D1" "m1a-publisher-1"
m1a_publish "$M1A_PUB_D1" "$M1A_PUB_OWNER" m1a-publisher-1 >/dev/null
m1a_age "$M1A_PUB_OWNER" '12 months 1 day'
$DB -c "update memorial_access_events set created_at = created_at + interval '6 days' where owner_id='$M1A_PUB_OWNER' and event='free.first_published';" >/dev/null
M1A_PUB_D2=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$M1A_PUB_OWNER','intemporel','light');")
check "renewal waits until the last free publication is 12 months old (draft created, no free window)" "created|anchored_without_free_publication" \
  "$(echo "$M1A_PUB_D2" | cut -d'|' -f1)|$(svc "select outcome from anchor_free_memorial_v1('$(echo "$M1A_PUB_D2" | cut -d'|' -f2)','$M1A_PUB_OWNER');")"
M1A_PUB_D2=$(echo "$M1A_PUB_D2" | cut -d'|' -f2)
$DB -c "update memorial_access_events set created_at = created_at - interval '6 days' where owner_id='$M1A_PUB_OWNER' and event='free.first_published';" >/dev/null
check "then the SAME draft receives the new cycle's 15-day window (10-B2), its preparation unchanged" "free_window_opened|360|t" \
  "$(svc "select outcome from anchor_free_memorial_v1('$M1A_PUB_D2','$M1A_PUB_OWNER');")|$($DB -t -A -c "select round(extract(epoch from (free_publish_until - now())) / 3600) from memorials where id='$M1A_PUB_D2';")|$($DB -t -A -c "select free_draft_until = free_anchor_at + interval '1080 hours' from memorials where id='$M1A_PUB_D2';")"

# Concurrency: two drafts confirmed at the same instant open ONE window.
M1A_RACE2_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-race2@example.test') returning id;")
M1A_RACE2_A=$(m1a_avis_draft "$M1A_RACE2_OWNER")
M1A_RACE2_B=$(m1a_avis_draft "$M1A_RACE2_OWNER")
M1A_CONC_A="$PGDATA_DIR/concurrency-m1a-anchor"; mkdir -p "$M1A_CONC_A"
i=0
for mem in "$M1A_RACE2_A" "$M1A_RACE2_B"; do
  i=$((i + 1))
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from anchor_free_memorial_v1('$mem','$M1A_RACE2_OWNER');" >"$M1A_CONC_A/$i.out" 2>"$M1A_CONC_A/$i.err" || rc=$?
    echo "$rc" >"$M1A_CONC_A/$i.rc"
  ) &
done
wait
check "two simultaneous confirmations: both anchored, no error" "anchored anchored|0 0" "$(cat "$M1A_CONC_A"/1.out "$M1A_CONC_A"/2.out | grep -v '^$' | tr '\n' ' ' | sed 's/ $//')|$(cat "$M1A_CONC_A"/1.rc "$M1A_CONC_A"/2.rc | tr '\n' ' ' | sed 's/ $//')"
check "two simultaneous confirmations open exactly one window, shared" "1|1" "$($DB -t -A -c "select (select count(*) from memorial_access_events where owner_id='$M1A_RACE2_OWNER' and event='free.window_opened') || '|' || count(distinct free_anchor_at) from memorials where id in ('$M1A_RACE2_A','$M1A_RACE2_B');")"
check "10-B2: the shared window carries ONE recorded length (15 days), and both drafts end with it" "360|t" \
  "$($DB -t -A -c "select extract(epoch from max(window_length))::bigint / 3600 from memorial_access_events where owner_id='$M1A_RACE2_OWNER' and event='free.window_opened';")|$($DB -t -A -c "select bool_and(m.free_publish_until = e.created_at + e.window_length) from memorials m, memorial_access_events e where m.id in ('$M1A_RACE2_A','$M1A_RACE2_B') and e.owner_id = m.owner_id and e.event = 'free.window_opened';")"

# Owner = verified e-mail address.
expect_error "a second account cannot take the same e-mail address, whatever its case" \
  "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'M1A-Bypass@Example.TEST');"
check "no application role can change an owner's e-mail" "false|false|false" "$($DB -t -A -c "select has_column_privilege('anon','owners','email','UPDATE') || '|' || has_column_privilege('authenticated','owners','email','UPDATE') || '|' || has_column_privilege('service_role','owners','email','UPDATE');")"
check "even the database owner cannot change the e-mail of an owner with a free history (HD423)" "1" \
  "$($DB -c "update owners set email = 'm1a-bypass-new@example.test' where id='$M1A_BYP_OWNER';" 2>&1 | grep -c 'bound to its free access history' || true)"
M1A_PLAIN_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-plain@example.test') returning id;")
$DB -c "update owners set email = 'm1a-plain-2@example.test' where id='$M1A_PLAIN_OWNER';" >/dev/null
check "an owner without free history is unaffected" "m1a-plain-2@example.test" "$($DB -t -A -c "select email from owners where id='$M1A_PLAIN_OWNER';")"
check "the window helper is executable by no role" "false|false|false" "$($DB -t -A -c "select has_function_privilege('anon','public.free_access_window_v1(uuid,timestamptz)','EXECUTE') || '|' || has_function_privilege('authenticated','public.free_access_window_v1(uuid,timestamptz)','EXECUTE') || '|' || has_function_privilege('service_role','public.free_access_window_v1(uuid,timestamptz)','EXECUTE');")"

# --- G. Gallery in avis: preparation is free, the PUBLISHED copy holds six (QG 008) ---
M1A_GAL_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-gallery@example.test') returning id;")
M1A_GAL_MEM=$(svc "select memorial_id from create_free_memorial_v1('$M1A_GAL_OWNER','intemporel','light');")
m1a_reserve() {
  # $1 memorial, $2 owner -> media id or error
  local id
  id=$(svc "select gen_random_uuid();")
  svc "select id from reserve_memorial_media_upload_v1('$1','$2','$id','$1/$id/original.jpg','gallery','image/jpeg');"
}
M1A_GAL_OK=0
for n in 1 2 3 4 5 6 7 8 9 10 11 12 13; do
  if m1a_reserve "$M1A_GAL_MEM" "$M1A_GAL_OWNER" >/dev/null 2>&1; then M1A_GAL_OK=$((M1A_GAL_OK + 1)); fi
done
check "V8 §3.2: an avis draft may prepare more than six gallery photos (13 uploads accepted)" "13" "$M1A_GAL_OK"
M1A_DIRECT=$(svc "select gen_random_uuid();")
check "a direct service_role insert is not blocked either (no avis cap by default)" "1" \
  "$(svc "insert into media (id, memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status) values ('$M1A_DIRECT','$M1A_GAL_MEM','$M1A_GAL_OWNER','$M1A_GAL_MEM/$M1A_DIRECT/original.jpg','photo','image/jpeg','gallery','pending');" >/dev/null 2>&1 && echo 1 || echo 0)"
M1A_HERO=$(svc "select gen_random_uuid();")
check "the Hero photograph is reserved as before" "$M1A_HERO" "$(svc "select id from reserve_memorial_media_upload_v1('$M1A_GAL_MEM','$M1A_GAL_OWNER','$M1A_HERO','$M1A_GAL_MEM/$M1A_HERO/original.jpg','hero','image/jpeg');")"

# The optional storage cap (L09 / QG 017) still works when set in data.
$DB -c "update memorial_access_settings set avis_gallery_rows_cap = 14 where id;" >/dev/null
M1A_CAP=$(svc "select gen_random_uuid();")
svc_expect_error "with an avis cap set in data (14), the 15th gallery row is refused" \
  "select * from reserve_memorial_media_upload_v1('$M1A_GAL_MEM','$M1A_GAL_OWNER','$M1A_CAP','$M1A_GAL_MEM/$M1A_CAP/original.jpg','gallery','image/jpeg');" \
  "free gallery storage cap reached"

# Concurrency on that optional cap: two uploads for the last place.
$DB -c "update memorial_access_settings set avis_gallery_rows_cap = 6 where id;" >/dev/null
M1A_LAST_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-last@example.test') returning id;")
M1A_LAST_MEM=$(svc "select memorial_id from create_free_memorial_v1('$M1A_LAST_OWNER','intemporel','light');")
for n in 1 2 3 4 5; do m1a_reserve "$M1A_LAST_MEM" "$M1A_LAST_OWNER" >/dev/null; done
M1A_CONC_G="$PGDATA_DIR/concurrency-m1a-gallery"; mkdir -p "$M1A_CONC_G"
for i in 1 2; do
  (
    rc=0
    id=$(svc "select gen_random_uuid();")
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); select id from reserve_memorial_media_upload_v1('$M1A_LAST_MEM','$M1A_LAST_OWNER','$id','$M1A_LAST_MEM/$id/original.jpg','gallery','image/jpeg');" >"$M1A_CONC_G/$i.out" 2>"$M1A_CONC_G/$i.err" || rc=$?
    echo "$rc" >"$M1A_CONC_G/$i.rc"
  ) &
done
wait
check "optional cap under concurrency: exactly one of two uploads for the last place wins" "1" "$(cat "$M1A_CONC_G"/1.rc "$M1A_CONC_G"/2.rc | grep -c '^0$' || true)"
check "the memorial holds exactly the capped six gallery rows" "6" "$($DB -t -A -c "select count(*) from media where memorial_id='$M1A_LAST_MEM' and purpose='gallery';")"
$DB -c "update memorial_access_settings set avis_gallery_rows_cap = null where id;" >/dev/null

# The draft of an avis may reference more than six photos; the published copy may not.
M1A_SEVEN_ITEMS=$(for n in 1 2 3 4 5 6 7; do printf '{"mediaId":"%s"},' "$(svc "select gen_random_uuid();")"; done | sed 's/,$//')
$DB -c "update memorial_drafts set content='{\"gallery\":{\"items\":[$M1A_SEVEN_ITEMS]}}' where memorial_id='$M1A_GAL_MEM';" >/dev/null
check "an avis draft may reference seven gallery photos (preparation)" "7" "$($DB -t -A -c "select jsonb_array_length(content->'gallery'->'items') from memorial_drafts where memorial_id='$M1A_GAL_MEM';")"
$DB -c "update memorial_drafts set content='{\"gallery\":{\"items\":[$M1A_SEVEN_ITEMS]}}' where memorial_id='$M1A_COMPLETE_MEM';" >/dev/null
check "a complete draft is not limited to six" "7" "$($DB -t -A -c "select jsonb_array_length(content->'gallery'->'items') from memorial_drafts where memorial_id='$M1A_COMPLETE_MEM';")"

# F8. QG guarantee: an existing free draft stays editable until A+45,
# even once free publication ended at A+15 (10-B2) — the replacement draft too.
M1A_KEEP_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), 'm1a-keep@example.test') returning id;")
M1A_KEEP_D1=$(svc "select memorial_id from create_free_memorial_v1('$M1A_KEEP_OWNER','intemporel','light');")
svc "select outcome from anchor_free_memorial_v1('$M1A_KEEP_D1','$M1A_KEEP_OWNER');" >/dev/null
$DB -c "update memorials set status='archived' where id='$M1A_KEEP_D1';" >/dev/null
M1A_KEEP=$(svc "select memorial_id from create_free_memorial_v1('$M1A_KEEP_OWNER','intemporel','light');")
svc "select outcome from anchor_free_memorial_v1('$M1A_KEEP','$M1A_KEEP_OWNER');" >/dev/null
m1a_ready "$M1A_KEEP" "m1a-keep"
m1a_publish_current_sql() {
  # $1 memorial, $2 owner, $3 slug — publishes the draft as it stands now
  # (read as the database owner: service_role has no read on drafts)
  local rev content
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$1';")
  content=$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$1';")
  echo "select * from commit_memorial_publication_v1('$1','$2',$rev,'ready',null,'fr','intemporel','light','$3','$content');"
}
m1a_edit() {
  # $1 memorial, $2 owner, $3 text -> new revision
  svc "select revision from commit_memorial_draft_edit_v1('$1','$2',(select revision from memorial_drafts where memorial_id='$1'),'ready',null,'{\"hero\":{\"displayName\":\"Avis\",\"photo\":null},\"personWords\":{\"text\":\"$3\"}}','content.saved',array['content.personWords.text']);"
}
for age in '16 days' '28 days'; do
  m1a_age "$M1A_KEEP_OWNER" "$age"
  M1A_KEEP_T=$($DB -t -A -c "select round(extract(epoch from (now() - free_anchor_at)) / 86400) from memorials where id='$M1A_KEEP';")
  M1A_KEEP_REV=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$M1A_KEEP';")
  check "A+$M1A_KEEP_T: the replacement draft (inherited anchor) still saves its content" "$((M1A_KEEP_REV + 1))" "$(m1a_edit "$M1A_KEEP" "$M1A_KEEP_OWNER" "Jour $M1A_KEEP_T")"
  check "A+$M1A_KEEP_T: its configuration is still editable" "en" "$(svc "select commit_memorial_configuration_edit_v1('$M1A_KEEP','$M1A_KEEP_OWNER','ready',null,'language',(select language from memorials where id='$M1A_KEEP'),'en',array['configuration.language']);" >/dev/null; $DB -t -A -c "select language from memorials where id='$M1A_KEEP';")"
  $DB -c "update memorials set language='fr' where id='$M1A_KEEP';" >/dev/null
  check "A+$M1A_KEEP_T: a gallery photo can still be added" "1" "$(m1a_reserve "$M1A_KEEP" "$M1A_KEEP_OWNER" >/dev/null 2>&1 && echo 1 || echo 0)"
  check "A+$M1A_KEEP_T: the draft stays the owner's one active free draft (B6)" "free_draft_limit" "$(svc "select outcome from create_free_memorial_v1('$M1A_KEEP_OWNER','intemporel','light');")"
  svc_expect_error "A+$M1A_KEEP_T: only the free publication is closed" "$(m1a_publish_current_sql "$M1A_KEEP" "$M1A_KEEP_OWNER" m1a-keep)" "free publication window closed"
done
check "A+44: its deadlines are still the original ones (A+15, A+45)" "360|1080" "$($DB -t -A -c "select extract(epoch from (free_publish_until - free_anchor_at))::bigint / 3600 || '|' || extract(epoch from (free_draft_until - free_anchor_at))::bigint / 3600 from memorials where id='$M1A_KEEP';")"
check "A+44: the draft can still be upgraded to complete and published" "upgraded|published" "$(svc "select outcome from upgrade_memorial_access_v1('$M1A_KEEP','$M1A_KEEP_OWNER','direct_payment','pay-m1a-keep');")|$(svc "$(m1a_publish_current_sql "$M1A_KEEP" "$M1A_KEEP_OWNER" m1a-keep)" >/dev/null; $DB -t -A -c "select status from memorials where id='$M1A_KEEP';")"

# --- H. upgrade_memorial_access_v1: same memorial, nothing lost ---
M1A_UP_BEFORE=$($DB -t -A -c "select d.revision || '|' || md5(d.content::text) || '|' || coalesce(md5(s.content::text),'-') || '|' || m.status || '|' || coalesce(m.slug,'-') || '|' || (select count(*) from media where memorial_id=m.id) || '|' || m.first_published_at from memorials m join memorial_drafts d on d.memorial_id=m.id left join memorial_published_snapshots s on s.memorial_id=m.id where m.id='$M1A_FREE_MEM';")
svc_expect_error "an unknown upgrade source is refused" "select * from upgrade_memorial_access_v1('$M1A_FREE_MEM','$M1A_OWNER','gift','ref-1');" "invalid memorial upgrade request"
check "a foreign owner cannot upgrade" "refused" "$(svc "select outcome from upgrade_memorial_access_v1('$M1A_FREE_MEM','$M1A_OTHER','direct_payment','pay-m1a-1');")"
check "the free memorial is upgraded" "upgraded" "$(svc "select outcome from upgrade_memorial_access_v1('$M1A_FREE_MEM','$M1A_OWNER','direct_payment','pay-m1a-1');")"
check "the same memorial is now complete, with its change time" "complet|true" "$($DB -t -A -c "select access_level || '|' || (access_level_changed_at is not null) from memorials where id='$M1A_FREE_MEM';")"
check "the upgrade changes no content, copy, media, status, slug nor first date" "$M1A_UP_BEFORE" "$($DB -t -A -c "select d.revision || '|' || md5(d.content::text) || '|' || coalesce(md5(s.content::text),'-') || '|' || m.status || '|' || coalesce(m.slug,'-') || '|' || (select count(*) from media where memorial_id=m.id) || '|' || m.first_published_at from memorials m join memorial_drafts d on d.memorial_id=m.id left join memorial_published_snapshots s on s.memorial_id=m.id where m.id='$M1A_FREE_MEM';")"
check "replaying the same payment reference is idempotent" "already_complete" "$(svc "select outcome from upgrade_memorial_access_v1('$M1A_FREE_MEM','$M1A_OWNER','direct_payment','pay-m1a-1');")"
check "one payment reference upgrades one memorial only" "refused" "$(svc "select outcome from upgrade_memorial_access_v1('$M1A_GAL_MEM','$M1A_GAL_OWNER','direct_payment','pay-m1a-1');")"
check "the upgrade is journaled once, with its reference" "1|direct_payment|pay-m1a-1" "$($DB -t -A -c "select count(*) || '|' || max(source) || '|' || max(external_reference) from memorial_access_events where memorial_id='$M1A_FREE_MEM' and event='access.upgraded';")"
check "the gallery memorial is still limited until upgraded" "avis" "$($DB -t -A -c "select access_level from memorials where id='$M1A_GAL_MEM';")"
$DB -c "update memorial_access_settings set avis_gallery_rows_cap = 6 where id;" >/dev/null
check "after upgrade even an optional avis cap no longer applies" "upgraded|1" "$(svc "select outcome from upgrade_memorial_access_v1('$M1A_LAST_MEM','$M1A_LAST_OWNER','direct_payment','pay-m1a-2');")|$(m1a_reserve "$M1A_LAST_MEM" "$M1A_LAST_OWNER" >/dev/null 2>&1 && echo 1 || echo 0)"
$DB -c "update memorial_access_settings set avis_gallery_rows_cap = null where id;" >/dev/null

# --- I. M1-A preflight / postflight, same doctrine as Mission 030 ---
# QG 008: graded against $DB_M1A, the database stopped at M1-A.
# Both read-only. Against a database that already carries M1-A, the
# preflight must flag every "already applied" row; the postflight must
# report no ECHEC once the one right this section deliberately left
# without a level (the D12 refusal test above) is gone.
if $DB_M1A -f "$REPO_ROOT/supabase/verifications/m1a_preflight.sql" >/dev/null 2>"$PGDATA_DIR/preflight_error"; then
  echo "  [PASS] m1a_preflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] m1a_preflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/preflight_error")"
  FAIL=$((FAIL + 1))
fi
check "m1a_preflight.sql detects that M1-A is already applied (11 rows)" "11" \
  "$($DB_M1A -t -A -f "$REPO_ROOT/supabase/verifications/m1a_preflight.sql" 2>/dev/null | grep -c "ECHEC — .*M1-A" || true)"
check "m1a_preflight.sql finds its prerequisites" "0" \
  "$($DB_M1A -t -A -f "$REPO_ROOT/supabase/verifications/m1a_preflight.sql" 2>/dev/null | grep "^2\. prerequis" | grep -c "ECHEC" || true)"

check "m1a_postflight.sql flags a right without a level" "1" \
  "$($DB_M1A -t -A -c "begin;" -c "alter table entitlements alter column access_level drop not null;" -c "insert into entitlements (source, offer_id) values ('direct','intemporel');" -f "$REPO_ROOT/supabase/verifications/m1a_postflight.sql" -c "rollback;" 2>/dev/null | grep "droits sans niveau" | grep -c "ECHEC" || true)"
if $DB_M1A -f "$REPO_ROOT/supabase/verifications/m1a_postflight.sql" >/dev/null 2>"$PGDATA_DIR/postflight_error"; then
  echo "  [PASS] m1a_postflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] m1a_postflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/postflight_error")"
  FAIL=$((FAIL + 1))
fi
M1A_POSTFLIGHT=$($DB_M1A -t -A -f "$REPO_ROOT/supabase/verifications/m1a_postflight.sql" 2>/dev/null)
check "m1a_postflight.sql reports zero ECHEC against these migrations" "0" "$(echo "$M1A_POSTFLIGHT" | grep -c "ECHEC" || true)"
check "m1a_postflight.sql grades every expected control (42 OK)" "42" "$(echo "$M1A_POSTFLIGHT" | grep -c "|OK$" || true)"
# Negative proofs, each rolled back: the postflight must turn red.
check "m1a_postflight.sql turns red if the updated_at trigger stays suspended" "1" \
  "$($DB_M1A -t -A -c "begin;" -c "alter table memorials disable trigger memorials_set_updated_at;" -f "$REPO_ROOT/supabase/verifications/m1a_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
check "m1a_postflight.sql turns red on a client grant on the journal" "1" \
  "$($DB_M1A -t -A -c "begin;" -c "grant select on memorial_access_events to authenticated;" -f "$REPO_ROOT/supabase/verifications/m1a_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
check "m1a_postflight.sql turns red on a changed duration" "1" \
  "$($DB_M1A -t -A -c "begin;" -c "update memorial_access_settings set free_publish_window = interval '7 days 23 hours 59 minutes';" -f "$REPO_ROOT/supabase/verifications/m1a_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"

# Correctif 1's complementary postflight, same doctrine.
if $DB_M1A -f "$REPO_ROOT/supabase/verifications/m1a_correctif1_postflight.sql" >/dev/null 2>"$PGDATA_DIR/postflight_error"; then
  echo "  [PASS] m1a_correctif1_postflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] m1a_correctif1_postflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/postflight_error")"
  FAIL=$((FAIL + 1))
fi
M1A_C1_POSTFLIGHT=$($DB_M1A -t -A -f "$REPO_ROOT/supabase/verifications/m1a_correctif1_postflight.sql" 2>/dev/null)
check "m1a_correctif1_postflight.sql reports zero ECHEC" "0" "$(echo "$M1A_C1_POSTFLIGHT" | grep -c "ECHEC" || true)"
check "m1a_correctif1_postflight.sql grades every expected control (12 OK)" "12" "$(echo "$M1A_C1_POSTFLIGHT" | grep -c "|OK$" || true)"
check "m1a_correctif1_postflight.sql turns red on a grant of the window helper" "1" \
  "$($DB_M1A -t -A -c "begin;" -c "grant execute on function free_access_window_v1(uuid,timestamptz) to service_role;" -f "$REPO_ROOT/supabase/verifications/m1a_correctif1_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
check "m1a_correctif1_postflight.sql turns red if the initial anchor function is back" "1" \
  "$($DB_M1A -t -A -c "begin;" -c "create or replace function anchor_free_memorial_v1(p_memorial_id uuid, p_owner_id uuid) returns table (outcome text, free_anchor_at timestamptz, free_publish_until timestamptz, free_draft_until timestamptz) language sql security definer set search_path = '' as \$\$ select 'refused'::text, null::timestamptz, null::timestamptz, null::timestamptz \$\$;" -f "$REPO_ROOT/supabase/verifications/m1a_correctif1_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"

# Correctif 2's complementary postflight.
if $DB_M1A -f "$REPO_ROOT/supabase/verifications/m1a_correctif2_postflight.sql" >/dev/null 2>"$PGDATA_DIR/postflight_error"; then
  echo "  [PASS] m1a_correctif2_postflight.sql parses and executes"
  PASS=$((PASS + 1))
else
  echo "  [FAIL] m1a_correctif2_postflight.sql failed: $(tr '\n' ' ' <"$PGDATA_DIR/postflight_error")"
  FAIL=$((FAIL + 1))
fi
M1A_C2_POSTFLIGHT=$($DB_M1A -t -A -f "$REPO_ROOT/supabase/verifications/m1a_correctif2_postflight.sql" 2>/dev/null)
check "m1a_correctif2_postflight.sql reports 2 OK, zero ECHEC" "2|0" "$(echo "$M1A_C2_POSTFLIGHT" | grep -c "|OK$" || true)|$(echo "$M1A_C2_POSTFLIGHT" | grep -c "ECHEC" || true)"
check "m1a_correctif2_postflight.sql turns red if the level becomes optional again" "1" \
  "$($DB_M1A -t -A -c "begin;" -c "alter table entitlements alter column access_level drop not null;" -f "$REPO_ROOT/supabase/verifications/m1a_correctif2_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"

echo ""
# =====================================================================
# QG 008 — Lot 1 : droits gratuit / complet alignés sur la V8
# =====================================================================
# Time is simulated only by moving an owner's stored history back
# (m1a_age), in this throwaway database: no clock is faked and no
# function is changed for testing.
echo ""
echo "== QG 008 Lot 1: free / complete rights aligned on V8 =="

q8_owner() {
  $DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), '$1@example.test') returning id;"
}
q8_draft() {
  svc "select memorial_id from create_free_memorial_v1('$1','intemporel','light');"
}
q8_anchor() {
  svc "select outcome from anchor_free_memorial_v1('$1','$2');"
}
q8_ready() {
  # $1 memorial, $2 slug, $3 draft content (JSON)
  $DB -c "update memorials set language='fr', slug='$2', status='ready' where id='$1'; update memorial_drafts set content='$3' where memorial_id='$1';" >/dev/null
}
q8_v2_sql() {
  # $1 memorial, $2 owner, $3 slug, $4 expected level, $5 published content (JSON)
  local rev content
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$1';")
  content=$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$1';")
  echo "select * from commit_memorial_publication_v2('$1','$2',$rev,'ready',null,'fr','intemporel','light','$3','$4','$content','$5');"
}
q8_status() {
  $DB -t -A -c "select status from memorials where id='$1';"
}
q8_published_count() {
  $DB -t -A -c "select count(*) from memorial_access_events where owner_id='$1' and event='free.first_published';"
}
Q8_HERO='{"hero":{"displayName":"Avis","photo":null}}'
ADMIN_Q8=$($DB -t -A -c "select gen_random_uuid();")

# --- Q1. J15 (10-B2; J10 under V8): the free publication window, at its exact boundary ---
Q8_J10A_OWNER=$(q8_owner q8-j10-before)
Q8_J10A=$(q8_draft "$Q8_J10A_OWNER"); q8_anchor "$Q8_J10A" "$Q8_J10A_OWNER" >/dev/null
q8_ready "$Q8_J10A" q8-j10-before "$Q8_HERO"
m1a_age "$Q8_J10A_OWNER" '359 hours 59 minutes'
svc "$(q8_v2_sql "$Q8_J10A" "$Q8_J10A_OWNER" q8-j10-before avis "$Q8_HERO")" >/dev/null
check "J15 - 1 min: the free publication succeeds" "published" "$(q8_status "$Q8_J10A")"

Q8_J10B_OWNER=$(q8_owner q8-j10-at)
Q8_J10B=$(q8_draft "$Q8_J10B_OWNER"); q8_anchor "$Q8_J10B" "$Q8_J10B_OWNER" >/dev/null
q8_ready "$Q8_J10B" q8-j10-at "$Q8_HERO"
m1a_age "$Q8_J10B_OWNER" '360 hours'
svc_expect_error "J15 exactly: the free publication is refused by the server" \
  "$(q8_v2_sql "$Q8_J10B" "$Q8_J10B_OWNER" q8-j10-at avis "$Q8_HERO")" "free publication window closed"
check "J15: the refusal leaves the draft unpublished and consumes no quota" "ready|0|0" \
  "$(q8_status "$Q8_J10B")|$(q8_published_count "$Q8_J10B_OWNER")|$($DB -t -A -c "select count(*) from memorial_published_snapshots where memorial_id='$Q8_J10B';")"
Q8_J10B_REV=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$Q8_J10B';")
check "J15: the draft itself is still saved after the window (45-day preparation)" "$((Q8_J10B_REV + 1))" \
  "$(m1a_edit "$Q8_J10B" "$Q8_J10B_OWNER" "Apres J10")"
check "J15: the complete offer remains reachable on the same draft" "upgraded" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$Q8_J10B','$Q8_J10B_OWNER','direct_payment','pay-q8-j10');")"

# --- Q2. J45: preparation, recovery, and no reset by a new draft ---
Q8_J45_OWNER=$(q8_owner q8-j45)
Q8_J45=$(q8_draft "$Q8_J45_OWNER"); q8_anchor "$Q8_J45" "$Q8_J45_OWNER" >/dev/null
check "J45: preparation ends 1080 h after the anchor, recovery 168 h later" "1080|168" \
  "$($DB -t -A -c "select extract(epoch from (free_draft_until - free_anchor_at))::bigint / 3600 || '|' || extract(epoch from (free_draft_recovery_until - free_draft_until))::bigint / 3600 from memorials where id='$Q8_J45';")"
m1a_age "$Q8_J45_OWNER" '1079 hours 59 minutes'
check "J45 - 1 min: the draft is still the owner's one active free draft" "free_draft_limit" \
  "$(svc "select outcome from create_free_memorial_v1('$Q8_J45_OWNER','intemporel','light');")"
m1a_age "$Q8_J45_OWNER" '1 minute'
check "J45: preparation over, recovery still open, never published" "true|true|true" \
  "$($DB -t -A -c "select (now() >= free_draft_until) || '|' || (now() < free_draft_recovery_until) || '|' || (first_published_at is null) from memorials where id='$Q8_J45';")"
Q8_J45_NEW=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$Q8_J45_OWNER','intemporel','light');")
check "J45: a new draft is created (Builder never blocked) but reopens no free window (no reset)" "created|anchored_without_free_publication|1" \
  "$(echo "$Q8_J45_NEW" | cut -d'|' -f1)|$(svc "select outcome from anchor_free_memorial_v1('$(echo "$Q8_J45_NEW" | cut -d'|' -f2)','$Q8_J45_OWNER');")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$Q8_J45_OWNER' and event='free.window_opened';")"
$DB -c "update memorials set status='archived' where id='$(echo "$Q8_J45_NEW" | cut -d'|' -f2)';" >/dev/null
check "J45: and no quota was consumed by the unpublished draft" "0" "$(q8_published_count "$Q8_J45_OWNER")"
m1a_age "$Q8_J45_OWNER" '168 hours'
check "J52: the recovery period is over (deadline recorded, no rule invented)" "t" \
  "$($DB -t -A -c "select now() >= free_draft_recovery_until from memorials where id='$Q8_J45';")"
Q8_REC_BEFORE=$($DB -t -A -c "select free_draft_recovery_until from memorials where id='$Q8_J45';")
$DB -c "update memorials set language='es' where id='$Q8_J45';" >/dev/null
check "the recovery deadline is derived: an unrelated update never moves it" "$Q8_REC_BEFORE" \
  "$($DB -t -A -c "select free_draft_recovery_until from memorials where id='$Q8_J45';")"
expect_error "the recovery deadline cannot contradict the preparation deadline" \
  "alter table memorials disable trigger memorials_derive_free_recovery; update memorials set free_draft_recovery_until = free_draft_until where id='$Q8_J45';"
$DB -c "alter table memorials enable trigger memorials_derive_free_recovery;" >/dev/null

# Replacing a draft inside the window inherits everything, recovery included.
Q8_REPL_OWNER=$(q8_owner q8-replace)
Q8_REPL_1=$(q8_draft "$Q8_REPL_OWNER"); q8_anchor "$Q8_REPL_1" "$Q8_REPL_OWNER" >/dev/null
m1a_age "$Q8_REPL_OWNER" '5 days'
$DB -c "update memorials set status='archived' where id='$Q8_REPL_1';" >/dev/null
Q8_REPL_2=$(q8_draft "$Q8_REPL_OWNER"); q8_anchor "$Q8_REPL_2" "$Q8_REPL_OWNER" >/dev/null
check "a replacement draft at J5 keeps the original J10 / J45 / J52 deadlines" "t" \
  "$($DB -t -A -c "select a.free_anchor_at = b.free_anchor_at and a.free_publish_until = b.free_publish_until and a.free_draft_until = b.free_draft_until and a.free_draft_recovery_until = b.free_draft_recovery_until from memorials a, memorials b where a.id='$Q8_REPL_1' and b.id='$Q8_REPL_2';")"
check "the replacement did not consume the quota" "0" "$(q8_published_count "$Q8_REPL_OWNER")"

# --- Q3. 45 days of public visibility, then 7 days of recovery ---
Q8_PUB_OWNER=$(q8_owner q8-public)
Q8_PUB=$(q8_draft "$Q8_PUB_OWNER"); q8_anchor "$Q8_PUB" "$Q8_PUB_OWNER" >/dev/null
q8_ready "$Q8_PUB" q8-public "$Q8_HERO"
svc "$(q8_v2_sql "$Q8_PUB" "$Q8_PUB_OWNER" q8-public avis "$Q8_HERO")" >/dev/null
$DB -c "update memorials set enabled_sections = array['condolences','testimonials'] where id='$Q8_PUB'; insert into symbolic_offering_eligibility (memorial_id) values ('$Q8_PUB') on conflict (memorial_id) do nothing;" >/dev/null
q8_anon_state() {
  $DB -t -A -c "set role anon; select count(*) || '|' || coalesce(max(status), '-') from public_memorial_publication_state('$1');"
}
q8_anon_msg() {
  $DB -t -A -c "set role anon; select public_memorial_message_allowed_v1('$1','$2');"
}
check "published avis: public for the visitor" "1|published" "$(q8_anon_state "$Q8_PUB")"
check "avis: short condolences allowed once the family enabled them" "t" "$(q8_anon_msg "$Q8_PUB" condolence)"
check "avis: enriched contributions refused even if enabled (complete only)" "f|f" "$(q8_anon_msg "$Q8_PUB" testimonial)|$(q8_anon_msg "$Q8_PUB" memory_message)"
check "avis: symbolic gestures are accepted (V8 §6, free and complete)" "recorded" \
  "$(svc "select outcome from record_symbolic_offering_v1('q8-public','bougie',gen_random_uuid());")"
check "visibility is 45 days from the effective publication, private keeping 45 days after (10-B2)" "1080|1080" \
  "$($DB -t -A -c "select extract(epoch from (free_public_until - first_published_at))::bigint / 3600 || '|' || extract(epoch from (free_private_until - free_public_until))::bigint / 3600 from memorials where id='$Q8_PUB';")"
as_anon "insert into messages (memorial_id, message_type, author_name, content, visible) values ('$Q8_PUB','condolence','Un proche','Pensees.', true);" >/dev/null 2>&1 || true
as_anon "insert into messages (memorial_id, message_type, author_name, content) values ('$Q8_PUB','testimonial','Un proche','Souvenir.');" >/dev/null 2>&1 || true
as_anon "insert into messages (memorial_id, message_type, author_name, content) values ('$Q8_PUB','condolence','Un proche','Pensees.');" >/dev/null 2>&1 || true
check "avis: a condolence is stored unpublished; a self-published one and a contribution are refused" "1|condolence|false" \
  "$($DB -t -A -c "select count(*) || '|' || max(message_type) || '|' || bool_or(visible) from messages where memorial_id='$Q8_PUB';")"
m1a_age "$Q8_PUB_OWNER" '1079 hours 59 minutes'
check "J45 - 1 min after publication: still public" "1|published" "$(q8_anon_state "$Q8_PUB")"
m1a_age "$Q8_PUB_OWNER" '1 minute'
check "J45 after publication: no longer public" "0|-" "$(q8_anon_state "$Q8_PUB")"
check "J45: no condolence can be submitted any more" "f" "$(q8_anon_msg "$Q8_PUB" condolence)"
as_anon "insert into messages (memorial_id, message_type, author_name, content) values ('$Q8_PUB','condolence','Un proche','Trop tard.');" >/dev/null 2>&1 || true
check "J45: the visitor's insert is refused by the policy itself" "1" "$($DB -t -A -c "select count(*) from messages where memorial_id='$Q8_PUB';")"
check "J45: no gesture is accepted any more" "refused" \
  "$(svc "select outcome from record_symbolic_offering_v1('q8-public','lys',gen_random_uuid());")"
check "J45: the memorial, its copy and its gestures are kept (recovery window open)" "published|1|1|t" \
  "$(q8_status "$Q8_PUB")|$($DB -t -A -c "select count(*) from memorial_published_snapshots where memorial_id='$Q8_PUB';")|$($DB -t -A -c "select count(*) from symbolic_offerings where memorial_id='$Q8_PUB';")|$($DB -t -A -c "select now() < free_private_until from memorials where id='$Q8_PUB';")"
check "messages are moderated by default (visible = false)" "false" \
  "$($DB -t -A -c "select pg_get_expr(adbin, adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum where d.adrelid = 'public.messages'::regclass and a.attname = 'visible';")"
# (messages privileges are asserted by the Mission 013C section, before
# this script's own TEST-ONLY grants; the postflight re-checks them.)
check "the message policy demands an unpublished (moderated) message" "1" \
  "$($DB -t -A -c "select count(*) from pg_policies where tablename='messages' and policyname='messages_insert_public' and with_check like '%visible = false%';")"

# --- Q4. The quota: consumed only by a successful free publication ---
Q8_QUOTA_OWNER=$(q8_owner q8-quota)
Q8_QUOTA=$(q8_draft "$Q8_QUOTA_OWNER"); q8_anchor "$Q8_QUOTA" "$Q8_QUOTA_OWNER" >/dev/null
q8_ready "$Q8_QUOTA" q8-quota '{"hero":{"displayName":"Avis","photo":null},"video":{"items":[]}}'
svc_expect_error "a refused publication (premium content) ..." \
  "$(m1a_publish_current_sql "$Q8_QUOTA" "$Q8_QUOTA_OWNER" q8-quota)" "free publication cannot include video"
check "... consumes no quota" "0" "$(q8_published_count "$Q8_QUOTA_OWNER")"
q8_ready "$Q8_QUOTA" q8-quota "$Q8_HERO"
svc "$(q8_v2_sql "$Q8_QUOTA" "$Q8_QUOTA_OWNER" q8-quota avis "$Q8_HERO")" >/dev/null
check "a successful free publication consumes the quota exactly once" "published|1" "$(q8_status "$Q8_QUOTA")|$(q8_published_count "$Q8_QUOTA_OWNER")"
m1a_age "$Q8_QUOTA_OWNER" '11 months 29 days'
Q8_QUOTA_EARLY=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$Q8_QUOTA_OWNER','intemporel','light');")
check "12 months - 1 day: a draft can be prepared, but without free publication" "created|anchored_without_free_publication" \
  "$(echo "$Q8_QUOTA_EARLY" | cut -d'|' -f1)|$(svc "select outcome from anchor_free_memorial_v1('$(echo "$Q8_QUOTA_EARLY" | cut -d'|' -f2)','$Q8_QUOTA_OWNER');")"
$DB -c "update memorials set status='archived' where id='$(echo "$Q8_QUOTA_EARLY" | cut -d'|' -f2)';" >/dev/null
m1a_age "$Q8_QUOTA_OWNER" '2 days'
Q8_QUOTA_2=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$Q8_QUOTA_OWNER','intemporel','light');")
check "12 months + 1 day (rolling): a new free draft is possible" "created" "$(echo "$Q8_QUOTA_2" | cut -d'|' -f1)"
check "and it opens a fresh 15-day window (10-B2)" "anchored|360" \
  "$(q8_anchor "$(echo "$Q8_QUOTA_2" | cut -d'|' -f2)" "$Q8_QUOTA_OWNER")|$($DB -t -A -c "select extract(epoch from (free_publish_until - free_anchor_at))::bigint / 3600 from memorials where id='$(echo "$Q8_QUOTA_2" | cut -d'|' -f2)' and free_anchor_at > now() - interval '1 minute';")"

# --- Q5. Premium content can be prepared, never published for free ---
Q8_PREM_OWNER=$(q8_owner q8-premium)
Q8_PREM=$(q8_draft "$Q8_PREM_OWNER"); q8_anchor "$Q8_PREM" "$Q8_PREM_OWNER" >/dev/null
Q8_IDS=""; for n in 1 2 3 4 5 6 7 8; do Q8_IDS="$Q8_IDS $(svc "select gen_random_uuid();")"; done
q8_items() { for id in "$@"; do printf '{"mediaId":"%s"},' "$id"; done | sed 's/,$//'; }
Q8_ALL8=$(q8_items $Q8_IDS)
Q8_FIRST6=$(q8_items $(echo $Q8_IDS | cut -d' ' -f1-6))
Q8_FIRST7=$(q8_items $(echo $Q8_IDS | cut -d' ' -f1-7))
Q8_PREM_DRAFT="{\"hero\":{\"displayName\":\"Avis\",\"photo\":null},\"gallery\":{\"items\":[$Q8_ALL8]},\"video\":{\"items\":[{\"url\":\"https://vimeo.com/1\"}]},\"testimonials\":{\"enabled\":true}}"
q8_ready "$Q8_PREM" q8-premium "$Q8_PREM_DRAFT"
check "the avis draft holds prepared premium content (8 photos, video, contributions)" "8|true|true" \
  "$($DB -t -A -c "select jsonb_array_length(content->'gallery'->'items') || '|' || (content ? 'video') || '|' || (content ? 'testimonials') from memorial_drafts where memorial_id='$Q8_PREM';")"
svc_expect_error "v1 cannot publish the raw draft of an avis (video)" \
  "$(m1a_publish_current_sql "$Q8_PREM" "$Q8_PREM_OWNER" q8-premium)" "free publication cannot include"
svc_expect_error "v2 refuses premium sections in a free copy" \
  "$(q8_v2_sql "$Q8_PREM" "$Q8_PREM_OWNER" q8-premium avis "$Q8_PREM_DRAFT")" "free publication cannot include"
svc_expect_error "v2 refuses a seventh published photograph" \
  "$(q8_v2_sql "$Q8_PREM" "$Q8_PREM_OWNER" q8-premium avis "{\"hero\":{\"displayName\":\"Avis\",\"photo\":null},\"gallery\":{\"items\":[$Q8_FIRST7]}}")" "free gallery limit reached"
svc_expect_error "v2 refuses a published photograph absent from the draft" \
  "$(q8_v2_sql "$Q8_PREM" "$Q8_PREM_OWNER" q8-premium avis "{\"gallery\":{\"items\":[{\"mediaId\":\"$(svc "select gen_random_uuid();")\"}]}}")" "must come from the draft"
svc_expect_error "v2 refuses a projection computed for another access level" \
  "$(q8_v2_sql "$Q8_PREM" "$Q8_PREM_OWNER" q8-premium complet "$Q8_PREM_DRAFT")" "memorial access level changed"
check "none of these refusals published or consumed anything" "ready|0|0" \
  "$(q8_status "$Q8_PREM")|$(q8_published_count "$Q8_PREM_OWNER")|$($DB -t -A -c "select count(*) from memorial_published_snapshots where memorial_id='$Q8_PREM';")"
Q8_PREM_PUBLIC="{\"hero\":{\"displayName\":\"Avis\",\"photo\":null},\"gallery\":{\"items\":[$Q8_FIRST6]}}"
svc "$(q8_v2_sql "$Q8_PREM" "$Q8_PREM_OWNER" q8-premium avis "$Q8_PREM_PUBLIC")" >/dev/null
check "the server projection (6 chosen photos, no premium) is published" "published|gallery,hero|6" \
  "$(q8_status "$Q8_PREM")|$($DB -t -A -c "select string_agg(k, ',' order by k) from memorial_published_snapshots s, jsonb_object_keys(s.content) k where s.memorial_id='$Q8_PREM';")|$($DB -t -A -c "select jsonb_array_length(content->'gallery'->'items') from memorial_published_snapshots where memorial_id='$Q8_PREM';")"
check "the private draft keeps everything that was prepared" "8|true|true" \
  "$($DB -t -A -c "select jsonb_array_length(content->'gallery'->'items') || '|' || (content ? 'video') || '|' || (content ? 'testimonials') from memorial_drafts where memorial_id='$Q8_PREM';")"
expect_error "even the database owner cannot slip a video into a free copy afterwards" \
  "update memorial_published_snapshots set content = content || '{\"video\":{\"items\":[]}}' where memorial_id='$Q8_PREM';"
expect_error "nor a seventh photograph" \
  "update memorial_published_snapshots set content = jsonb_set(content, '{gallery,items}', '[$Q8_FIRST7]') where memorial_id='$Q8_PREM';"
check "after the upgrade, the same memorial can publish its prepared premium content" "upgraded|published|t" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$Q8_PREM','$Q8_PREM_OWNER','direct_payment','pay-q8-prem');")|$($DB -c "update memorials set status='editing' where id='$Q8_PREM';" >/dev/null; rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$Q8_PREM';"); fp=$($DB -t -A -c "select first_published_at from memorials where id='$Q8_PREM';"); svc "select 1 from commit_memorial_publication_v2('$Q8_PREM','$Q8_PREM_OWNER',$rev,'editing','$fp','fr','intemporel','light','q8-premium','complet','$Q8_PREM_DRAFT','$Q8_PREM_DRAFT');" >/dev/null; q8_status "$Q8_PREM")|$($DB -t -A -c "select content ? 'video' from memorial_published_snapshots where memorial_id='$Q8_PREM';")"

# --- Q6. Etsy and complete rights are untouched ---
Q8_ETSY_OWNER=$(q8_owner q8-etsy)
Q8_ETSY_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, external_order_id) values ('complet','etsy','intemporel','q8-etsy-order') returning id;")
Q8_ETSY=$(svc "select memorial_id from redeem_entitlement('$Q8_ETSY_ENT','$Q8_ETSY_OWNER','person','intemporel','light');")
q8_ready "$Q8_ETSY" q8-etsy "$Q8_PREM_DRAFT"
svc "$(q8_v2_sql "$Q8_ETSY" "$Q8_ETSY_OWNER" q8-etsy complet "$Q8_PREM_DRAFT")" >/dev/null
check "Etsy (complet): full content with video and 8 photos is published" "published|true|8" \
  "$(q8_status "$Q8_ETSY")|$($DB -t -A -c "select (content ? 'video') || '|' || jsonb_array_length(content->'gallery'->'items') from memorial_published_snapshots where memorial_id='$Q8_ETSY';")"
check "Etsy: no free deadline, no free event, no quota" "t|0" \
  "$($DB -t -A -c "select (free_anchor_at is null and free_public_until is null and free_draft_recovery_until is null) from memorials where id='$Q8_ETSY';")|$($DB -t -A -c "select count(*) from memorial_access_events where memorial_id='$Q8_ETSY';")"
$DB -c "update memorials set enabled_sections = array['testimonials'] where id='$Q8_ETSY';" >/dev/null
check "Etsy: public without a 45-day bound, enriched contributions allowed when enabled" "1|published|t" \
  "$(q8_anon_state "$Q8_ETSY")|$(q8_anon_msg "$Q8_ETSY" testimonial)"
check "Etsy: an owner with an Etsy memorial keeps a full free right of their own" "created" \
  "$(svc "select outcome from create_free_memorial_v1('$Q8_ETSY_OWNER','intemporel','light');")"

# --- Q7. Administrative waiver (one extra free publication, traced) ---
q8_grant() {
  svc "select outcome from grant_free_publication_waiver_v1('$1','$ADMIN_Q8','$2','Deuxieme deces dans la famille');"
}
svc_expect_error "a waiver needs an administrator, a reference and a reason" \
  "select * from grant_free_publication_waiver_v1('$Q8_QUOTA_OWNER',null,'ref','motif');" "invalid free publication waiver request"
check "a waiver for an unknown owner is refused" "refused" "$(q8_grant "$(svc "select gen_random_uuid();")" q8-w-unknown)"

# W1. Quota already consumed: the waiver allows one more, with a new window.
Q8_W_OWNER=$(q8_owner q8-waiver)
Q8_W1=$(q8_draft "$Q8_W_OWNER"); q8_anchor "$Q8_W1" "$Q8_W_OWNER" >/dev/null
q8_ready "$Q8_W1" q8-waiver-1 "$Q8_HERO"
svc "$(q8_v2_sql "$Q8_W1" "$Q8_W_OWNER" q8-waiver-1 avis "$Q8_HERO")" >/dev/null
m1a_age "$Q8_W_OWNER" '60 days'
Q8_W2=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$Q8_W_OWNER','intemporel','light');")
check "W1: without a waiver, a draft is created but anchored without free publication" "created|anchored_without_free_publication" \
  "$(echo "$Q8_W2" | cut -d'|' -f1)|$(svc "select outcome from anchor_free_memorial_v1('$(echo "$Q8_W2" | cut -d'|' -f2)','$Q8_W_OWNER');")"
Q8_W2=$(echo "$Q8_W2" | cut -d'|' -f2)
check "W1: the waiver is granted" "granted" "$(q8_grant "$Q8_W_OWNER" q8-w-ref-1)"
check "W1: granting is idempotent on its reference" "already_granted" "$(q8_grant "$Q8_W_OWNER" q8-w-ref-1)"
check "W1: one active waiver per address" "active_waiver_exists" "$(q8_grant "$Q8_W_OWNER" q8-w-ref-2)"
check "W1: a reference cannot serve two addresses" "reference_conflict" "$(q8_grant "$Q8_QUOTA_OWNER" q8-w-ref-1)"
check "W1: the grant is audited once, without personal data" "1|free_publication_waiver.granted|owner" \
  "$($DB -t -A -c "select count(*) || '|' || max(action) || '|' || max(target_type) from admin_audit_events where target_id='$Q8_W_OWNER';")"
check "W1: with the waiver, the SAME draft receives a new 15-day window (10-B2), now" "free_window_opened|360" \
  "$(q8_anchor "$Q8_W2" "$Q8_W_OWNER")|$($DB -t -A -c "select round(extract(epoch from (free_publish_until - now())) / 3600) from memorials where id='$Q8_W2';")"
check "W1: anchoring does not consume the waiver" "true|false" \
  "$($DB -t -A -c "select (window_opened_at is not null) || '|' || (consumed_at is not null) from free_publication_waivers where reference='q8-w-ref-1';")"
q8_ready "$Q8_W2" q8-waiver-2 "$Q8_HERO"
svc "$(q8_v2_sql "$Q8_W2" "$Q8_W_OWNER" q8-waiver-2 avis "$Q8_HERO")" >/dev/null
check "W1: the second free publication succeeds and consumes the waiver" "published|true|$Q8_W2" \
  "$(q8_status "$Q8_W2")|$($DB -t -A -c "select (consumed_at is not null) || '|' || consumed_memorial_id from free_publication_waivers where reference='q8-w-ref-1';")"
check "W1: the use is journaled once, with the waiver as its unique reference" "1|admin_waiver" \
  "$($DB -t -A -c "select count(*) || '|' || max(source) from memorial_access_events where owner_id='$Q8_W_OWNER' and event='free.waiver_used';")"
Q8_W3=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$Q8_W_OWNER','intemporel','light');")
check "W1: once used, the address is limited again (draft yes, free publication no)" "created|anchored_without_free_publication" \
  "$(echo "$Q8_W3" | cut -d'|' -f1)|$(svc "select outcome from anchor_free_memorial_v1('$(echo "$Q8_W3" | cut -d'|' -f2)','$Q8_W_OWNER');")"

# W2. Window closed without publication: the waiver reopens one window.
Q8_V_OWNER=$(q8_owner q8-waiver-window)
Q8_V1=$(q8_draft "$Q8_V_OWNER"); q8_anchor "$Q8_V1" "$Q8_V_OWNER" >/dev/null
m1a_age "$Q8_V_OWNER" '20 days'
$DB -c "update memorials set status='archived' where id='$Q8_V1';" >/dev/null
Q8_V2=$(q8_draft "$Q8_V_OWNER")
check "W2: the closed window is not reopened by a new draft" "anchored_without_free_publication|1" \
  "$(q8_anchor "$Q8_V2" "$Q8_V_OWNER")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$Q8_V_OWNER' and event='free.window_opened';")"
q8_grant "$Q8_V_OWNER" q8-v-ref >/dev/null
check "W2: the waiver opens one window on that same draft" "free_window_opened" "$(q8_anchor "$Q8_V2" "$Q8_V_OWNER")"
q8_ready "$Q8_V2" q8-waiver-window "$Q8_HERO"
svc "$(q8_v2_sql "$Q8_V2" "$Q8_V_OWNER" q8-waiver-window avis "$Q8_HERO")" >/dev/null
check "W2: published within the waiver's window; the waiver is consumed" "published|t" \
  "$(q8_status "$Q8_V2")|$($DB -t -A -c "select consumed_at is not null from free_publication_waivers where reference='q8-v-ref';")"

# W3. Revocation.
Q8_R_OWNER=$(q8_owner q8-waiver-revoke)
Q8_R1=$(q8_draft "$Q8_R_OWNER"); q8_anchor "$Q8_R1" "$Q8_R_OWNER" >/dev/null
q8_ready "$Q8_R1" q8-revoke-1 "$Q8_HERO"
svc "$(q8_v2_sql "$Q8_R1" "$Q8_R_OWNER" q8-revoke-1 avis "$Q8_HERO")" >/dev/null
q8_grant "$Q8_R_OWNER" q8-r-ref >/dev/null
Q8_R_WAIVER=$($DB -t -A -c "select id from free_publication_waivers where reference='q8-r-ref';")
check "W3: an unused waiver can be revoked, audited" "revoked|1" \
  "$(svc "select outcome from revoke_free_publication_waiver_v1('$Q8_R_WAIVER','$ADMIN_Q8');")|$($DB -t -A -c "select count(*) from admin_audit_events where target_id='$Q8_R_OWNER' and action='free_publication_waiver.revoked';")"
Q8_R3=$(q8_draft "$Q8_R_OWNER")
check "W3: a revoked waiver opens nothing" "anchored_without_free_publication|already_anchored" \
  "$(q8_anchor "$Q8_R3" "$Q8_R_OWNER")|$(q8_anchor "$Q8_R3" "$Q8_R_OWNER")"
$DB -c "update memorials set status='archived' where id='$Q8_R3';" >/dev/null
Q8_W_USED=$($DB -t -A -c "select id from free_publication_waivers where reference='q8-w-ref-1';")
check "W3: revoking twice is harmless; a used waiver cannot be revoked" "already_revoked|already_consumed" \
  "$(svc "select outcome from revoke_free_publication_waiver_v1('$Q8_R_WAIVER','$ADMIN_Q8');")|$(svc "select outcome from revoke_free_publication_waiver_v1('$Q8_W_USED','$ADMIN_Q8');")"
# The publication guard does not trust the creation path: an anchored avis
# draft made by hand, beyond the quota and without waiver, is refused.
Q8_R2=$(m1a_avis_draft "$Q8_R_OWNER")
$DB -c "update memorials set free_anchor_at = now(), free_publish_until = now() + interval '10 days', free_draft_until = now() + interval '45 days' where id='$Q8_R2';" >/dev/null
q8_ready "$Q8_R2" q8-revoke-2 "$Q8_HERO"
svc_expect_error "W3: without an active waiver the guard refuses beyond the quota" \
  "$(q8_v2_sql "$Q8_R2" "$Q8_R_OWNER" q8-revoke-2 avis "$Q8_HERO")" "free publication quota reached"

# --- Q7b. QG 008 correction: the quota never blocks the Builder nor the complete offer ---
Q8_CPL_OWNER=$(q8_owner q8-complete-path)
Q8_CPL_1=$(q8_draft "$Q8_CPL_OWNER"); q8_anchor "$Q8_CPL_1" "$Q8_CPL_OWNER" >/dev/null
q8_ready "$Q8_CPL_1" q8-complete-path-1 "$Q8_HERO"
svc "$(q8_v2_sql "$Q8_CPL_1" "$Q8_CPL_OWNER" q8-complete-path-1 avis "$Q8_HERO")" >/dev/null
m1a_age "$Q8_CPL_OWNER" '20 days'
Q8_CPL_EVENTS=$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$Q8_CPL_OWNER' and event in ('free.window_opened','free.first_published');")
Q8_CPL_2=$(svc "select outcome || '|' || memorial_id from create_free_memorial_v1('$Q8_CPL_OWNER','intemporel','light');")
check "quota consumed: the Builder still opens a draft immediately" "created" "$(echo "$Q8_CPL_2" | cut -d'|' -f1)"
Q8_CPL_2=$(echo "$Q8_CPL_2" | cut -d'|' -f2)
check "its durable save anchors it without free publication: zero free window, its own 45-day preparation" "anchored_without_free_publication|t|1080|168" \
  "$(q8_anchor "$Q8_CPL_2" "$Q8_CPL_OWNER")|$($DB -t -A -c "select free_publish_until = free_anchor_at and free_anchor_at > now() - interval '1 minute' from memorials where id='$Q8_CPL_2';")|$($DB -t -A -c "select extract(epoch from (free_draft_until - free_anchor_at))::bigint / 3600 || '|' || extract(epoch from (free_draft_recovery_until - free_draft_until))::bigint / 3600 from memorials where id='$Q8_CPL_2';")"
check "the anchoring is journaled as such, and opens no window nor consumes anything" "1|$Q8_CPL_EVENTS" \
  "$($DB -t -A -c "select count(*) from memorial_access_events where memorial_id='$Q8_CPL_2' and event='free.anchored_without_window';")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$Q8_CPL_OWNER' and event in ('free.window_opened','free.first_published');")"
check "it is the owner's single active draft (Builder unique, not a quota refusal)" "free_draft_limit" \
  "$(svc "select outcome from create_free_memorial_v1('$Q8_CPL_OWNER','intemporel','light');")"
Q8_CPL_REV=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$Q8_CPL_2';")
$DB -c "update memorials set status='ready' where id='$Q8_CPL_2';" >/dev/null
check "the family prepares it like any draft" "$((Q8_CPL_REV + 1))" "$(m1a_edit "$Q8_CPL_2" "$Q8_CPL_OWNER" "Preparation complete")"
q8_ready "$Q8_CPL_2" q8-complete-path-2 "$Q8_PREM_DRAFT"
svc_expect_error "a free publication of it is refused by the server (window closed)" \
  "$(q8_v2_sql "$Q8_CPL_2" "$Q8_CPL_OWNER" q8-complete-path-2 avis "$Q8_HERO")" "free publication window closed"
check "the refusal consumes no quota" "$Q8_CPL_EVENTS" \
  "$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$Q8_CPL_OWNER' and event in ('free.window_opened','free.first_published');")"
check "no 12-month wait: the same draft is upgraded and published complete right away" "upgraded|published|true" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$Q8_CPL_2','$Q8_CPL_OWNER','direct_payment','pay-q8-complete-path');")|$(svc "$(q8_v2_sql "$Q8_CPL_2" "$Q8_CPL_OWNER" q8-complete-path-2 complet "$Q8_PREM_DRAFT")" >/dev/null; q8_status "$Q8_CPL_2")|$($DB -t -A -c "select (content ? 'video')::text from memorial_published_snapshots where memorial_id='$Q8_CPL_2';")"
check "the complete publication touches no free counter" "$Q8_CPL_EVENTS|0" \
  "$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$Q8_CPL_OWNER' and event in ('free.window_opened','free.first_published');")|$($DB -t -A -c "select count(*) from memorial_access_events where memorial_id='$Q8_CPL_2' and event='free.first_published';")"
# Final review (QG 008): replacing an IN-PROGRESS draft after the free
# window closed never extends its preparation; a draft created after the
# previous one EXPIRED gets its own 45 days (QG decision).
Q8_RPL_OWNER=$(q8_owner q8-replace-in-progress)
Q8_RPL_1=$(q8_draft "$Q8_RPL_OWNER"); q8_anchor "$Q8_RPL_1" "$Q8_RPL_OWNER" >/dev/null
m1a_age "$Q8_RPL_OWNER" '20 days'
$DB -c "update memorials set status='archived' where id='$Q8_RPL_1';" >/dev/null
Q8_RPL_2=$(q8_draft "$Q8_RPL_OWNER")
check "J20: replacing the in-progress draft gives no free window and keeps its J45 (no reset)" "anchored_without_free_publication|t" \
  "$(q8_anchor "$Q8_RPL_2" "$Q8_RPL_OWNER")|$($DB -t -A -c "select a.free_draft_until = b.free_draft_until and a.free_draft_recovery_until = b.free_draft_recovery_until from memorials a, memorials b where a.id='$Q8_RPL_1' and b.id='$Q8_RPL_2';")"
m1a_age "$Q8_RPL_OWNER" '26 days'
$DB -c "update memorials set status='archived' where id='$Q8_RPL_2';" >/dev/null
Q8_RPL_3=$(q8_draft "$Q8_RPL_OWNER")
check "after the previous draft expired, a new draft gets its own 45 days, still without free window" "anchored_without_free_publication|1080|t" \
  "$(q8_anchor "$Q8_RPL_3" "$Q8_RPL_OWNER")|$($DB -t -A -c "select extract(epoch from (free_draft_until - free_anchor_at))::bigint / 3600 from memorials where id='$Q8_RPL_3';")|$($DB -t -A -c "select free_publish_until = free_anchor_at from memorials where id='$Q8_RPL_3';")"

# A draft anchored inside an OPEN window keeps the address's anchor (no
# reset), even though zero-window anchoring exists.
Q8_OPEN_OWNER=$(q8_owner q8-open-window)
Q8_OPEN_1=$(q8_draft "$Q8_OPEN_OWNER"); q8_anchor "$Q8_OPEN_1" "$Q8_OPEN_OWNER" >/dev/null
m1a_age "$Q8_OPEN_OWNER" '3 days'
$DB -c "update memorials set status='archived' where id='$Q8_OPEN_1';" >/dev/null
Q8_OPEN_2=$(q8_draft "$Q8_OPEN_OWNER")
check "inside an open window a replacement still inherits the original J10 (no reset)" "anchored|t" \
  "$(q8_anchor "$Q8_OPEN_2" "$Q8_OPEN_OWNER")|$($DB -t -A -c "select a.free_publish_until = b.free_publish_until and a.free_draft_until = b.free_draft_until from memorials a, memorials b where a.id='$Q8_OPEN_1' and b.id='$Q8_OPEN_2';")"

# --- Q8. No privilege leak, no direct-call bypass ---
for f in "commit_memorial_publication_v2(uuid,uuid,bigint,text,timestamptz,text,text,text,text,text,jsonb,jsonb)" "grant_free_publication_waiver_v1(uuid,uuid,text,text)" "revoke_free_publication_waiver_v1(uuid,uuid)"; do
  check "$f executable by service_role only" "false|false|true" "$($DB -t -A -c "select has_function_privilege('anon','public.$f','EXECUTE') || '|' || has_function_privilege('authenticated','public.$f','EXECUTE') || '|' || has_function_privilege('service_role','public.$f','EXECUTE');")"
done
for f in "free_window_status_v1(uuid,timestamptz)" "memorial_publicly_visible_v1(uuid,timestamptz)" "guard_avis_published_snapshot_v1()" "memorials_derive_free_recovery_v1()"; do
  check "$f executable by no role" "false|false|false" "$($DB -t -A -c "select has_function_privilege('anon','public.$f','EXECUTE') || '|' || has_function_privilege('authenticated','public.$f','EXECUTE') || '|' || has_function_privilege('service_role','public.$f','EXECUTE');")"
done
check "public_memorial_message_allowed_v1 is a boolean for the message policy (anon, authenticated)" "true|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','public.public_memorial_message_allowed_v1(uuid,text)','EXECUTE') || '|' || has_function_privilege('authenticated','public.public_memorial_message_allowed_v1(uuid,text)','EXECUTE');")"
for r in anon authenticated service_role; do
  check "$r has no privilege on free_publication_waivers" "f" "$($DB -t -A -c "select has_table_privilege('$r','free_publication_waivers','SELECT') or has_table_privilege('$r','free_publication_waivers','INSERT') or has_table_privilege('$r','free_publication_waivers','UPDATE') or has_table_privilege('$r','free_publication_waivers','DELETE') or has_table_privilege('$r','free_publication_waivers','TRUNCATE');")"
done
check "free_publication_waivers has RLS enabled" "t" "$($DB -t -A -c "select relrowsecurity from pg_class where oid='public.free_publication_waivers'::regclass;")"
check "authenticated cannot write memorials.free_draft_recovery_until" "f" "$($DB -t -A -c "select has_column_privilege('authenticated','memorials','free_draft_recovery_until','UPDATE');")"
check "an authenticated family cannot call the publication transaction directly" "1" \
  "$($DB -c "set role authenticated; select * from commit_memorial_publication_v2('$Q8_PUB','$Q8_PUB_OWNER',0,'ready',null,'fr','intemporel','light','x','complet','{}','{}');" 2>&1 | grep -c 'permission denied' || true)"
check "an authenticated user cannot grant themselves a waiver" "1" \
  "$($DB -c "set role authenticated; select * from grant_free_publication_waiver_v1('$Q8_PUB_OWNER','$ADMIN_Q8','self','self');" 2>&1 | grep -c 'permission denied' || true)"
check "service_role still cannot write memorials directly (deadlines only via functions)" "f" \
  "$($DB -t -A -c "select has_table_privilege('service_role','memorials','UPDATE');")"

# --- Q9. QG 008 preflight / postflight (read-only) ---
Q8_PRE_FINAL=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot1_preflight.sql" 2>&1)
check "qg008 preflight, run after the migration, refuses to proceed (3 'already applied' ECHEC)" "3" \
  "$(echo "$Q8_PRE_FINAL" | grep -c "ECHEC — QG 008 semble deja appliquee" || true)"
Q8_PRE_M1A=$($DB_M1A -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot1_preflight.sql" 2>&1)
check "qg008 preflight on the M1-A state: zero ECHEC" "0|t" \
  "$(echo "$Q8_PRE_M1A" | grep -c "ECHEC" || true)|$(echo "$Q8_PRE_M1A" | grep -q '|OK$' && echo t || echo f)"
# The postflight measures the migrations: this script's own TEST-ONLY
# grant (insert on messages to anon, Mission 002 RLS tests) is lifted
# inside a rolled-back transaction while it runs.
q8_postflight() {
  # 10-B2 changed two V8 durations on purpose; the QG 008 file grades the V8
  # rules, so they are put back inside the rolled-back transaction (the
  # 10-B2 postflight grades the new values).
  $DB -t -A -c "begin;" -c "revoke insert on table messages from anon;" -c "update memorial_access_settings set free_publish_window = interval '240 hours', free_private_extension = interval '168 hours';" "$@" -f "$REPO_ROOT/supabase/verifications/qg008_lot1_postflight.sql" -c "rollback;" 2>&1
}
Q8_POST=$(q8_postflight)
check "qg008 postflight: zero ECHEC on the final state" "0" "$(echo "$Q8_POST" | grep -c "ECHEC" || true)"
check "qg008 postflight grades every control (31 OK)" "31" "$(echo "$Q8_POST" | grep -c "|OK$" || true)"
check "qg008 postflight turns red on a 7-day window" "1" \
  "$(q8_postflight -c "update memorial_access_settings set free_publish_window = interval '168 hours';" | grep -c "ECHEC" || true)"
check "qg008 postflight turns red if the draft gallery block comes back" "1" \
  "$(q8_postflight -c "create trigger memorial_drafts_guard_free_gallery before update on memorial_drafts for each row execute function set_updated_at();" | grep -c "ECHEC" || true)"
check "qg008 postflight turns red on a client grant on the waivers" "1" \
  "$(q8_postflight -c "grant select on free_publication_waivers to authenticated;" | grep -c "ECHEC" || true)"

# --- Q10. Reversibility (supabase/rollbacks/, never applied automatically) ---
Q8_DOWN="$REPO_ROOT/supabase/rollbacks/20261031120000_qg008_free_offer_v8_alignment.down.sql"
$PSQL -d postgres -c "create database qg008_down_refused template $DB_NAME;" >/dev/null
check "the rollback refuses while waivers exist, and changes nothing" "1|t" \
  "$($PSQL -d qg008_down_refused -f "$Q8_DOWN" 2>&1 | grep -c 'rollback refused' || true)|$($PSQL -d qg008_down_refused -t -A -c "select to_regclass('public.free_publication_waivers') is not null and exists (select 1 from pg_attribute where attrelid='public.memorials'::regclass and attname='free_draft_recovery_until');")"
$PSQL -d postgres -c "drop database qg008_down_refused;" >/dev/null
$PSQL -d postgres -c "create database qg008_down_clean template $STANDINS_DB;" >/dev/null
# Up to the Lot 1 migration only: a later lot is rolled back first.
for f in "$MIGRATIONS_DIR"/*.sql; do
  $PSQL -d qg008_down_clean -f "$f" >/dev/null
  [ "$(basename "$f")" = "20261031120000_qg008_free_offer_v8_alignment.sql" ] && break
done
check "on a database without waivers, the rollback applies" "0" "$($PSQL -d qg008_down_clean -f "$Q8_DOWN" >/dev/null 2>&1; echo $?)"
Q8_BACK=$($PSQL -d qg008_down_clean -t -A -f "$REPO_ROOT/supabase/verifications/m1a_postflight.sql" 2>&1)
check "after rollback, m1a_postflight grades the exact M1-A state (42 OK, zero ECHEC)" "42|0" \
  "$(echo "$Q8_BACK" | grep -c '|OK$' || true)|$(echo "$Q8_BACK" | grep -c 'ECHEC' || true)"
Q8_BACK1=$($PSQL -d qg008_down_clean -t -A -f "$REPO_ROOT/supabase/verifications/m1a_correctif1_postflight.sql" 2>&1)
check "after rollback, m1a_correctif1_postflight: 12 OK, zero ECHEC" "12|0" \
  "$(echo "$Q8_BACK1" | grep -c '|OK$' || true)|$(echo "$Q8_BACK1" | grep -c 'ECHEC' || true)"
check "after rollback, the QG 008 migration applies again cleanly" "0|0" \
  "$($PSQL -d qg008_down_clean -f "$MIGRATIONS_DIR/20261031120000_qg008_free_offer_v8_alignment.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d qg008_down_clean -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot1_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)"
$PSQL -d postgres -c "drop database qg008_down_clean;" >/dev/null


# =====================================================================
# QG 008 — Lot 2 : Builder invité → brouillon durable
# =====================================================================
echo ""
echo "== QG 008 Lot 2: guest draft → durable draft =="

L2_KEY_A="3f1c9a52-7d4e-4b8a-9c21-5e6f7a8b9c0d"
L2_KEY_B="7a6b5c4d-3e2f-4a1b-8c9d-0e1f2a3b4c5d"
l2_begin() {
  # $1 owner, $2 key, $3 skin, $4 language (or null) -> "outcome|memorial|status|anchor"
  svc "select outcome || '|' || coalesce(memorial_id::text, '-') || '|' || coalesce(transfer_status, '-') || '|' || coalesce(anchor_outcome, '-') from begin_guest_draft_transfer_v1('$1','$2',3,'$3',$4);"
}
l2_media() {
  # $1 memorial, $2 owner, $3 purpose, $4 status -> media id
  $DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) select '$1','$2','$1/' || g || '/original.jpg','photo','image/jpeg','$3','$4',100 from (select gen_random_uuid() g) x returning id;"
}
l2_record() {
  # $1 owner, $2 key, $3 local id, $4 media, $5 purpose
  svc "select outcome from record_guest_draft_transfer_media_v1('$1','$2','$3','$4','$5');"
}

# --- T1. Privileges ---
for f in "begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)" "record_guest_draft_transfer_media_v1(uuid,text,text,uuid,text)" "find_guest_draft_transfer_v1(uuid,text)" "complete_guest_draft_transfer_v1(uuid,text)"; do
  check "Lot 2: $f executable by service_role only" "false|false|true" "$($DB -t -A -c "select has_function_privilege('anon','public.$f','EXECUTE') || '|' || has_function_privilege('authenticated','public.$f','EXECUTE') || '|' || has_function_privilege('service_role','public.$f','EXECUTE');")"
done
for r in anon authenticated service_role; do
  check "Lot 2: $r has no privilege on guest_draft_transfers" "f" "$($DB -t -A -c "select has_table_privilege('$r','guest_draft_transfers','SELECT') or has_table_privilege('$r','guest_draft_transfers','INSERT') or has_table_privilege('$r','guest_draft_transfers','UPDATE') or has_table_privilege('$r','guest_draft_transfers','DELETE') or has_table_privilege('$r','guest_draft_transfers','TRUNCATE');")"
done
check "Lot 2: guest_draft_transfers has RLS enabled" "t" "$($DB -t -A -c "select relrowsecurity from pg_class where oid='public.guest_draft_transfers'::regclass;")"
check "Lot 2: an authenticated family cannot start a transfer directly" "1" \
  "$($DB -c "set role authenticated; select * from begin_guest_draft_transfer_v1(gen_random_uuid(),'$L2_KEY_A',0,'light',null);" 2>&1 | grep -c 'permission denied' || true)"

# --- T2. First durable save: one draft, anchored NOW, language kept ---
L2_OWNER=$(q8_owner l2-family)
check "Lot 2: an unknown owner is refused" "refused|-|-|-" "$(l2_begin "$(svc "select gen_random_uuid();")" "$L2_KEY_A" dark "'fr'")"
svc_expect_error "Lot 2: a malformed transfer key is refused" \
  "select * from begin_guest_draft_transfer_v1('$L2_OWNER','not-a-key',0,'dark','fr');" "invalid guest draft transfer request"
svc_expect_error "Lot 2: an unknown language is refused" \
  "select * from begin_guest_draft_transfer_v1('$L2_OWNER','$L2_KEY_A',0,'dark','de');" "invalid guest draft transfer request"
L2_FIRST=$(l2_begin "$L2_OWNER" "$L2_KEY_A" dark "'es'")
L2_MEM=$(echo "$L2_FIRST" | cut -d'|' -f2)
check "Lot 2: the first durable save creates and anchors ONE draft" "created|started|anchored" \
  "$(echo "$L2_FIRST" | cut -d'|' -f1)|$(echo "$L2_FIRST" | cut -d'|' -f3)|$(echo "$L2_FIRST" | cut -d'|' -f4)"
check "Lot 2: the 45 days start at this durable save (anchor = now), 15 days for free publication only (10-B2)" "t|1080|360" \
  "$($DB -t -A -c "select free_anchor_at > now() - interval '1 minute' from memorials where id='$L2_MEM';")|$($DB -t -A -c "select extract(epoch from (free_draft_until - free_anchor_at))::bigint / 3600 || '|' || extract(epoch from (free_publish_until - free_anchor_at))::bigint / 3600 from memorials where id='$L2_MEM';")"
check "Lot 2: the draft belongs to the verified owner, at level avis, in the family's language and ambiance" "avis|draft|es|dark|true" \
  "$($DB -t -A -c "select access_level || '|' || status || '|' || language || '|' || skin_variant || '|' || (owner_id='$L2_OWNER') from memorials where id='$L2_MEM';")"

# --- T3. Reconnection / retry / second tab: same draft, no reset ---
L2_DEADLINES=$($DB -t -A -c "select free_anchor_at || '|' || free_publish_until || '|' || free_draft_until || '|' || free_draft_recovery_until from memorials where id='$L2_MEM';")
L2_EVENTS=$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$L2_OWNER';")
m1a_age "$L2_OWNER" '3 days'
L2_DEADLINES=$($DB -t -A -c "select free_anchor_at || '|' || free_publish_until || '|' || free_draft_until || '|' || free_draft_recovery_until from memorials where id='$L2_MEM';")
check "Lot 2: reconnecting 3 days later resumes the SAME draft" "resumed|$L2_MEM|started" "$(l2_begin "$L2_OWNER" "$L2_KEY_A" light "'fr'" | cut -d'|' -f1-3)"
check "Lot 2: ... and never recomputes a deadline nor writes an event" "$L2_DEADLINES|$L2_EVENTS" \
  "$($DB -t -A -c "select free_anchor_at || '|' || free_publish_until || '|' || free_draft_until || '|' || free_draft_recovery_until from memorials where id='$L2_MEM';")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$L2_OWNER';")"
check "Lot 2: ... nor overwrites the language or ambiance already saved" "es|dark" "$($DB -t -A -c "select language || '|' || skin_variant from memorials where id='$L2_MEM';")"
check "Lot 2: one draft per owner: another guest draft is told about the existing one, nothing is created" "active_draft_exists|$L2_MEM|1" \
  "$(l2_begin "$L2_OWNER" "$L2_KEY_B" dark null | cut -d'|' -f1-2)|$($DB -t -A -c "select count(*) from memorials where owner_id='$L2_OWNER';")"

# --- T4. Photo map: only ready media of this memorial and this owner ---
L2_HERO=$(l2_media "$L2_MEM" "$L2_OWNER" hero ready)
L2_G1=$(l2_media "$L2_MEM" "$L2_OWNER" gallery ready)
L2_PENDING=$(l2_media "$L2_MEM" "$L2_OWNER" gallery pending)
L2_OTHER_OWNER=$(q8_owner l2-other)
L2_OTHER=$(l2_begin "$L2_OTHER_OWNER" "$L2_KEY_A" light null)
L2_OTHER_MEM=$(echo "$L2_OTHER" | cut -d'|' -f2)
check "Lot 2: the same transfer key under another owner is ANOTHER transfer (no cross-owner access)" "created|t" \
  "$(echo "$L2_OTHER" | cut -d'|' -f1)|$([ "$L2_OTHER_MEM" != "$L2_MEM" ] && echo t || echo f)"
L2_FOREIGN=$(l2_media "$L2_OTHER_MEM" "$L2_OTHER_OWNER" gallery ready)
check "Lot 2: a ready Hero media of the draft is recorded, idempotently" "recorded|already_recorded" \
  "$(l2_record "$L2_OWNER" "$L2_KEY_A" hero-local "$L2_HERO" hero)|$(l2_record "$L2_OWNER" "$L2_KEY_A" hero-local "$L2_HERO" hero)"
check "Lot 2: refused — wrong purpose, pending media, another owner's media" "refused|refused|refused" \
  "$(l2_record "$L2_OWNER" "$L2_KEY_A" g-local-1 "$L2_HERO" gallery)|$(l2_record "$L2_OWNER" "$L2_KEY_A" g-local-1 "$L2_PENDING" gallery)|$(l2_record "$L2_OWNER" "$L2_KEY_A" g-local-1 "$L2_FOREIGN" gallery)"
check "Lot 2: conflict — one local photo, one media; one media, one local photo" "recorded|conflict|conflict" \
  "$(l2_record "$L2_OWNER" "$L2_KEY_A" g-local-1 "$L2_G1" gallery)|$(l2_record "$L2_OWNER" "$L2_KEY_A" g-local-1 "$(l2_media "$L2_MEM" "$L2_OWNER" gallery ready)" gallery)|$(l2_record "$L2_OWNER" "$L2_KEY_A" g-local-2 "$L2_G1" gallery)"
svc_expect_error "Lot 2: a malformed local photo id is refused" \
  "select * from record_guest_draft_transfer_media_v1('$L2_OWNER','$L2_KEY_A','../etc','$L2_G1','gallery');" "invalid guest draft transfer media"
check "Lot 2: a resumed transfer returns the recorded map" "2" \
  "$(svc "select (select count(*) from jsonb_object_keys(media_map)) from begin_guest_draft_transfer_v1('$L2_OWNER','$L2_KEY_A',3,'dark','fr');")"

# --- T5. Completion ---
check "Lot 2: find reads the transfer without creating anything" "$L2_MEM|started|0" \
  "$(svc "select memorial_id || '|' || transfer_status || '|' || base_draft_revision from find_guest_draft_transfer_v1('$L2_OWNER','$L2_KEY_A');")"
check "Lot 2: find for an unknown key returns nothing" "0" "$(svc "select count(*) from find_guest_draft_transfer_v1('$L2_OWNER','$L2_KEY_B');")"
check "Lot 2: completion is idempotent" "completed|already_completed" \
  "$(svc "select outcome from complete_guest_draft_transfer_v1('$L2_OWNER','$L2_KEY_A');")|$(svc "select outcome from complete_guest_draft_transfer_v1('$L2_OWNER','$L2_KEY_A');")"
check "Lot 2: nothing more can be recorded on a completed transfer" "refused" \
  "$(l2_record "$L2_OWNER" "$L2_KEY_A" g-local-9 "$(l2_media "$L2_MEM" "$L2_OWNER" gallery ready)" gallery)"
check "Lot 2: after completion, the same guest draft lands on the same durable draft" "resumed|$L2_MEM|completed" "$(l2_begin "$L2_OWNER" "$L2_KEY_A" dark "'fr'" | cut -d'|' -f1-3)"

# --- T6. The free quota never blocks the durable save ---
L2_Q_OWNER=$(q8_owner l2-quota-used)
L2_Q1=$(q8_draft "$L2_Q_OWNER"); q8_anchor "$L2_Q1" "$L2_Q_OWNER" >/dev/null
q8_ready "$L2_Q1" l2-quota-used-1 "$Q8_HERO"
svc "$(q8_v2_sql "$L2_Q1" "$L2_Q_OWNER" l2-quota-used-1 avis "$Q8_HERO")" >/dev/null
m1a_age "$L2_Q_OWNER" '30 days'
L2_Q=$(l2_begin "$L2_Q_OWNER" "$L2_KEY_A" light "'fr'")
check "Lot 2: quota used — the durable save still succeeds, without free publication" "created|started|anchored_without_free_publication" \
  "$(echo "$L2_Q" | cut -d'|' -f1)|$(echo "$L2_Q" | cut -d'|' -f3)|$(echo "$L2_Q" | cut -d'|' -f4)"
check "Lot 2: ... with its own 45 days of preparation and no quota consumed" "1080|true|1" \
  "$($DB -t -A -c "select extract(epoch from (free_draft_until - free_anchor_at))::bigint / 3600 || '|' || (free_publish_until = free_anchor_at) from memorials where id='$(echo "$L2_Q" | cut -d'|' -f2)';")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$L2_Q_OWNER' and event='free.first_published';")"

# --- T7. Concurrency: two tabs following the link at once → one draft ---
L2_RACE_OWNER=$(q8_owner l2-race)
L2_CONC="$PGDATA_DIR/concurrency-l2-begin"; mkdir -p "$L2_CONC"
for i in 1 2; do
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from begin_guest_draft_transfer_v1('$L2_RACE_OWNER','$L2_KEY_A',3,'light','fr');" >"$L2_CONC/$i.out" 2>"$L2_CONC/$i.err" || rc=$?
    echo "$rc" >"$L2_CONC/$i.rc"
  ) &
done
wait
check "Lot 2: two simultaneous first saves: one created, one resumed, no error" "created resumed|0 0" \
  "$(cat "$L2_CONC"/1.out "$L2_CONC"/2.out | grep -v '^$' | sort | tr '\n' ' ' | sed 's/ $//')|$(cat "$L2_CONC"/1.rc "$L2_CONC"/2.rc | tr '\n' ' ' | sed 's/ $//')"
check "Lot 2: ... and exactly one durable draft exists" "1|1" \
  "$($DB -t -A -c "select count(*) from memorials where owner_id='$L2_RACE_OWNER';")|$($DB -t -A -c "select count(*) from guest_draft_transfers where owner_id='$L2_RACE_OWNER';")"

# --- T8. Etsy untouched ---
L2_ETSY_OWNER=$(q8_owner l2-etsy)
L2_ETSY_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, external_order_id) values ('complet','etsy','intemporel','l2-etsy-order') returning id;")
L2_ETSY_MEM=$(svc "select memorial_id from redeem_entitlement('$L2_ETSY_ENT','$L2_ETSY_OWNER','person','intemporel','light');")
check "Lot 2: an owner with an Etsy (complete) memorial can still save a guest draft (separate avis draft)" "created" \
  "$(l2_begin "$L2_ETSY_OWNER" "$L2_KEY_A" dark null | cut -d'|' -f1)"
check "Lot 2: ... and the Etsy memorial is untouched" "complet|true" \
  "$($DB -t -A -c "select access_level || '|' || (free_anchor_at is null) from memorials where id='$L2_ETSY_MEM';")"

# --- T9. Pre/postflight and rollback (never applied automatically) ---
L2_POST=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot2_postflight.sql" 2>&1)
check "Lot 2 postflight: zero ECHEC, every control OK (8)" "0|8" "$(echo "$L2_POST" | grep -c 'ECHEC' || true)|$(echo "$L2_POST" | grep -c '|OK$' || true)"
check "Lot 2 postflight turns red on a client grant" "1" \
  "$($DB -t -A -c "begin;" -c "grant select on guest_draft_transfers to authenticated;" -f "$REPO_ROOT/supabase/verifications/qg008_lot2_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
L2_PRE=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot2_preflight.sql" 2>&1)
check "Lot 2 preflight after application: refuses (already applied), prerequisites OK" "1|4" \
  "$(echo "$L2_PRE" | grep -c 'ECHEC' || true)|$(echo "$L2_PRE" | grep -c '|OK$' || true)"
L2_DOWN="$REPO_ROOT/supabase/rollbacks/20261101090000_qg008_lot2_guest_draft_transfer.down.sql"
$PSQL -d postgres -c "create database l2_down_refused template $DB_NAME;" >/dev/null
check "Lot 2 rollback refuses while transfers exist, and changes nothing" "1|t" \
  "$($PSQL -d l2_down_refused -f "$L2_DOWN" 2>&1 | grep -c 'rollback refused' || true)|$($PSQL -d l2_down_refused -t -A -c "select to_regclass('public.guest_draft_transfers') is not null;")"
$PSQL -d postgres -c "drop database l2_down_refused;" >/dev/null
$PSQL -d postgres -c "create database l2_down_clean template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d l2_down_clean -f "$f" >/dev/null; done
L2_PRE_CLEAN=$($PSQL -d l2_down_clean -t -A -c "select 1;" >/dev/null; $PSQL -d l2_down_clean -f "$L2_DOWN" >/dev/null 2>&1; echo $?)
check "Lot 2 rollback applies on a database without transfers" "0" "$L2_PRE_CLEAN"
L2_PRE_AFTER=$($PSQL -d l2_down_clean -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot2_preflight.sql" 2>&1)
check "Lot 2: after rollback the preflight is green again (5 OK, zero ECHEC), then the migration re-applies" "0|5|0|0" \
  "$(echo "$L2_PRE_AFTER" | grep -c 'ECHEC' || true)|$(echo "$L2_PRE_AFTER" | grep -c '|OK$' || true)|$($PSQL -d l2_down_clean -f "$MIGRATIONS_DIR/20261101090000_qg008_lot2_guest_draft_transfer.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d l2_down_clean -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot2_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)"
$PSQL -d postgres -c "drop database l2_down_clean;" >/dev/null

# =====================================================================
# QG 008 — Lot 3 : publication depuis l'aperçu (commit_memorial_publication_v3)
# =====================================================================
echo ""
echo "== QG 008 Lot 3: publication from the private preview =="

L3_V3="commit_memorial_publication_v3(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb)"
l3_avis() {
  # $1 owner label -> "owner|memorial" : an anchored avis draft, language and slug set, status draft
  local owner mem
  owner=$(q8_owner "$1")
  mem=$(q8_draft "$owner"); q8_anchor "$mem" "$owner" >/dev/null
  $DB -c "update memorials set language='fr', slug='$1' where id='$mem';" >/dev/null
  echo "$owner|$mem"
}
l3_set_draft() {
  # $1 memorial, $2 draft content (JSON)
  $DB -c "update memorial_drafts set content='$2' where memorial_id='$1';" >/dev/null
}
l3_hero() {
  # $1 media id (or null) -> a draft/published content with a Hero
  if [ "$1" = "null" ]; then echo '{"hero":{"displayName":"Lot 3","photo":null}}';
  else echo "{\"hero\":{\"displayName\":\"Lot 3\",\"photo\":{\"mediaId\":\"$1\",\"crop\":{\"zoom\":1,\"focalX\":0.5,\"focalY\":0.5}}}}"; fi
}
l3_v3_sql() {
  # $1 memorial, $2 owner, $3 slug, $4 published content (JSON) — expected = current stored draft
  local rev content
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$1';")
  content=$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$1';")
  echo "select outcome from commit_memorial_publication_v3('$1','$2',$rev,'fr','intemporel','light','$3','avis','$content','$4');"
}
l3_state() {
  # $1 memorial -> "status|first_published_at null?|snapshot count"
  $DB -t -A -c "select m.status || '|' || (m.first_published_at is null) || '|' || (select count(*) from memorial_published_snapshots s where s.memorial_id = m.id) from memorials m where m.id='$1';"
}

# --- L3-1. Privileges ---
check "Lot 3: v3 executable by service_role only" "false|false|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','public.$L3_V3','EXECUTE') || '|' || has_function_privilege('authenticated','public.$L3_V3','EXECUTE') || '|' || has_function_privilege('service_role','public.$L3_V3','EXECUTE');")"
check "Lot 3: v3 is SECURITY DEFINER with an empty search_path" "true|true" \
  "$($DB -t -A -c "select prosecdef || '|' || (proconfig @> array['search_path=\"\"']) from pg_proc where oid=to_regprocedure('public.$L3_V3');")"
check "Lot 3: an authenticated family cannot call v3 directly" "1" \
  "$($DB -c "set role authenticated; select * from commit_memorial_publication_v3(gen_random_uuid(),gen_random_uuid(),0,'fr','intemporel','light','x','avis','{}','{}');" 2>&1 | grep -c 'permission denied' || true)"
check "Lot 3: still no client privilege on memorials.status" "false|false" \
  "$($DB -t -A -c "select has_column_privilege('authenticated','public.memorials','status','UPDATE') || '|' || has_column_privilege('anon','public.memorials','status','UPDATE');")"

# --- L3-2. Happy path: draft -> published in one call ---
IFS='|' read -r L3_OK_OWNER L3_OK <<<"$(l3_avis l3-ok)"
L3_OK_HERO=$(l2_media "$L3_OK" "$L3_OK_OWNER" hero ready)
l3_set_draft "$L3_OK" "$(l3_hero "$L3_OK_HERO")"
check "Lot 3: a draft with a ready Hero photo is published by v3" "published" \
  "$(svc "$(l3_v3_sql "$L3_OK" "$L3_OK_OWNER" l3-ok "$(l3_hero "$L3_OK_HERO")")")"
check "Lot 3: ... status published, first publication stamped, one snapshot" "published|false|1" "$(l3_state "$L3_OK")"
check "Lot 3: ... the free first publication is recorded once (V8 trigger ran)" "1" "$(q8_published_count "$L3_OK_OWNER")"
L3_OK_AT=$($DB -t -A -c "select published_at from memorial_published_snapshots where memorial_id='$L3_OK';")
check "Lot 3: the same call again (double click) is recognised as already published — identity proven under lock" "already_published" \
  "$(svc "$(l3_v3_sql "$L3_OK" "$L3_OK_OWNER" l3-ok "$(l3_hero "$L3_OK_HERO")")")"
check "Lot 3: ... and nothing was rewritten (same snapshot time, one snapshot, one free publication)" "published|false|1|1|$L3_OK_AT" \
  "$(l3_state "$L3_OK")|$(q8_published_count "$L3_OK_OWNER")|$($DB -t -A -c "select published_at from memorial_published_snapshots where memorial_id='$L3_OK';")"
svc_expect_error "Lot 3: a second call with a DIFFERENT published content is a conflict, never a success" \
  "$(l3_v3_sql "$L3_OK" "$L3_OK_OWNER" l3-ok '{"hero":{"displayName":"Autre","photo":null}}')" "memorial lifecycle changed"
svc_expect_error "Lot 3: a second call with a stale revision is a conflict, never a success" \
  "select 1 from commit_memorial_publication_v3('$L3_OK','$L3_OK_OWNER',999,'fr','intemporel','light','l3-ok','avis','$(l3_hero "$L3_OK_HERO")','$(l3_hero "$L3_OK_HERO")');" "memorial lifecycle changed"

# --- L3-3. Hero photo required (HD422), and no ready left behind ---
IFS='|' read -r L3_NP_OWNER L3_NP <<<"$(l3_avis l3-no-photo)"
l3_set_draft "$L3_NP" "$(l3_hero null)"
svc_expect_error "Lot 3: no Hero photo -> HD422" "$(l3_v3_sql "$L3_NP" "$L3_NP_OWNER" l3-no-photo "$(l3_hero null)")" "hero photo required"
check "Lot 3: ... the memorial stays draft, never ready, no snapshot" "draft|true|0" "$(l3_state "$L3_NP")"
L3_PENDING=$(l2_media "$L3_NP" "$L3_NP_OWNER" hero pending)
l3_set_draft "$L3_NP" "$(l3_hero "$L3_PENDING")"
svc_expect_error "Lot 3: a pending Hero photo -> HD422" "$(l3_v3_sql "$L3_NP" "$L3_NP_OWNER" l3-no-photo "$(l3_hero "$L3_PENDING")")" "hero photo required"
L3_GALLERY_AS_HERO=$(l2_media "$L3_NP" "$L3_NP_OWNER" gallery ready)
l3_set_draft "$L3_NP" "$(l3_hero "$L3_GALLERY_AS_HERO")"
svc_expect_error "Lot 3: a gallery media used as Hero -> HD422" "$(l3_v3_sql "$L3_NP" "$L3_NP_OWNER" l3-no-photo "$(l3_hero "$L3_GALLERY_AS_HERO")")" "hero photo required"
L3_FOREIGN_HERO=$(l2_media "$L3_OK" "$L3_OK_OWNER" hero ready)
L3_FOREIGN_WRITE="update memorial_drafts set content='$(l3_hero "$L3_FOREIGN_HERO")' where memorial_id='$L3_NP';"
L3_FOREIGN_ERROR=$($DB -c "$L3_FOREIGN_WRITE" 2>&1 || true)
check "11-D: an attempt to attach another memorial's photo fails at the draft" "1" \
  "$(grep -c 'photo reference unavailable' <<<"$L3_FOREIGN_ERROR" || true)"
# Stage a legacy foreign reference to test the first-publication guard independently.
$DB -c "begin; set local session_replication_role=replica; $L3_FOREIGN_WRITE commit;" >/dev/null
svc_expect_error "Lot 3: another memorial's Hero photo -> HD422" "$(l3_v3_sql "$L3_NP" "$L3_NP_OWNER" l3-no-photo "$(l3_hero "$L3_FOREIGN_HERO")")" "hero photo required"
L3_NP_HERO=$(l2_media "$L3_NP" "$L3_NP_OWNER" hero ready)
l3_set_draft "$L3_NP" "$(l3_hero "$L3_NP_HERO")"
svc_expect_error "Lot 3: a published Hero that differs from the draft's -> HD422" "$(l3_v3_sql "$L3_NP" "$L3_NP_OWNER" l3-no-photo "$(l3_hero "$L3_FOREIGN_HERO")")" "hero photo required"
svc_expect_error "Lot 3: a malformed Hero media id -> HD422" "$(l3_v3_sql "$L3_NP" "$L3_NP_OWNER" l3-no-photo '{"hero":{"displayName":"Lot 3","photo":{"mediaId":"not-a-uuid","crop":null}}}')" "hero photo required"
check "Lot 3: ... after every refusal the memorial is still draft with no snapshot" "draft|true|0" "$(l3_state "$L3_NP")"

# --- L3-4. Atomic rollback on the V8 guards (window, gallery) ---
IFS='|' read -r L3_LATE_OWNER L3_LATE <<<"$(l3_avis l3-late)"
L3_LATE_HERO=$(l2_media "$L3_LATE" "$L3_LATE_OWNER" hero ready)
l3_set_draft "$L3_LATE" "$(l3_hero "$L3_LATE_HERO")"
m1a_age "$L3_LATE_OWNER" '360 hours 1 minute'
svc_expect_error "Lot 3: window closed -> HD410 from the V8 trigger" "$(l3_v3_sql "$L3_LATE" "$L3_LATE_OWNER" l3-late "$(l3_hero "$L3_LATE_HERO")")" "free publication window closed"
check "Lot 3: ... rolled back entirely: still draft (never ready), no snapshot" "draft|true|0" "$(l3_state "$L3_LATE")"
IFS='|' read -r L3_G7_OWNER L3_G7 <<<"$(l3_avis l3-g7)"
L3_G7_HERO=$(l2_media "$L3_G7" "$L3_G7_OWNER" hero ready)
L3_G7_IDS=(); for i in 1 2 3 4 5 6 7; do L3_G7_IDS+=("$(l2_media "$L3_G7" "$L3_G7_OWNER" gallery ready)"); done
L3_G7_CONTENT="{\"hero\":{\"displayName\":\"Lot 3\",\"photo\":{\"mediaId\":\"$L3_G7_HERO\",\"crop\":null}},\"gallery\":{\"items\":[$(q8_items "${L3_G7_IDS[@]}")]}}"
l3_set_draft "$L3_G7" "$L3_G7_CONTENT"
check "Lot 3: an avis draft keeps 7 gallery photos (V8 §3.2)" "7" "$($DB -t -A -c "select jsonb_array_length(content #> '{gallery,items}') from memorial_drafts where memorial_id='$L3_G7';")"
svc_expect_error "Lot 3: publishing 7 gallery photos of an avis -> HD413" "$(l3_v3_sql "$L3_G7" "$L3_G7_OWNER" l3-g7 "$L3_G7_CONTENT")" "free gallery limit reached"
check "Lot 3: ... rolled back entirely: still draft, no snapshot" "draft|true|0" "$(l3_state "$L3_G7")"
L3_G6_PUBLISHED="{\"hero\":{\"displayName\":\"Lot 3\",\"photo\":{\"mediaId\":\"$L3_G7_HERO\",\"crop\":null}},\"gallery\":{\"items\":[$(q8_items "${L3_G7_IDS[@]:0:6}")]}}"
check "Lot 3: publishing 6 of the 7 (the selection) succeeds" "published" "$(svc "$(l3_v3_sql "$L3_G7" "$L3_G7_OWNER" l3-g7 "$L3_G6_PUBLISHED")")"
check "Lot 3: ... the copy holds 6, the draft still holds 7, the 7th media is kept" "6|7|ready" \
  "$($DB -t -A -c "select jsonb_array_length(content #> '{gallery,items}') from memorial_published_snapshots where memorial_id='$L3_G7';")|$($DB -t -A -c "select jsonb_array_length(content #> '{gallery,items}') from memorial_drafts where memorial_id='$L3_G7';")|$($DB -t -A -c "select status from media where id='${L3_G7_IDS[6]}';")"

# --- L3-5. Ownership, lifecycle, compare-and-set ---
IFS='|' read -r L3_CAS_OWNER L3_CAS <<<"$(l3_avis l3-cas)"
L3_CAS_HERO=$(l2_media "$L3_CAS" "$L3_CAS_OWNER" hero ready)
l3_set_draft "$L3_CAS" "$(l3_hero "$L3_CAS_HERO")"
svc_expect_error "Lot 3: another owner is refused (opaque 42501)" "$(l3_v3_sql "$L3_CAS" "$L3_OK_OWNER" l3-cas "$(l3_hero "$L3_CAS_HERO")")" "memorial publication refused"
svc_expect_error "Lot 3: a stale revision is refused by v2's compare-and-set" \
  "select 1 from commit_memorial_publication_v3('$L3_CAS','$L3_CAS_OWNER',999,'fr','intemporel','light','l3-cas','avis','$(l3_hero "$L3_CAS_HERO")','$(l3_hero "$L3_CAS_HERO")');" "memorial draft changed"
svc_expect_error "Lot 3: a wrong expected access level is refused" \
  "$(l3_v3_sql "$L3_CAS" "$L3_CAS_OWNER" l3-cas "$(l3_hero "$L3_CAS_HERO")" | sed "s/'avis'/'complet'/")" "memorial access level changed"
$DB -c "update memorials set status='ready' where id='$L3_CAS';" >/dev/null
svc_expect_error "Lot 3: a memorial already in ready is refused by v3 (v2 remains its path)" "$(l3_v3_sql "$L3_CAS" "$L3_CAS_OWNER" l3-cas "$(l3_hero "$L3_CAS_HERO")")" "memorial lifecycle changed"
$DB -c "update memorials set status='draft' where id='$L3_CAS';" >/dev/null
check "Lot 3: ... after those refusals, still draft with no snapshot" "draft|true|0" "$(l3_state "$L3_CAS")"

# --- L3-6. Concurrency: two simultaneous publications, one wins, no false success ---
IFS='|' read -r L3_RACE_OWNER L3_RACE <<<"$(l3_avis l3-race)"
L3_RACE_HERO=$(l2_media "$L3_RACE" "$L3_RACE_OWNER" hero ready)
l3_set_draft "$L3_RACE" "$(l3_hero "$L3_RACE_HERO")"
L3_RACE_SQL="$(l3_v3_sql "$L3_RACE" "$L3_RACE_OWNER" l3-race "$(l3_hero "$L3_RACE_HERO")")"
L3_CONC="$PGDATA_DIR/concurrency-l3-publish"; mkdir -p "$L3_CONC"
for i in 1 2; do
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); $L3_RACE_SQL" >"$L3_CONC/$i.out" 2>"$L3_CONC/$i.err" || rc=$?
    echo "$rc" >"$L3_CONC/$i.rc"
  ) &
done
wait
check "Lot 3: two simultaneous identical publications: one published, the other proven already_published, no error" "already_published published|0 0" \
  "$(cat "$L3_CONC"/1.out "$L3_CONC"/2.out | grep -v '^$' | sort | tr '\n' ' ' | sed 's/ $//')|$(cat "$L3_CONC"/1.rc "$L3_CONC"/2.rc | tr '\n' ' ' | sed 's/ $//')"
check "Lot 3: ... one snapshot, one free publication" "published|false|1|1" "$(l3_state "$L3_RACE")|$(q8_published_count "$L3_RACE_OWNER")"

# --- L3-6b. Revue finale QG : identité complète du second appel (20261102100000) ---
l3_id_sql() {
  # $1 langue, $2 skin, $3 variante, $4 slug (littéraux SQL), $5 propriétaire, $6 niveau d'accès
  local rev content owner="${5:-$L3_OK_OWNER}" lvl="${6:-avis}"
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$L3_OK';")
  content=$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$L3_OK';")
  echo "select outcome from commit_memorial_publication_v3('$L3_OK','$owner',$rev,$1,$2,$3,$4,'$lvl','$content','$(l3_hero "$L3_OK_HERO")');"
}
L3_SNAP_BEFORE=$($DB -t -A -c "select published_at || '|' || md5(content::text) from memorial_published_snapshots where memorial_id='$L3_OK';")
check "Lot 3 identity: the exact same parameters -> already_published" "already_published" "$(svc "$(l3_id_sql "'fr'" "'intemporel'" "'light'" "'l3-ok'")")"
svc_expect_error "Lot 3 identity: a different language -> conflict, never already_published" "$(l3_id_sql "'en'" "'intemporel'" "'light'" "'l3-ok'")" "memorial lifecycle changed"
svc_expect_error "Lot 3 identity: a different skin -> conflict" "$(l3_id_sql "'fr'" "'musulman'" "'light'" "'l3-ok'")" "memorial lifecycle changed"
svc_expect_error "Lot 3 identity: a different variant -> conflict" "$(l3_id_sql "'fr'" "'intemporel'" "'dark'" "'l3-ok'")" "memorial lifecycle changed"
svc_expect_error "Lot 3 identity: a different slug -> conflict" "$(l3_id_sql "'fr'" "'intemporel'" "'light'" "'autre-slug'")" "memorial lifecycle changed"
svc_expect_error "Lot 3 identity: a NULL language -> refused at the entry (22023)" "$(l3_id_sql "null" "'intemporel'" "'light'" "'l3-ok'")" "invalid memorial publication request"
svc_expect_error "Lot 3 identity: a blank slug -> refused at the entry (22023)" "$(l3_id_sql "'fr'" "'intemporel'" "'light'" "'  '")" "invalid memorial publication request"
svc_expect_error "Lot 3 identity: a different access level -> conflict" "$(l3_id_sql "'fr'" "'intemporel'" "'light'" "'l3-ok'" "$L3_OK_OWNER" complet)" "memorial lifecycle changed"
L3_INTRUDER=$(q8_owner l3-identity-intruder)
svc_expect_error "Lot 3 identity: another owner -> 42501 before the already_published branch" "$(l3_id_sql "'fr'" "'intemporel'" "'light'" "'l3-ok'" "$L3_INTRUDER")" "memorial publication refused"
check "Lot 3 identity: none of these calls rewrote the published copy or added an event" "$L3_SNAP_BEFORE|1" \
  "$($DB -t -A -c "select published_at || '|' || md5(content::text) from memorial_published_snapshots where memorial_id='$L3_OK';")|$(q8_published_count "$L3_OK_OWNER")"

# --- L3-7. v2 untouched ---
check "Lot 3: commit_memorial_publication_v2 keeps its own privileges (service_role only)" "false|false|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','public.commit_memorial_publication_v2(uuid,uuid,bigint,text,timestamptz,text,text,text,text,text,jsonb,jsonb)','EXECUTE') || '|' || has_function_privilege('authenticated','public.commit_memorial_publication_v2(uuid,uuid,bigint,text,timestamptz,text,text,text,text,text,jsonb,jsonb)','EXECUTE') || '|' || has_function_privilege('service_role','public.commit_memorial_publication_v2(uuid,uuid,bigint,text,timestamptz,text,text,text,text,text,jsonb,jsonb)','EXECUTE');")"

# --- L3-8. Pre/postflight and rollback (never applied automatically) ---
L3_POST=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_postflight.sql" 2>&1)
check "Lot 3 postflight: zero ECHEC, every control OK (5)" "0|5" "$(echo "$L3_POST" | grep -c 'ECHEC' || true)|$(echo "$L3_POST" | grep -c '|OK$' || true)"
check "Lot 3 postflight turns red on a client grant of v3" "1" \
  "$($DB -t -A -c "begin;" -c "grant execute on function public.$L3_V3 to authenticated;" -f "$REPO_ROOT/supabase/verifications/qg008_lot3_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
L3_PRE=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_preflight.sql" 2>&1)
check "Lot 3 preflight after application: refuses (already applied), prerequisites OK" "1|4" \
  "$(echo "$L3_PRE" | grep -c 'ECHEC' || true)|$(echo "$L3_PRE" | grep -c '|OK$' || true)"
L3_DOWN="$REPO_ROOT/supabase/rollbacks/20261102090000_qg008_lot3_publication_from_preview.down.sql"
$PSQL -d postgres -c "create database l3_down template $DB_NAME;" >/dev/null
L3_PUBLISHED_BEFORE=$($PSQL -d l3_down -t -A -c "select count(*) || '/' || (select count(*) from memorial_published_snapshots) from memorials where status='published';")
check "Lot 3 rollback applies, keeps every publication and snapshot, and the preflight is green again (5 OK)" "0|$L3_PUBLISHED_BEFORE|5" \
  "$($PSQL -d l3_down -f "$L3_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d l3_down -t -A -c "select count(*) || '/' || (select count(*) from memorial_published_snapshots) from memorials where status='published';")|$($PSQL -d l3_down -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_preflight.sql" 2>&1 | grep -c '|OK$' || true)"
check "Lot 3: ... then 20261102090000 alone re-applies, and the postflight flags the missing identity correction" "0|1" \
  "$($PSQL -d l3_down -f "$MIGRATIONS_DIR/20261102090000_qg008_lot3_publication_from_preview.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d l3_down -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)"
check "Lot 3: ... and with 20261102100000 the postflight is green again (5 OK)" "0|0|5" \
  "$($PSQL -d l3_down -f "$MIGRATIONS_DIR/20261102100000_qg008_lot3_v3_publication_identity.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d l3_down -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)|$($PSQL -d l3_down -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_postflight.sql" 2>&1 | grep -c '|OK$' || true)"
L3_ID_DOWN="$REPO_ROOT/supabase/rollbacks/20261102100000_qg008_lot3_v3_publication_identity.down.sql"
L3_BODY_0900=$($PSQL -d l3_down -t -A -c "begin;" -f "$MIGRATIONS_DIR/20261102090000_qg008_lot3_publication_from_preview.sql" -c "select md5(prosrc) from pg_proc where oid = to_regprocedure('public.$L3_V3');" -c "rollback;" 2>/dev/null | tail -1)
check "Lot 3 identity rollback restores exactly the 20261102090000 body, and the identity correction re-applies" "0|$L3_BODY_0900|0" \
  "$($PSQL -d l3_down -f "$L3_ID_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d l3_down -t -A -c "select md5(prosrc) from pg_proc where oid = to_regprocedure('public.$L3_V3');")|$($PSQL -d l3_down -f "$MIGRATIONS_DIR/20261102100000_qg008_lot3_v3_publication_identity.sql" >/dev/null 2>&1; echo $?)"
$PSQL -d postgres -c "drop database l3_down;" >/dev/null

# =====================================================================
# QG 008 — Lot 3 v4 : slug public opaque généré à la première publication
# =====================================================================
echo ""
echo "== QG 008 Lot 3 v4: public slug generated at first publication =="

L4_V4="commit_memorial_publication_v4(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb)"
L4_SLUGFN="memorial_public_slug_v1(uuid,integer)"
l4_draft() {
  # $1 owner label -> "owner|memorial" : an anchored avis draft, language set, slug NULL (the real S1 shape)
  local owner mem
  owner=$(q8_owner "$1")
  mem=$(q8_draft "$owner"); q8_anchor "$mem" "$owner" >/dev/null
  $DB -c "update memorials set language='fr' where id='$mem';" >/dev/null
  echo "$owner|$mem"
}
l4_sql() {
  # $1 memorial, $2 owner, $3 expected slug (SQL literal: null or 'x'), $4 published content — expected = stored draft
  local rev content
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$1';")
  content=$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$1';")
  echo "select outcome || '|' || slug from commit_memorial_publication_v4('$1','$2',$rev,'fr','intemporel','light',$3,'avis','$content','$4');"
}
l4_slug() { $DB -t -A -c "select coalesce(slug,'NULL') from memorials where id='$1';"; }
l4_expected() { $DB -t -A -c "select public.memorial_public_slug_v1('$1', ${2:-12});"; }

# --- L4-1. Privileges and the pure slug function ---
check "Lot 3 v4: v4 executable by service_role only" "false|false|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','public.$L4_V4','EXECUTE') || '|' || has_function_privilege('authenticated','public.$L4_V4','EXECUTE') || '|' || has_function_privilege('service_role','public.$L4_V4','EXECUTE');")"
check "Lot 3 v4: v4 is SECURITY DEFINER with an empty search_path" "true|true" \
  "$($DB -t -A -c "select prosecdef || '|' || (proconfig @> array['search_path=\"\"']) from pg_proc where oid=to_regprocedure('public.$L4_V4');")"
check "Lot 3 v4: an authenticated family cannot call v4 directly" "1" \
  "$($DB -c "set role authenticated; select * from commit_memorial_publication_v4(gen_random_uuid(),gen_random_uuid(),0,'fr','intemporel','light',null,'avis','{}','{}');" 2>&1 | grep -c 'permission denied' || true)"
check "Lot 3 v4: the slug function is callable by no client role, immutable, empty search_path" "false|false|false|i|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','public.$L4_SLUGFN','EXECUTE') || '|' || has_function_privilege('authenticated','public.$L4_SLUGFN','EXECUTE') || '|' || has_function_privilege('service_role','public.$L4_SLUGFN','EXECUTE') || '|' || provolatile::text || '|' || (proconfig @> array['search_path=\"\"']) from pg_proc where oid=to_regprocedure('public.$L4_SLUGFN');")"
check "Lot 3 v4: slug = SHA-256 prefix, matches an independent computation (fixed vector)" "10d63bbb38ba" \
  "$($DB -t -A -c "select public.memorial_public_slug_v1('00000000-0000-4000-8000-000000000000', 12);")"
check "Lot 3 v4: slug is opaque hex, deterministic, and grows by length; out of bounds -> NULL" "true|true|16|NULL|NULL" \
  "$($DB -t -A -c "with s as (select gen_random_uuid() as id) select (public.memorial_public_slug_v1(id,12) ~ '^[0-9a-f]{12}$')::text || '|' || (public.memorial_public_slug_v1(id,12) = public.memorial_public_slug_v1(id,12))::text || '|' || length(public.memorial_public_slug_v1(id,16)) || '|' || coalesce(public.memorial_public_slug_v1(id,8),'NULL') || '|' || coalesce(public.memorial_public_slug_v1(id,68),'NULL') from s;")"
check "Lot 3 v4: still no client privilege on memorials.slug" "false|false" \
  "$($DB -t -A -c "select has_column_privilege('authenticated','public.memorials','slug','UPDATE') || '|' || has_column_privilege('anon','public.memorials','slug','UPDATE');")"

# --- L4-2. First publication of a memorial WITHOUT slug (the S1 case) ---
IFS='|' read -r L4_OK_OWNER L4_OK <<<"$(l4_draft l4-ok)"
L4_OK_HERO=$(l2_media "$L4_OK" "$L4_OK_OWNER" hero ready)
l3_set_draft "$L4_OK" "$(l3_hero "$L4_OK_HERO")"
check "Lot 3 v4: a draft without slug is refused by v3 (the S1 failure, reproduced)" "1" \
  "$($DB -c "set role service_role; $(l3_v3_sql "$L4_OK" "$L4_OK_OWNER" "" "$(l3_hero "$L4_OK_HERO")")" 2>&1 | grep -c 'invalid memorial publication request' || true)"
L4_OK_SLUG=$(l4_expected "$L4_OK")
check "Lot 3 v4: v4 publishes it and returns the generated opaque slug" "published|$L4_OK_SLUG" \
  "$(svc "$(l4_sql "$L4_OK" "$L4_OK_OWNER" null "$(l3_hero "$L4_OK_HERO")")")"
check "Lot 3 v4: ... slug stored = deterministic slug of the id, status published, one snapshot, one free publication" "$L4_OK_SLUG|published|false|1|1" \
  "$(l4_slug "$L4_OK")|$(l3_state "$L4_OK")|$(q8_published_count "$L4_OK_OWNER")"
L4_OK_AT=$($DB -t -A -c "select published_at from memorial_published_snapshots where memorial_id='$L4_OK';")
check "Lot 3 v4: double click prepared before the slug existed (expected NULL) -> already_published, same slug" "already_published|$L4_OK_SLUG" \
  "$(svc "$(l4_sql "$L4_OK" "$L4_OK_OWNER" null "$(l3_hero "$L4_OK_HERO")")")"
check "Lot 3 v4: second call with the stored slug expected -> already_published" "already_published|$L4_OK_SLUG" \
  "$(svc "$(l4_sql "$L4_OK" "$L4_OK_OWNER" "'$L4_OK_SLUG'" "$(l3_hero "$L4_OK_HERO")")")"
svc_expect_error "Lot 3 v4: second call expecting ANOTHER slug -> conflict, never a success" \
  "$(l4_sql "$L4_OK" "$L4_OK_OWNER" "'autre-slug'" "$(l3_hero "$L4_OK_HERO")")" "memorial lifecycle changed"
svc_expect_error "Lot 3 v4: second call with a different published content -> conflict" \
  "$(l4_sql "$L4_OK" "$L4_OK_OWNER" null '{"hero":{"displayName":"Autre","photo":null}}')" "memorial lifecycle changed"
check "Lot 3 v4: ... nothing rewritten: same slug, same snapshot time, one snapshot, one free publication" "$L4_OK_SLUG|published|false|1|1|$L4_OK_AT" \
  "$(l4_slug "$L4_OK")|$(l3_state "$L4_OK")|$(q8_published_count "$L4_OK_OWNER")|$($DB -t -A -c "select published_at from memorial_published_snapshots where memorial_id='$L4_OK';")"

# --- L4-3. Refusals: the slug is rolled back with everything, and the NEXT attempt yields the SAME slug ---
IFS='|' read -r L4_R_OWNER L4_R <<<"$(l4_draft l4-refus)"
l3_set_draft "$L4_R" "$(l3_hero null)"
L4_R_SLUG=$(l4_expected "$L4_R")
svc_expect_error "Lot 3 v4: no Hero photo -> HD422 (v3 unchanged)" "$(l4_sql "$L4_R" "$L4_R_OWNER" null "$(l3_hero null)")" "hero photo required"
check "Lot 3 v4: ... rolled back entirely: slug still NULL, draft, no snapshot" "NULL|draft|true|0" "$(l4_slug "$L4_R")|$(l3_state "$L4_R")"
m1a_age "$L4_R_OWNER" '360 hours 1 minute'
L4_R_HERO=$(l2_media "$L4_R" "$L4_R_OWNER" hero ready)
l3_set_draft "$L4_R" "$(l3_hero "$L4_R_HERO")"
svc_expect_error "Lot 3 v4: free window closed -> HD410, refused" "$(l4_sql "$L4_R" "$L4_R_OWNER" null "$(l3_hero "$L4_R_HERO")")" "free publication window closed"
check "Lot 3 v4: ... rolled back entirely again: slug still NULL, draft, no snapshot" "NULL|draft|true|0" "$(l4_slug "$L4_R")|$(l3_state "$L4_R")"
svc_expect_error "Lot 3 v4: another owner -> 42501 before any slug is written" "$(l4_sql "$L4_R" "$L4_OK_OWNER" null "$(l3_hero "$L4_R_HERO")")" "memorial publication refused"
svc_expect_error "Lot 3 v4: a stale revision -> refused (v2 compare-and-set)" \
  "select 1 from commit_memorial_publication_v4('$L4_R','$L4_R_OWNER',999,'fr','intemporel','light',null,'avis','$(l3_hero "$L4_R_HERO")','$(l3_hero "$L4_R_HERO")');" "memorial draft changed"
svc_expect_error "Lot 3 v4: expecting a slug that does not exist yet -> conflict" "$(l4_sql "$L4_R" "$L4_R_OWNER" "'$L4_R_SLUG'" "$(l3_hero "$L4_R_HERO")")" "memorial lifecycle changed"
svc_expect_error "Lot 3 v4: a blank expected slug -> 22023" "$(l4_sql "$L4_R" "$L4_R_OWNER" "'  '" "$(l3_hero "$L4_R_HERO")")" "invalid memorial publication request"
check "Lot 3 v4: ... after every refusal: slug NULL, draft, no snapshot, no free publication" "NULL|draft|true|0|0" "$(l4_slug "$L4_R")|$(l3_state "$L4_R")|$(q8_published_count "$L4_R_OWNER")"
m1a_age "$L4_R_OWNER" '-241 hours'   # the free window is open again (history moved back to now)
check "Lot 3 v4: once allowed, the publication succeeds with EXACTLY the slug computed before the refusals" "published|$L4_R_SLUG" \
  "$(svc "$(l4_sql "$L4_R" "$L4_R_OWNER" null "$(l3_hero "$L4_R_HERO")")")"

# --- L4-4. Collision: the 12-char candidate already taken by ANOTHER memorial -> the 16-char one ---
IFS='|' read -r L4_C_OWNER L4_C <<<"$(l4_draft l4-collision)"
L4_C_HERO=$(l2_media "$L4_C" "$L4_C_OWNER" hero ready)
l3_set_draft "$L4_C" "$(l3_hero "$L4_C_HERO")"
IFS='|' read -r L4_X_OWNER L4_X <<<"$(l4_draft l4-occupant)"
$DB -c "update memorials set slug = public.memorial_public_slug_v1('$L4_C', 12) where id='$L4_X';" >/dev/null
L4_C_16=$(l4_expected "$L4_C" 16)
check "Lot 3 v4: collision on the 12-char candidate -> the 16-char candidate, published" "published|$L4_C_16" \
  "$(svc "$(l4_sql "$L4_C" "$L4_C_OWNER" null "$(l3_hero "$L4_C_HERO")")")"
check "Lot 3 v4: ... the occupant keeps its slug, both unique" "$(l4_expected "$L4_C" 12)|$L4_C_16|0" \
  "$(l4_slug "$L4_X")|$(l4_slug "$L4_C")|$($DB -t -A -c "select count(*) from (select slug from memorials where slug is not null group by slug having count(*) > 1) d;")"

# --- L4-5. Lifecycle: a memorial already past draft without slug is never given one by v4 ---
IFS='|' read -r L4_L_OWNER L4_L <<<"$(l4_draft l4-lifecycle)"
L4_L_HERO=$(l2_media "$L4_L" "$L4_L_OWNER" hero ready)
l3_set_draft "$L4_L" "$(l3_hero "$L4_L_HERO")"
$DB -c "update memorials set status='ready' where id='$L4_L';" >/dev/null
svc_expect_error "Lot 3 v4: a ready memorial without slug -> conflict, no slug generated" "$(l4_sql "$L4_L" "$L4_L_OWNER" null "$(l3_hero "$L4_L_HERO")")" "memorial lifecycle changed"
check "Lot 3 v4: ... slug still NULL" "NULL" "$(l4_slug "$L4_L")"
$DB -c "update memorials set status='draft' where id='$L4_L';" >/dev/null

# --- L4-6. Concurrency: two simultaneous first publications, one published, the other already_published, ONE slug ---
IFS='|' read -r L4_RACE_OWNER L4_RACE <<<"$(l4_draft l4-race)"
L4_RACE_HERO=$(l2_media "$L4_RACE" "$L4_RACE_OWNER" hero ready)
l3_set_draft "$L4_RACE" "$(l3_hero "$L4_RACE_HERO")"
L4_RACE_SQL="$(l4_sql "$L4_RACE" "$L4_RACE_OWNER" null "$(l3_hero "$L4_RACE_HERO")")"
L4_RACE_SLUG=$(l4_expected "$L4_RACE")
L4_CONC="$PGDATA_DIR/concurrency-l4-publish"; mkdir -p "$L4_CONC"
for i in 1 2; do
  (
    rc=0
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); $L4_RACE_SQL" >"$L4_CONC/$i.out" 2>"$L4_CONC/$i.err" || rc=$?
    echo "$rc" >"$L4_CONC/$i.rc"
  ) &
done
wait
check "Lot 3 v4: two simultaneous first publications: published + already_published, same slug, no error" "already_published|$L4_RACE_SLUG published|$L4_RACE_SLUG|0 0" \
  "$(cat "$L4_CONC"/1.out "$L4_CONC"/2.out | grep -v '^$' | sort | tr '\n' ' ' | sed 's/ $//')|$(cat "$L4_CONC"/1.rc "$L4_CONC"/2.rc | tr '\n' ' ' | sed 's/ $//')"
check "Lot 3 v4: ... one snapshot, one free publication, the slug stored once" "published|false|1|1|$L4_RACE_SLUG" "$(l3_state "$L4_RACE")|$(q8_published_count "$L4_RACE_OWNER")|$(l4_slug "$L4_RACE")"

# --- L4-7. v3 and v2 untouched by v4 ---
L3_V3_MD5_BEFORE_V4=$($DB -t -A -c "begin;" -f "$MIGRATIONS_DIR/20261102100000_qg008_lot3_v3_publication_identity.sql" -c "select md5(prosrc) from pg_proc where oid = to_regprocedure('public.$L3_V3');" -c "rollback;" 2>/dev/null | tail -1)
# 20261228090000 rewrites its conflict code, and nothing else: read back here as it was.
check "Lot 3 v4: v3 body unchanged by v4 (same md5 as after 20261102100000, conflict code aside)" "$L3_V3_MD5_BEFORE_V4" \
  "$($DB -t -A -c "select md5(replace(prosrc, '''HA409''', '''40001''')) from pg_proc where oid=to_regprocedure('public.$L3_V3');")"

# --- L4-8. Pre/postflight and rollback (never applied automatically) ---
L4_POST=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_v4_postflight.sql" 2>&1)
check "Lot 3 v4 postflight: zero ECHEC, every control OK (6)" "0|6" "$(echo "$L4_POST" | grep -c 'ECHEC' || true)|$(echo "$L4_POST" | grep -c '|OK$' || true)"
check "Lot 3 v4 postflight turns red on a client grant of v4" "1" \
  "$($DB -t -A -c "begin;" -c "grant execute on function public.$L4_V4 to authenticated;" -f "$REPO_ROOT/supabase/verifications/qg008_lot3_v4_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
check "Lot 3 v4 postflight turns red on a published memorial without slug" "1" \
  "$($DB -t -A -c "begin;" -c "update memorials set slug = null where id='$L4_OK';" -f "$REPO_ROOT/supabase/verifications/qg008_lot3_v4_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
L4_PRE=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_v4_preflight.sql" 2>&1)
check "Lot 3 v4 preflight after application: refuses (already applied), the other controls OK" "1|7" \
  "$(echo "$L4_PRE" | grep -c 'ECHEC' || true)|$(echo "$L4_PRE" | grep -c '|OK$' || true)"
L4_DOWN="$REPO_ROOT/supabase/rollbacks/20261103090000_qg008_lot3_v4_publication_slug.down.sql"
$PSQL -d postgres -c "create database l4_down template $DB_NAME;" >/dev/null
L4_SLUGS_BEFORE=$($PSQL -d l4_down -t -A -c "select count(*) || '/' || (select count(*) from memorials where status='published') from memorials where slug is not null;")
check "Lot 3 v4 rollback applies, keeps every slug and publication, v3 still there, the preflight is green again (8 OK)" "0|$L4_SLUGS_BEFORE|present|8" \
  "$($PSQL -d l4_down -f "$L4_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d l4_down -t -A -c "select count(*) || '/' || (select count(*) from memorials where status='published') from memorials where slug is not null;")|$($PSQL -d l4_down -t -A -c "select case when to_regprocedure('public.$L3_V3') is null then 'absent' else 'present' end;")|$($PSQL -d l4_down -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_v4_preflight.sql" 2>&1 | grep -c '|OK$' || true)"
check "Lot 3 v4: ... then the migration re-applies and the postflight is green again (6 OK)" "0|0|6" \
  "$($PSQL -d l4_down -f "$MIGRATIONS_DIR/20261103090000_qg008_lot3_v4_publication_slug.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d l4_down -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_v4_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)|$($PSQL -d l4_down -t -A -f "$REPO_ROOT/supabase/verifications/qg008_lot3_v4_postflight.sql" 2>&1 | grep -c '|OK$' || true)"
$PSQL -d postgres -c "drop database l4_down;" >/dev/null


# =====================================================================
# QG 016 / M1 — lecture publique sécurisée : read_public_memorial_v1(p_slug)
# =====================================================================
echo ""
echo "== QG 016 M1: secure public read of a published memorial =="

M1_FN="read_public_memorial_v1(text)"
# The harness itself grants anon SELECT on memorial_published_snapshots, memorials and memorial_drafts
# (test-only, for the RLS assertions above). M1_REAL removes exactly those test-only grants inside a
# rolled-back transaction, reproducing the privilege state the MIGRATIONS alone produce (013C).
M1_REAL="revoke select on table public.memorial_published_snapshots, public.memorials, public.memorial_drafts from anon;"
m1_count() { svc "select count(*) from public.read_public_memorial_v1($1);"; }
m1_in_tx() {
  # $1 SQL run as superuser under replica role inside a transaction, $2 SQL literal slug -> row count as service_role; always rolled back
  $DB -t -A -c "begin;" -c "set session_replication_role = replica;" -c "$1" -c "set session_replication_role = origin;" \
    -c "set role service_role; select count(*) from public.read_public_memorial_v1($2);" -c "rollback;" 2>&1 | tail -1
}

# --- M1-1. Privileges and function properties ---
check "M1: read_public_memorial_v1 executable by service_role only" "false|false|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','public.$M1_FN','EXECUTE') || '|' || has_function_privilege('authenticated','public.$M1_FN','EXECUTE') || '|' || has_function_privilege('service_role','public.$M1_FN','EXECUTE');")"
check "M1: SECURITY DEFINER, STABLE, empty search_path" "true|s|true" \
  "$($DB -t -A -c "select prosecdef || '|' || provolatile::text || '|' || (proconfig @> array['search_path=\"\"']) from pg_proc where oid=to_regprocedure('public.$M1_FN');")"
check "M1: anon cannot call it" "1" \
  "$($DB -c "set role anon; select * from public.read_public_memorial_v1('x');" 2>&1 | grep -c 'permission denied' || true)"
check "M1: authenticated cannot call it" "1" \
  "$($DB -c "set role authenticated; select * from public.read_public_memorial_v1('x');" 2>&1 | grep -c 'permission denied' || true)"
check "M1: 013C kept — published snapshots unreadable by anon, authenticated and service_role (migrations-only privileges)" "false|false|false" \
  "$($DB -t -A -c "begin;" -c "$M1_REAL" -c "select has_table_privilege('anon','public.memorial_published_snapshots','SELECT') || '|' || has_table_privilege('authenticated','public.memorial_published_snapshots','SELECT') || '|' || has_table_privilege('service_role','public.memorial_published_snapshots','SELECT');" -c "rollback;" | tail -1)"
check "M1: 013C kept — service_role still cannot read the snapshot table directly" "1" \
  "$($DB -c "set role service_role; select count(*) from public.memorial_published_snapshots;" 2>&1 | grep -c 'permission denied' || true)"
check "M1: the function body never reads the draft table" "f" \
  "$($DB -t -A -c "select prosrc like '%memorial_drafts%' from pg_proc where oid=to_regprocedure('public.$M1_FN');")"

# --- M1-2. A published avis with Hero + 2 gallery photos, and media that must NOT be returned ---
IFS='|' read -r M1_OWNER M1_MEM <<<"$(l4_draft m1-pub)"
M1_HERO=$(l2_media "$M1_MEM" "$M1_OWNER" hero ready)
M1_G1=$(l2_media "$M1_MEM" "$M1_OWNER" gallery ready)
M1_G2=$(l2_media "$M1_MEM" "$M1_OWNER" gallery ready)
M1_G_UNREF=$(l2_media "$M1_MEM" "$M1_OWNER" gallery ready)
M1_G_PENDING=$($DB -t -A -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$M1_MEM','$M1_OWNER','$M1_MEM/' || gen_random_uuid() || '/original.jpg','photo','image/jpeg','gallery','pending',100) returning id;")
M1_CONTENT="{\"hero\":{\"displayName\":\"M1\",\"photo\":{\"mediaId\":\"$M1_HERO\",\"crop\":{\"zoom\":1,\"focalX\":0.5,\"focalY\":0.5}}},\"gallery\":{\"items\":[{\"mediaId\":\"$M1_G1\"},{\"mediaId\":\"$M1_G2\"}]}}"
l3_set_draft "$M1_MEM" "$M1_CONTENT"
M1_SLUG=$(l4_expected "$M1_MEM")
check "M1 setup: the avis is published by the real v4 with its opaque slug" "published|$M1_SLUG" \
  "$(svc "$(l4_sql "$M1_MEM" "$M1_OWNER" null "$M1_CONTENT")")"

check "M1: published and visible -> exactly one row" "1" "$(m1_count "'$M1_SLUG'")"
check "M1: identity columns (id, slug, skin, variant, language, level)" "$M1_MEM|$M1_SLUG|intemporel|light|fr|avis" \
  "$(svc "select memorial_id || '|' || slug || '|' || skin || '|' || coalesce(skin_variant,'NULL') || '|' || language || '|' || access_level from public.read_public_memorial_v1('$M1_SLUG');")"
check "M1: content = the published snapshot, published_at and first_published_at = the stored ones" "true|true|true" \
  "$($DB -t -A -c "select (r.content = s.content) || '|' || (r.published_at = s.published_at) || '|' || (r.first_published_at = m.first_published_at) from public.read_public_memorial_v1('$M1_SLUG') r join memorial_published_snapshots s on s.memorial_id = r.memorial_id join memorials m on m.id = r.memorial_id;")"
check "M1: media = exactly the Hero + the 2 referenced gallery photos (unreferenced and pending excluded)" "$(printf '%s\n' "$M1_HERO" "$M1_G1" "$M1_G2" | sort | tr '\n' ',')" \
  "$(svc "select string_agg(e->>'media_id', ',' order by e->>'media_id') || ',' from public.read_public_memorial_v1('$M1_SLUG') r, jsonb_array_elements(r.media) e;")"
check "M1: each media carries purpose, storage path and dimensions keys (server-side only)" "3|3|3" \
  "$(svc "select count(*) filter (where e ? 'purpose') || '|' || count(*) filter (where e ? 'storage_path') || '|' || count(*) filter (where e ? 'width' and e ? 'height') from public.read_public_memorial_v1('$M1_SLUG') r, jsonb_array_elements(r.media) e;")"
check "M1: purposes as referenced (1 hero, 2 gallery)" "1|2" \
  "$(svc "select count(*) filter (where e->>'purpose' = 'hero') || '|' || count(*) filter (where e->>'purpose' = 'gallery') from public.read_public_memorial_v1('$M1_SLUG') r, jsonb_array_elements(r.media) e;")"
check "M1: the unreferenced and pending photos never appear" "0" \
  "$(svc "select count(*) from public.read_public_memorial_v1('$M1_SLUG') r, jsonb_array_elements(r.media) e where e->>'media_id' in ('$M1_G_UNREF','$M1_G_PENDING');")"

# --- M1-3. The draft is never the source ---
$DB -c "update memorial_drafts set content = jsonb_set(content, '{hero,displayName}', '\"BROUILLON-MODIFIE\"') where memorial_id = '$M1_MEM';" >/dev/null
check "M1: after a post-publication draft edit, the public read still returns the published snapshot" "M1|true" \
  "$($DB -t -A -c "select (r.content #>> '{hero,displayName}') || '|' || (r.content = s.content) from public.read_public_memorial_v1('$M1_SLUG') r join memorial_published_snapshots s on s.memorial_id = r.memorial_id;")"
check "M1: ... and the draft really differs (sanity)" "BROUILLON-MODIFIE" \
  "$($DB -t -A -c "select content #>> '{hero,displayName}' from memorial_drafts where memorial_id = '$M1_MEM';")"

# --- M1-4. Zero rows: bad slugs ---
check "M1: NULL slug -> 0 rows, no error" "0" "$(m1_count "null")"
check "M1: empty slug -> 0 rows" "0" "$(m1_count "''")"
check "M1: unknown slug -> 0 rows" "0" "$(m1_count "'ffffffffffff'")"
check "M1: exact match only — upper case -> 0 rows" "0" "$(m1_count "upper('$M1_SLUG')")"
check "M1: exact match only — surrounding spaces -> 0 rows" "0" "$(m1_count "' $M1_SLUG '")"
check "M1: exact match only — prefix of the slug -> 0 rows" "0" "$(m1_count "left('$M1_SLUG', 8)")"
check "M1: exact match only — LIKE wildcard is not a pattern -> 0 rows" "0" "$(m1_count "'%'")"

# --- M1-5. Zero rows: lifecycle and visibility (each in a rolled-back transaction) ---
check "M1: status editing -> 0 rows (masked, as the existing public policy; PO D3 pending)" "0" \
  "$(m1_in_tx "update memorials set status = 'editing' where id = '$M1_MEM';" "'$M1_SLUG'")"
check "M1: status archived (withdrawn) -> 0 rows" "0" \
  "$(m1_in_tx "update memorials set status = 'archived' where id = '$M1_MEM';" "'$M1_SLUG'")"
check "M1: avis past free_public_until (expired) -> 0 rows" "0" \
  "$(m1_in_tx "update memorials set first_published_at = now() - interval '50 days', free_public_until = now() - interval '5 days', free_private_until = now() + interval '25 days' where id = '$M1_MEM';" "'$M1_SLUG'")"
check "M1: avis one minute before free_public_until -> still 1 row" "1" \
  "$(m1_in_tx "update memorials set first_published_at = now() - interval '44 days', free_public_until = now() + interval '1 minute', free_private_until = now() + interval '30 days' where id = '$M1_MEM';" "'$M1_SLUG'")"
check "M1: complet, published -> 1 row (no public time limit here)" "1" \
  "$(m1_in_tx "update memorials set access_level = 'complet', access_level_changed_at = now(), free_public_until = null, free_private_until = null, free_corrections_until = null where id = '$M1_MEM';" "'$M1_SLUG'")"
check "M1: published but snapshot missing -> 0 rows" "0" \
  "$(m1_in_tx "delete from memorial_published_snapshots where memorial_id = '$M1_MEM';" "'$M1_SLUG'")"

# A draft / ready memorial carrying a slug (forced) is never public
IFS='|' read -r M1_D_OWNER M1_D <<<"$(l4_draft m1-draft)"
check "M1: draft with a (forced) slug -> 0 rows" "0" \
  "$(m1_in_tx "update memorials set slug = 'aaaaaaaaaaa1' where id = '$M1_D';" "'aaaaaaaaaaa1'")"
check "M1: ready with a (forced) slug -> 0 rows" "0" \
  "$(m1_in_tx "update memorials set slug = 'aaaaaaaaaaa2', status = 'ready' where id = '$M1_D';" "'aaaaaaaaaaa2'")"
check "M1: draft with a forced slug AND a stray snapshot row -> 0 rows (status rules)" "0" \
  "$(m1_in_tx "update memorials set slug = 'aaaaaaaaaaa3' where id = '$M1_D'; insert into memorial_published_snapshots (memorial_id, content) values ('$M1_D', '{}');" "'aaaaaaaaaaa3'")"

# --- M1-6. Media limited to what the snapshot references, of the right purpose, ready, of this memorial ---
IFS='|' read -r M1_O_OWNER M1_O <<<"$(l4_draft m1-other)"
M1_FOREIGN=$(l2_media "$M1_O" "$M1_O_OWNER" gallery ready)
m1_media_in_tx() {
  $DB -t -A -c "begin;" -c "set session_replication_role = replica;" -c "$1" -c "set session_replication_role = origin;" \
    -c "set role service_role; select coalesce(string_agg(e->>'media_id', ',' order by e->>'media_id'), '') from public.read_public_memorial_v1('$M1_SLUG') r, jsonb_array_elements(r.media) e where e->>'media_id' = '$2';" -c "rollback;" 2>&1 | tail -1
}
check "M1: a snapshot citing ANOTHER memorial's photo never returns it" "" \
  "$(m1_media_in_tx "update memorial_published_snapshots set content = jsonb_set(content, '{gallery,items}', content #> '{gallery,items}' || '[{\"mediaId\":\"$M1_FOREIGN\"}]') where memorial_id = '$M1_MEM';" "$M1_FOREIGN")"
check "M1: a hero-purpose photo cited in the gallery is not returned as gallery (purpose must match)" "1" \
  "$($DB -t -A -c "begin;" -c "set session_replication_role = replica;" -c "update memorial_published_snapshots set content = jsonb_set(content, '{gallery,items}', '[{\"mediaId\":\"$M1_HERO\"}]') where memorial_id = '$M1_MEM';" -c "set session_replication_role = origin;" -c "set role service_role; select count(*) from public.read_public_memorial_v1('$M1_SLUG') r, jsonb_array_elements(r.media) e;" -c "rollback;" 2>&1 | tail -1)"
check "M1: a referenced photo that is pending is not returned" "" \
  "$(m1_media_in_tx "update media set status = 'pending' where id = '$M1_G1';" "$M1_G1")"
check "M1: malformed gallery (not an array) -> only the Hero is returned, no error" "1" \
  "$($DB -t -A -c "begin;" -c "set session_replication_role = replica;" -c "update memorial_published_snapshots set content = jsonb_set(content, '{gallery,items}', '\"x\"') where memorial_id = '$M1_MEM';" -c "set session_replication_role = origin;" -c "set role service_role; select count(*) from public.read_public_memorial_v1('$M1_SLUG') r, jsonb_array_elements(r.media) e;" -c "rollback;" 2>&1 | tail -1)"
check "M1: a published memorial without media reference -> empty media array, not NULL" "[]" \
  "$($DB -t -A -c "begin;" -c "set session_replication_role = replica;" -c "update memorial_published_snapshots set content = '{\"hero\":{\"displayName\":\"M1\",\"photo\":null}}' where memorial_id = '$M1_MEM';" -c "set session_replication_role = origin;" -c "set role service_role; select media::text from public.read_public_memorial_v1('$M1_SLUG');" -c "rollback;" 2>&1 | tail -1)"

# --- M1-7. Read-only: calling the function writes nothing ---
M1_BEFORE=$($DB -t -A -c "select (select count(*) from memorials) || '|' || (select count(*) from memorial_published_snapshots) || '|' || (select count(*) from media) || '|' || (select count(*) from memorial_access_events) || '|' || (select coalesce(sum(revision),0) from memorial_drafts);")
svc "select count(*) from public.read_public_memorial_v1('$M1_SLUG');" >/dev/null
check "M1: the read writes nothing (same counts, same revisions)" "$M1_BEFORE" \
  "$($DB -t -A -c "select (select count(*) from memorials) || '|' || (select count(*) from memorial_published_snapshots) || '|' || (select count(*) from media) || '|' || (select count(*) from memorial_access_events) || '|' || (select coalesce(sum(revision),0) from memorial_drafts);")"

# --- M1-8. Pre/postflight and rollback (never applied automatically) ---
M1_POST=$($DB -t -A -c "begin;" -c "$M1_REAL" -f "$REPO_ROOT/supabase/verifications/qg016_m1_postflight.sql" -c "rollback;" 2>&1)
check "M1 postflight: zero ECHEC, every control OK (8)" "0|8" "$(echo "$M1_POST" | grep -c 'ECHEC' || true)|$(echo "$M1_POST" | grep -c '|OK$' || true)"
check "M1 postflight turns red on a client grant of the function" "1" \
  "$($DB -t -A -c "begin;" -c "$M1_REAL" -c "grant execute on function public.$M1_FN to anon;" -f "$REPO_ROOT/supabase/verifications/qg016_m1_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
check "M1 postflight turns red if the snapshot table is opened to anon" "1" \
  "$($DB -t -A -c "begin;" -c "$M1_REAL" -c "grant select on public.memorial_published_snapshots to anon;" -f "$REPO_ROOT/supabase/verifications/qg016_m1_postflight.sql" -c "rollback;" 2>/dev/null | grep -c "ECHEC" || true)"
M1_PRE=$($DB -t -A -c "begin;" -c "$M1_REAL" -f "$REPO_ROOT/supabase/verifications/qg016_m1_preflight.sql" -c "rollback;" 2>&1)
check "M1 preflight after application: refuses (already applied), the other controls OK" "1|5" \
  "$(echo "$M1_PRE" | grep -c 'ECHEC' || true)|$(echo "$M1_PRE" | grep -c '|OK$' || true)"
M1_DOWN="$REPO_ROOT/supabase/rollbacks/20261104090000_qg016_m1_read_public_memorial.down.sql"
$PSQL -d postgres -c "create database m1_down template $DB_NAME;" >/dev/null
$PSQL -d m1_down -c "$M1_REAL" >/dev/null  # throwaway copy: migrations-only privileges
check "M1 rollback applies, function gone, data untouched, the preflight is green again (6 OK)" "0|absent|$($DB -t -A -c "select (select count(*) from memorials where status='published') || '/' || (select count(*) from media);")|6" \
  "$($PSQL -d m1_down -f "$M1_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d m1_down -t -A -c "select case when to_regprocedure('public.$M1_FN') is null then 'absent' else 'present' end;")|$($PSQL -d m1_down -t -A -c "select (select count(*) from memorials where status='published') || '/' || (select count(*) from media);")|$($PSQL -d m1_down -t -A -f "$REPO_ROOT/supabase/verifications/qg016_m1_preflight.sql" 2>&1 | grep -c '|OK$' || true)"
check "M1: ... then the migration re-applies and the postflight is green again (8 OK)" "0|0|8" \
  "$($PSQL -d m1_down -f "$MIGRATIONS_DIR/20261104090000_qg016_m1_read_public_memorial.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d m1_down -t -A -f "$REPO_ROOT/supabase/verifications/qg016_m1_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)|$($PSQL -d m1_down -t -A -f "$REPO_ROOT/supabase/verifications/qg016_m1_postflight.sql" 2>&1 | grep -c '|OK$' || true)"
$PSQL -d postgres -c "drop database m1_down;" >/dev/null

# =====================================================================
# QG 016 — Offrandes symboliques : ouverture automatique à la publication
# =====================================================================
echo ""
echo "== QG 016 Offrandes: eligibility opened at the first publication =="

OF_FN="public.open_symbolic_offerings_on_publication_v1()"
OF_TRG="memorial_published_snapshots_open_offerings"
of_elig() { $DB -t -A -c "select coalesce((select 'open' || case when closes_at is null then '' else '|closes' end from symbolic_offering_eligibility where memorial_id='$1'),'none');"; }
of_rec() { svc "select outcome from record_symbolic_offering_v1('$1','$2',gen_random_uuid());"; }
of_cnt() { $DB -t -A -c "select count(*) from symbolic_offerings where memorial_id='$1';"; }
of_upsert_snapshot() {
  # The exact shape of commit_memorial_publication_v2's snapshot write (republication): insert ... on conflict do update.
  $DB -c "insert into memorial_published_snapshots (memorial_id, content, published_at) values ('$1', '$2', now()) on conflict (memorial_id) do update set content = excluded.content, published_at = excluded.published_at;" >/dev/null
}

# --- O1. Trigger and function properties ---
check "QG 016: AFTER INSERT FOR EACH ROW trigger on memorial_published_snapshots, enabled" "1" \
  "$($DB -t -A -c "select count(*) from pg_trigger where tgname='$OF_TRG' and tgrelid='public.memorial_published_snapshots'::regclass and not tgisinternal and tgenabled='O' and (tgtype & 1)=1 and (tgtype & 4)=4 and (tgtype & 2)=0;")"
check "QG 016: trigger function is SECURITY DEFINER with an empty search_path" "true|true" \
  "$($DB -t -A -c "select prosecdef || '|' || (proconfig @> array['search_path=\"\"']) from pg_proc where oid=to_regprocedure('$OF_FN');")"
check "QG 016: no client role (nor service_role) can execute the trigger function" "false|false|false" \
  "$($DB -t -A -c "select has_function_privilege('anon','$OF_FN','EXECUTE') || '|' || has_function_privilege('authenticated','$OF_FN','EXECUTE') || '|' || has_function_privilege('service_role','$OF_FN','EXECUTE');")"
check "QG 016: record_symbolic_offering_v1 is untouched (still service_role only)" "false|false|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','$SO_FN','EXECUTE') || '|' || has_function_privilege('authenticated','$SO_FN','EXECUTE') || '|' || has_function_privilege('service_role','$SO_FN','EXECUTE');")"

# --- O2. Free (avis) memorial: refused before publication, opened by the REAL v4 publication, three gestures ---
IFS='|' read -r OF_OWNER OF_MEM <<<"$(l4_draft of-avis)"
OF_HERO=$(l2_media "$OF_MEM" "$OF_OWNER" hero ready)
OF_CONTENT=$(l3_hero "$OF_HERO")
l3_set_draft "$OF_MEM" "$OF_CONTENT"
OF_SLUG=$(l4_expected "$OF_MEM")
check "QG 016 avis: a never-published draft has no eligibility" "none" "$(of_elig "$OF_MEM")"
check "QG 016 avis: the real v4 publication succeeds" "published|$OF_SLUG" "$(svc "$(l4_sql "$OF_MEM" "$OF_OWNER" null "$OF_CONTENT")")"
check "QG 016 avis: the publication opened the Offrandes (open-ended)" "open" "$(of_elig "$OF_MEM")"
check "QG 016 avis: bougie recorded" "recorded" "$(of_rec "$OF_SLUG" bougie)"
check "QG 016 avis: lys recorded" "recorded" "$(of_rec "$OF_SLUG" lys)"
check "QG 016 avis: coeur recorded" "recorded" "$(of_rec "$OF_SLUG" coeur)"
check "QG 016 avis: three gestures stored, counters 3|3 (ceilings untouched)" "3|3|3" \
  "$($DB -t -A -c "select (select count(*) from symbolic_offerings where memorial_id='$OF_MEM') || '|' || hour_count || '|' || day_count from symbolic_offering_rate_limits where memorial_id='$OF_MEM';")"
OF_KEY=$(svc "select gen_random_uuid();")
check "QG 016 avis: a gesture with a new key is recorded" "recorded" "$(svc "select outcome from record_symbolic_offering_v1('$OF_SLUG','lys','$OF_KEY');")"
check "QG 016 avis: the same key again is a duplicate, nothing stored twice" "duplicate|4" \
  "$(svc "select outcome from record_symbolic_offering_v1('$OF_SLUG','lys','$OF_KEY');")|$(of_cnt "$OF_MEM")"

# --- O3. Repeated publication: one row, opens_at unchanged ---
OF_OPENS=$($DB -t -A -c "select opens_at from symbolic_offering_eligibility where memorial_id='$OF_MEM';")
check "QG 016: a second v4 call is already_published (no new snapshot insert)" "already_published|$OF_SLUG" "$(svc "$(l4_sql "$OF_MEM" "$OF_OWNER" "'$OF_SLUG'" "$OF_CONTENT")")"
of_upsert_snapshot "$OF_MEM" "$OF_CONTENT"
check "QG 016: republication (v2 snapshot upsert) keeps ONE row with the same opens_at" "1|true" \
  "$($DB -t -A -c "select count(*) || '|' || bool_and(opens_at = '$OF_OPENS') from symbolic_offering_eligibility where memorial_id='$OF_MEM';")"

# --- O4. Administrative suspension: refused, never reopened by a republication ---
$DB -c "update symbolic_offering_eligibility set opens_at = now() - interval '2 days', closes_at = now() - interval '1 second' where memorial_id='$OF_MEM';" >/dev/null
OF_BEFORE=$(of_cnt "$OF_MEM")
check "QG 016 suspension: a suspended memorial refuses" "refused" "$(of_rec "$OF_SLUG" bougie)"
of_upsert_snapshot "$OF_MEM" "$OF_CONTENT"
check "QG 016 suspension: a republication does NOT reopen it" "open|closes|refused" "$(of_elig "$OF_MEM")|$(of_rec "$OF_SLUG" coeur)"
check "QG 016 suspension: every gesture received is kept" "$OF_BEFORE" "$(of_cnt "$OF_MEM")"

# --- O5. « Désactiver » kept in the published copy: open lock, but refused ---
IFS='|' read -r OF_H_OWNER OF_H_MEM <<<"$(l4_draft of-hidden)"
OF_H_HERO=$(l2_media "$OF_H_MEM" "$OF_H_OWNER" hero ready)
OF_H_CONTENT="{\"hero\":{\"displayName\":\"Lot 3\",\"photo\":{\"mediaId\":\"$OF_H_HERO\",\"crop\":{\"zoom\":1,\"focalX\":0.5,\"focalY\":0.5}}},\"presentation\":{\"hiddenSections\":[\"symbolicOfferings\"]}}"
l3_set_draft "$OF_H_MEM" "$OF_H_CONTENT"
OF_H_SLUG=$(l4_expected "$OF_H_MEM")
check "QG 016 disabled: published by v4 with the family's choice" "published|$OF_H_SLUG" "$(svc "$(l4_sql "$OF_H_MEM" "$OF_H_OWNER" null "$OF_H_CONTENT")")"
check "QG 016 disabled: the lock is open but the published choice refuses, nothing stored, no counter" "open|refused|0|0" \
  "$(of_elig "$OF_H_MEM")|$(of_rec "$OF_H_SLUG" bougie)|$(of_cnt "$OF_H_MEM")|$($DB -t -A -c "select count(*) from symbolic_offering_rate_limits where memorial_id='$OF_H_MEM';")"
of_upsert_snapshot "$OF_H_MEM" "$(l3_hero "$OF_H_HERO")"
check "QG 016 disabled: re-enabled by a republication, gestures are accepted (no reopening needed)" "recorded" "$(of_rec "$OF_H_SLUG" lys)"

# --- O6. Expired free notice (45 days): refused although the lock is open (rolled back) ---
check "QG 016 expired avis: past free_public_until -> refused" "refused" \
  "$($DB -t -A -c "begin;" -c "set session_replication_role = replica;" -c "update memorials set first_published_at = now() - interval '50 days', free_public_until = now() - interval '5 days', free_private_until = now() + interval '25 days' where id = '$OF_H_MEM';" -c "set session_replication_role = origin;" -c "set role service_role; select outcome from record_symbolic_offering_v1('$OF_H_SLUG','bougie',gen_random_uuid());" -c "rollback;" 2>&1 | tail -1)"
check "QG 016 expired avis: one minute before the end -> still recorded (rolled back)" "recorded" \
  "$($DB -t -A -c "begin;" -c "set session_replication_role = replica;" -c "update memorials set first_published_at = now() - interval '44 days', free_public_until = now() + interval '1 minute', free_private_until = now() + interval '30 days' where id = '$OF_H_MEM';" -c "set session_replication_role = origin;" -c "set role service_role; select outcome from record_symbolic_offering_v1('$OF_H_SLUG','bougie',gen_random_uuid());" -c "rollback;" 2>&1 | tail -1)"

# --- O7. Complete memorial: opened on its first snapshot, recorded ---
OF_C_MEM=$(so_memorial offrandes-qg016-complet published "")
check "QG 016 complet: no eligibility before its first snapshot" "none" "$(of_elig "$OF_C_MEM")"
$DB -c "insert into memorial_published_snapshots (memorial_id, content) values ('$OF_C_MEM', '$SNAP');" >/dev/null
check "QG 016 complet: the first snapshot opened the Offrandes, a gesture is recorded" "open|recorded" "$(of_elig "$OF_C_MEM")|$(of_rec offrandes-qg016-complet coeur)"

# --- O8. Transactional: a publication that rolls back opens nothing ---
OF_T_MEM=$(so_memorial offrandes-qg016-rollback published "")
$DB -c "begin;" -c "insert into memorial_published_snapshots (memorial_id, content) values ('$OF_T_MEM', '$SNAP');" -c "rollback;" >/dev/null
check "QG 016: a rolled-back snapshot insert leaves no eligibility (same transaction)" "none" "$(of_elig "$OF_T_MEM")"

# --- O9. Catch-up: only memorials eligible when the migration runs ---
$DB -c "alter table memorial_published_snapshots disable trigger $OF_TRG;" >/dev/null
IFS='|' read -r OF_B_OWNER OF_B_VIS <<<"$(l4_draft of-backfill-visible)"
OF_B_HERO=$(l2_media "$OF_B_VIS" "$OF_B_OWNER" hero ready); l3_set_draft "$OF_B_VIS" "$(l3_hero "$OF_B_HERO")"
svc "$(l4_sql "$OF_B_VIS" "$OF_B_OWNER" null "$(l3_hero "$OF_B_HERO")")" >/dev/null
IFS='|' read -r OF_B_OWNER2 OF_B_EXP <<<"$(l4_draft of-backfill-expired)"
OF_B_HERO2=$(l2_media "$OF_B_EXP" "$OF_B_OWNER2" hero ready); l3_set_draft "$OF_B_EXP" "$(l3_hero "$OF_B_HERO2")"
svc "$(l4_sql "$OF_B_EXP" "$OF_B_OWNER2" null "$(l3_hero "$OF_B_HERO2")")" >/dev/null
$DB -c "set session_replication_role = replica;" -c "update memorials set first_published_at = now() - interval '50 days', free_public_until = now() - interval '5 days', free_private_until = now() + interval '25 days' where id = '$OF_B_EXP';" >/dev/null
OF_B_SKIN_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','juif') returning id;")
OF_B_SKIN=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$SO_OWNER','$OF_B_SKIN_ENT','person','announcement','juif','light','fr','offrandes-qg016-juif','published',now()) returning id;")
$DB -c "insert into memorial_published_snapshots (memorial_id, content) values ('$OF_B_SKIN', '$SNAP');" >/dev/null
OF_B_DRAFT=$(so_memorial offrandes-qg016-brouillon draft "")
OF_B_SUSP=$(so_memorial offrandes-qg016-suspendu published "$SNAP")
$DB -c "insert into symbolic_offering_eligibility (memorial_id, opens_at, closes_at) values ('$OF_B_SUSP', now() - interval '2 days', now() - interval '1 hour');" >/dev/null
$DB -c "alter table memorial_published_snapshots enable trigger $OF_TRG;" >/dev/null
check "QG 016 catch-up setup: none of the five is open yet" "none|none|none|none|open|closes" \
  "$(of_elig "$OF_B_VIS")|$(of_elig "$OF_B_EXP")|$(of_elig "$OF_B_SKIN")|$(of_elig "$OF_B_DRAFT")|$(of_elig "$OF_B_SUSP")"
check "QG 016: the migration re-applies cleanly (idempotent)" "0" "$($DB -f "$MIGRATIONS_DIR/20261105090000_qg016_offerings_open_at_publication.sql" >/dev/null 2>&1; echo $?)"
check "QG 016 catch-up: published+visible opened; expired avis, other skin and draft NOT opened; suspension NOT reopened" "open|none|none|none|open|closes" \
  "$(of_elig "$OF_B_VIS")|$(of_elig "$OF_B_EXP")|$(of_elig "$OF_B_SKIN")|$(of_elig "$OF_B_DRAFT")|$(of_elig "$OF_B_SUSP")"
check "QG 016: one trigger only after re-application" "1" "$($DB -t -A -c "select count(*) from pg_trigger where tgname='$OF_TRG';")"

# --- O10. Client roles still cannot open or close anything ---
expect_error "QG 016: service_role cannot write the lock directly" "set role service_role; update symbolic_offering_eligibility set closes_at = null where memorial_id='$OF_MEM';"
expect_error "QG 016: an owner cannot write the lock" "set role authenticated; set local request.jwt.claim.sub = '$SO_AUTH'; insert into symbolic_offering_eligibility (memorial_id) values ('$OF_B_DRAFT');"

# --- O11. Pre/postflight and rollback (never applied automatically) ---
# Bench artefact only: C1 opened a memorial that has NO snapshot by hand (to prove the refusal); no code
# path can produce that row, and the postflight rightly flags it — removed before grading the state.
$DB -c "delete from symbolic_offering_eligibility e where not exists (select 1 from memorial_published_snapshots s where s.memorial_id = e.memorial_id);" >/dev/null
OF_POST=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg016_offrandes_postflight.sql" 2>&1)
check "QG 016 postflight: zero ECHEC, every control OK (8)" "0|8" "$(echo "$OF_POST" | grep -c 'ECHEC' || true)|$(echo "$OF_POST" | grep -c '|OK$' || true)"
check "QG 016 postflight turns red if the trigger is disabled" "1" \
  "$($DB -t -A -c "begin;" -c "alter table memorial_published_snapshots disable trigger $OF_TRG;" -f "$REPO_ROOT/supabase/verifications/qg016_offrandes_postflight.sql" -c "rollback;" 2>/dev/null | grep -c 'ECHEC' || true)"
OF_PRE=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/qg016_offrandes_preflight.sql" 2>&1)
check "QG 016 preflight after application: refuses (already applied, lock not empty), the other controls OK" "2|6" \
  "$(echo "$OF_PRE" | grep -c 'ECHEC' || true)|$(echo "$OF_PRE" | grep -c '|OK$' || true)"
OF_DOWN="$REPO_ROOT/supabase/rollbacks/20261105090000_qg016_offerings_open_at_publication.down.sql"
$PSQL -d postgres -c "create database of_down template $DB_NAME;" >/dev/null
OF_KEEP="$($PSQL -d of_down -t -A -c "select (select count(*) from symbolic_offerings) || '/' || (select count(*) from symbolic_offering_eligibility where closes_at is not null);")"
check "QG 016 rollback: trigger and function gone, open-ended openings removed, suspensions and every gesture kept" "0|absent|absent|0|$OF_KEEP" \
  "$($PSQL -d of_down -f "$OF_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d of_down -t -A -c "select case when exists (select 1 from pg_trigger where tgname='$OF_TRG') then 'present' else 'absent' end;")|$($PSQL -d of_down -t -A -c "select case when to_regprocedure('$OF_FN') is null then 'absent' else 'present' end;")|$($PSQL -d of_down -t -A -c "select count(*) from symbolic_offering_eligibility where closes_at is null;")|$($PSQL -d of_down -t -A -c "select (select count(*) from symbolic_offerings) || '/' || (select count(*) from symbolic_offering_eligibility where closes_at is not null);")"
check "QG 016: ... then the migration re-applies and the postflight is green again (8 OK)" "0|0|8" \
  "$($PSQL -d of_down -f "$MIGRATIONS_DIR/20261105090000_qg016_offerings_open_at_publication.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d of_down -t -A -f "$REPO_ROOT/supabase/verifications/qg016_offrandes_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)|$($PSQL -d of_down -t -A -f "$REPO_ROOT/supabase/verifications/qg016_offrandes_postflight.sql" 2>&1 | grep -c '|OK$' || true)"
$PSQL -d postgres -c "drop database of_down;" >/dev/null

echo ""
echo "== C3: public ACL hardening (20261111100000, applied on Supabase B) =="

# supabase/verifications/c3_security_postflight.sql is a photograph of
# Supabase B: on top of the posture controls it pins B's exact catalog and
# row counts (22 tables, 82 rows...), which a throwaway bench seeded with
# fixtures can never match. The bench therefore re-asserts each POSTURE
# control of that postflight, one by one and without loosening any, and
# leaves the B-specific counts to the postflight itself. It also proves the
# privileges the existing parcours need are still in place after C3.

# --- C1. The event trigger that closes every new public function -------
check "C3: event trigger present, enabled, hardened, on ddl_command_end for CREATE FUNCTION" "1" \
  "$($DB -t -A -c "select count(*) from pg_event_trigger e join pg_proc p on p.oid = e.evtfoid join pg_namespace n on n.oid = p.pronamespace where e.evtname = 'heritage_c3_close_public_function_acl' and e.evtevent = 'ddl_command_end' and e.evtenabled = 'O' and e.evttags @> array['CREATE FUNCTION']::text[] and n.nspname = 'heritage_c3' and p.proname = 'close_public_postgres_function_acl' and p.prosecdef and p.proconfig @> array['search_path=pg_catalog']::text[] and pg_get_functiondef(p.oid) like '%n.nspname = ''public''%' and pg_get_functiondef(p.oid) like '%p.proowner = ''postgres''::regrole%';")"
for role in anon authenticated service_role; do
  check "C3: $role has no USAGE on the private schema heritage_c3" "f" \
    "$($DB -t -A -c "select has_schema_privilege('$role', 'heritage_c3', 'USAGE');")"
done

# --- C2. A function created in public starts CLOSED (rolled back) -------
# acl_set guards against a NULL proacl, which means "PUBLIC may execute".
C3_PROBE=$($DB -t -A \
  -c "begin;" \
  -c "create function public.c3_bench_probe() returns integer language sql as 'select 1';" \
  -c "select (p.proacl is not null) || '|' || has_function_privilege('anon', p.oid, 'EXECUTE') || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE') || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE') || '|' || exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) from pg_proc p where p.oid = 'public.c3_bench_probe()'::regprocedure;" \
  -c "rollback;")
check "C3: a new public function grants EXECUTE to nobody (acl_set|anon|authenticated|service_role|PUBLIC)" "true|false|false|false|false" "$C3_PROBE"

# The rule every migration written after C3 must follow: CREATE OR REPLACE
# re-closes an EXISTING grant, so the grant must be re-issued after it.
C3_REPLACE=$($DB -t -A \
  -c "begin;" \
  -c "create function public.c3_bench_probe() returns integer language sql as 'select 1';" \
  -c "grant execute on function public.c3_bench_probe() to service_role;" \
  -c "select has_function_privilege('service_role', 'public.c3_bench_probe()', 'EXECUTE');" \
  -c "create or replace function public.c3_bench_probe() returns integer language sql as 'select 2';" \
  -c "select has_function_privilege('service_role', 'public.c3_bench_probe()', 'EXECUTE');" \
  -c "grant execute on function public.c3_bench_probe() to service_role;" \
  -c "select has_function_privilege('service_role', 'public.c3_bench_probe()', 'EXECUTE');" \
  -c "rollback;" | tr '\n' '|')
check "C3: CREATE OR REPLACE re-closes an existing grant; only an explicit re-grant restores it" "t|f|t|" "$C3_REPLACE"

# --- C3. New tables and sequences start closed (default privileges) -----
# The stand-ins above reproduce the platform defaults (REFERENCES, TRIGGER,
# TRUNCATE to every client role); C3 must have removed them for postgres.
check "C3: no default ACL left for postgres-owned public tables/sequences" "0" \
  "$($DB -t -A -c "select count(*) from pg_default_acl d join pg_roles o on o.oid = d.defaclrole join pg_namespace n on n.oid = d.defaclnamespace cross join lateral aclexplode(d.defaclacl) x left join pg_roles g on g.oid = x.grantee where o.rolname = 'postgres' and n.nspname = 'public' and d.defaclobjtype in ('r', 'S') and (x.grantee = 0 or g.rolname in ('anon', 'authenticated', 'service_role'));")"
C3_TABLE=$($DB -t -A \
  -c "begin;" \
  -c "create table public.c3_bench_table (id bigint generated always as identity primary key);" \
  -c "select string_agg(r || ':' || (has_table_privilege(r, 'public.c3_bench_table', 'SELECT') or has_table_privilege(r, 'public.c3_bench_table', 'INSERT') or has_table_privilege(r, 'public.c3_bench_table', 'UPDATE') or has_table_privilege(r, 'public.c3_bench_table', 'DELETE') or has_table_privilege(r, 'public.c3_bench_table', 'TRUNCATE') or has_table_privilege(r, 'public.c3_bench_table', 'REFERENCES') or has_table_privilege(r, 'public.c3_bench_table', 'TRIGGER') or has_sequence_privilege(r, pg_get_serial_sequence('public.c3_bench_table', 'id'), 'USAGE')), ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r;" \
  -c "rollback;")
check "C3: a new public table and its sequence grant nothing to any client role" "anon:false,authenticated:false,service_role:false" "$C3_TABLE"

# --- C4. The ten targeted ACLs (same matrix as the postflight) ----------
c3_acl() {
  local sig="$1"; local expected="$2"
  check "C3: EXECUTE on $sig (anon|authenticated|service_role)" "$expected" \
    "$($DB -t -A -c "select has_function_privilege('anon', p.oid, 'EXECUTE') || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE') || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE') from pg_proc p where p.oid = to_regprocedure('$sig');")"
}
c3_acl 'public.create_memorial_draft()' 'false|false|false'
c3_acl 'public.current_owner_id()' 'false|true|false'
c3_acl 'public.guard_publishing_pending_hero_cleanup_v1()' 'false|false|false'
c3_acl 'public.guard_retiring_media_references_v1()' 'false|false|false'
c3_acl 'public.memorial_content_references_media_v1(jsonb,uuid)' 'false|false|false'
c3_acl 'public.public_memorial_message_allowed_v1(uuid,text)' 'true|true|false'
c3_acl 'public.public_memorial_publication_state(uuid)' 'true|true|false'
c3_acl 'public.redeem_entitlement(uuid,uuid,text,text,text)' 'false|false|true'
c3_acl 'public.redeem_entitlement_with_activation_key(uuid,text,uuid,text,text,text)' 'false|false|true'
c3_acl 'public.set_updated_at()' 'false|false|false'

# --- C5. Complete client allowlist: nothing else in public is callable --
check "C3: anon/authenticated may execute ONLY the three allowlisted public functions" "" \
  "$($DB -t -A -c "select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')) and p.oid not in ('public.current_owner_id()'::regprocedure, 'public.public_memorial_message_allowed_v1(uuid,text)'::regprocedure, 'public.public_memorial_publication_state(uuid)'::regprocedure);")"

# --- C6. The public state helper discloses nothing about a non-public memorial
check "C3: public_memorial_publication_state is SECURITY DEFINER, search_path=\"\", published+visible only" "1" \
  "$($DB -t -A -c "select count(*) from pg_proc p where p.oid = 'public.public_memorial_publication_state(uuid)'::regprocedure and p.prosecdef and p.proconfig @> array['search_path=\"\"']::text[] and pg_get_functiondef(p.oid) like '%m.status = ''published''%' and pg_get_functiondef(p.oid) like '%public.memorial_publicly_visible_v1%';")"
# Graded AS anon, over every memorial the earlier sections left behind. The
# expectation is computed as superuser (anon cannot read memorials); the
# three populations must all be present or the check proves nothing.
C3_POP=$($DB -t -A -c "select count(*) filter (where status = 'published' and memorial_publicly_visible_v1(id, now())) || '|' || count(*) filter (where status = 'published' and not memorial_publicly_visible_v1(id, now())) || '|' || count(*) filter (where status <> 'published') from memorials;")
IFS='|' read -r C3_POP_VISIBLE C3_POP_HIDDEN C3_POP_NONPUB <<<"$C3_POP"
check "C3: bench holds published-visible, published-hidden and non-published memorials" "true|true|true" \
  "$([ "${C3_POP_VISIBLE:-0}" -gt 0 ] && echo true || echo false)|$([ "${C3_POP_HIDDEN:-0}" -gt 0 ] && echo true || echo false)|$([ "${C3_POP_NONPUB:-0}" -gt 0 ] && echo true || echo false)"
C3_VALUES=$($DB -t -A -c "select string_agg(format('(%L::uuid, %s)', id, (status = 'published' and memorial_publicly_visible_v1(id, now()))::int), ',') from memorials;")
check "C3: as anon, one row for each published+visible memorial, ZERO for every other one" "0" \
  "$($DB -t -A -c "set role anon; select count(*) from (values $C3_VALUES) v(id, expected) where (select count(*) from public.public_memorial_publication_state(v.id)) <> v.expected;")"
check "C3: as anon, an unknown memorial id returns zero rows" "0" \
  "$($DB -t -A -c "set role anon; select count(*) from public.public_memorial_publication_state(gen_random_uuid());")"

# --- C7. The parcours still holds the privileges it calls --------------
# Every RPC the application calls (grep '.rpc("' in app/ lib/ components/),
# all through the server-side service_role client. Each must stay callable
# by service_role and by no client role.
for fn in \
  admin_mutate_activation_key admin_revoke_entitlement \
  anchor_free_memorial_v1 create_free_memorial_v1 upgrade_memorial_access_v1 \
  redeem_entitlement redeem_entitlement_with_activation_key record_heritage_activation_attempt \
  commit_memorial_draft_edit_v1 commit_memorial_configuration_edit_v1 \
  reserve_memorial_media_upload_v1 finalize_memorial_media_upload_v1 \
  reserve_pending_media_cleanup_v1 finish_pending_media_cleanup_v1 \
  begin_guest_draft_transfer_v1 find_guest_draft_transfer_v1 \
  record_guest_draft_transfer_media_v1 complete_guest_draft_transfer_v1 \
  begin_guest_draft_transfer_v2 begin_guest_draft_transfer_v3 commit_memorial_artistic_identity_v1 \
  commit_memorial_publication_v2 commit_memorial_publication_v4 commit_memorial_publication_v5 \
  read_public_memorial_v1 record_symbolic_offering_v1; do
  check "C3 parcours: $fn callable by service_role only (anon|authenticated|service_role)" "false|false|true" \
    "$($DB -t -A -c "select string_agg(has_function_privilege('anon', p.oid, 'EXECUTE') || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE') || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE'), ' / ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '$fn';")"
done
# The internal helpers those RPCs reach run as their SECURITY DEFINER owner:
# prove the two public paths end to end as service_role after C3.
C3_SLUG=$($DB -t -A -c "select m.slug from memorials m where m.status = 'published' and m.slug is not null and memorial_publicly_visible_v1(m.id, now()) and exists (select 1 from memorial_published_snapshots s where s.memorial_id = m.id) limit 1;")
check "C3 parcours: the bench holds a published, visible memorial with a slug" "true" "$([ -n "$C3_SLUG" ] && echo true || echo false)"
check "C3 parcours: read_public_memorial_v1 returns it to service_role" "1" \
  "$(svc "select count(*) from public.read_public_memorial_v1('$C3_SLUG');")"
expect_error "C3 parcours: read_public_memorial_v1 stays refused to anon" \
  "set role anon; select * from public.read_public_memorial_v1('$C3_SLUG');"

# ----------------------------------------------------------------------
echo "== QG 004-B: HERITAGE e-mail proof, required by the database =="
# ----------------------------------------------------------------------
# Refusal with the expected SQLSTATE message, never just "some error".
expect_refused() {
  local desc="$1"; local sql="$2"; local needle="$3"
  local out
  if out=$($DB -t -A -c "$sql" 2>&1); then
    echo "  [FAIL] $desc (expected a refusal, statement succeeded: $out)"
    FAIL=$((FAIL + 1))
  elif printf '%s' "$out" | grep -q "$needle"; then
    echo "  [PASS] $desc"
    PASS=$((PASS + 1))
  else
    echo "  [FAIL] $desc (refused for another reason: $out)"
    FAIL=$((FAIL + 1))
  fi
}

check "QG 004-B: owner_email_verifications has RLS on" "t" \
  "$($DB -t -A -c "select relrowsecurity from pg_class where oid = 'public.owner_email_verifications'::regclass;")"
check "QG 004-B: no role holds any privilege on owner_email_verifications (anon|authenticated|service_role)" "false|false|false" \
  "$($DB -t -A -c "select has_table_privilege('anon','public.owner_email_verifications','SELECT,INSERT,UPDATE,DELETE') || '|' || has_table_privilege('authenticated','public.owner_email_verifications','SELECT,INSERT,UPDATE,DELETE') || '|' || has_table_privilege('service_role','public.owner_email_verifications','SELECT,INSERT,UPDATE,DELETE');")"
for fn in owner_email_verified_v1 record_owner_email_verification_v1 apply_owner_email_change_v1 owner_email_change_allowed_v1; do
  check "QG 004-B: $fn callable by service_role only (anon|authenticated|service_role)" "false|false|true" \
    "$($DB -t -A -c "select string_agg(has_function_privilege('anon', p.oid, 'EXECUTE') || '|' || has_function_privilege('authenticated', p.oid, 'EXECUTE') || '|' || has_function_privilege('service_role', p.oid, 'EXECUTE'), ' / ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '$fn';")"
  check "QG 004-B: $fn is SECURITY DEFINER with an empty search_path" "true|search_path=\"\"" \
    "$($DB -t -A -c "select p.prosecdef || '|' || array_to_string(p.proconfig, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '$fn';")"
done
check "QG 004-B: the guard trigger function is executable by no application role" "false|false|false" \
  "$($DB -t -A -c "select has_function_privilege('anon', 'public.require_owner_email_verified_v1()', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.require_owner_email_verified_v1()', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.require_owner_email_verified_v1()', 'EXECUTE');")"
expect_error "QG 004-B: authenticated cannot write a proof directly" \
  "set role authenticated; insert into public.owner_email_verifications (owner_id, auth_user_id, email_normalized, method) select id, auth_user_id, lower(email), 'email_otp' from public.owners limit 1;"
expect_error "QG 004-B: service_role cannot write a proof directly either (RPC only)" \
  "set role service_role; insert into public.owner_email_verifications (owner_id, auth_user_id, email_normalized, method) select id, auth_user_id, lower(email), 'email_otp' from public.owners limit 1;"

# A published memorial and its (fixture-verified) owner.
Q4_PUB=$($DB -t -A -c "select m.id || '|' || m.owner_id from memorials m join memorial_published_snapshots s on s.memorial_id = m.id join owners o on o.id = m.owner_id where o.auth_user_id is not null limit 1;")
IFS='|' read -r Q4_PUB_MEM Q4_PUB_OWNER <<<"$Q4_PUB"
check "QG 004-B: the bench holds a published memorial of a linked owner" "true" "$([ -n "$Q4_PUB_MEM" ] && echo true || echo false)"
check "QG 004-B: a verified owner may republish (snapshot write accepted)" "1" \
  "$($DB -t -A -c "begin;" -c "with u as (update memorial_published_snapshots set content = content where memorial_id = '$Q4_PUB_MEM' returning 1) select count(*) from u;" -c "rollback;" 2>&1 | grep -E '^[0-9]+$' | head -1)"
expect_refused "QG 004-B: without a proof, publication is refused by the database (HV403)" \
  "begin; delete from owner_email_verifications where owner_id = '$Q4_PUB_OWNER'; update memorial_published_snapshots set content = content where memorial_id = '$Q4_PUB_MEM'; rollback;" \
  "owner email address not verified"
expect_refused "QG 004-B: a proof for a previous address no longer counts (address changed)" \
  "begin; alter table owners disable trigger user; update owners set email = 'qg004b-moved-' || email where id = '$Q4_PUB_OWNER'; alter table owners enable trigger user; update memorial_published_snapshots set content = content where memorial_id = '$Q4_PUB_MEM'; rollback;" \
  "owner email address not verified"
expect_refused "QG 004-B: a proof bound to another Auth account does not count" \
  "begin; update owner_email_verifications set auth_user_id = gen_random_uuid() where owner_id = '$Q4_PUB_OWNER'; update memorial_published_snapshots set content = content where memorial_id = '$Q4_PUB_MEM'; rollback;" \
  "owner email address not verified"
check "QG 004-B: email_confirmed_at plays no part — owner_email_verified_v1 reads only HERITAGE's proof" "0" \
  "$($DB -t -A -c "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('owner_email_verified_v1','require_owner_email_verified_v1','record_owner_email_verification_v1') and p.prosrc ilike '%email_confirmed_at%';")"

# record_owner_email_verification_v1: by Auth account only, current address only.
Q4_AUTH=$($DB -t -A -c "select gen_random_uuid();")
Q4_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values ('$Q4_AUTH', 'qg004b-owner@example.test') returning id;")
$DB -c "delete from owner_email_verifications where owner_id = '$Q4_OWNER';" >/dev/null
check "QG 004-B: a new unverified owner is not verified" "f" "$(svc "select public.owner_email_verified_v1('$Q4_OWNER');")"
check "QG 004-B: an unknown Auth account records nothing (no_owner)" "no_owner" \
  "$(svc "select outcome from public.record_owner_email_verification_v1(gen_random_uuid(), 'qg004b-owner@example.test', 'email_otp');")"
check "QG 004-B: a code checked for ANOTHER address records nothing (email_mismatch)" "email_mismatch" \
  "$(svc "select outcome from public.record_owner_email_verification_v1('$Q4_AUTH', 'someone-else@example.test', 'email_otp');")"
check "QG 004-B: email_change is not accepted as a plain verification method" "true" \
  "$($DB -t -A -c "set role service_role; select * from public.record_owner_email_verification_v1('$Q4_AUTH', 'qg004b-owner@example.test', 'email_change');" >/dev/null 2>&1 && echo false || echo true)"
check "QG 004-B: the right account and current address record the proof (case-insensitive)" "recorded" \
  "$(svc "select outcome from public.record_owner_email_verification_v1('$Q4_AUTH', ' QG004B-Owner@Example.test ', 'email_otp');")"
check "QG 004-B: the owner is now verified" "t" "$(svc "select public.owner_email_verified_v1('$Q4_OWNER');")"
check "QG 004-B: recording again keeps a single proof" "1" \
  "$(svc "select outcome from public.record_owner_email_verification_v1('$Q4_AUTH', 'qg004b-owner@example.test', 'password_recovery');" >/dev/null; $DB -t -A -c "select count(*) from owner_email_verifications where owner_id = '$Q4_OWNER';")"

# Address change: only without free history; never onto a taken address.
check "QG 004-B: an owner without free history may change address" "t" "$(svc "select public.owner_email_change_allowed_v1('$Q4_AUTH');")"
check "QG 004-B: a taken address is refused (email_taken)" "email_taken" \
  "$(svc "select outcome from public.apply_owner_email_change_v1('$Q4_AUTH', (select email from owners where id = '$Q4_PUB_OWNER'));")"
check "QG 004-B: the address change moves owners.email and the proof together" "changed|qg004b-new@example.test|t" \
  "$(svc "select outcome from public.apply_owner_email_change_v1('$Q4_AUTH', 'QG004B-New@example.test');")|$($DB -t -A -c "select email from owners where id = '$Q4_OWNER';")|$(svc "select public.owner_email_verified_v1('$Q4_OWNER');")"
Q4_HIST_AUTH=$($DB -t -A -c "select o.auth_user_id from owners o where o.auth_user_id is not null and exists (select 1 from memorial_access_events ev where ev.owner_id = o.id) limit 1;")
check "QG 004-B: the bench holds a linked owner with free history" "true" "$([ -n "$Q4_HIST_AUTH" ] && echo true || echo false)"

# --- QG 004-B complément : correcting the address after the first save ---
echo "== QG 004-B: e-mail correction keeps the family's data and the free-offer protections =="
check "QG 004-B+: owner_email_history has RLS on and grants nothing (anon|authenticated|service_role)" "t|false|false|false" \
  "$($DB -t -A -c "select relrowsecurity from pg_class where oid = 'public.owner_email_history'::regclass;")|$($DB -t -A -c "select has_table_privilege('anon','public.owner_email_history','SELECT,INSERT,UPDATE,DELETE') || '|' || has_table_privilege('authenticated','public.owner_email_history','SELECT,INSERT,UPDATE,DELETE') || '|' || has_table_privilege('service_role','public.owner_email_history','SELECT,INSERT,UPDATE,DELETE');")"
check "QG 004-B+: owner_email_available_v1 callable by service_role only" "false|false|true" \
  "$($DB -t -A -c "select has_function_privilege('anon', 'public.owner_email_available_v1(uuid,text)', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.owner_email_available_v1(uuid,text)', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.owner_email_available_v1(uuid,text)', 'EXECUTE');")"
for fn in "owner_email_lock_v1(text)" "owners_guard_reserved_email_v1()" "owners_guard_free_email_v1()"; do
  check "QG 004-B+: $fn executable by no application role" "false|false|false" \
    "$($DB -t -A -c "select has_function_privilege('anon', 'public.$fn', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.$fn', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.$fn', 'EXECUTE');")"
done

Q4H=$($DB -t -A -c "select o.id || '|' || lower(o.email) from owners o where o.auth_user_id = '$Q4_HIST_AUTH';")
IFS='|' read -r Q4H_OWNER Q4H_OLD <<<"$Q4H"
check "QG 004-B+: the owner with free history starts verified for its current address" "t" "$(svc "select public.owner_email_verified_v1('$Q4H_OWNER');")"
expect_refused "QG 004-B+: HD423 kept — a direct UPDATE of a free-history address is still refused" \
  "update owners set email = 'qg004b-direct@example.test' where id = '$Q4H_OWNER';" \
  "bound to its free access history"
expect_refused "QG 004-B+: HD423 kept — an OLD history row does not open the door (same transaction only)" \
  "begin; insert into owner_email_history (email_normalized, owner_id, released_at, reserved) values ('$Q4H_OLD', '$Q4H_OWNER', now() - interval '1 day', true); commit; update owners set email = 'qg004b-direct2@example.test' where id = '$Q4H_OWNER';" \
  "bound to its free access history"
$DB -c "delete from owner_email_history where owner_id = '$Q4H_OWNER';" >/dev/null

Q4H_BEFORE=$($DB -t -A -c "select (select count(*) from memorial_access_events where owner_id = '$Q4H_OWNER') || '|' || coalesce((select string_agg(id || ':' || coalesce(free_anchor_at::text,'') || ':' || coalesce(free_publish_until::text,'') || ':' || coalesce(free_draft_until::text,'') || ':' || coalesce(free_public_until::text,'') || ':' || access_level || ':' || status, ',' order by id) from memorials where owner_id = '$Q4H_OWNER'), '') || '|' || coalesce((select string_agg(id || ':' || status || ':' || access_level, ',' order by id) from entitlements where owner_id = '$Q4H_OWNER'), '') || '|' || (select coalesce(w.window_opened_at::text,'') || ':' || w.publications from free_access_window_v1('$Q4H_OWNER', now()) w);")
check "QG 004-B+: the change goes through the one sanctioned path (changed)" "changed" \
  "$(svc "select outcome from public.apply_owner_email_change_v1('$Q4_HIST_AUTH', 'qg004b-corrected@example.test');")"
check "QG 004-B+: same owner_id and same Auth account after the change" "$Q4H_OWNER|$Q4_HIST_AUTH|qg004b-corrected@example.test" \
  "$($DB -t -A -c "select id || '|' || auth_user_id || '|' || email from owners where id = '$Q4H_OWNER';")"
check "QG 004-B+: events, memorial dates/levels, rights and the free window are byte-identical" "$Q4H_BEFORE" \
  "$($DB -t -A -c "select (select count(*) from memorial_access_events where owner_id = '$Q4H_OWNER') || '|' || coalesce((select string_agg(id || ':' || coalesce(free_anchor_at::text,'') || ':' || coalesce(free_publish_until::text,'') || ':' || coalesce(free_draft_until::text,'') || ':' || coalesce(free_public_until::text,'') || ':' || access_level || ':' || status, ',' order by id) from memorials where owner_id = '$Q4H_OWNER'), '') || '|' || coalesce((select string_agg(id || ':' || status || ':' || access_level, ',' order by id) from entitlements where owner_id = '$Q4H_OWNER'), '') || '|' || (select coalesce(w.window_opened_at::text,'') || ':' || w.publications from free_access_window_v1('$Q4H_OWNER', now()) w);")"
check "QG 004-B+: the proven old address is RESERVED in the history, the proof follows the new one" "t|t" \
  "$($DB -t -A -c "select reserved from owner_email_history where owner_id = '$Q4H_OWNER' and email_normalized = '$Q4H_OLD';")|$(svc "select public.owner_email_verified_v1('$Q4H_OWNER');")"
expect_refused "QG 004-B+: a NEW account cannot take the reserved old address (HD424, no fresh free quota)" \
  "insert into owners (auth_user_id, email) values (gen_random_uuid(), '$Q4H_OLD');" \
  "reserved by another owner"
check "QG 004-B+: another owner can neither see it as available nor move onto it (email_reserved)" "f|email_reserved" \
  "$(svc "select public.owner_email_available_v1('$Q4_AUTH', '$Q4H_OLD');")|$(svc "select outcome from public.apply_owner_email_change_v1('$Q4_AUTH', '$Q4H_OLD');")"
check "QG 004-B+: the same owner may come back to its own former address" "changed|t" \
  "$(svc "select outcome from public.apply_owner_email_change_v1('$Q4_HIST_AUTH', '$Q4H_OLD');")|$(svc "select public.owner_email_verified_v1('$Q4H_OWNER');")"
check "QG 004-B+: an address still held by another owner is refused (email_taken), case-insensitively" "email_taken" \
  "$(svc "select outcome from public.apply_owner_email_change_v1('$Q4_HIST_AUTH', upper((select email from owners where id = '$Q4_OWNER')));")"

# A never-proven address (a typo) is released: nobody could publish under it.
Q4T_AUTH=$($DB -t -A -c "select gen_random_uuid();")
Q4T_OWNER=$($DB -t -A -c "insert into owners (auth_user_id, email) values ('$Q4T_AUTH', 'qg004b-typo@exmaple.test') returning id;")
$DB -c "insert into memorial_access_events (memorial_id, owner_id, event, from_level, to_level) select m.id, '$Q4T_OWNER', 'free.created', 'avis', 'avis' from memorials m limit 1;" >/dev/null 2>&1 || true
$DB -c "delete from owner_email_verifications where owner_id = '$Q4T_OWNER';" >/dev/null
check "QG 004-B+: an unproven typo address is corrected and released, not reserved" "changed|f" \
  "$(svc "select outcome from public.apply_owner_email_change_v1('$Q4T_AUTH', 'qg004b-typo@example.test');")|$($DB -t -A -c "select reserved from owner_email_history where owner_id = '$Q4T_OWNER';")"
check "QG 004-B+: the released typo address can be used by its real owner" "1" \
  "$($DB -t -A -c "begin;" -c "with o as (insert into owners (auth_user_id, email) values (gen_random_uuid(), 'qg004b-typo@exmaple.test') returning 1) select count(*) from o;" -c "rollback;" 2>&1 | grep -E '^[0-9]+$' | head -1)"
check "QG 004-B+: unknown Auth account → no_owner; same address → unchanged" "no_owner|unchanged" \
  "$(svc "select outcome from public.apply_owner_email_change_v1(gen_random_uuid(), 'x@example.test');")|$(svc "select outcome from public.apply_owner_email_change_v1('$Q4_HIST_AUTH', upper('$Q4H_OLD'));")"
expect_error "QG 004-B+: authenticated cannot write the e-mail history" \
  "set role authenticated; insert into public.owner_email_history (email_normalized, owner_id, reserved) values ('x@example.test', '$Q4_OWNER', false);"
expect_error "QG 004-B+: service_role cannot write the e-mail history directly (RPC only)" \
  "set role service_role; insert into public.owner_email_history (email_normalized, owner_id, reserved) values ('x@example.test', '$Q4_OWNER', false);"

# Commercial rights.
Q4_AVIS=$($DB -t -A -c "select m.id || '|' || m.owner_id from memorials m join owners o on o.id = m.owner_id where m.access_level = 'avis' and o.auth_user_id is not null limit 1;")
IFS='|' read -r Q4_AVIS_MEM Q4_AVIS_OWNER <<<"$Q4_AVIS"
check "QG 004-B: the bench holds a free memorial of a linked owner" "true" "$([ -n "$Q4_AVIS_MEM" ] && echo true || echo false)"
expect_refused "QG 004-B: without a proof, the « complet » upgrade is refused (HV403)" \
  "begin; delete from owner_email_verifications where owner_id = '$Q4_AVIS_OWNER'; update memorials set access_level = 'complet' where id = '$Q4_AVIS_MEM'; rollback;" \
  "owner email address not verified"
expect_refused "QG 004-B: without a proof, an Etsy right cannot be linked to the owner (HV403)" \
  "begin; delete from owner_email_verifications where owner_id = '$Q4_OWNER'; insert into entitlements (access_level, source, offer_id, external_order_id) values ('complet', 'etsy', 'intemporel', 'qg004b-etsy'); update entitlements set owner_id = '$Q4_OWNER' where external_order_id = 'qg004b-etsy'; rollback;" \
  "owner email address not verified"
check "QG 004-B: a direct « avis » right still links without a proof (free save stays immediate)" "1" \
  "$($DB -t -A -c "begin;" -c "delete from owner_email_verifications where owner_id = '$Q4_OWNER';" -c "create temp table q4_direct on commit drop as with e as (insert into entitlements (access_level, source, offer_id) values ('avis', 'direct', 'intemporel') returning id) select id from e;" -c "with u as (update entitlements set owner_id = '$Q4_OWNER' where id in (select id from q4_direct) returning 1) select count(*) from u;" -c "rollback;" 2>&1 | grep -E '^[0-9]+$' | head -1)"

echo ""
echo "== QG 017: up to 3 free drafts per account, shared deadlines, free storage budget =="
$DB -c "update memorial_access_settings set free_active_drafts_per_owner = 3 where id;" >/dev/null

g7_key() { $DB -t -A -c "select gen_random_uuid();"; }
g7_preview() {
  # $1 owner, $2 transfer key -> "outcome|active|max|memorial|publish_until|draft_until"
  svc "select outcome || '|' || active_free_drafts || '|' || max_free_drafts || '|' || coalesce(memorial_id::text, '-') || '|' || coalesce(free_publish_until::text, '-') || '|' || coalesce(free_draft_until::text, '-') from preview_free_draft_save_v1('$1', '$2');"
}
g7_deadlines() { $DB -t -A -c "select free_publish_until || '|' || free_draft_until from memorials where id='$1';"; }
g7_events() { $DB -t -A -c "select count(*) from memorial_access_events where owner_id='$1';"; }
g7_finalize() {
  # $1 memorial, $2 owner, $3 media, $4 bytes
  svc "select id from finalize_memorial_media_upload_v1('$1','$2','$3','gallery','image/jpeg',$4,10,10);"
}

# --- Three drafts, the fourth refused, deadlines shared ---------------------
G7_A=$(q8_owner g7-a)
G7_K1=$(g7_key); G7_K2=$(g7_key); G7_K3=$(g7_key); G7_K4=$(g7_key)
G7_P1=$(g7_preview "$G7_A" "$G7_K1")
check "QG 017: preview of a first save — create, 0 of 3, own 10 d / 45 d" "create|0|3|-" "$(echo "$G7_P1" | cut -d'|' -f1-4)"
G7_M1=$(l2_begin "$G7_A" "$G7_K1" light "'fr'" | cut -d'|' -f2)
check "QG 017: the previewed deadlines are the ones the first save receives (within a minute)" "t|t" \
  "$($DB -t -A -c "select abs(extract(epoch from ('$(echo "$G7_P1" | cut -d'|' -f5)'::timestamptz - free_publish_until))) < 60 from memorials where id='$G7_M1';")|$($DB -t -A -c "select abs(extract(epoch from ('$(echo "$G7_P1" | cut -d'|' -f6)'::timestamptz - free_draft_until))) < 60 from memorials where id='$G7_M1';")"
G7_D1=$(g7_deadlines "$G7_M1")
check "QG 017: preview of a second save shows the SHARED deadlines exactly" "create|1|3|-|$G7_D1" "$(g7_preview "$G7_A" "$G7_K2")"
G7_M2=$(l2_begin "$G7_A" "$G7_K2" light null | cut -d'|' -f2)
G7_M3=$(l2_begin "$G7_A" "$G7_K3" light null | cut -d'|' -f2)
check "QG 017: second and third saves are created, 3 distinct drafts" "3|3" \
  "$($DB -t -A -c "select count(*) from memorials where owner_id='$G7_A';")|$($DB -t -A -c "select count(distinct memorial_id) from guest_draft_transfers where owner_id='$G7_A';")"
check "QG 017: the three drafts share one free window and one preparation deadline" "$G7_D1|$G7_D1|$G7_D1" \
  "$(g7_deadlines "$G7_M1")|$(g7_deadlines "$G7_M2")|$(g7_deadlines "$G7_M3")"
check "QG 017: only one free window is opened for the account" "1" \
  "$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$G7_A' and event='free.window_opened';")"
G7_EV=$(g7_events "$G7_A")
check "QG 017: preview at the limit — limit_reached, the latest draft named" "limit_reached|3|3|$G7_M3|-|-" "$(g7_preview "$G7_A" "$G7_K4")"
check "QG 017: a fourth save is refused, nothing created, nothing journaled" "active_draft_exists|$G7_M3|3|$G7_EV" \
  "$(l2_begin "$G7_A" "$G7_K4" light null | cut -d'|' -f1-2)|$($DB -t -A -c "select count(*) from memorials where owner_id='$G7_A';")|$(g7_events "$G7_A")"
check "QG 017: create_free_memorial_v1 refuses a fourth active free draft too" "free_draft_limit" \
  "$(svc "select outcome from create_free_memorial_v1('$G7_A','intemporel','light');")"

# --- Resume, idempotence, reconnection --------------------------------------
check "QG 017: preview of an already saved local draft — resume, its own deadlines" "resume|3|3|$G7_M2|$G7_D1" "$(g7_preview "$G7_A" "$G7_K2")"
m1a_age "$G7_A" '3 days'
G7_D1=$(g7_deadlines "$G7_M1"); G7_EV=$(g7_events "$G7_A")
check "QG 017: reconnecting 3 days later resumes the same draft, no deadline recomputed, nothing journaled" "resumed|$G7_M2|$G7_D1|$G7_EV" \
  "$(l2_begin "$G7_A" "$G7_K2" light null | cut -d'|' -f1-2)|$(g7_deadlines "$G7_M2")|$(g7_events "$G7_A")"

# --- A paid (complet) memorial is not counted -------------------------------
G7_PAID_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct', 'intemporel') returning id;")
G7_PAID=$(svc "select memorial_id from redeem_entitlement('$G7_PAID_ENT','$G7_A','person','intemporel','light');")
check "QG 017: a complete (paid) memorial opens beside the 3 free drafts and is not counted" "complet|limit_reached|3" \
  "$($DB -t -A -c "select access_level from memorials where id='$G7_PAID';")|$(g7_preview "$G7_A" "$G7_K4" | cut -d'|' -f1-2)"

# --- One free publication per account, whatever the number of drafts --------
q8_ready "$G7_M1" g7-a1 "$Q8_HERO"
svc "$(q8_v2_sql "$G7_M1" "$G7_A" g7-a1 avis "$Q8_HERO")" >/dev/null
check "QG 017: the first free publication succeeds" "published|1" "$(q8_status "$G7_M1")|$(q8_published_count "$G7_A")"
q8_ready "$G7_M2" g7-a2 "$Q8_HERO"
svc_expect_error "QG 017: a second draft of the same account cannot be published free (quota)" \
  "$(q8_v2_sql "$G7_M2" "$G7_A" g7-a2 avis "$Q8_HERO")" "free publication quota reached"
check "QG 017: ... and stays an unpublished draft with its deadlines" "ready|true|$G7_D1" \
  "$($DB -t -A -c "select status || '|' || (first_published_at is null) from memorials where id='$G7_M2';")|$(g7_deadlines "$G7_M2")"
G7_COMMON=$($DB -t -A -c "select free_draft_until from memorials where id='$G7_M2';")
check "QG 017: the published one frees a slot; the preview shows no free publication and the common deadline" "create|2|3|-|-|$G7_COMMON" \
  "$(g7_preview "$G7_A" "$G7_K4")"
G7_M4_ROW=$(l2_begin "$G7_A" "$G7_K4" light null)
G7_M4=$(echo "$G7_M4_ROW" | cut -d'|' -f2)
check "QG 017: that save is anchored without free publication, on the common deadline (no extension)" "anchored_without_free_publication|t|$G7_COMMON" \
  "$(echo "$G7_M4_ROW" | cut -d'|' -f4)|$($DB -t -A -c "select free_publish_until = free_anchor_at from memorials where id='$G7_M4';")|$($DB -t -A -c "select free_draft_until from memorials where id='$G7_M4';")"

# --- Window closed, nothing published: shared deadline, no free window -----
G7_B=$(q8_owner g7-b)
G7_B1=$(l2_begin "$G7_B" "$(g7_key)" light null | cut -d'|' -f2)
m1a_age "$G7_B" '16 days'
G7_BD=$(g7_deadlines "$G7_B1")
G7_BK=$(g7_key)
check "QG 017: after the 15-day window (10-B2), the preview offers no free publication and the SAME preparation deadline" \
  "create|1|3|-|-|$(echo "$G7_BD" | cut -d'|' -f2)" "$(g7_preview "$G7_B" "$G7_BK")"
G7_B2=$(l2_begin "$G7_B" "$G7_BK" light null | cut -d'|' -f2)
check "QG 017: the new draft gets no free window and does not extend the common deadline; the first is unchanged" \
  "t|$(echo "$G7_BD" | cut -d'|' -f2)|$G7_BD" \
  "$($DB -t -A -c "select free_publish_until = free_anchor_at from memorials where id='$G7_B2';")|$($DB -t -A -c "select free_draft_until from memorials where id='$G7_B2';")|$(g7_deadlines "$G7_B1")"

# --- Double tab at the limit: exactly one draft created ---------------------
G7_C=$(q8_owner g7-c)
l2_begin "$G7_C" "$(g7_key)" light null >/dev/null
l2_begin "$G7_C" "$(g7_key)" light null >/dev/null
G7_CONC="$PGDATA_DIR/concurrency-qg017"; mkdir -p "$G7_CONC"
for i in 1 2; do
  key=$(g7_key)
  (
    $DB -t -A -c "set role service_role; select pg_sleep(0.7); select outcome from begin_guest_draft_transfer_v1('$G7_C','$key',3,'light',null);" >"$G7_CONC/$i.out" 2>"$G7_CONC/$i.err" || true
  ) &
done
wait
check "QG 017: two simultaneous saves at 2 of 3 — one created, one refused, 3 drafts" "1|1|3" \
  "$(cat "$G7_CONC"/1.out "$G7_CONC"/2.out | grep -c '^created$' || true)|$(cat "$G7_CONC"/1.out "$G7_CONC"/2.out | grep -c '^active_draft_exists$' || true)|$($DB -t -A -c "select count(*) from memorials where owner_id='$G7_C';")"

# --- Free storage budget (bytes, per account, free-offer memorials only) ----
G7_S=$(q8_owner g7-s)
G7_S1=$(l2_begin "$G7_S" "$(g7_key)" light null | cut -d'|' -f2)
$DB -c "update memorial_access_settings set free_storage_bytes_per_owner = 1000 where id;" >/dev/null
G7_MA=$(m1a_reserve "$G7_S1" "$G7_S")
check "QG 017: under the budget, a photo is finalized" "$G7_MA" "$(g7_finalize "$G7_S1" "$G7_S" "$G7_MA" 600)"
G7_MB=$(m1a_reserve "$G7_S1" "$G7_S")
svc_expect_error "QG 017: a finalization beyond the account's free budget is refused (HD507)" \
  "select id from finalize_memorial_media_upload_v1('$G7_S1','$G7_S','$G7_MB','gallery','image/jpeg',600,10,10);" "free storage budget reached"
check "QG 017: the refused photo stays pending, nothing is deleted" "pending|2" \
  "$($DB -t -A -c "select status from media where id='$G7_MB';")|$($DB -t -A -c "select count(*) from media where memorial_id='$G7_S1';")"
check "QG 017: a photo that fits exactly is accepted" "$G7_MB" "$(g7_finalize "$G7_S1" "$G7_S" "$G7_MB" 400)"
G7_MX=$(g7_key)
svc_expect_error "QG 017: once the budget is used, a new upload is refused at reservation" \
  "select id from reserve_memorial_media_upload_v1('$G7_S1','$G7_S','$G7_MX','$G7_S1/$G7_MX/original.jpg','gallery','image/jpeg');" "free storage budget reached"
G7_SP_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct', 'intemporel') returning id;")
G7_SP=$(svc "select memorial_id from redeem_entitlement('$G7_SP_ENT','$G7_S','person','intemporel','light');")
G7_MP=$(m1a_reserve "$G7_SP" "$G7_S")
check "QG 017: a complete (paid) memorial of the same account is never limited by the free budget" "$G7_MP" "$(g7_finalize "$G7_SP" "$G7_S" "$G7_MP" 50000)"
check "QG 017: the free budget counts only free-offer memorials" "1000" "$($DB -t -A -c "select public.owner_free_storage_bytes_v1('$G7_S');")"
G7_MANY=0
for n in $(seq 1 60); do
  id=$(m1a_reserve "$G7_SP" "$G7_S" 2>/dev/null) && g7_finalize "$G7_SP" "$G7_S" "$id" 350000 >/dev/null 2>&1 && G7_MANY=$((G7_MANY + 1))
done
check "QG 017: no photo-count cap — 60 more photos are prepared on the complete memorial" "60" "$G7_MANY"
$DB -c "update memorial_access_settings set free_storage_bytes_per_owner = 314572800 where id;" >/dev/null
G7_MANY=0
for n in $(seq 1 60); do
  id=$(m1a_reserve "$G7_S1" "$G7_S" 2>/dev/null) && g7_finalize "$G7_S1" "$G7_S" "$id" 350000 >/dev/null 2>&1 && G7_MANY=$((G7_MANY + 1))
done
check "QG 017: with the 300 MB budget, a FREE draft prepares 60 more typical photos (premium preparation stays possible)" "60" "$G7_MANY"

# --- Privileges -------------------------------------------------------------
for fn in "preview_free_draft_save_v1(uuid,text)|false|false|true" "owner_free_storage_bytes_v1(uuid)|false|false|false" "guard_free_storage_budget_v1()|false|false|false"; do
  sig=${fn%%|*}; expect=${fn#*|}
  check "QG 017: $sig executable by (anon|authenticated|service_role)" "$expect" \
    "$($DB -t -A -c "select has_function_privilege('anon', 'public.$sig', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.$sig', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.$sig', 'EXECUTE');")"
  check "QG 017: $sig is SECURITY DEFINER with an empty search_path" "true|search_path=\"\"" \
    "$($DB -t -A -c "select p.prosecdef || '|' || array_to_string(p.proconfig, ',') from pg_proc p where p.oid = 'public.$sig'::regprocedure;")"
done

echo ""
echo "== QG 017 A2: the account's free publication status, from the rules themselves =="
a2_status() {
  # $1 owner -> free_status|window_status|window_until|quota_used|publications|waiver|renews_at|renewal|active|max
  svc "select free_status || '|' || coalesce(window_status, '-') || '|' || coalesce(window_until::text, '-') || '|' || coalesce(quota_used::text, '-') || '|' || coalesce(publications_in_period::text, '-') || '|' || coalesce(waiver_active::text, '-') || '|' || coalesce(renews_at::text, '-') || '|' || renewal || '|' || coalesce(active_free_drafts::text, '-') || '|' || max_free_drafts from owner_free_publication_status_v1('$1');"
}
a2_field() { a2_status "$1" | cut -d'|' -f"$2"; }
a2_rule_at() {
  # $1 owner, $2 instant, $3 optional "before" -> the rule's outcome at that instant (or 1 µs before)
  local at="'$2'::timestamptz"
  [ "${3:-}" = before ] && at="$at - interval '1 microsecond'"
  $DB -t -A -c "select outcome from free_window_status_v1('$1', $at);"
}
a2_publish() {
  # $1 memorial, $2 owner, $3 slug -> status after a free publication
  q8_ready "$1" "$3" "$Q8_HERO"
  svc "$(q8_v2_sql "$1" "$2" "$3" avis "$Q8_HERO")" >/dev/null
  q8_status "$1"
}

# --- Exact end of a sliding period (same inequality as the rules) ----------
for row in \
  "2026-11-15 09:00:00+00|12 months|2027-11-15 09:00:00+00" \
  "2026-11-15 09:00:00+00|240 hours|2026-11-25 09:00:00+00" \
  "2028-02-29 12:00:00+00|12 months|2029-03-01 00:00:00+00" \
  "2027-01-31 12:00:00+00|1 mon|2027-03-01 00:00:00+00"; do
  IFS='|' read -r a2_start a2_period a2_expected <<<"$row"
  check "QG 017 A2: free_period_end_v1($a2_start, $a2_period) is the exact first instant the event stops counting" "$a2_expected|true|false" \
    "$($DB -t -A -c "set timezone = 'UTC'; select free_period_end_v1('$a2_start', '$a2_period')::text || '|' || (free_period_end_v1('$a2_start', '$a2_period') - interval '$a2_period' >= '$a2_start'::timestamptz) || '|' || ((free_period_end_v1('$a2_start', '$a2_period') - interval '1 microsecond') - interval '$a2_period' >= '$a2_start'::timestamptz);" | tail -1)"
done

# --- 1. New account, nothing saved -----------------------------------------
A2_NEW=$(q8_owner a2-new)
check "QG 017 A2 (1): a new account — a free right that opens at the next save, 0 of 3 drafts" \
  "opens_on_next_save|open_new|-|false|0|false|-|not_applicable|0|3" "$(a2_status "$A2_NEW")"

# --- 2. Three drafts inside the window ---------------------------------------
A2_WIN=$(q8_owner a2-window)
A2_W1=$(l2_begin "$A2_WIN" "$(g7_key)" light null | cut -d'|' -f2)
l2_begin "$A2_WIN" "$(g7_key)" light null >/dev/null
l2_begin "$A2_WIN" "$(g7_key)" light null >/dev/null
A2_W_UNTIL=$($DB -t -A -c "select free_publish_until from memorials where id='$A2_W1';")
check "QG 017 A2 (2): three drafts in the window — window open until the drafts' own date, 3 of 3" \
  "window_open|inherit|$A2_W_UNTIL|false|0|false|-|not_applicable|3|3" "$(a2_status "$A2_WIN")"
check "QG 017 A2 (2): ... the same date on every draft" "1" \
  "$($DB -t -A -c "select count(distinct free_publish_until) from memorials where owner_id='$A2_WIN';")"

# --- 3. Window elapsed, nothing published ------------------------------------
A2_EXP=$(q8_owner a2-expired)
l2_begin "$A2_EXP" "$(g7_key)" light null >/dev/null
m1a_age "$A2_EXP" '16 days'
A2_EXP_RENEW=$($DB -t -A -c "select free_period_end_v1(max(created_at), (select free_window_cycle from memorial_access_settings where id)) from memorial_access_events where owner_id='$A2_EXP' and event='free.window_opened';")
check "QG 017 A2 (3): window elapsed, nothing published — expired, renewal at the end of the window cycle" \
  "expired|unavailable|-|false|0|false|$A2_EXP_RENEW|scheduled|1|3" "$(a2_status "$A2_EXP")"
check "QG 017 A2 (3): renews_at is exact — the rule still refuses 1 µs before, grants a new window at it" "unavailable|open_new" \
  "$(a2_rule_at "$A2_EXP" "$(a2_field "$A2_EXP" 7)" before)|$(a2_rule_at "$A2_EXP" "$(a2_field "$A2_EXP" 7)")"

# --- 4. A free publication made; other drafts keep a future date --------------
A2_USED=$(q8_owner a2-used)
A2_U1=$(l2_begin "$A2_USED" "$(g7_key)" light null | cut -d'|' -f2)
A2_U2=$(l2_begin "$A2_USED" "$(g7_key)" light null | cut -d'|' -f2)
check "QG 017 A2 (4): the first free publication succeeds" "published" "$(a2_publish "$A2_U1" "$A2_USED" a2-used-1)"
A2_USED_RENEW=$($DB -t -A -c "select free_period_end_v1(max(created_at), (select free_publication_quota_window from memorial_access_settings where id)) from memorial_access_events where owner_id='$A2_USED' and event='free.first_published';")
check "QG 017 A2 (4): used — although the other draft still carries a future free date" \
  "used|unavailable|-|true|1|false|$A2_USED_RENEW|scheduled|1|3|t" \
  "$(a2_status "$A2_USED")|$($DB -t -A -c "select free_publish_until > now() from memorials where id='$A2_U2';")"
svc_expect_error "QG 017 A2 (4): ... and the rule indeed refuses that draft's free publication" \
  "$(q8_ready "$A2_U2" a2-used-2 "$Q8_HERO"; q8_v2_sql "$A2_U2" "$A2_USED" a2-used-2 avis "$Q8_HERO")" "free publication quota reached"

# --- 5. Published free, then upgraded to the complete offer ------------------
check "QG 017 A2 (5): the free publication is upgraded to complete" "upgraded|complet" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$A2_U1','$A2_USED','direct_payment','pay-a2-upgrade');")|$($DB -t -A -c "select access_level from memorials where id='$A2_U1';")"
check "QG 017 A2 (5): ... the right stays USED, same renewal" "used|true|1|$A2_USED_RENEW|scheduled" \
  "$(a2_status "$A2_USED" | cut -d'|' -f1,4,5,7,8)"

# --- 6. Published free, then archived -----------------------------------------
A2_ARC=$(q8_owner a2-archived)
A2_A1=$(l2_begin "$A2_ARC" "$(g7_key)" light null | cut -d'|' -f2)
a2_publish "$A2_A1" "$A2_ARC" a2-archived >/dev/null
$DB -c "update memorials set status = 'archived' where id = '$A2_A1';" >/dev/null
check "QG 017 A2 (6): published free then archived — still used" "archived|used|true|1|scheduled" \
  "$(q8_status "$A2_A1")|$(a2_status "$A2_ARC" | cut -d'|' -f1,4,5,8)"

# --- 7. Twelve months later -----------------------------------------------------
check "QG 017 A2 (7): renews_at is exact for a used right — refused 1 µs before, open at it" "unavailable|open_new" \
  "$(a2_rule_at "$A2_USED" "$A2_USED_RENEW" before)|$(a2_rule_at "$A2_USED" "$A2_USED_RENEW")"
m1a_age "$A2_USED" '12 months 1 day'
check "QG 017 A2 (7): 12 months and a day later — a new right, opening at the next save" \
  "opens_on_next_save|open_new|false|0|-|not_applicable" "$(a2_status "$A2_USED" | cut -d'|' -f1,2,4,5,7,8)"

# --- 8. Administrative waiver ---------------------------------------------------
A2_WVR=$(q8_owner a2-waiver)
A2_V1=$(l2_begin "$A2_WVR" "$(g7_key)" light null | cut -d'|' -f2)
a2_publish "$A2_V1" "$A2_WVR" a2-waiver-1 >/dev/null
check "QG 017 A2 (8): before the waiver — used" "used|false" "$(a2_status "$A2_WVR" | cut -d'|' -f1,6)"
check "QG 017 A2 (8): an administrative waiver is granted" "granted" "$(q8_grant "$A2_WVR" a2-waiver)"
check "QG 017 A2 (8): waiver, no window yet — a right that opens at the next save" \
  "opens_on_next_save|waiver_new|true|true|-|not_applicable" "$(a2_status "$A2_WVR" | cut -d'|' -f1,2,4,6,7,8)"
A2_V2=$(l2_begin "$A2_WVR" "$(g7_key)" light null | cut -d'|' -f2)
check "QG 017 A2 (8): after a new save the waiver window is open, until that draft's own date" \
  "window_open|waiver_inherit|$($DB -t -A -c "select free_publish_until from memorials where id='$A2_V2';")|true" \
  "$(a2_status "$A2_WVR" | cut -d'|' -f1,2,3,6)"
check "QG 017 A2 (8): the waived free publication succeeds" "published" "$(a2_publish "$A2_V2" "$A2_WVR" a2-waiver-2)"
check "QG 017 A2 (8): once the waiver is consumed — used again, no active waiver" "used|2|false|scheduled" \
  "$(a2_status "$A2_WVR" | cut -d'|' -f1,5,6,8)"

# --- 9. Unknown owner, invalid request -----------------------------------------
check "QG 017 A2 (9): an unknown account gets an explicit refusal, no date" "refused|-|-|-|-|-|-|undetermined|-|3" \
  "$(a2_status "$(g7_key)")"
svc_expect_error "QG 017 A2 (9): a request without an account is refused" \
  "select * from owner_free_publication_status_v1(null);" "invalid free publication status request"

# --- 10. Reading writes nothing ------------------------------------------------
A2_STATE="select (select count(*) from memorial_access_events) || '|' || (select md5(string_agg(id::text || coalesce(free_anchor_at::text,'') || coalesce(free_publish_until::text,'') || coalesce(free_draft_until::text,'') || coalesce(first_published_at::text,'') || access_level || status, ',' order by id)) from memorials) || '|' || (select md5(coalesce(string_agg(id::text || coalesce(window_opened_at::text,'') || coalesce(consumed_at::text,''), ',' order by id), '')) from free_publication_waivers);"
A2_BEFORE=$($DB -t -A -c "$A2_STATE")
for o in "$A2_NEW" "$A2_WIN" "$A2_EXP" "$A2_USED" "$A2_ARC" "$A2_WVR"; do for n in 1 2 3; do a2_status "$o" >/dev/null; done; done
check "QG 017 A2 (10): reading the status 18 times writes no event, no deadline, no waiver" "$A2_BEFORE" "$($DB -t -A -c "$A2_STATE")"
check "QG 017 A2 (10): both functions are STABLE (PostgreSQL forbids writes in them)" "s|s" \
  "$($DB -t -A -c "select provolatile from pg_proc where oid = 'public.owner_free_publication_status_v1(uuid)'::regprocedure;")|$($DB -t -A -c "select provolatile from pg_proc where oid = 'public.free_period_end_v1(timestamptz,interval)'::regprocedure;")"

# --- Privileges -------------------------------------------------------------------
for fn in "owner_free_publication_status_v1(uuid)|false|false|true" "free_period_end_v1(timestamptz,interval)|false|false|false"; do
  sig=${fn%%|*}; expect=${fn#*|}
  check "QG 017 A2: $sig executable by (anon|authenticated|service_role)" "$expect" \
    "$($DB -t -A -c "select has_function_privilege('anon', 'public.$sig', 'EXECUTE') || '|' || has_function_privilege('authenticated', 'public.$sig', 'EXECUTE') || '|' || has_function_privilege('service_role', 'public.$sig', 'EXECUTE');")"
  check "QG 017 A2: $sig is SECURITY DEFINER with an empty search_path" "true|search_path=\"\"" \
    "$($DB -t -A -c "select p.prosecdef || '|' || array_to_string(p.proconfig, ',') from pg_proc p where p.oid = 'public.$sig'::regprocedure;")"
done

# =====================================================================
# Lot 2 — optional signature of a symbolic offering (20261116120000)
# =====================================================================
echo ""
echo "== Lot 2: optional offering signature, private to the family =="

L2S_FN='public.sign_symbolic_offering_v1(text,uuid,text)'
l2s_sign() {
  # $1 slug, $2 idempotency key, $3 signature (SQL literal, already quoted)
  svc "select outcome from sign_symbolic_offering_v1('$1','$2',$3);"
}
l2s_sig() { $DB -t -A -c "select coalesce(signature, '<null>') || '|' || (signed_at is not null) from symbolic_offerings where idempotency_key='$1';"; }

L2S_MEM=$(so_memorial lot2-signature published "$SNAP")
L2S_OTHER_MEM=$(so_memorial lot2-signature-other published "$SNAP")
check "Lot 2: the first publication opened both memorials (QG 016 unchanged)" "2" "$($DB -t -A -c "select count(*) from symbolic_offering_eligibility where memorial_id in ('$L2S_MEM','$L2S_OTHER_MEM') and closes_at is null;")"

# --- S1. The anonymous gesture is unchanged ---
L2S_ANON=$(svc "select gen_random_uuid();")
check "Lot 2 (S1): record_symbolic_offering_v1 still records an anonymous gesture" "recorded" "$(so_record lot2-signature lys "$L2S_ANON")"
check "Lot 2 (S1): an unsigned gesture has no signature and no signing time" "<null>|false" "$(l2s_sig "$L2S_ANON")"

# --- S2. Signing the gesture just recorded ---
L2S_KEY=$(svc "select gen_random_uuid();")
so_record lot2-signature bougie "$L2S_KEY" >/dev/null
check "Lot 2 (S2): a recorded gesture is signed" "signed" "$(l2s_sign lot2-signature "$L2S_KEY" "'Marie'")"
check "Lot 2 (S2): the signature and its time are stored on THAT gesture" "Marie|true" "$(l2s_sig "$L2S_KEY")"
check "Lot 2 (S2): signing creates no gesture (still 2 on this memorial)" "2" "$(so_count "$L2S_MEM")"
check "Lot 2 (S2): signing is not counted against the ceilings" "2|2" "$($DB -t -A -c "select hour_count || '|' || day_count from symbolic_offering_rate_limits where memorial_id='$L2S_MEM';")"
check "Lot 2 (S2): the same signature sent again is the success it already was" "already_signed" "$(l2s_sign lot2-signature "$L2S_KEY" "'Marie'")"
check "Lot 2 (S2): a different signature never replaces the first" "refused|Marie|true" "$(l2s_sign lot2-signature "$L2S_KEY" "'Paul'")|$(l2s_sig "$L2S_KEY")"

# --- S3. Only the right gesture, only in time ---
check "Lot 2 (S3): an unknown slug is refused" "refused" "$(l2s_sign lot2-inconnu "$L2S_ANON" "'Marie'")"
check "Lot 2 (S3): an unknown key is refused" "refused" "$(l2s_sign lot2-signature "$(svc "select gen_random_uuid();")" "'Marie'")"
check "Lot 2 (S3): a key used on ANOTHER memorial is refused, nothing written" "refused|<null>|false" "$(l2s_sign lot2-signature-other "$L2S_ANON" "'Marie'")|$(l2s_sig "$L2S_ANON")"
L2S_LATE=$(svc "select gen_random_uuid();")
so_record lot2-signature coeur "$L2S_LATE" >/dev/null
$DB -c "update symbolic_offerings set created_at = now() - interval '31 minutes' where idempotency_key='$L2S_LATE';" >/dev/null
check "Lot 2 (S3): a gesture older than 30 minutes can no longer be signed" "refused|<null>|false" "$(l2s_sign lot2-signature "$L2S_LATE" "'Marie'")|$(l2s_sig "$L2S_LATE")"

# --- S4. Shape: what the server normalises, the database enforces ---
L2S_UNI=$(svc "select gen_random_uuid();")
so_record lot2-signature lys "$L2S_UNI" >/dev/null
check "Lot 2 (S4): accents, apostrophes and an emoji are kept, exactly 40 characters accepted" "signed|40" \
  "$(l2s_sign lot2-signature "$L2S_UNI" "'Élise D''Arc 🌸 ' || repeat('a', 26)")|$($DB -t -A -c "select char_length(signature) from symbolic_offerings where idempotency_key='$L2S_UNI';")"
L2S_BAD=$(svc "select gen_random_uuid();")
so_record lot2-signature lys "$L2S_BAD" >/dev/null
svc_expect_error "Lot 2 (S4): 41 characters are rejected" "select * from sign_symbolic_offering_v1('lot2-signature','$L2S_BAD',repeat('a', 41));" "invalid symbolic offering signature request"
svc_expect_error "Lot 2 (S4): an empty signature is rejected" "select * from sign_symbolic_offering_v1('lot2-signature','$L2S_BAD','');" "invalid symbolic offering signature request"
svc_expect_error "Lot 2 (S4): surrounding spaces are rejected" "select * from sign_symbolic_offering_v1('lot2-signature','$L2S_BAD',' Marie');" "invalid symbolic offering signature request"
svc_expect_error "Lot 2 (S4): a line break is rejected" "select * from sign_symbolic_offering_v1('lot2-signature','$L2S_BAD',E'Ma\nrie');" "invalid symbolic offering signature request"
svc_expect_error "Lot 2 (S4): a text-direction override is rejected" "select * from sign_symbolic_offering_v1('lot2-signature','$L2S_BAD',U&'Ma\202Erie');" "invalid symbolic offering signature request"
svc_expect_error "Lot 2 (S4): a zero-width space is rejected" "select * from sign_symbolic_offering_v1('lot2-signature','$L2S_BAD',U&'Ma\200Brie');" "invalid symbolic offering signature request"
svc_expect_error "Lot 2 (S4): a missing key is rejected" "select * from sign_symbolic_offering_v1('lot2-signature',null,'Marie');" "invalid symbolic offering signature request"
check "Lot 2 (S4): every rejected request left the gesture unsigned" "<null>|false" "$(l2s_sig "$L2S_BAD")"
expect_error "Lot 2 (S4): the column refuses 41 characters even outside the function" "update symbolic_offerings set signature = repeat('a', 41), signed_at = now() where idempotency_key='$L2S_BAD';"
expect_error "Lot 2 (S4): a signature without its signing time is refused" "update symbolic_offerings set signature = 'Marie' where idempotency_key='$L2S_BAD';"
expect_error "Lot 2 (S4): a signing time before the gesture is refused" "update symbolic_offerings set signature = 'Marie', signed_at = created_at - interval '1 second' where idempotency_key='$L2S_BAD';"

# --- S5. Concurrent signatures of one gesture: exactly one is kept ---
L2S_RACE=$(svc "select gen_random_uuid();")
so_record lot2-signature coeur "$L2S_RACE" >/dev/null
for i in 1 2 3 4 5; do
  (l2s_sign lot2-signature "$L2S_RACE" "'Proche $i'" > "$PGDATA_DIR/l2s_race_$i") &
done
wait
check "Lot 2 (S5): five concurrent signatures of one gesture: one signed, four refused" "refused=4 signed=1" \
  "$(cat "$PGDATA_DIR"/l2s_race_* | sort | uniq -c | awk '{print $2 "=" $1}' | tr '\n' ' ' | sed 's/ $//')"
check "Lot 2 (S5): the kept signature is the one that won" "1" "$($DB -t -A -c "select count(*) from symbolic_offerings where idempotency_key='$L2S_RACE' and signature like 'Proche _';")"

# --- S6. Privacy: the family reads it, nobody else, and nobody writes it ---
check "Lot 2 (S6): authenticated holds NO table-level privilege on symbolic_offerings" "false|false|false|false" \
  "$($DB -t -A -c "select has_table_privilege('authenticated','public.symbolic_offerings','SELECT') || '|' || has_table_privilege('authenticated','public.symbolic_offerings','INSERT') || '|' || has_table_privilege('authenticated','public.symbolic_offerings','UPDATE') || '|' || has_table_privilege('authenticated','public.symbolic_offerings','DELETE');")"
check "Lot 2 (S6): authenticated reads exactly these columns (never the idempotency key)" "created_at,id,kind,memorial_id,read_at,signature,signed_at" \
  "$($DB -t -A -c "select string_agg(column_name, ',' order by column_name) from information_schema.columns c where table_schema='public' and table_name='symbolic_offerings' and has_column_privilege('authenticated', 'public.symbolic_offerings', c.column_name, 'SELECT');")"
check "Lot 2 (S6): authenticated may UPDATE no column" "0" \
  "$($DB -t -A -c "select count(*) from information_schema.columns c where table_schema='public' and table_name='symbolic_offerings' and has_column_privilege('authenticated', 'public.symbolic_offerings', c.column_name, 'UPDATE');")"
check "Lot 2 (S6): anon reads no column at all" "0" \
  "$($DB -t -A -c "select count(*) from information_schema.columns c where table_schema='public' and table_name='symbolic_offerings' and has_column_privilege('anon', 'public.symbolic_offerings', c.column_name, 'SELECT');")"
check "Lot 2 (S6): the family reads its signatures (the Carnet's own query)" "Marie" \
  "$(as_owner "$SO_AUTH" "select signature from symbolic_offerings where memorial_id='$L2S_MEM' and kind='bougie' order by created_at desc limit 1;")"
check "Lot 2 (S6): the family still counts its gestures (the counters' own query)" "t" \
  "$(as_owner "$SO_AUTH" "select count(*) > 0 from symbolic_offerings where memorial_id='$L2S_MEM' and kind='lys';")"
check "Lot 2 (S6): another owner reads no signature" "0" "$(as_owner "$SO_OTHER_AUTH" "select count(*) from symbolic_offerings where signature is not null;")"
expect_error "Lot 2 (S6): the family can no longer read the idempotency key" "set role authenticated; set local request.jwt.claim.sub = '$SO_AUTH'; select idempotency_key from symbolic_offerings limit 1;"
expect_error "Lot 2 (S6): the family cannot write a signature directly" "set role authenticated; set local request.jwt.claim.sub = '$SO_AUTH'; update symbolic_offerings set signature = 'Forgée', signed_at = now() where memorial_id='$L2S_MEM';"
expect_error "Lot 2 (S6): a visitor cannot read signatures" "set role anon; select signature from symbolic_offerings;"
for role in anon authenticated; do
  check "Lot 2 (S6): $role cannot execute sign_symbolic_offering_v1" "f" "$($DB -t -A -c "select has_function_privilege('$role','$L2S_FN','EXECUTE');")"
done
check "Lot 2 (S6): service_role alone executes sign_symbolic_offering_v1" "t" "$($DB -t -A -c "select has_function_privilege('service_role','$L2S_FN','EXECUTE');")"
check "Lot 2 (S6): PUBLIC has no execute privilege on sign_symbolic_offering_v1" "f" "$($DB -t -A -c "select exists (select 1 from pg_proc p cross join lateral aclexplode(p.proacl) a where p.oid='$L2S_FN'::regprocedure and a.grantee=0 and a.privilege_type='EXECUTE');")"
check "Lot 2 (S6): sign_symbolic_offering_v1 is SECURITY DEFINER with an empty search_path" "true|search_path=\"\"" "$($DB -t -A -c "select prosecdef || '|' || array_to_string(proconfig, ',') from pg_proc where oid='$L2S_FN'::regprocedure;")"
check "Lot 2 (S6): the public read of a memorial never mentions offerings or signatures" "0" \
  "$($DB -t -A -c "select count(*) from pg_proc where proname like 'read_public_memorial%' and (prosrc ilike '%symbolic_offerings%' or prosrc ilike '%signature%');")"
check "Lot 2 (S6): record_symbolic_offering_v1 has no signature parameter" "p_slug,p_kind,p_idempotency_key,outcome" \
  "$($DB -t -A -c "select array_to_string(proargnames, ',') from pg_proc where oid='public.record_symbolic_offering_v1(text,text,uuid)'::regprocedure;")"

# --- S7. Pre/postflight and rollback (never applied automatically) ---
L2S_POST=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/lot2_signature_postflight.sql" 2>&1)
check "Lot 2 postflight: zero ECHEC, every control OK (10)" "0|10" "$(echo "$L2S_POST" | grep -c 'ECHEC' || true)|$(echo "$L2S_POST" | grep -c '|OK$' || true)"
check "Lot 2 postflight turns red if the idempotency key becomes readable again" "1" \
  "$($DB -t -A -c "begin;" -c "grant select (idempotency_key) on symbolic_offerings to authenticated;" -f "$REPO_ROOT/supabase/verifications/lot2_signature_postflight.sql" -c "rollback;" 2>/dev/null | grep -c 'ECHEC' || true)"
L2S_PRE=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/lot2_signature_preflight.sql" 2>&1)
check "Lot 2 preflight after application: refuses (columns, function, table read), the other controls OK" "3|6" \
  "$(echo "$L2S_PRE" | grep -c 'ECHEC' || true)|$(echo "$L2S_PRE" | grep -c '|OK$' || true)"
L2S_DOWN="$REPO_ROOT/supabase/rollbacks/20261116120000_lot2_offering_signature.down.sql"
$PSQL -d postgres -c "create database l2s_down template $DB_NAME;" >/dev/null
L2S_KEEP="$($PSQL -d l2s_down -t -A -c "select count(*) from symbolic_offerings;")"
check "Lot 2 rollback: function and columns gone, family read back at table level, every gesture kept" "0|absent|0|t|$L2S_KEEP" \
  "$($PSQL -d l2s_down -f "$L2S_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d l2s_down -t -A -c "select case when to_regprocedure('$L2S_FN') is null then 'absent' else 'present' end;")|$($PSQL -d l2s_down -t -A -c "select count(*) from information_schema.columns where table_schema='public' and table_name='symbolic_offerings' and column_name in ('signature','signed_at');")|$($PSQL -d l2s_down -t -A -c "select has_table_privilege('authenticated','public.symbolic_offerings','SELECT');")|$($PSQL -d l2s_down -t -A -c "select count(*) from symbolic_offerings;")"
L2S_PRE_DOWN=$($PSQL -d l2s_down -t -A -f "$REPO_ROOT/supabase/verifications/lot2_signature_preflight.sql" 2>&1)
check "Lot 2: after the rollback the preflight is green again (9 OK)" "0|9" "$(echo "$L2S_PRE_DOWN" | grep -c 'ECHEC' || true)|$(echo "$L2S_PRE_DOWN" | grep -c '|OK$' || true)"
check "Lot 2: ... then the migration re-applies and the postflight is green again (10 OK)" "0|0|10" \
  "$($PSQL -d l2s_down -f "$MIGRATIONS_DIR/20261116120000_lot2_offering_signature.sql" >/dev/null 2>&1; echo $?)|$($PSQL -d l2s_down -t -A -f "$REPO_ROOT/supabase/verifications/lot2_signature_postflight.sql" 2>&1 | grep -c 'ECHEC' || true)|$($PSQL -d l2s_down -t -A -f "$REPO_ROOT/supabase/verifications/lot2_signature_postflight.sql" 2>&1 | grep -c '|OK$' || true)"
check "Lot 2: the migration re-applies cleanly on itself (idempotent)" "0" "$($PSQL -d l2s_down -f "$MIGRATIONS_DIR/20261116120000_lot2_offering_signature.sql" >/dev/null 2>&1; echo $?)"
$PSQL -d postgres -c "drop database l2s_down;" >/dev/null

echo ""
echo ""
echo "== M8-E1: Contributions des proches (20261119090000, NOT applied to any project) =="

# Bench helpers (e1_ prefix). Every fixture owner has an Auth account, so the
# QG 004-B bench fixture verifies its e-mail and publication is allowed.
E1_ALL='{"condolences":true,"stories":true,"photos":true}'
e1_owner() { q8_owner "$1"; }
e1_complet() {
  # $1 owner, $2 slug, $3 features JSON (or "" for no contributions key), $4 extra JSON members (optional)
  # -> memorial id : a published Intemporel « complet », draft = snapshot.
  local ent mem content
  ent=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
  mem=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$1','$ent','person','announcement','intemporel','light','fr','$2','published', now() - interval '1 day') returning id;")
  if [ -n "$3" ]; then content="{\"hero\":{\"displayName\":\"E1 $2\"},\"contributions\":{\"features\":$3}${4:+,$4}}";
  else content="{\"hero\":{\"displayName\":\"E1 $2\"}${4:+,$4}}"; fi
  $DB -c "update memorial_drafts set content='$content' where memorial_id='$mem'; insert into memorial_published_snapshots (memorial_id, content) values ('$mem', '$content');" >/dev/null
  echo "$mem"
}
e1_key() { $DB -t -A -c "select gen_random_uuid();"; }
e1_submit() {
  # $1 slug, $2 type, $3 author, $4 text, $5 key -> outcome|status
  svc "select outcome || '|' || coalesce(contribution_status, '-') from submit_contribution_v1('$1','$2','$3','$4','$5');"
}
e1_reserve() {
  # $1 slug, $2 memorial id, $3 media id -> outcome
  svc "select outcome from reserve_contribution_photo_v1('$1','$3','$2/$3/original.webp','image/webp');"
}
e1_finalize() {
  # $1 slug, $2 media id, $3 key, $4 caption SQL literal (default null), $5 size (default 450000) -> outcome|status
  svc "select outcome || '|' || coalesce(contribution_status, '-') from finalize_contribution_photo_v1('$1','$2','Un proche',${4:-null},'$3','image/webp',${5:-450000},2000,1500);"
}
e1_photo() {
  # $1 slug, $2 memorial id -> message id of a pending photo
  local media key
  media=$(e1_key); key=$(e1_key)
  e1_reserve "$1" "$2" "$media" >/dev/null
  svc "select contribution_id from finalize_contribution_photo_v1('$1','$media','Un proche',null,'$key','image/webp',450000,2000,1500);"
}
e1_msg() { $DB -t -A -c "select $2 from messages where id='$1';"; }
e1_moderate() { svc "select outcome || '|' || coalesce(contribution_status, '-') from moderate_contribution_v1('$1','$2','$3');"; }
e1_read_ids() {
  # $1 slug, $2 limit, $3 cursor published_at SQL literal, $4 cursor id SQL literal -> comma-joined types
  svc "select coalesce(string_agg(message_type, ',' order by published_at desc, contribution_id desc), '') from read_public_contributions_v1('$1', ${2:-24}, ${3:-null}, ${4:-null});"
}
e1_cats() { $DB -t -A -c "select coalesce((select condolences || '|' || stories || '|' || photos from memorial_contribution_categories where memorial_id='$1'), 'none');"; }

# --- E1-1. Structure and privileges (graded on the migrations-only state) ---
# The main bench database carries this script's TEST-ONLY grants (Mission
# 002 RLS tests); privileges are therefore graded on a fresh clone of the
# stand-ins with only supabase/migrations/ applied, exactly like a project.
E1_DOWN="$REPO_ROOT/supabase/rollbacks/20261119090000_m8_e1_contributions.down.sql"
E1_MIG="$MIGRATIONS_DIR/20261119090000_m8_e1_contributions.sql"
E1_PRE="$REPO_ROOT/supabase/verifications/m8_e1_preflight.sql"
E1_POST="$REPO_ROOT/supabase/verifications/m8_e1_postflight.sql"
$PSQL -d postgres -c "create database m8e1_fresh template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do
  # Stop at the QG 017 A2 state: E1 and every later migration (E2) excluded.
  [[ "$(basename "$f")" < "$(basename "$E1_MIG")" ]] || continue
  $PSQL -d m8e1_fresh -f "$f" >/dev/null 2>&1
done
E1F="$PSQL -d m8e1_fresh"
E1_PRE_OUT=$($E1F -t -A -f "$E1_PRE" 2>&1)
check "M8-E1 preflight before the migration: zero ECHEC, 24 OK" "0|24" \
  "$(echo "$E1_PRE_OUT" | grep -c 'ECHEC' || true)|$(echo "$E1_PRE_OUT" | grep -c '|OK$' || true)"
"$PG_BINDIR/pg_dump" -h "$SOCKET_DIR" -U postgres -s m8e1_fresh | grep -v '^\\\(un\)\?restrict ' > "$PGDATA_DIR/m8e1_before.sql"
check "M8-E1 migration applies on the QG 017 A2 state" "0" "$($E1F -f "$E1_MIG" >/dev/null 2>&1; echo $?)"
E1_POST_OUT=$($E1F -t -A -f "$E1_POST" 2>&1)
check "M8-E1 postflight: zero ECHEC, 26 OK" "0|26" \
  "$(echo "$E1_POST_OUT" | grep -c 'ECHEC' || true)|$(echo "$E1_POST_OUT" | grep -c '|OK$' || true)"
E1_PRE_AFTER=$($E1F -t -A -f "$E1_PRE" 2>&1)
check "M8-E1 preflight after the migration refuses (already applied): 9 ECHEC" "9" "$(echo "$E1_PRE_AFTER" | grep -c 'ECHEC' || true)"
check "M8-E1 postflight turns red if the categories trigger is disabled" "1" \
  "$($E1F -t -A -c "begin;" -c "alter table memorial_published_snapshots disable trigger memorial_published_snapshots_sync_contribution_categories;" -f "$E1_POST" -c "rollback;" 2>/dev/null | grep -c 'ECHEC' || true)"
check "M8-E1 postflight turns red if a client role receives a write on messages" "1" \
  "$($E1F -t -A -c "begin;" -c "grant insert on messages to anon;" -f "$E1_POST" -c "rollback;" 2>/dev/null | grep -c 'ECHEC' || true)"
check "M8-E1 postflight turns red if idempotency_key becomes readable" "1" \
  "$($E1F -t -A -c "begin;" -c "grant select (idempotency_key) on messages to authenticated;" -f "$E1_POST" -c "rollback;" 2>/dev/null | grep -c 'ECHEC' || true)"
for t in contribution_settings contribution_limits_override contribution_rate_limits memorial_contribution_categories owner_notification_preferences contributions_digest_log; do
  check "M8-E1: no role holds any privilege on $t (anon|authenticated|service_role)" "false|false|false" \
    "$($E1F -t -A -c "select bool_or(has_table_privilege('anon','public.$t',p)) || '|' || bool_or(has_table_privilege('authenticated','public.$t',p)) || '|' || bool_or(has_table_privilege('service_role','public.$t',p)) from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p;")"
done
for p in SELECT INSERT UPDATE DELETE; do
  check "M8-E1: messages, no TABLE privilege $p for anon|authenticated|service_role (013C kept)" "false|false|false" \
    "$($E1F -t -A -c "select has_table_privilege('anon','public.messages','$p') || '|' || has_table_privilege('authenticated','public.messages','$p') || '|' || has_table_privilege('service_role','public.messages','$p');")"
done
check "M8-E1: authenticated reads messages column by column, never idempotency_key; anon reads nothing" "true|true|true|false|false" \
  "$($E1F -t -A -c "select has_column_privilege('authenticated','public.messages','status','SELECT') || '|' || has_column_privilege('authenticated','public.messages','author_name','SELECT') || '|' || has_column_privilege('authenticated','public.messages','media_id','SELECT') || '|' || has_column_privilege('authenticated','public.messages','idempotency_key','SELECT') || '|' || has_any_column_privilege('anon','public.messages','SELECT');")"
for fn in "submit_contribution_v1(text,text,text,text,uuid)" "reserve_contribution_photo_v1(text,uuid,text,text)" \
  "finalize_contribution_photo_v1(text,uuid,text,text,uuid,text,bigint,integer,integer)" "read_public_contributions_v1(text,integer,timestamptz,uuid)" \
  "moderate_contribution_v1(uuid,uuid,text)" "remove_contribution_v1(uuid,uuid)" "count_pending_contributions_v1(uuid,uuid)" \
  "set_contribution_categories_v1(uuid,uuid,boolean,boolean,boolean,bigint)" "set_contributions_digest_preference_v1(uuid,boolean)" \
  "claim_contributions_digests_v1(timestamptz,integer)" "mark_contributions_digest_v1(uuid,text,text)"; do
  check "M8-E1: $fn executable by service_role only (anon|authenticated|service_role)" "false|false|true" \
    "$($E1F -t -A -c "select has_function_privilege('anon','public.$fn','EXECUTE') || '|' || has_function_privilege('authenticated','public.$fn','EXECUTE') || '|' || has_function_privilege('service_role','public.$fn','EXECUTE');")"
done
check "M8-E1: QG 017 functions keep their privileges after the new versions (no role)" "false|false|false|false|false|false" \
  "$($E1F -t -A -c "select has_function_privilege('anon','public.owner_free_storage_bytes_v1(uuid)','EXECUTE') || '|' || has_function_privilege('authenticated','public.owner_free_storage_bytes_v1(uuid)','EXECUTE') || '|' || has_function_privilege('service_role','public.owner_free_storage_bytes_v1(uuid)','EXECUTE') || '|' || has_function_privilege('anon','public.guard_free_storage_budget_v1()','EXECUTE') || '|' || has_function_privilege('authenticated','public.guard_free_storage_budget_v1()','EXECUTE') || '|' || has_function_privilege('service_role','public.guard_free_storage_budget_v1()','EXECUTE');")"
check "M8-E1: C3 client allowlist unchanged — anon/authenticated execute only the three allowlisted functions" "" \
  "$($E1F -t -A -c "select string_agg(p.oid::regprocedure::text, ', ') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')) and p.oid not in ('public.current_owner_id()'::regprocedure, 'public.public_memorial_message_allowed_v1(uuid,text)'::regprocedure, 'public.public_memorial_publication_state(uuid)'::regprocedure);")"
check "M8-E1: an anonymous visitor cannot insert into messages, even through the kept policy" "1" \
  "$($E1F -c "set role anon; insert into messages (memorial_id, message_type, author_name, content) values (gen_random_uuid(), 'condolence', 'x', 'y');" 2>&1 | grep -c 'permission denied' || true)"
check "M8-E1: an authenticated family cannot update nor delete messages directly" "1|1" \
  "$($E1F -c "set role authenticated; update messages set content = 'x';" 2>&1 | grep -c 'permission denied' || true)|$($E1F -c "set role authenticated; delete from messages;" 2>&1 | grep -c 'permission denied' || true)"
check "M8-E1: anon and authenticated cannot call the deposit RPC" "1|1" \
  "$($E1F -c "set role anon; select * from submit_contribution_v1('x','condolence','a','b',gen_random_uuid());" 2>&1 | grep -c 'permission denied' || true)|$($E1F -c "set role authenticated; select * from submit_contribution_v1('x','condolence','a','b',gen_random_uuid());" 2>&1 | grep -c 'permission denied' || true)"

# --- E1-14. Rollback, then re-application, on this throwaway database ---
check "M8-E1 rollback applies without error" "0" "$($E1F -f "$E1_DOWN" >/dev/null 2>&1; echo $?)"
"$PG_BINDIR/pg_dump" -h "$SOCKET_DIR" -U postgres -s m8e1_fresh | grep -v '^\\\(un\)\?restrict ' > "$PGDATA_DIR/m8e1_after.sql"
check "M8-E1 rollback restores the exact pre-migration schema (pg_dump -s, ACLs included)" "identical" \
  "$(diff -q "$PGDATA_DIR/m8e1_before.sql" "$PGDATA_DIR/m8e1_after.sql" >/dev/null && echo identical || echo different)"
check "M8-E1 rollback: preflight is green again (24 OK)" "0|24" \
  "$($E1F -t -A -f "$E1_PRE" 2>&1 | grep -c 'ECHEC' || true)|$($E1F -t -A -f "$E1_PRE" 2>&1 | grep -c '|OK$' || true)"
check "M8-E1 re-applies after the rollback, postflight green (26 OK)" "0|0|26" \
  "$($E1F -f "$E1_MIG" >/dev/null 2>&1; echo $?)|$($E1F -t -A -f "$E1_POST" 2>&1 | grep -c 'ECHEC' || true)|$($E1F -t -A -f "$E1_POST" 2>&1 | grep -c '|OK$' || true)"
$PSQL -d postgres -c "drop database m8e1_fresh;" >/dev/null

# --- From here: functional tests on the main bench database -----------
E1_OWNER=$(e1_owner m8e1-owner)
E1_OTHER=$(e1_owner m8e1-other)
E1_MEM=$(e1_complet "$E1_OWNER" m8e1-complet "$E1_ALL")
check "M8-E1 setup: the first publication initialised the categories in effect (Q1 trigger)" "true|true|true" "$(e1_cats "$E1_MEM")"
$DB -c "insert into contribution_limits_override (memorial_id, photo_reservations_per_hour, photo_reservations_per_day, max_pending_photos) values ('$E1_MEM', 1000, 1000, 1000);" >/dev/null

# --- E1-2. Deposits (D1, D2) and refusals ---
check "a condolence is published at once (D2)" "published|published" "$(e1_submit m8e1-complet condolence 'Marie' 'Toutes nos pensées.' "$(e1_key)")"
check "a story waits for the family's approval (D2)" "pending|pending" "$(e1_submit m8e1-complet testimonial 'Paul' 'Un été à la mer, il riait.' "$(e1_key)")"
E1_PH_MEDIA=$(e1_key); E1_PH_KEY=$(e1_key)
check "a photo reservation is accepted" "reserved" "$(e1_reserve m8e1-complet "$E1_MEM" "$E1_PH_MEDIA")"
check "replaying the same reservation is still reserved, with no second media" "reserved|1" \
  "$(e1_reserve m8e1-complet "$E1_MEM" "$E1_PH_MEDIA")|$($DB -t -A -c "select count(*) from media where id='$E1_PH_MEDIA';")"
check "the reserved photo is a pending contribution media under <memorial>/<media>/original.*" "contribution|pending|true" \
  "$($DB -t -A -c "select purpose || '|' || status || '|' || (storage_path like '$E1_MEM/$E1_PH_MEDIA/original.%') from media where id='$E1_PH_MEDIA';")"
check "a finalised photo waits for approval (D2), its media is ready" "pending|pending|ready" \
  "$(e1_finalize m8e1-complet "$E1_PH_MEDIA" "$E1_PH_KEY" "'Au jardin'")|$($DB -t -A -c "select status from media where id='$E1_PH_MEDIA';")"
check "the stored rows are coherent: visible follows status, a photo has no text" "condolence:true:true|photo:false:false|testimonial:false:true" \
  "$($DB -t -A -c "select string_agg(message_type || ':' || visible || ':' || (content is not null), '|' order by message_type) from messages where memorial_id='$E1_MEM';")"
svc_expect_error "a reservation path outside <memorial>/<media>/ is refused" \
  "select * from reserve_contribution_photo_v1('m8e1-complet', gen_random_uuid(), 'elsewhere/x/original.webp', 'image/webp');" "invalid contribution photo reservation"
svc_expect_error "a reservation with a non-image type is refused" \
  "select * from reserve_contribution_photo_v1('m8e1-complet', gen_random_uuid(), 'x', 'application/pdf');" "invalid contribution photo reservation"
svc_expect_error "memory_message never goes through the Contributions deposit" \
  "select * from submit_contribution_v1('m8e1-complet','memory_message','A','B',gen_random_uuid());" "invalid contribution request"
svc_expect_error "a deposit without idempotency key is refused" \
  "select * from submit_contribution_v1('m8e1-complet','condolence','A','B',null);" "invalid contribution request"
check "an unknown slug is refused" "refused|-" "$(e1_submit m8e1-nope condolence 'A' 'B' "$(e1_key)")"
E1_DRAFT_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
E1_DRAFT_MEM=$($DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status) values ('$E1_OWNER','$E1_DRAFT_ENT','person','announcement','intemporel','light','fr','m8e1-draft','draft') returning id;")
$DB -c "update memorial_drafts set content='{\"hero\":{\"displayName\":\"E1 draft\"},\"contributions\":{\"features\":$E1_ALL}}' where memorial_id='$E1_DRAFT_MEM';" >/dev/null
check "a memorial that is not published refuses every deposit" "refused|-|refused" \
  "$(e1_submit m8e1-draft condolence 'A' 'B' "$(e1_key)")|$(e1_reserve m8e1-draft "$E1_DRAFT_MEM" "$(e1_key)")"
check "a withdrawn (archived) memorial refuses every deposit and reads nothing" "refused|-|0" \
  "$($DB -t -A -c "begin;" -c "update memorials set status = 'archived' where id='$E1_MEM';" -c "set role service_role;" -c "select outcome || '|' || coalesce(contribution_status,'-') from submit_contribution_v1('m8e1-complet','condolence','A','B',gen_random_uuid());" -c "select count(*) from read_public_contributions_v1('m8e1-complet', 24, null, null);" -c "rollback;" | paste -sd'|')"
E1_HIDDEN=$(e1_complet "$E1_OWNER" m8e1-hidden "$E1_ALL" '"presentation":{"hiddenSections":["testimonials"]}')
check "a rubric hidden in the published copy refuses deposits and reads nothing" "refused|-|refused|" \
  "$(e1_submit m8e1-hidden condolence 'A' 'B' "$(e1_key)")|$(e1_reserve m8e1-hidden "$E1_HIDDEN" "$(e1_key)")|$(e1_read_ids m8e1-hidden)"
E1_PARTIAL=$(e1_complet "$E1_OWNER" m8e1-partial '{"condolences":true}')
check "a closed category refuses (stories, photos) while an open one accepts (condolences)" "refused|-|refused|published|published" \
  "$(e1_submit m8e1-partial testimonial 'A' 'B' "$(e1_key)")|$(e1_reserve m8e1-partial "$E1_PARTIAL" "$(e1_key)")|$(e1_submit m8e1-partial condolence 'A' 'B' "$(e1_key)")"
E1_NONE=$(e1_complet "$E1_OWNER" m8e1-none "")
check "a publication without contributions choices: everything closed" "refused|-|false|false|false" \
  "$(e1_submit m8e1-none condolence 'A' 'B' "$(e1_key)")|$(e1_cats "$E1_NONE")"

# The free offer (D1): the three types are open in « avis » too, through the real v4 publication.
IFS='|' read -r E1_AVIS_OWNER E1_AVIS <<<"$(l4_draft m8e1-avis)"
E1_AVIS_HERO=$(l2_media "$E1_AVIS" "$E1_AVIS_OWNER" hero ready)
E1_AVIS_CONTENT="{\"hero\":{\"displayName\":\"E1 avis\",\"photo\":{\"mediaId\":\"$E1_AVIS_HERO\",\"crop\":{\"zoom\":1,\"focalX\":0.5,\"focalY\":0.5}}},\"contributions\":{\"features\":$E1_ALL}}"
l3_set_draft "$E1_AVIS" "$E1_AVIS_CONTENT"
E1_AVIS_SLUG=$(l4_expected "$E1_AVIS")
check "free offer (D1): an « avis » copy carrying contributions passes the HD403 guard (real v4)" "published|$E1_AVIS_SLUG" \
  "$(svc "$(l4_sql "$E1_AVIS" "$E1_AVIS_OWNER" null "$E1_AVIS_CONTENT")")"
check "free offer: the v4 publication initialised the categories (Q1)" "true|true|true" "$(e1_cats "$E1_AVIS")"
check "free offer: condolence published, story pending, photo reserved" "published|published|pending|pending|reserved" \
  "$(e1_submit "$E1_AVIS_SLUG" condolence 'Lou' 'Pensées.' "$(e1_key)")|$(e1_submit "$E1_AVIS_SLUG" testimonial 'Lou' 'Souvenir.' "$(e1_key)")|$(e1_reserve "$E1_AVIS_SLUG" "$E1_AVIS" "$(e1_key)")"
check "free offer: the other premium keys are still refused by HD403 (video)" "1" \
  "$($DB -c "update memorial_published_snapshots set content = content || '{\"video\":{}}' where memorial_id='$E1_AVIS';" 2>&1 | grep -c 'free publication cannot include video' || true)"
check "free offer expired (past free_public_until): every deposit is refused" "refused|-|refused" \
  "$($DB -t -A -c "begin;" -c "update memorials set first_published_at = now() - interval '50 days', free_public_until = now() - interval '5 days', free_private_until = now() + interval '25 days' where id='$E1_AVIS';" -c "set role service_role;" -c "select outcome || '|' || coalesce(contribution_status,'-') from submit_contribution_v1('$E1_AVIS_SLUG','condolence','A','B',gen_random_uuid());" -c "select outcome from reserve_contribution_photo_v1('$E1_AVIS_SLUG', gen_random_uuid(), 'x', 'image/webp');" -c "rollback;" | paste -sd'|')"
check "memory_message keeps the QG 008 rule: complete offer + enabled section only (v2)" "t|f|f" \
  "$($DB -t -A -c "begin;" -c "update memorials set enabled_sections = array['memoryMessage'] where id='$E1_MEM';" -c "select public_memorial_message_allowed_v2('$E1_MEM','memory_message');" -c "rollback;" | tail -1)|$($DB -t -A -c "select public_memorial_message_allowed_v2('$E1_MEM','memory_message');")|$($DB -t -A -c "begin;" -c "update memorials set enabled_sections = array['memoryMessage'] where id='$E1_AVIS';" -c "select public_memorial_message_allowed_v2('$E1_AVIS','memory_message');" -c "rollback;" | tail -1)"

# --- E1-3. Duplicates ---
E1_DUP_KEY=$(e1_key)
check "first deposit with a key" "pending|pending" "$(e1_submit m8e1-complet testimonial 'Jo' 'Le vélo rouge.' "$E1_DUP_KEY")"
E1_DUP_COUNT=$($DB -t -A -c "select count(*) from messages where memorial_id='$E1_MEM';")
check "same key again: duplicate, with the first deposit's state" "duplicate|pending" "$(e1_submit m8e1-complet testimonial 'Jo' 'Autre texte' "$E1_DUP_KEY")"
check "same name and text within 10 minutes, new key: duplicate" "duplicate|pending" "$(e1_submit m8e1-complet testimonial 'Jo' 'Le vélo rouge.' "$(e1_key)")"
check "duplicates add no row" "$E1_DUP_COUNT" "$($DB -t -A -c "select count(*) from messages where memorial_id='$E1_MEM';")"
check "duplicates are not counted against the ceilings (story counter = stories stored)" "$($DB -t -A -c "select count(*) || '|' || count(*) from messages where memorial_id='$E1_MEM' and message_type='testimonial';")" "$($DB -t -A -c "select hour_count || '|' || day_count from contribution_rate_limits where memorial_id='$E1_MEM' and kind='story';")"
$DB -c "update messages set created_at = created_at - interval '11 minutes' where memorial_id='$E1_MEM' and author_name='Jo';" >/dev/null
check "the same name and text after 10 minutes is a new deposit" "pending|pending" "$(e1_submit m8e1-complet testimonial 'Jo' 'Le vélo rouge.' "$(e1_key)")"
check "the same photo cannot be finalised twice" "duplicate|pending" "$(e1_finalize m8e1-complet "$E1_PH_MEDIA" "$(e1_key)")"
check "the same photo key cannot create a second photo" "duplicate|pending" "$(e1_finalize m8e1-complet "$(e1_key)" "$E1_PH_KEY")"

# --- E1-4. R2 ceilings ---
E1_R2=$(e1_complet "$E1_OWNER" m8e1-r2 "$E1_ALL")
check "R2 general values: condolences 120/1000, stories 60/400, photo reservations 30/200, 200 pending" "120|1000|60|400|30|200|200" \
  "$($DB -t -A -c "select (select per_hour || '|' || per_day from contribution_limits_v1('$E1_R2','condolence')) || '|' || (select per_hour || '|' || per_day from contribution_limits_v1('$E1_R2','story')) || '|' || (select per_hour || '|' || per_day || '|' || max_pending_photos from contribution_limits_v1('$E1_R2','photo'));")"
$DB -c "insert into contribution_limits_override (memorial_id, condolences_per_hour, condolences_per_day, photo_reservations_per_hour, photo_reservations_per_day) values ('$E1_R2', 2, 3, 1, 2);" >/dev/null
check "R2 per-memorial override is read (condolences 2/3, photos 1/2, stories inherit 60/400)" "2|3|60|400|1|2" \
  "$($DB -t -A -c "select (select per_hour || '|' || per_day from contribution_limits_v1('$E1_R2','condolence')) || '|' || (select per_hour || '|' || per_day from contribution_limits_v1('$E1_R2','story')) || '|' || (select per_hour || '|' || per_day from contribution_limits_v1('$E1_R2','photo'));")"
check "R2: two condolences within the hour are accepted" "published|published|published|published" \
  "$(e1_submit m8e1-r2 condolence 'A' 'Un' "$(e1_key)")|$(e1_submit m8e1-r2 condolence 'A' 'Deux' "$(e1_key)")"
check "R2: the third in the hour is rate_limited" "rate_limited|-" "$(e1_submit m8e1-r2 condolence 'A' 'Trois' "$(e1_key)")"
check "R2: the refusal is not counted, nothing stored" "2|2|2" \
  "$($DB -t -A -c "select hour_count || '|' || day_count || '|' || (select count(*) from messages where memorial_id='$E1_R2') from contribution_rate_limits where memorial_id='$E1_R2' and kind='condolence';")"
check "R2: another type has its own counter (a story passes)" "pending|pending" "$(e1_submit m8e1-r2 testimonial 'A' 'Récit' "$(e1_key)")"
$DB -c "update contribution_rate_limits set hour_window_started_at = hour_window_started_at - interval '61 minutes' where memorial_id='$E1_R2' and kind='condolence';" >/dev/null
check "R2: a new hour resets the hourly window" "published|published" "$(e1_submit m8e1-r2 condolence 'A' 'Quatre' "$(e1_key)")"
$DB -c "update contribution_rate_limits set hour_window_started_at = hour_window_started_at - interval '61 minutes' where memorial_id='$E1_R2' and kind='condolence';" >/dev/null
check "R2: ... but the daily ceiling (3) still holds; the refusal is not counted" "rate_limited|-|0|3" \
  "$(e1_submit m8e1-r2 condolence 'A' 'Cinq' "$(e1_key)")|$($DB -t -A -c "select hour_count || '|' || day_count from contribution_rate_limits where memorial_id='$E1_R2' and kind='condolence';")"
$DB -c "update contribution_rate_limits set day_window_started_at = day_window_started_at - interval '25 hours', hour_window_started_at = hour_window_started_at - interval '61 minutes' where memorial_id='$E1_R2' and kind='condolence';" >/dev/null
check "R2: a new day resets the daily window" "published|published" "$(e1_submit m8e1-r2 condolence 'A' 'Six' "$(e1_key)")"
check "R2: photo reservations are capped per hour (1)" "reserved|rate_limited" \
  "$(e1_reserve m8e1-r2 "$E1_R2" "$(e1_key)")|$(e1_reserve m8e1-r2 "$E1_R2" "$(e1_key)")"

# --- E1-5. R3: at most 200 pending photos ---
E1_R3=$(e1_complet "$E1_OWNER" m8e1-r3 "$E1_ALL")
$DB -c "insert into contribution_limits_override (memorial_id, photo_reservations_per_hour, photo_reservations_per_day) values ('$E1_R3', 1000, 1000);" >/dev/null
check "R3 setup: 200 photos reserved and finalised (pending)" "200" \
  "$($DB -t -A -c "set role service_role; do \$\$ declare m uuid := '$E1_R3'; i int; md uuid; r text; begin for i in 1..200 loop md := gen_random_uuid(); select outcome into r from public.reserve_contribution_photo_v1('m8e1-r3', md, m::text || '/' || md::text || '/original.webp', 'image/webp'); if r <> 'reserved' then raise exception 'reserve %: %', i, r; end if; perform public.finalize_contribution_photo_v1('m8e1-r3', md, 'P' || i, null, gen_random_uuid(), 'image/webp', 1000, 10, 10); end loop; end \$\$;" -c "reset role; select count(*) from messages where memorial_id='$E1_R3' and status='pending' and message_type='photo';" | tail -1)"
check "R3: the 201st reservation is pending_full" "pending_full" "$(e1_reserve m8e1-r3 "$E1_R3" "$(e1_key)")"
check "R3: pending_full is not counted against R2" "200|200" "$($DB -t -A -c "select hour_count || '|' || day_count from contribution_rate_limits where memorial_id='$E1_R3' and kind='photo';")"
E1_R3_IDS=($($DB -t -A -c "select id from messages where memorial_id='$E1_R3' order by created_at limit 3;"))
e1_moderate "$E1_OWNER" "${E1_R3_IDS[0]}" approve >/dev/null
E1_R3_A=$(e1_key)
check "R3: an approval frees one place (reserved), then full again" "reserved|pending_full" \
  "$(e1_reserve m8e1-r3 "$E1_R3" "$E1_R3_A")|$(e1_reserve m8e1-r3 "$E1_R3" "$(e1_key)")"
check "R3: an active reservation counts as pending (reserved, not finalised)" "200" \
  "$($DB -t -A -c "select contribution_pending_photos_v1('$E1_R3', clock_timestamp());")"
e1_moderate "$E1_OWNER" "${E1_R3_IDS[1]}" reject >/dev/null
check "R3: a refusal frees one place" "reserved|pending_full" \
  "$(e1_reserve m8e1-r3 "$E1_R3" "$(e1_key)")|$(e1_reserve m8e1-r3 "$E1_R3" "$(e1_key)")"
svc "select outcome from remove_contribution_v1('$E1_OWNER','${E1_R3_IDS[2]}');" >/dev/null
check "R3: a removal frees one place" "reserved|pending_full" \
  "$(e1_reserve m8e1-r3 "$E1_R3" "$(e1_key)")|$(e1_reserve m8e1-r3 "$E1_R3" "$(e1_key)")"
$DB -c "update media set created_at = created_at - interval '2 hours' where memorial_id='$E1_R3' and status='pending';" >/dev/null
check "R3: an abandoned reservation older than the window no longer holds a place" "reserved" "$(e1_reserve m8e1-r3 "$E1_R3" "$(e1_key)")"

# --- E1-6. Unicode (Q2), from the shared case set ---
E1_UNI="$REPO_ROOT/supabase/verifications/m8_e1_unicode_cases.sql"
$DB -c "insert into contribution_limits_override (memorial_id, condolences_per_hour, condolences_per_day, stories_per_hour, stories_per_day) values ('$E1_MEM', 1000, 1000, 1000, 1000) on conflict (memorial_id) do update set condolences_per_hour = 1000, condolences_per_day = 1000, stories_per_hour = 1000, stories_per_day = 1000;" >/dev/null
E1_UNI_OUT=$($DB -t -A -v mem="$E1_MEM" 2>&1 <<SQL | grep '='
begin;
\i $E1_UNI
create function pg_temp.m8e1_try(p_type text, p_field text, p_value text) returns text
language plpgsql as \$\$
declare r text; md uuid := gen_random_uuid();
begin
  if p_type = 'photo' then
    perform public.reserve_contribution_photo_v1('m8e1-complet', md, '$E1_MEM/' || md || '/original.webp', 'image/webp');
    select outcome into r from public.finalize_contribution_photo_v1('m8e1-complet', md, 'Un proche',
      case when p_field = 'caption' then p_value end, gen_random_uuid(), 'image/webp', 1000, 10, 10);
  else
    select outcome into r from public.submit_contribution_v1('m8e1-complet', p_type,
      case when p_field = 'author_name' then p_value else 'Un proche ' || md end,
      case when p_field = 'content' then p_value else 'Texte ' || md end, gen_random_uuid());
  end if;
  return case when r in ('published', 'pending') then 'accepted' else r end;
exception when sqlstate '22023' then
  return 'refused';
end \$\$;
select string_agg(case_id || '=' || case when pg_temp.m8e1_try(message_type, field, value) = expected then 'ok' else 'KO' end, ',' order by case_id)
  from m8_e1_unicode_cases;
rollback;
SQL
)
check "Q2: every shared Unicode case behaves as specified (12 cases, deposit and photo RPCs)" "u01=ok,u02=ok,u03=ok,u04=ok,u05=ok,u06=ok,u07=ok,u08=ok,u09=ok,u10=ok,u11=ok,u12=ok" "$E1_UNI_OUT"
check "Q2: case u01 is 500 visible characters and 5000 code points" "5000" \
  "$($DB -t -A -c "begin;" -f "$E1_UNI" -c "select code_points from m8_e1_unicode_cases where case_id = 'u01';" -c "rollback;" | grep -v '^$' | tail -1)"
check "Q2: the database net itself accepts 5000 code points of 500 kiss emojis in a condolence" "0" \
  "$($DB -c "begin;" -c "insert into messages (memorial_id, message_type, author_name, content, status, visible, published_at) values ('$E1_MEM','condolence','Net',repeat(U&'\+01F469\+01F3FB\200D\2764\FE0F\200D\+01F48B\200D\+01F468\+01F3FC', 500),'published',true,now());" -c "rollback;" >/dev/null 2>&1; echo $?)"
expect_error "Q2: the database net itself refuses 5001 code points" \
  "insert into messages (memorial_id, message_type, author_name, content) values ('$E1_MEM','condolence','Net',repeat(U&'\+01F469\+01F3FB\200D\2764\FE0F\200D\+01F48B\200D\+01F468\+01F3FC', 500) || 'a');"
expect_error "Q2: the database net itself refuses a decomposed (NFD) name" \
  "insert into messages (memorial_id, message_type, author_name, content) values ('$E1_MEM','condolence',U&'Rene\0301','x');"
expect_error "Q2: the database net itself refuses a carriage return" \
  "insert into messages (memorial_id, message_type, author_name, content) values ('$E1_MEM','testimonial','R','a' || chr(13) || chr(10) || 'b');"
expect_error "a photo row without media is refused (shape)" \
  "insert into messages (memorial_id, message_type, author_name, content) values ('$E1_MEM','photo','R',null);"
expect_error "a text row carrying a caption is refused (shape)" \
  "insert into messages (memorial_id, message_type, author_name, content, caption) values ('$E1_MEM','condolence','R','x','y');"
expect_error "visible cannot disagree with status" \
  "insert into messages (memorial_id, message_type, author_name, content, status, visible) values ('$E1_MEM','condolence','R','x','pending',true);"
E1_CAP_A=$(e1_key); E1_CAP_B=$(e1_key)
e1_reserve m8e1-complet "$E1_MEM" "$E1_CAP_A" >/dev/null; e1_reserve m8e1-complet "$E1_MEM" "$E1_CAP_B" >/dev/null
check "a caption may be empty or absent: accepted, stored NULL" "pending|pending|pending|pending|t" \
  "$(e1_finalize m8e1-complet "$E1_CAP_A" "$(e1_key)" "''")|$(e1_finalize m8e1-complet "$E1_CAP_B" "$(e1_key)")|$($DB -t -A -c "select bool_and(caption is null) from messages where media_id in ('$E1_CAP_A','$E1_CAP_B');")"
check "the caption given with the first photo is kept as written" "Au jardin" "$($DB -t -A -c "select caption from messages where media_id='$E1_PH_MEDIA';")"

# --- E1-7. Moderation ---
E1_STORY=$($DB -t -A -c "select id from messages where memorial_id='$E1_MEM' and author_name='Paul';")
E1_COND=$($DB -t -A -c "select id from messages where memorial_id='$E1_MEM' and author_name='Marie';")
check "moderation: approve a pending story" "updated|published" "$(e1_moderate "$E1_OWNER" "$E1_STORY" approve)"
check "moderation: approving again is unchanged" "unchanged|published" "$(e1_moderate "$E1_OWNER" "$E1_STORY" approve)"
check "moderation: a published story cannot be rejected (invalid transition)" "invalid_transition|published" "$(e1_moderate "$E1_OWNER" "$E1_STORY" reject)"
E1_PUB_AT=$(e1_msg "$E1_STORY" published_at)
check "moderation: hide then unhide a published contribution" "updated|hidden|updated|published" \
  "$(e1_moderate "$E1_OWNER" "$E1_STORY" hide)|$(e1_moderate "$E1_OWNER" "$E1_STORY" unhide)"
check "moderation: unhiding keeps the original published_at (its place in P1)" "$E1_PUB_AT|true" "$(e1_msg "$E1_STORY" "published_at || '|' || visible")"
check "moderation: a published condolence may be hidden afterwards (moderated after publication)" "updated|hidden|f" \
  "$(e1_moderate "$E1_OWNER" "$E1_COND" hide)|$(e1_msg "$E1_COND" visible)"
check "moderation: another owner has no effect" "refused|-|hidden" "$(e1_moderate "$E1_OTHER" "$E1_COND" unhide)|$(e1_msg "$E1_COND" status)"
check "moderation: an unknown contribution is refused" "refused|-" "$(e1_moderate "$E1_OWNER" "$(e1_key)" approve)"
svc_expect_error "moderation: an unknown action is refused" "select * from moderate_contribution_v1('$E1_OWNER','$E1_COND','rewrite');" "invalid contribution moderation"
check "moderation never rewrites the name nor the text" "Marie|Toutes nos pensées." "$(e1_msg "$E1_COND" "author_name || '|' || content")"
check "moderation records moderated_at" "t" "$(e1_msg "$E1_COND" "moderated_at is not null")"
E1_RM_PHOTO=$(e1_photo m8e1-complet "$E1_MEM")
E1_RM_MEDIA=$(e1_msg "$E1_RM_PHOTO" media_id)
check "removal by another owner has no effect" "refused|1" \
  "$(svc "select outcome from remove_contribution_v1('$E1_OTHER','$E1_RM_PHOTO');")|$($DB -t -A -c "select count(*) from messages where id='$E1_RM_PHOTO';")"
E1_RM=$(svc "select outcome || '|' || (cleanup_claim_id is not null) || '|' || storage_path from remove_contribution_v1('$E1_OWNER','$E1_RM_PHOTO');")
check "removing a photo deletes the message and claims its media for cleanup" "removed|true|0|pending|1" \
  "$(echo "$E1_RM" | cut -d'|' -f1,2)|$($DB -t -A -c "select count(*) from messages where id='$E1_RM_PHOTO';")|$($DB -t -A -c "select status from media where id='$E1_RM_MEDIA';")|$($DB -t -A -c "select count(*) from pending_media_cleanup_claims where media_id='$E1_RM_MEDIA' and completed_at is null;")"
E1_RM_CLAIM=$($DB -t -A -c "select id from pending_media_cleanup_claims where media_id='$E1_RM_MEDIA' and completed_at is null;")
svc "select finish_pending_media_cleanup_v1('$E1_MEM','$E1_OWNER','$E1_RM_CLAIM');" >/dev/null
check "the existing cleanup circuit then deletes the media row" "0|1" \
  "$($DB -t -A -c "select count(*) from media where id='$E1_RM_MEDIA';")|$($DB -t -A -c "select count(*) from pending_media_cleanup_claims where id='$E1_RM_CLAIM' and completed_at is not null;")"
check "removing a text contribution leaves no cleanup claim" "removed|false" \
  "$(svc "select outcome || '|' || (cleanup_claim_id is not null) from remove_contribution_v1('$E1_OWNER','$E1_COND');")"
check "the pending counter (O12) counts by memorial and type" "$($DB -t -A -c "select count(*) filter (where message_type='testimonial') || '|' || count(*) filter (where message_type='photo') from messages where memorial_id='$E1_MEM' and status='pending';")" \
  "$(svc "select pending_stories || '|' || pending_photos from count_pending_contributions_v1('$E1_OWNER','$E1_MEM');")"
check "the pending counter never reports another owner's memorials" "0" "$(svc "select count(*) from count_pending_contributions_v1('$E1_OTHER','$E1_MEM');")"

# --- E1-8. O9: immediate deactivation, without republication ---
E1_O9=$(e1_complet "$E1_OWNER" m8e1-o9 "$E1_ALL")
e1_submit m8e1-o9 condolence 'A' 'Pensée' "$(e1_key)" >/dev/null
E1_O9_PH=$(e1_photo m8e1-o9 "$E1_O9"); e1_moderate "$E1_OWNER" "$E1_O9_PH" approve >/dev/null
E1_O9_SNAP=$($DB -t -A -c "select md5(content::text) || published_at from memorial_published_snapshots where memorial_id='$E1_O9';")
E1_O9_REV=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$E1_O9';")
check "O9 setup: both published contributions are read" "condolence,photo" "$(e1_read_ids m8e1-o9 | tr ',' '\n' | sort | paste -sd,)"
check "O9: photos switched off by the family" "updated|$((E1_O9_REV + 1))" "$(svc "select outcome || '|' || draft_revision from set_contribution_categories_v1('$E1_OWNER','$E1_O9',true,true,false,$E1_O9_REV);")"
check "O9: immediately, a photo reservation is refused and the photo is no longer read" "refused|condolence" \
  "$(e1_reserve m8e1-o9 "$E1_O9" "$(e1_key)")|$(e1_read_ids m8e1-o9)"
check "O9: the published copy is untouched" "$E1_O9_SNAP" "$($DB -t -A -c "select md5(content::text) || published_at from memorial_published_snapshots where memorial_id='$E1_O9';")"
check "O9: the draft is aligned (contributions.features, other keys kept)" '{"photos": false, "stories": true, "condolences": true}|E1 m8e1-o9' \
  "$($DB -t -A -c "select (content #> '{contributions,features}')::text || '|' || (content #>> '{hero,displayName}') from memorial_drafts where memorial_id='$E1_O9';")"
check "O9: the change is traced (categories row by the owner, audit event)" "true|true|false|$E1_OWNER|1" \
  "$(e1_cats "$E1_O9")|$($DB -t -A -c "select updated_by from memorial_contribution_categories where memorial_id='$E1_O9';")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$E1_O9' and operation='contributions.categories';")"
check "O9: the rows are kept (approved photo still published)" "published" "$(e1_msg "$E1_O9_PH" status)"
check "O9: a stale Builder revision is refused, nothing changes" "stale_revision|$((E1_O9_REV + 1))|true|true|false" \
  "$(svc "select outcome || '|' || draft_revision from set_contribution_categories_v1('$E1_OWNER','$E1_O9',true,true,true,$E1_O9_REV);")|$(e1_cats "$E1_O9")"
check "O9: the same choices again are unchanged (no revision bump)" "unchanged|$((E1_O9_REV + 1))" \
  "$(svc "select outcome || '|' || draft_revision from set_contribution_categories_v1('$E1_OWNER','$E1_O9',true,true,false,null);")"
check "O9: another owner cannot change the categories" "refused|true|true|false" \
  "$(svc "select outcome from set_contribution_categories_v1('$E1_OTHER','$E1_O9',false,false,false,null);")|$(e1_cats "$E1_O9")"
svc "select outcome from set_contribution_categories_v1('$E1_OWNER','$E1_O9',true,true,true,null);" >/dev/null
check "O9: re-enabled, the published photo comes back, with its original state" "condolence,photo|published" \
  "$(e1_read_ids m8e1-o9 | tr ',' '\n' | sort | paste -sd,)|$(e1_msg "$E1_O9_PH" status)"
# Republication (Q1, the UPDATE path, with the exact statement of the publication functions).
svc "select outcome from set_contribution_categories_v1('$E1_OWNER','$E1_O9',true,false,true,null);" >/dev/null
$DB -c "insert into memorial_published_snapshots (memorial_id, content, published_at) values ('$E1_O9', (select content || '{\"legacy\":{\"text\":\"republié\"}}' from memorial_published_snapshots where memorial_id='$E1_O9') , now()) on conflict (memorial_id) do update set content = excluded.content, published_at = excluded.published_at;" >/dev/null
check "Q1: a republication with unchanged choices keeps the immediate O9 setting" "true|false|true" "$(e1_cats "$E1_O9")"
$DB -c "insert into memorial_published_snapshots (memorial_id, content, published_at) values ('$E1_O9', jsonb_set((select content from memorial_published_snapshots where memorial_id='$E1_O9'), '{contributions,features}', '{\"condolences\":false,\"stories\":true,\"photos\":true}'), now()) on conflict (memorial_id) do update set content = excluded.content, published_at = excluded.published_at;" >/dev/null
check "Q1: a republication with new choices wins (the family's explicit republication)" "false|true|true|" \
  "$(e1_cats "$E1_O9")|$($DB -t -A -c "select coalesce(updated_by::text, '') from memorial_contribution_categories where memorial_id='$E1_O9';")"
check "Q1: malformed choices in a republication never fail it and change nothing" "0|false|true|true" \
  "$($DB -c "update memorial_published_snapshots set content = jsonb_set(content, '{contributions}', '\"tout\"') where memorial_id='$E1_O9';" >/dev/null 2>&1; echo $?)|$(e1_cats "$E1_O9")"
E1_O9B=$(e1_complet "$E1_OWNER" m8e1-o9-malformed '{"photos":"yes"}')
check "Q1: malformed choices at the first publication: no row, everything closed" "none|refused|-" "$(e1_cats "$E1_O9B")|$(e1_submit m8e1-o9-malformed condolence 'A' 'B' "$(e1_key)")"
check "O9: a never-published memorial only aligns its draft (no categories row, no audit)" "updated|none|false|0" \
  "$(svc "select outcome from set_contribution_categories_v1('$E1_OWNER','$E1_DRAFT_MEM',false,true,false,null);")|$(e1_cats "$E1_DRAFT_MEM")|$($DB -t -A -c "select content #>> '{contributions,features,condolences}' from memorial_drafts where memorial_id='$E1_DRAFT_MEM';")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$E1_DRAFT_MEM';")"

# --- E1-9. Public read and P1 order ---
E1_P1=$(e1_complet "$E1_OWNER" m8e1-p1 "$E1_ALL")
$DB -c "insert into messages (memorial_id, message_type, author_name, content, status, visible, published_at) values
  ('$E1_P1','condolence','A','c1','published',true,'2026-11-01 10:00+00'),
  ('$E1_P1','testimonial','B','s1','published',true,'2026-11-03 10:00+00'),
  ('$E1_P1','condolence','C','c2','published',true,'2026-11-02 10:00+00'),
  ('$E1_P1','condolence','D','c3','published',true,'2026-11-02 10:00+00'),
  ('$E1_P1','testimonial','E','s2','pending',false,null),
  ('$E1_P1','testimonial','F','s3','rejected',false,null),
  ('$E1_P1','testimonial','G','s4','hidden',false,'2026-11-04 10:00+00');" >/dev/null
E1_P1_EXPECT=$($DB -t -A -c "select string_agg(author_name, ',' order by published_at desc, id desc) from messages where memorial_id='$E1_P1' and status='published';")
check "P1: published only, most recent first, ties broken by id desc" "$E1_P1_EXPECT" \
  "$(svc "select string_agg(author_name, ',' order by n) from (select author_name, row_number() over () n from read_public_contributions_v1('m8e1-p1', 24, null, null)) x;")"
check "P1: pending, rejected and hidden are never read" "4" "$(svc "select count(*) from read_public_contributions_v1('m8e1-p1', 24, null, null);")"
E1_P1_FIRST=$(svc "select published_at || '|' || contribution_id from read_public_contributions_v1('m8e1-p1', 2, null, null) offset 1 limit 1;")
check "P1: the cursor continues strictly after the last item read" "$(echo "$E1_P1_EXPECT" | cut -d, -f3,4)" \
  "$(svc "select string_agg(author_name, ',' order by n) from (select author_name, row_number() over () n from read_public_contributions_v1('m8e1-p1', 2, '${E1_P1_FIRST%%|*}', '${E1_P1_FIRST##*|}')) x;")"
check "P1: a half cursor reads nothing" "0" "$(svc "select count(*) from read_public_contributions_v1('m8e1-p1', 2, now(), null);")"
check "P1: the limit is clamped to [1, 100]" "1|4" \
  "$(svc "select count(*) from read_public_contributions_v1('m8e1-p1', 0, null, null);")|$(svc "select count(*) from read_public_contributions_v1('m8e1-p1', 1000, null, null);")"
e1_moderate "$E1_OWNER" "$($DB -t -A -c "select id from messages where media_id='$E1_PH_MEDIA';")" approve >/dev/null
check "read: a photo is returned with its ready media, never a pending one" "1|true" \
  "$(svc "select count(*) || '|' || bool_and(media ->> 'storage_path' like '$E1_MEM/%') from read_public_contributions_v1('m8e1-complet', 100, null, null) where message_type = 'photo';")"
check "read: the public read never returns idempotency_key (exact column set)" "contribution_id,message_type,author_name,content,caption,published_at,media" \
  "$($DB -t -A -c "select string_agg(a, ',' order by o) from unnest((select proargnames from pg_proc where oid='public.read_public_contributions_v1(text,integer,timestamptz,uuid)'::regprocedure)[5:]) with ordinality as t(a, o);")"
check "read: an expired free offer reads nothing" "0" \
  "$($DB -t -A -c "begin;" -c "update memorials set first_published_at = now() - interval '50 days', free_public_until = now() - interval '5 days', free_private_until = now() + interval '25 days' where id='$E1_AVIS';" -c "select count(*) from read_public_contributions_v1('$E1_AVIS_SLUG', 24, null, null);" -c "rollback;" | tail -1)"
check "read_public_memorial_v1 never exposes a contribution photo" "0" \
  "$(svc "select count(*) from read_public_memorial_v1('m8e1-complet') r, jsonb_array_elements(r.media) e where e ->> 'purpose' = 'contribution';")"

# --- E1-10. Q7-B: visitors' photos are outside the free 300 MB budget ---
E1_Q7_USED=$($DB -t -A -c "select owner_free_storage_bytes_v1('$E1_AVIS_OWNER');")
E1_Q7_MEDIA=$(e1_key)
e1_reserve "$E1_AVIS_SLUG" "$E1_AVIS" "$E1_Q7_MEDIA" >/dev/null
e1_finalize "$E1_AVIS_SLUG" "$E1_Q7_MEDIA" "$(e1_key)" null 9000000 >/dev/null
check "Q7-B: a 9 MB visitor photo, ready, does not reduce the family's budget" "ready|$E1_Q7_USED" \
  "$($DB -t -A -c "select status from media where id='$E1_Q7_MEDIA';")|$($DB -t -A -c "select owner_free_storage_bytes_v1('$E1_AVIS_OWNER');")"
check "Q7-B: the family's own media are still counted" "$((E1_Q7_USED + 100))" \
  "$($DB -t -A -c "begin;" -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$E1_AVIS','$E1_AVIS_OWNER','$E1_AVIS/' || gen_random_uuid() || '/original.jpg','photo','image/jpeg','gallery','ready',100);" -c "select owner_free_storage_bytes_v1('$E1_AVIS_OWNER');" -c "rollback;" | tail -1)"
check "Q7-B: with the budget exhausted, the family still gets HD507, a visitor's photo still passes" "HD507|reserved" \
  "$($DB -t -A -c "begin;" -c "update memorial_access_settings set free_storage_bytes_per_owner = 50 where id;" -c "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status) values ('$E1_AVIS','$E1_AVIS_OWNER','$E1_AVIS/' || gen_random_uuid() || '/original.jpg','photo','image/jpeg','gallery','pending');" -c "rollback;" 2>&1 | grep -o 'free storage budget reached' | sed 's/free storage budget reached/HD507/')|$($DB -t -A -c "begin;" -c "update memorial_access_settings set free_storage_bytes_per_owner = 50 where id;" -c "set role service_role;" -c "select outcome from reserve_contribution_photo_v1('$E1_AVIS_SLUG', '00000000-0000-4000-8000-0000000000e1', '$E1_AVIS/00000000-0000-4000-8000-0000000000e1/original.webp', 'image/webp');" -c "rollback;" | tail -1)"
svc_expect_error "a photo above the 15 MB ceiling is refused at finalisation" \
  "select * from finalize_contribution_photo_v1('$E1_AVIS_SLUG', gen_random_uuid(), 'A', null, gen_random_uuid(), 'image/webp', 15728641, 10, 10);" "invalid contribution photo finalization"

# --- E1-12. O12: digest preference and journal ---
E1_DG_OWNER=$(e1_owner m8e1-digest)
E1_DG=$(e1_complet "$E1_DG_OWNER" m8e1-digest "$E1_ALL")
e1_submit m8e1-digest testimonial 'Ami' 'Un souvenir.' "$(e1_key)" >/dev/null
# M8-E6-I : le dépôt est daté explicitement AVANT le jour 1. Il prenait
# l'heure réelle (now()) alors que DAY1 est figé : le test échouait dès que
# l'horloge dépassait le 2026-11-20 07:00 UTC (dépendance à l'heure du
# passage, pas un défaut du récapitulatif, qui exclut à juste titre ce qui
# est postérieur à p_now).
$DB -c "update messages set created_at = '2026-11-19 20:00+01' where memorial_id='$E1_DG';" >/dev/null
E1_DAY1="'2026-11-20 08:00+01'::timestamptz"
E1_DAY2="'2026-11-21 08:00+01'::timestamptz"
check "O12: no preference row means no digest (disabled by default)" "0" \
  "$(svc "select count(*) from claim_contributions_digests_v1($E1_DAY1, 50) where owner_id='$E1_DG_OWNER';")"
check "O12: the preference defaults to false and can be enabled" "f|t" \
  "$($DB -t -A -c "begin;" -c "insert into owner_notification_preferences (owner_id) values ('$E1_DG_OWNER');" -c "select contributions_digest from owner_notification_preferences where owner_id='$E1_DG_OWNER';" -c "rollback;" | tail -1)|$(svc "select contributions_digest from set_contributions_digest_preference_v1('$E1_DG_OWNER', true);")"
E1_DG_CLAIM=$(svc "select digest_id || '|' || (memorials -> 0 ->> 'pending_stories') || '|' || (memorials -> 0 ->> 'display_name') || '|' || (memorials::text like '%Ami%') || '|' || (memorials::text like '%souvenir%') from claim_contributions_digests_v1($E1_DAY1, 50) where owner_id='$E1_DG_OWNER';")
check "O12: one digest claimed, numbers only (no relative's name nor text)" "1|E1 m8e1-digest|false|false" "$(echo "$E1_DG_CLAIM" | cut -d'|' -f2-)"
check "O12: a second run the same day claims nothing" "0" "$(svc "select count(*) from claim_contributions_digests_v1($E1_DAY1 + interval '2 hours', 50) where owner_id='$E1_DG_OWNER';")"
check "O12: the outcome is marked sent once; a second mark is refused" "updated|refused" \
  "$(svc "select outcome from mark_contributions_digest_v1('${E1_DG_CLAIM%%|*}', 'sent', 'brevo-1');")|$(svc "select outcome from mark_contributions_digest_v1('${E1_DG_CLAIM%%|*}', 'failed');")"
check "O12: next day, nothing new since the last digest: nothing claimed" "0" "$(svc "select count(*) from claim_contributions_digests_v1($E1_DAY2, 50) where owner_id='$E1_DG_OWNER';")"
$DB -c "update messages set created_at = '2026-11-20 20:00+01' where memorial_id='$E1_DG';" >/dev/null
svc "select outcome from submit_contribution_v1('m8e1-digest','testimonial','Ami 2','Nouveau.',gen_random_uuid());" >/dev/null
$DB -c "update messages set created_at = '2026-11-20 21:00+01' where memorial_id='$E1_DG' and author_name='Ami 2';" >/dev/null
check "O12: something new since the last digest: claimed the next day" "1" "$(svc "select count(*) from claim_contributions_digests_v1($E1_DAY2, 50) where owner_id='$E1_DG_OWNER';")"
E1_DAY3="'2026-11-22 08:00+01'::timestamptz"
$DB -c "update messages set created_at = '2026-11-21 20:00+01' where memorial_id='$E1_DG' and author_name='Ami 2';" >/dev/null
svc "select set_contributions_digest_preference_v1('$E1_DG_OWNER', false);" >/dev/null
check "O12: an owner who unsubscribes is excluded immediately" "0" "$(svc "select count(*) from claim_contributions_digests_v1($E1_DAY3, 50) where owner_id='$E1_DG_OWNER';")"
svc "select set_contributions_digest_preference_v1('$E1_DG_OWNER', true);" >/dev/null
E1_DG3=$(svc "select digest_id from claim_contributions_digests_v1($E1_DAY3, 50) where owner_id='$E1_DG_OWNER';")
svc "select mark_contributions_digest_v1('$E1_DG3', 'failed');" >/dev/null
E1_DG_RETRY=$(svc "select count(*) from claim_contributions_digests_v1($E1_DAY3 + interval '1 hour', 50) where owner_id='$E1_DG_OWNER';")
svc "select outcome from mark_contributions_digest_v1('$E1_DG3', 'failed');" >/dev/null
check "O12: an explicit failure is retried once the same day, then never again" "1|0|2" \
  "$E1_DG_RETRY|$(svc "select count(*) from claim_contributions_digests_v1($E1_DAY3 + interval '2 hours', 50) where owner_id='$E1_DG_OWNER';")|$($DB -t -A -c "select attempts from contributions_digest_log where id='$E1_DG3';")"
check "O12: an unknown outcome (claimed, never marked) is never re-sent the same day" "0" \
  "$($DB -t -A -c "begin;" -c "update contributions_digest_log set status='claimed', attempts=1 where owner_id='$E1_DG_OWNER' and digest_day='2026-11-22';" -c "set role service_role;" -c "select count(*) from claim_contributions_digests_v1($E1_DAY3 + interval '3 hours', 50) where owner_id='$E1_DG_OWNER';" -c "rollback;" | tail -1)"
check "O12: the journal is unique per owner and day" "1" "$($DB -c "insert into contributions_digest_log (owner_id, digest_day, status, covered_until) values ('$E1_DG_OWNER', '2026-11-22', 'claimed', now());" 2>&1 | grep -c 'contributions_digest_log_owner_day' || true)"

# --- E1-13. Non-regression ---
check "non-regression: public_memorial_message_allowed_v1 still evaluates the QG 008 rule" "f" \
  "$($DB -t -A -c "select public_memorial_message_allowed_v1('$E1_MEM','condolence');")"
check "non-regression: the Offrandes trigger still opens a first publication" "1" \
  "$($DB -t -A -c "select count(*) from symbolic_offering_eligibility where memorial_id='$E1_O9' and closes_at is null;")"
check "non-regression: hero and gallery reservations still refuse the contribution purpose" "1" \
  "$($DB -c "set role service_role; select * from reserve_memorial_media_upload_v1('$E1_MEM','$E1_OWNER',gen_random_uuid(),'$E1_MEM/x/original.webp','contribution','image/webp');" 2>&1 | grep -c 'invalid media reservation' || true)"
check "non-regression: the free gallery quota ignores contribution photos" "0" \
  "$($DB -t -A -c "select count(*) from media where memorial_id='$E1_AVIS' and purpose='gallery';")"

# --- E1-14b. The rollback refuses to erase real contributions ---
$PSQL -d postgres -c "create database m8e1_guard template $DB_NAME;" >/dev/null
E1_GUARD_BEFORE=$($PSQL -d m8e1_guard -t -A -c "select count(*) from messages where status is not null;")
check "M8-E1 rollback refuses when real contributions exist, and changes nothing" "1|$E1_GUARD_BEFORE|present" \
  "$($PSQL -d m8e1_guard -f "$E1_DOWN" 2>&1 | grep -c 'rollback refused: real contributions exist' || true)|$($PSQL -d m8e1_guard -t -A -c "select count(*) from messages where status is not null;")|$($PSQL -d m8e1_guard -t -A -c "select case when to_regprocedure('public.submit_contribution_v1(text,text,text,text,uuid)') is null then 'absent' else 'present' end;")"
$PSQL -d postgres -c "drop database m8e1_guard;" >/dev/null

echo ""
echo "== M8-E2: family read of the Contributions settings (20261120090000, NOT applied to any project) =="
E2_FN="public.read_owner_contribution_settings_v1(uuid,uuid)"
E2_MIG="$MIGRATIONS_DIR/20261120090000_m8_e2_owner_contribution_settings.sql"
E2_DOWN="$REPO_ROOT/supabase/rollbacks/20261120090000_m8_e2_owner_contribution_settings.down.sql"
e2_read() { svc "select outcome || '|' || coalesce(condolences::text,'-') || '|' || coalesce(stories::text,'-') || '|' || coalesce(photos::text,'-') || '|' || coalesce(first_published::text,'-') || '|' || coalesce(contributions_digest::text,'-') from read_owner_contribution_settings_v1('$1','$2');"; }
check "M8-E2: the read is executable by service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
  "$($DB -t -A -c "select has_function_privilege('anon','$E2_FN','EXECUTE') || '|' || has_function_privilege('authenticated','$E2_FN','EXECUTE') || '|' || has_function_privilege('service_role','$E2_FN','EXECUTE') || '|' || p.prosecdef || '|' || (p.proconfig @> array['search_path=\"\"']) from pg_proc p where p.oid = '$E2_FN'::regprocedure;")"
check "M8-E2: published memorial -> the categories IN EFFECT (O9), not the published copy" "ok|$(e1_cats "$E1_O9" | tr '|' '\n' | paste -sd'|')|true|false" \
  "$(e2_read "$E1_OWNER" "$E1_O9")"
check "M8-E2: never-published memorial -> the draft's A15 choices" "ok|false|true|false|false|false" "$(e2_read "$E1_OWNER" "$E1_DRAFT_MEM")"
check "M8-E2: the digest preference is read (enabled for this owner), false by default elsewhere" "true|false" \
  "$(e2_read "$E1_DG_OWNER" "$E1_DG" | cut -d'|' -f6)|$(e2_read "$E1_OWNER" "$E1_O9" | cut -d'|' -f6)"
check "M8-E2: another owner's memorial is refused, with no data" "refused|-|-|-|-|-" "$(e2_read "$E1_OTHER" "$E1_O9")"
check "M8-E2: an unknown memorial is refused like another owner's" "refused|-|-|-|-|-" "$(e2_read "$E1_OWNER" "$(e1_key)")"
check "M8-E2: malformed draft choices are reported as corrupted (all closed)" "corrupted|false|false|false|false|false" \
  "$($DB -t -A -c "begin;" -c "update memorial_drafts set content = jsonb_set(content, '{contributions}', '\"tout\"') where memorial_id='$E1_DRAFT_MEM';" -c "set role service_role;" -c "select outcome || '|' || condolences || '|' || stories || '|' || photos || '|' || first_published || '|' || contributions_digest from read_owner_contribution_settings_v1('$E1_OWNER','$E1_DRAFT_MEM');" -c "rollback;" | tail -1)"
check "M8-E2: the draft revision is returned for the Builder's expected revision" "$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$E1_O9';")" \
  "$(svc "select draft_revision from read_owner_contribution_settings_v1('$E1_OWNER','$E1_O9');")"
svc_expect_error "M8-E2: a request without owner is refused" "select * from read_owner_contribution_settings_v1(null, '$E1_O9');" "invalid contribution settings request"
check "M8-E2: the read writes nothing (STABLE)" "s" "$($DB -t -A -c "select provolatile from pg_proc where oid = '$E2_FN'::regprocedure;")"
$PSQL -d postgres -c "create database m8e2_down template $DB_NAME;" >/dev/null
check "M8-E2 rollback removes the function, then the migration re-applies" "0|absent|0|present" \
  "$($PSQL -d m8e2_down -f "$E2_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d m8e2_down -t -A -c "select case when to_regprocedure('$E2_FN') is null then 'absent' else 'present' end;")|$($PSQL -d m8e2_down -f "$E2_MIG" >/dev/null 2>&1; echo $?)|$($PSQL -d m8e2_down -t -A -c "select case when to_regprocedure('$E2_FN') is null then 'absent' else 'present' end;")"
$PSQL -d postgres -c "drop database m8e2_down;" >/dev/null

echo ""
echo "== M8-E3: public overview of the Contributions (20261121090000, NOT applied to any project) =="
E3_FN="public.read_public_contributions_overview_v1(text)"
E3_MIG="$MIGRATIONS_DIR/20261121090000_m8_e3_public_contributions_overview.sql"
E3_DOWN="$REPO_ROOT/supabase/rollbacks/20261121090000_m8_e3_public_contributions_overview.down.sql"
e3_over() { svc "select coalesce((select condolences || '|' || stories || '|' || photos || '|' || published_condolences || '|' || published_stories || '|' || published_photos from read_public_contributions_overview_v1('$1')), 'none');"; }
check "M8-E3: the overview is executable by service_role only, SECURITY DEFINER, empty search_path, STABLE" "false|false|true|true|true|s" \
  "$($DB -t -A -c "select has_function_privilege('anon','$E3_FN','EXECUTE') || '|' || has_function_privilege('authenticated','$E3_FN','EXECUTE') || '|' || has_function_privilege('service_role','$E3_FN','EXECUTE') || '|' || p.prosecdef || '|' || (p.proconfig @> array['search_path=\"\"']) || '|' || p.provolatile::text from pg_proc p where p.oid = '$E3_FN'::regprocedure;")"
E3_MEM=$(e1_complet "$E1_OWNER" m8e3-overview "$E1_ALL")
check "M8-E3: categories open, nothing published yet -> open, zero counts (empty state M0)" "true|true|true|0|0|0" "$(e3_over m8e3-overview)"
e1_submit m8e3-overview condolence 'A' 'Pensées' "$(e1_key)" >/dev/null
e1_submit m8e3-overview testimonial 'B' 'Récit en attente' "$(e1_key)" >/dev/null
E3_PH=$(e1_photo m8e3-overview "$E3_MEM")
check "M8-E3: only PUBLISHED contributions are counted (story and photo still pending)" "true|true|true|1|0|0" "$(e3_over m8e3-overview)"
e1_moderate "$E1_OWNER" "$E3_PH" approve >/dev/null
check "M8-E3: an approved photo (ready media) is counted" "true|true|true|1|0|1" "$(e3_over m8e3-overview)"
svc "select outcome from set_contribution_categories_v1('$E1_OWNER','$E3_MEM',true,true,false,null);" >/dev/null
check "M8-E3 (O9): photos switched off -> the overview says so at once and stops counting them" "true|true|false|1|0|0" "$(e3_over m8e3-overview)"
svc "select outcome from set_contribution_categories_v1('$E1_OWNER','$E3_MEM',true,true,true,null);" >/dev/null
check "M8-E3 (O9): switched on again -> the published photo is back" "true|true|true|1|0|1" "$(e3_over m8e3-overview)"
check "M8-E3: a hidden rubrique, a non-published memorial, an unknown slug -> no row at all" "none|none|none" \
  "$(e3_over m8e1-hidden)|$(e3_over m8e1-draft)|$(e3_over m8e3-nope)"
check "M8-E3: an expired free offer -> no row" "none" \
  "$($DB -t -A -c "begin;" -c "update memorials set first_published_at = now() - interval '50 days', free_public_until = now() - interval '5 days', free_private_until = now() + interval '25 days' where id='$E1_AVIS';" -c "set role service_role;" -c "select coalesce((select 'row' from read_public_contributions_overview_v1('$E1_AVIS_SLUG')), 'none');" -c "rollback;" | tail -1)"

# --- O9 while a visitor's photo deposit is in flight -------------------------
E3_FLY=$(e1_key); E3_FLY_KEY=$(e1_key)
check "M8-E3: a visitor reserves a photo" "reserved" "$(e1_reserve m8e3-overview "$E3_MEM" "$E3_FLY")"
svc "select outcome from set_contribution_categories_v1('$E1_OWNER','$E3_MEM',true,true,false,null);" >/dev/null
check "M8-E3 (O9): the family switches photos off mid-deposit -> finalisation refused, no message, media stays pending for cleanup" "refused|-|0|pending" \
  "$(e1_finalize m8e3-overview "$E3_FLY" "$E3_FLY_KEY")|$($DB -t -A -c "select count(*) from messages where media_id='$E3_FLY';")|$($DB -t -A -c "select status from media where id='$E3_FLY';")"
check "M8-E3 (O9): ... and a new reservation is refused too" "refused" "$(e1_reserve m8e3-overview "$E3_MEM" "$(e1_key)")"
svc "select outcome from set_contribution_categories_v1('$E1_OWNER','$E3_MEM',true,true,true,null);" >/dev/null
E3_FLY2=$(e1_key)
check "M8-E3 (O9): switched on again -> a new deposit goes through (pending, D2)" "reserved|pending|pending" \
  "$(e1_reserve m8e3-overview "$E3_MEM" "$E3_FLY2")|$(e1_finalize m8e3-overview "$E3_FLY2" "$(e1_key)")"
check "M8-E3 (O9): a text deposit in flight while condolences close -> refused, nothing stored" "refused|-|1" \
  "$($DB -t -A -c "begin;" -c "set role service_role;" -c "select outcome from set_contribution_categories_v1('$E1_OWNER','$E3_MEM',false,true,true,null);" -c "select outcome || '|' || coalesce(contribution_status,'-') from submit_contribution_v1('m8e3-overview','condolence','C','Encore',gen_random_uuid());" -c "rollback;" | tail -1)|$($DB -t -A -c "select count(*) from messages where memorial_id='$E3_MEM' and message_type='condolence';")"

$PSQL -d postgres -c "create database m8e3_down template $DB_NAME;" >/dev/null
check "M8-E3 rollback removes the function, then the migration re-applies" "0|absent|0|present" \
  "$($PSQL -d m8e3_down -f "$E3_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d m8e3_down -t -A -c "select case when to_regprocedure('$E3_FN') is null then 'absent' else 'present' end;")|$($PSQL -d m8e3_down -f "$E3_MIG" >/dev/null 2>&1; echo $?)|$($PSQL -d m8e3_down -t -A -c "select case when to_regprocedure('$E3_FN') is null then 'absent' else 'present' end;")"
$PSQL -d postgres -c "drop database m8e3_down;" >/dev/null

echo ""
echo "== M8-E4: targeted public reads (20261122090000, NOT applied to any project) =="
E4_V2="public.read_public_contributions_v2(text,integer,timestamptz,uuid,text[])"
E4_IDS="public.read_public_contributions_by_ids_v1(text,uuid[])"
E4_MIG="$MIGRATIONS_DIR/20261122090000_m8_e4_public_contributions_reads.sql"
E4_DOWN="$REPO_ROOT/supabase/rollbacks/20261122090000_m8_e4_public_contributions_reads.down.sql"
for fn in "$E4_V2" "$E4_IDS"; do
  check "M8-E4: $fn executable by service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
    "$($DB -t -A -c "select has_function_privilege('anon','$fn','EXECUTE') || '|' || has_function_privilege('authenticated','$fn','EXECUTE') || '|' || has_function_privilege('service_role','$fn','EXECUTE') || '|' || p.prosecdef || '|' || (p.proconfig @> array['search_path=\"\"']) from pg_proc p where p.oid = '$fn'::regprocedure;")"
done
check "M8-E4: v2 without types = v1 exactly (same rows, same P1 order)" \
  "$(svc "select string_agg(contribution_id::text, ',' order by n) from (select contribution_id, row_number() over () n from read_public_contributions_v1('m8e1-p1', 24, null, null)) x;")" \
  "$(svc "select string_agg(contribution_id::text, ',' order by n) from (select contribution_id, row_number() over () n from read_public_contributions_v2('m8e1-p1', 24, null, null, null)) x;")"
check "M8-E4: v2 with types=testimonial returns the most recent story only (O8 representative)" "B" \
  "$(svc "select string_agg(author_name, ',') from read_public_contributions_v2('m8e1-p1', 1, null, null, array['testimonial']);")"
check "M8-E4: v2 refuses an unknown or empty type filter (no row)" "0|0" \
  "$(svc "select count(*) from read_public_contributions_v2('m8e1-p1', 24, null, null, array['memory_message']);")|$(svc "select count(*) from read_public_contributions_v2('m8e1-p1', 24, null, null, array[]::text[]);")"
check "M8-E4: v2 still honours the categories in effect (photos off -> no photo even when asked)" "0" \
  "$($DB -t -A -c "begin;" -c "set role service_role;" -c "select outcome from set_contribution_categories_v1('$E1_OWNER','$E1_MEM',true,true,false,null);" -c "select count(*) from read_public_contributions_v2('m8e1-complet', 24, null, null, array['photo']);" -c "rollback;" | tail -1)"
E4_PUB=$($DB -t -A -c "select string_agg(quote_literal(id::text) || '::uuid', ',') from messages where memorial_id='$E1_P1' and status='published';")
E4_HIDDEN=$($DB -t -A -c "select id from messages where memorial_id='$E1_P1' and status='hidden' limit 1;")
E4_OTHER=$($DB -t -A -c "select id from messages where memorial_id='$E1_O9' and status='published' limit 1;")
check "M8-E4: by-ids returns the published contributions asked, in P1 order" "4" \
  "$(svc "select count(*) from read_public_contributions_by_ids_v1('m8e1-p1', array[$E4_PUB]);")"
check "M8-E4: by-ids never returns a hidden contribution nor another memorial's" "0|0" \
  "$(svc "select count(*) from read_public_contributions_by_ids_v1('m8e1-p1', array['$E4_HIDDEN'::uuid]);")|$(svc "select count(*) from read_public_contributions_by_ids_v1('m8e1-p1', array['$E4_OTHER'::uuid]);")"
check "M8-E4: by-ids refuses an empty list and more than 100 ids" "0|0" \
  "$(svc "select count(*) from read_public_contributions_by_ids_v1('m8e1-p1', array[]::uuid[]);")|$(svc "select count(*) from read_public_contributions_by_ids_v1('m8e1-p1', (select array_agg(gen_random_uuid()) from generate_series(1,101)));")"
check "M8-E4: by-ids on a hidden rubrique or an unknown slug returns nothing" "0|0" \
  "$(svc "select count(*) from read_public_contributions_by_ids_v1('m8e1-hidden', array[$E4_PUB]);")|$(svc "select count(*) from read_public_contributions_by_ids_v1('m8e4-nope', array[$E4_PUB]);")"
check "M8-E4: neither read ever exposes idempotency_key (exact column sets)" "contribution_id,message_type,author_name,content,caption,published_at,media|contribution_id,message_type,author_name,content,caption,published_at,media" \
  "$($DB -t -A -c "select string_agg(a, ',' order by o) from unnest((select proargnames from pg_proc where oid='$E4_V2'::regprocedure)[6:]) with ordinality as t(a, o);")|$($DB -t -A -c "select string_agg(a, ',' order by o) from unnest((select proargnames from pg_proc where oid='$E4_IDS'::regprocedure)[3:]) with ordinality as t(a, o);")"
$PSQL -d postgres -c "create database m8e4_down template $DB_NAME;" >/dev/null
check "M8-E4 rollback removes both functions, then the migration re-applies" "0|absent|0|present" \
  "$($PSQL -d m8e4_down -f "$E4_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d m8e4_down -t -A -c "select case when to_regprocedure('$E4_V2') is null and to_regprocedure('$E4_IDS') is null then 'absent' else 'present' end;")|$($PSQL -d m8e4_down -f "$E4_MIG" >/dev/null 2>&1; echo $?)|$($PSQL -d m8e4_down -t -A -c "select case when to_regprocedure('$E4_V2') is not null and to_regprocedure('$E4_IDS') is not null then 'present' else 'absent' end;")"
$PSQL -d postgres -c "drop database m8e4_down;" >/dev/null

echo "== M8-E6-P: read-only postflight of E2 to E4 (supabase/verifications/m8_e2_e4_postflight.sql) =="
E24_POST="$REPO_ROOT/supabase/verifications/m8_e2_e4_postflight.sql"
E24_OUT=$($DB -t -A -f "$E24_POST" 2>&1)
check "M8-E6-P: E2-E4 postflight after the migrations: zero ECHEC, 16 OK" "0|16" \
  "$(echo "$E24_OUT" | grep -c 'ECHEC' || true)|$(echo "$E24_OUT" | grep -c '|OK$' || true)"
check "M8-E6-P: E2-E4 postflight turns red if a client role may execute a read" "1" \
  "$($DB -t -A -c "begin;" -c "grant execute on function public.read_public_contributions_v2(text,integer,timestamptz,uuid,text[]) to anon;" -f "$E24_POST" -c "rollback;" 2>/dev/null | grep -c 'ECHEC' || true)"
check "M8-E6-P: E2-E4 postflight is a read-only transaction (writes nothing)" "1" \
  "$(grep -c '^begin transaction read only;' "$E24_POST")"

echo "== M8-E5: family list under the session (RLS), composite cursor — no new migration =="
# The family list (SupabaseFamilyContributionReader) reads messages with the
# FAMILY'S OWN session (messages_select_own), ordered created_at desc, id desc.
# M8-E5: the next page uses the composite cursor (created_at, id), the exact
# predicate the adapter sends to PostgREST:
#   created_at < ts OR (created_at = ts AND id < id)
E5_AUTH=$($DB -t -A -c "select auth_user_id from owners where id='$E1_OWNER';")
E5_MEM=$(e1_complet "$E1_OWNER" m8e5-family "$E1_ALL")
$DB -c "insert into messages (memorial_id, message_type, author_name, content, status, visible, created_at) select '$E5_MEM','testimonial','T'||g,'r'||g,'pending',false,'2026-11-10 10:00:00.123456+00' from generate_series(1,5) g;" >/dev/null
$DB -c "insert into messages (memorial_id, message_type, author_name, content, status, visible, created_at) values ('$E5_MEM','testimonial','Older','r0','pending',false,'2026-11-09 10:00+00');" >/dev/null
E5_ORDER="order by created_at desc, id desc"
E5_ALL=$(as_owner "$E5_AUTH" "select string_agg(id::text, ',' $E5_ORDER) from messages where memorial_id='$E5_MEM' and status='pending';")
E5_P1=$(as_owner "$E5_AUTH" "select string_agg(id::text, ',' $E5_ORDER) from (select id, created_at from messages where memorial_id='$E5_MEM' and status='pending' $E5_ORDER limit 2) x;")
E5_LAST=$(as_owner "$E5_AUTH" "select created_at || '|' || id from (select id, created_at from messages where memorial_id='$E5_MEM' and status='pending' $E5_ORDER limit 2) x $E5_ORDER offset 1 limit 1;")
e5_page() { # $1 cursor "ts|id" -> next 2 ids
  as_owner "$E5_AUTH" "select coalesce(string_agg(id::text, ',' $E5_ORDER), '') from (select id, created_at from messages where memorial_id='$E5_MEM' and status='pending' and (created_at < '${1%%|*}' or (created_at = '${1%%|*}' and id < '${1##*|}')) $E5_ORDER limit 2) x;"
}
E5_P2=$(e5_page "$E5_LAST")
E5_LAST2=$(as_owner "$E5_AUTH" "select created_at || '|' || id from messages where id = '${E5_P2##*,}';")
E5_P3=$(e5_page "$E5_LAST2")
check "M8-E5: six pending stories, five sharing one created_at: three pages of 2 return all six, in order, none repeated" \
  "$E5_ALL" "$E5_P1,$E5_P2,$E5_P3"
check "M8-E5: the former single-key cursor (created_at < ts) would have skipped the ties (regression proof)" "1" \
  "$(as_owner "$E5_AUTH" "select count(*) from messages where memorial_id='$E5_MEM' and status='pending' and created_at < '${E5_LAST%%|*}';")"
check "M8-E5: created_at round-trips at microsecond precision (cursor equality holds)" "1" \
  "$(as_owner "$E5_AUTH" "select count(*) from messages where id='${E5_LAST##*|}' and created_at = '${E5_LAST%%|*}';")"
E5_OTHER_AUTH=$($DB -t -A -c "select auth_user_id from owners where id='$(e1_owner m8e5-other)';")
check "M8-E5: another family's session reads none of these contributions (RLS)" "0" \
  "$(as_owner "$E5_OTHER_AUTH" "select count(*) from messages where memorial_id='$E5_MEM';")"
# Column privileges (never idempotency_key, anon reads nothing) are proven by
# M8-E1 on the migrations-only database ($E1F): this database carries the
# test-only grants of the RLS section, so it cannot measure them.
check "M8-E5: the family sees its own pending count through the counter RPC (6 stories)" "6|6" \
  "$(svc "select pending_stories || '|' || pending_total from count_pending_contributions_v1('$E1_OWNER', '$E5_MEM');")"

echo "== VID-07: hosted memorial videos (20261125090000, NOT applied to any project) =="
# 10-B3-C+D: the historical VID-07/08/09 contracts are graded under the
# historical capacity (3 videos, 600 s), now read from memorial_access_settings.
# Passing them unchanged proves the parameterized functions reproduce the
# former behaviour exactly; the defaults (6 / 1 200 s) are restored after VID-09.
$DB -c "update memorial_access_settings set complete_video_slots=3, complete_video_total_ms=600000;" >/dev/null
V7_MIG="$MIGRATIONS_DIR/20261125090000_vid07_memorial_videos.sql"
V7_DOWN="$REPO_ROOT/supabase/rollbacks/20261125090000_vid07_memorial_videos.down.sql"
V7_FNS="public.reserve_memorial_video_upload_v1(uuid,uuid,text,integer) public.attach_memorial_video_upload_v1(uuid,text,timestamptz) public.fail_memorial_video_upload_v1(uuid,text) public.cancel_memorial_video_upload_v1(uuid,uuid,uuid) public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer) public.list_memorial_videos_to_reconcile_v1(timestamptz,integer) public.request_memorial_video_removal_v1(uuid,uuid,text) public.confirm_memorial_video_deleted_v1(uuid) public.list_memorial_videos_v1(uuid,uuid) public.read_public_memorial_videos_v1(text)"

# --- V7-1. Privileges, graded on a migrations-only clone (no test grant) ---
$PSQL -d postgres -c "create database v7_fresh template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d v7_fresh -f "$f" >/dev/null 2>&1; done
V7F="$PSQL -d v7_fresh -t -A"
for fn in $V7_FNS; do
  check "VID-07: $fn executable by service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
    "$($V7F -c "select has_function_privilege('anon','$fn','EXECUTE') || '|' || has_function_privilege('authenticated','$fn','EXECUTE') || '|' || has_function_privilege('service_role','$fn','EXECUTE') || '|' || p.prosecdef || '|' || (p.proconfig @> array['search_path=\"\"']) from pg_proc p where p.oid = '$fn'::regprocedure;")"
done
for fn in "public.memorial_video_guard_v1(uuid,uuid)" "public.memorial_video_status_rank_v1(text)"; do
  check "VID-07: internal $fn is executable by no client and not by service_role" "false|false|false" \
    "$($V7F -c "select has_function_privilege('anon','$fn','EXECUTE') || '|' || has_function_privilege('authenticated','$fn','EXECUTE') || '|' || has_function_privilege('service_role','$fn','EXECUTE');")"
done
check "VID-07: memorial_videos — anon nothing; authenticated SELECT only; service_role no direct DML" "false|false|true|false|false|false|false|false" \
  "$($V7F -c "select has_table_privilege('anon','public.memorial_videos','SELECT') || '|' || has_table_privilege('anon','public.memorial_videos','INSERT') || '|' || has_table_privilege('authenticated','public.memorial_videos','SELECT') || '|' || has_table_privilege('authenticated','public.memorial_videos','INSERT') || '|' || has_table_privilege('authenticated','public.memorial_videos','UPDATE') || '|' || has_table_privilege('authenticated','public.memorial_videos','DELETE') || '|' || has_table_privilege('service_role','public.memorial_videos','INSERT') || '|' || has_table_privilege('service_role','public.memorial_videos','UPDATE');")"
check "VID-07: memorial_video_events — no client privilege at all, RLS on both tables" "false|false|true|true" \
  "$($V7F -c "select has_table_privilege('anon','public.memorial_video_events','SELECT') || '|' || has_table_privilege('authenticated','public.memorial_video_events','SELECT') || '|' || (select relrowsecurity from pg_class where oid='public.memorial_videos'::regclass) || '|' || (select relrowsecurity from pg_class where oid='public.memorial_video_events'::regclass);")"
$PSQL -d postgres -c "drop database v7_fresh;" >/dev/null

# --- Fixtures ---------------------------------------------------------------
V7_OWNER=$(q8_owner vid07-owner)
V7_OTHER=$(q8_owner vid07-other)
v7_complet_draft() {
  # $1 owner -> id of an unpublished « complet » memorial
  local ent
  ent=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet', 'direct','intemporel') returning id;")
  $DB -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, status) values ('$1','$ent','person','announcement','intemporel','light','fr','draft') returning id;"
}
v7_reserve() { svc "select outcome || '|' || coalesce(video_id::text, '-') from reserve_memorial_video_upload_v1('$1','$2','$3',$4);"; }
v7_id() { echo "${1##*|}"; }
v7_event() {
  # $1 event id, $2 type, $3 video id (or null), $4 upload, $5 asset, $6 playback, $7 duration ms
  svc "select outcome || '|' || coalesce(asset_to_delete, '-') || '|' || coalesce(superseded_asset, '-') from apply_memorial_video_event_v1('$1','$2',${3:-null},${4:-null},${5:-null},${6:-null},${7:-null});"
}
v7_status() { $DB -t -A -c "select status || '|' || coalesce(failure_reason, '-') from memorial_videos where id='$1';"; }
v7_ready() {
  # $1 memorial, $2 slot, $3 duration ms -> video id, accepted and ready
  local r vid
  r=$(v7_reserve "$V7_OWNER" "$1" "$2" "$3"); vid=$(v7_id "$r")
  svc "select attach_memorial_video_upload_v1('$vid','up-$vid', now() + interval '1 hour');" >/dev/null
  v7_event "ev-ready-$vid" asset_ready "'$vid'" null "'as-$vid'" "'pb-$vid'" "$3" >/dev/null
  echo "$vid"
}

V7_MEM=$(v7_complet_draft "$V7_OWNER")
V7_AVIS=$(q8_draft "$V7_OWNER")

# --- V7-2. Authorization ----------------------------------------------------
check "VID-07: invalid requests (bad id, zero duration) -> invalid" "invalid|-|invalid|-" \
  "$(v7_reserve "$V7_OWNER" "$V7_MEM" "abc" 1000)|$(v7_reserve "$V7_OWNER" "$V7_MEM" "v-x" 0)"
check "VID-07: another owner's memorial -> refused (same answer as an unknown memorial)" "refused|-|refused|-" \
  "$(v7_reserve "$V7_OTHER" "$V7_MEM" "v-a" 1000)|$(v7_reserve "$V7_OWNER" "$(e1_key)" "v-a" 1000)"
check "VID-07: free offer (avis) -> refused_offer" "refused_offer|-" "$(v7_reserve "$V7_OWNER" "$V7_AVIS" "v-a" 1000)"
check "VID-07: archived memorial -> refused_archived" "refused_archived|-" \
  "$($DB -t -A -c "begin;" -c "update memorials set status='archived' where id='$V7_MEM';" -c "set role service_role;" -c "select outcome || '|' || coalesce(video_id::text,'-') from reserve_memorial_video_upload_v1('$V7_OWNER','$V7_MEM','v-a',1000);" -c "rollback;" | tail -1)"

# --- V7-3. Three videos, 600 s, unknown durations ---------------------------
V7_A=$(v7_reserve "$V7_OWNER" "$V7_MEM" "v-a" 400000)
check "VID-07: complete offer -> first video reserved" "reserved" "${V7_A%%|*}"
check "VID-07: the same video while its upload is in flight -> refused_in_progress" "refused_in_progress|-" "$(v7_reserve "$V7_OWNER" "$V7_MEM" "v-a" 1000)"
check "VID-07: 400 s + 200 s = 600 s exactly -> reserved; one more ms -> refused_duration" "reserved|refused_duration" \
  "$($DB -t -A -c "begin;" -c "set role service_role;" -c "select outcome from reserve_memorial_video_upload_v1('$V7_OWNER','$V7_MEM','v-b',200000);" -c "rollback;" | tail -1)|$(v7_reserve "$V7_OWNER" "$V7_MEM" "v-b" 200001 | cut -d'|' -f1)"
V7_B=$(v7_reserve "$V7_OWNER" "$V7_MEM" "v-b" 100000)
check "VID-07: unknown duration with time left -> reserved (never counted as zero)" "reserved" "$(v7_reserve "$V7_OWNER" "$V7_MEM" "v-c" null | cut -d'|' -f1)"
check "VID-07: a 4th video -> refused_too_many" "refused_too_many|-" "$(v7_reserve "$V7_OWNER" "$V7_MEM" "v-d" 1000)"
V7_MEM2=$(v7_complet_draft "$V7_OWNER")
v7_reserve "$V7_OWNER" "$V7_MEM2" "v-u1" null >/dev/null
check "VID-07: a second unknown duration while one is pending -> refused_unknown_pending" "refused_unknown_pending|-" "$(v7_reserve "$V7_OWNER" "$V7_MEM2" "v-u2" null)"
V7_MEM3=$(v7_complet_draft "$V7_OWNER")
v7_reserve "$V7_OWNER" "$V7_MEM3" "v-full" 600000 >/dev/null
check "VID-07: unknown duration when 600 s are already declared -> refused_duration" "refused_duration|-" "$(v7_reserve "$V7_OWNER" "$V7_MEM3" "v-more" null)"

# --- V7-4. Concurrency: two requests for the last slot ----------------------
V7_MEM4=$(v7_complet_draft "$V7_OWNER")
v7_reserve "$V7_OWNER" "$V7_MEM4" "v-1" 1000 >/dev/null
v7_reserve "$V7_OWNER" "$V7_MEM4" "v-2" 1000 >/dev/null
( $DB -t -A -c "set role service_role; select pg_sleep(0.2); select outcome from reserve_memorial_video_upload_v1('$V7_OWNER','$V7_MEM4','v-3a',1000);" | tail -1 > "$PGDATA_DIR/v7_c1" ) &
( $DB -t -A -c "set role service_role; select pg_sleep(0.2); select outcome from reserve_memorial_video_upload_v1('$V7_OWNER','$V7_MEM4','v-3b',1000);" | tail -1 > "$PGDATA_DIR/v7_c2" ) &
wait
check "VID-07: two simultaneous requests for the last slot -> exactly one reserved, one refused_too_many" "refused_too_many,reserved" \
  "$(sort "$PGDATA_DIR/v7_c1" "$PGDATA_DIR/v7_c2" | paste -sd, -)"
check "VID-07: ... and the memorial holds exactly 3 live videos" "3" "$($DB -t -A -c "select count(*) from memorial_videos where memorial_id='$V7_MEM4' and status in ('reserved','uploading','processing','ready');")"

# --- V7-5. Upload, events, idempotency, disorder ----------------------------
V7_AID=$(v7_id "$V7_A")
check "VID-07: the Mux upload is attached once (reserved -> uploading)" "attached|not_reserved|uploading|-" \
  "$(svc "select attach_memorial_video_upload_v1('$V7_AID','up-a', now() + interval '1 hour');")|$(svc "select attach_memorial_video_upload_v1('$V7_AID','up-a2', now() + interval '1 hour');")|$(v7_status "$V7_AID")"
check "VID-07: an unknown upload id -> unknown (recorded, ignored)" "unknown|-|-" "$(v7_event ev-x1 upload_asset_created null "'up-nope'" "'as-nope'")"
check "VID-07: video.upload.asset_created -> processing; the same event again -> duplicate" "applied|-|-|duplicate|-|-|processing|-" \
  "$(v7_event ev-a1 upload_asset_created null "'up-a'" "'as-a'")|$(v7_event ev-a1 upload_asset_created null "'up-a'" "'as-a'")|$(v7_status "$V7_AID")"
check "VID-07: asset ready with the measured duration -> accepted, ready" "accepted|-|-|ready|-" \
  "$(v7_event ev-a2 asset_ready "'$V7_AID'" null "'as-a'" "'pb-a'" 400000)|$(v7_status "$V7_AID")"
check "VID-07: a second delivery under another event id -> ignored, still ready" "ignored|-|-|ready|-" \
  "$(v7_event ev-a3 asset_ready "'$V7_AID'" null "'as-a'" "'pb-a'" 400000)|$(v7_status "$V7_AID")"
check "VID-07: a late asset_created after ready -> ignored (never backwards)" "ignored|-|-|ready|-" \
  "$(v7_event ev-a4 upload_asset_created null "'up-a'" "'as-a'")|$(v7_status "$V7_AID")"
check "VID-07: an asset id never moves to another video" "ignored|-|-" "$(v7_event ev-a5 asset_ready "'$V7_AID'" null "'as-other'" "'pb-o'" 1000)"

# --- V7-6. Measured duration differs from the declared one ------------------
V7_BID=$(v7_id "$V7_B")
svc "select attach_memorial_video_upload_v1('$V7_BID','up-b', now() + interval '1 hour');" >/dev/null
check "VID-07: declared 100 s but Mux measures 250 s with 400 s ready -> rejected (over 600 s), asset to delete" "rejected|as-b|-|rejected|over_total_duration" \
  "$(v7_event ev-b1 asset_ready "'$V7_BID'" null "'as-b'" "'pb-b'" 250000)|$(v7_status "$V7_BID")"
check "VID-07: asset ready without a duration -> rejected (duration_unavailable), never accepted" "rejected|as-c0|-" \
  "$(V7_C0=$(v7_id "$(v7_reserve "$V7_OWNER" "$V7_MEM2" "v-c0" 1000)"); v7_event ev-c0 asset_ready "'$V7_C0'" null "'as-c0'" "'pb-c0'" null)"

# --- V7-6b. A refused video stays visible to its family after cleanup -------
check "VID-07: the refused video is listed for cleanup (asset still at Mux)" "1" \
  "$(svc "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 500) where video_id='$V7_BID';")"
check "VID-07: its asset deleted (webhook) -> still rejected with its reason, deletion noted" "rejected|over_total_duration|t" \
  "$(v7_event ev-b2 asset_deleted null null "'as-b'" >/dev/null; v7_status "$V7_BID")|$($DB -t -A -c "select deleted_at is not null from memorial_videos where id='$V7_BID';")"
check "VID-07: ... still shown to its owner with the reason, never again listed for cleanup" "rejected|over_total_duration|0" \
  "$(svc "select status || '|' || coalesce(failure_reason,'-') from list_memorial_videos_v1('$V7_OWNER','$V7_MEM') where video_id='$V7_BID';")|$(svc "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 500) where video_id='$V7_BID';")"
check "VID-07: deletion confirmed again on a refused video -> state kept (idempotent)" "rejected|over_total_duration" \
  "$(svc "select confirm_memorial_video_deleted_v1('$V7_BID');" >/dev/null; v7_status "$V7_BID")"
check "VID-07: the family removes the refused slot -> deleted at once (nothing left at Mux), no longer listed" "requested|rejected|deleted|over_total_duration|0" \
  "$(svc "select outcome || '|' || previous_status from request_memorial_video_removal_v1('$V7_OWNER','$V7_MEM','v-b');")|$(v7_status "$V7_BID")|$(svc "select count(*) from list_memorial_videos_v1('$V7_OWNER','$V7_MEM') where video_id='$V7_BID';")"

# --- V7-7. Replacement: the old video stays until the new one is accepted ---
V7_MEM5=$(v7_complet_draft "$V7_OWNER")
V7_OLD=$(v7_ready "$V7_MEM5" "v-r" 300000)
V7_NEW=$(v7_id "$(v7_reserve "$V7_OWNER" "$V7_MEM5" "v-r" 500000)")
check "VID-07: replacement reserved while the old video stays ready" "ready|-" "$(v7_status "$V7_OLD")"
svc "select attach_memorial_video_upload_v1('$V7_NEW','up-new', now() + interval '1 hour');" >/dev/null
check "VID-07: replacement accepted -> the old one becomes deletion_requested, its asset is returned" "accepted|-|as-$V7_OLD|deletion_requested|-|ready|-" \
  "$(v7_event ev-new asset_ready "'$V7_NEW'" null "'as-new'" "'pb-new'" 500000)|$(v7_status "$V7_OLD")|$(v7_status "$V7_NEW")"
check "VID-07: one ready video per slot at all times" "1" "$($DB -t -A -c "select count(*) from memorial_videos where memorial_id='$V7_MEM5' and draft_video_id='v-r' and status='ready';")"

# --- V7-8. Cancellation, expiry, removal, deletion --------------------------
V7_MEM6=$(v7_complet_draft "$V7_OWNER")
V7_K=$(v7_id "$(v7_reserve "$V7_OWNER" "$V7_MEM6" "v-k" 1000)")
svc "select attach_memorial_video_upload_v1('$V7_K','up-k', now() + interval '1 hour');" >/dev/null
check "VID-07: another owner cannot cancel; the owner cancels -> cancelled, upload id returned" "refused|-|cancelled|up-k|cancelled|upload_cancelled" \
  "$(svc "select outcome || '|' || coalesce(upload_id,'-') from cancel_memorial_video_upload_v1('$V7_OTHER','$V7_MEM6','$V7_K');")|$(svc "select outcome || '|' || coalesce(upload_id,'-') from cancel_memorial_video_upload_v1('$V7_OWNER','$V7_MEM6','$V7_K');")|$(v7_status "$V7_K")"
check "VID-07: an asset arriving for a cancelled upload -> delete_asset" "delete_asset|as-k|-" "$(v7_event ev-k1 upload_asset_created null "'up-k'" "'as-k'")"
V7_E=$(v7_id "$(v7_reserve "$V7_OWNER" "$V7_MEM6" "v-e" 1000)")
svc "select attach_memorial_video_upload_v1('$V7_E','up-e', now() - interval '1 minute');" >/dev/null
check "VID-07: an expired upload no longer blocks its slot: retry reserved, old one cancelled (upload_expired)" "reserved|cancelled|upload_expired" \
  "$(v7_reserve "$V7_OWNER" "$V7_MEM6" "v-e" 1000 | cut -d'|' -f1)|$(v7_status "$V7_E")"
check "VID-07: stale rows are listed for reconciliation" "t" \
  "$(svc "select count(*) > 0 from list_memorial_videos_to_reconcile_v1(now() + interval '1 minute', 50);")"
V7_RM=$(v7_ready "$V7_MEM6" "v-rm" 2000)
check "VID-07: another owner cannot remove; the owner removes -> deletion_requested with the asset to delete" "refused|requested|as-$V7_RM|ready|deletion_requested|-" \
  "$(svc "select outcome from request_memorial_video_removal_v1('$V7_OTHER','$V7_MEM6','v-rm') limit 1;")|$(svc "select outcome || '|' || coalesce(asset_id,'-') || '|' || previous_status from request_memorial_video_removal_v1('$V7_OWNER','$V7_MEM6','v-rm');")|$(v7_status "$V7_RM")"
check "VID-07: deletion confirmed -> deleted, and no longer listed to the owner" "deleted|0" \
  "$(svc "select confirm_memorial_video_deleted_v1('$V7_RM');")|$(svc "select count(*) from list_memorial_videos_v1('$V7_OWNER','$V7_MEM6') where draft_video_id='v-rm';")"
check "VID-07: asset.deleted webhook after a removal -> deleted (idempotent)" "applied|-|-" \
  "$(v7_event ev-rm2 asset_deleted null null "'as-$V7_RM'")"
check "VID-07: a memorial holding videos cannot be deleted (no orphan Mux asset)" "restricted" \
  "$($DB -t -A -c "begin;" -c "delete from memorials where id='$V7_MEM6';" -c "rollback;" >/dev/null 2>&1 && echo deleted || echo restricted)"

# --- V7-9. Reads: owner session (RLS), owner list, public -------------------
V7_AUTH=$($DB -t -A -c "select auth_user_id from owners where id='$V7_OWNER';")
V7_OTHER_AUTH=$($DB -t -A -c "select auth_user_id from owners where id='$V7_OTHER';")
check "VID-07: the owner's session reads its videos; another family's session reads none (RLS)" "t|0" \
  "$(as_owner "$V7_AUTH" "select count(*) > 0 from memorial_videos where memorial_id='$V7_MEM';")|$(as_owner "$V7_OTHER_AUTH" "select count(*) from memorial_videos where memorial_id='$V7_MEM';")"
check "VID-07: owner list through the RPC; another owner gets nothing" "t|0" \
  "$(svc "select count(*) > 0 from list_memorial_videos_v1('$V7_OWNER','$V7_MEM');")|$(svc "select count(*) from list_memorial_videos_v1('$V7_OTHER','$V7_MEM');")"
V7_PUB=$(e1_complet "$V7_OWNER" vid07-pub "" '"video":{"items":[{"id":"v-pub","title":null,"durationSeconds":10}]}')
V7_PUB_NO=$(e1_complet "$V7_OWNER" vid07-pub-no "")
V7_PV=$(v7_ready "$V7_PUB" "v-pub" 10000)
v7_ready "$V7_PUB_NO" "v-pub" 10000 >/dev/null
# VID-08 — a version is public only if it was ready at the latest publication:
# these videos became ready after the copy was published, so republish it.
$DB -c "update memorial_published_snapshots set published_at = now() where memorial_id in ('$V7_PUB','$V7_PUB_NO');" >/dev/null
check "VID-07: public read — complete offer, published, video in the published copy -> 1 playback id" "1|pb-$V7_PV" \
  "$(svc "select count(*) || '|' || max(playback_id) from read_public_memorial_videos_v1('vid07-pub');")"
check "VID-07: public read — a ready video absent from the published copy is never served" "0" \
  "$(svc "select count(*) from read_public_memorial_videos_v1('vid07-pub-no');")"
check "VID-07: public read — the same memorial unpublished, or free (avis), serves nothing" "0|0" \
  "$($DB -t -A -c "begin;" -c "update memorials set status='editing' where id='$V7_PUB';" -c "set role service_role;" -c "select count(*) from read_public_memorial_videos_v1('vid07-pub');" -c "rollback;" | tail -1)|$($DB -t -A -c "begin;" -c "set local session_replication_role = replica;" -c "update memorials set access_level='avis', free_public_until = now() + interval '30 days', free_private_until = now() + interval '60 days' where id='$V7_PUB';" -c "set local session_replication_role = origin;" -c "set role service_role;" -c "select count(*) from read_public_memorial_videos_v1('vid07-pub');" -c "rollback;" 2>/dev/null | tail -1)"

# --- V7-10. Rollback --------------------------------------------------------
$PSQL -d postgres -c "create database vid07_down template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d vid07_down -f "$f" >/dev/null 2>&1; done
check "VID-07 rollback removes both tables, then the migration re-applies" "0|absent|0|present" \
  "$($PSQL -d vid07_down -f "$V7_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d vid07_down -t -A -c "select case when to_regclass('public.memorial_videos') is null and to_regclass('public.memorial_video_events') is null then 'absent' else 'present' end;")|$($PSQL -d vid07_down -f "$V7_MIG" >/dev/null 2>&1; echo $?)|$($PSQL -d vid07_down -t -A -c "select case when to_regclass('public.memorial_videos') is null then 'absent' else 'present' end;")"
$PSQL -d postgres -c "drop database vid07_down;" >/dev/null

echo "== VID-08: public video publication rule and global reconciliation (20261125100000, NOT applied to any project) =="
V8_MIG="$MIGRATIONS_DIR/20261125100000_vid08_video_publication_reconcile.sql"
V8_DOWN="$REPO_ROOT/supabase/rollbacks/20261125100000_vid08_video_publication_reconcile.down.sql"
V8_FNS="public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer) public.finish_memorial_video_reconcile_v1(uuid,uuid,text) public.memorial_video_known_assets_v1(text[]) public.read_public_memorial_videos_v1(text)"

# --- V8-1. Privileges, graded on a migrations-only clone --------------------
$PSQL -d postgres -c "create database v8_fresh template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d v8_fresh -f "$f" >/dev/null 2>&1; done
V8F="$PSQL -d v8_fresh -t -A"
for fn in $V8_FNS; do
  check "VID-08: $fn executable by service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
    "$($V8F -c "select has_function_privilege('anon','$fn','EXECUTE') || '|' || has_function_privilege('authenticated','$fn','EXECUTE') || '|' || has_function_privilege('service_role','$fn','EXECUTE') || '|' || p.prosecdef || '|' || (p.proconfig @> array['search_path=\"\"']) from pg_proc p where p.oid = '$fn'::regprocedure;")"
done
check "VID-08: the ready-stamp trigger function is executable by no role, and the trigger exists" "false|false|false|1" \
  "$($V8F -c "select has_function_privilege('anon','public.memorial_videos_stamp_ready_v1()','EXECUTE') || '|' || has_function_privilege('authenticated','public.memorial_videos_stamp_ready_v1()','EXECUTE') || '|' || has_function_privilege('service_role','public.memorial_videos_stamp_ready_v1()','EXECUTE') || '|' || (select count(*) from pg_trigger where tgname='memorial_videos_stamp_ready');")"
check "VID-08: the new columns give clients nothing more (authenticated still SELECT only)" "false|false" \
  "$($V8F -c "select has_column_privilege('authenticated','public.memorial_videos','reconcile_claimed_by','UPDATE') || '|' || has_column_privilege('anon','public.memorial_videos','ready_at','SELECT');")"
$PSQL -d postgres -c "drop database v8_fresh;" >/dev/null

# --- V8-2. A ready video is never published by itself -------------------------
V8_PUB=$(e1_complet "$V7_OWNER" vid08-pub "" '"video":{"items":[{"id":"v-p","title":null,"durationSeconds":10}]}')
V8_P1=$(v7_ready "$V8_PUB" "v-p" 10000)
check "VID-08: ready_at is stamped when a version becomes ready" "t" \
  "$($DB -t -A -c "select ready_at is not null from memorial_videos where id='$V8_P1';")"
check "VID-08: published BEFORE the video was ready -> the public page serves nothing" "0" \
  "$(svc "select count(*) from read_public_memorial_videos_v1('vid08-pub');")"
$DB -c "update memorial_published_snapshots set published_at = now() where memorial_id='$V8_PUB';" >/dev/null
check "VID-08: after the next publication -> that version is served" "1|pb-$V8_P1" \
  "$(svc "select count(*) || '|' || max(playback_id) from read_public_memorial_videos_v1('vid08-pub');")"
V8_P2=$(v7_ready "$V8_PUB" "v-p" 12000)
# VID-09 : une version publiée remplacée reste servie jusqu'à la republication.
check "VID-08/09: replaced after publication -> old version kept public (superseded, ready_at kept), the new one NOT public yet" "superseded|false|1|pb-$V8_P1" \
  "$($DB -t -A -c "select status || '|' || (ready_at is null) from memorial_videos where id='$V8_P1';")|$(svc "select count(*) || '|' || max(playback_id) from read_public_memorial_videos_v1('vid08-pub');")"
$DB -c "update memorial_published_snapshots set published_at = now() where memorial_id='$V8_PUB';" >/dev/null
check "VID-08: republished -> the new version, and only it" "1|pb-$V8_P2" \
  "$(svc "select count(*) || '|' || max(playback_id) from read_public_memorial_videos_v1('vid08-pub');")"
svc "select count(*) from release_superseded_memorial_videos_v1('$V8_PUB', 50);" >/dev/null
check "VID-08: the same published memorial in the free offer serves nothing" "0" \
  "$($DB -t -A -c "begin;" -c "set local session_replication_role = replica;" -c "update memorials set access_level='avis', free_public_until = now() + interval '30 days', free_private_until = now() + interval '60 days' where id='$V8_PUB';" -c "set local session_replication_role = origin;" -c "set role service_role;" -c "select count(*) from read_public_memorial_videos_v1('vid08-pub');" -c "rollback;" 2>/dev/null | tail -1)"

# --- V8-3. Global reconciliation: claims, concurrency, backoff ---------------
V8_MEM=$(v7_complet_draft "$V7_OWNER")
V8_X=$(v7_id "$(v7_reserve "$V7_OWNER" "$V8_MEM" "v-x" 1000)")
V8_HA=$($DB -t -A -c "select gen_random_uuid();")
V8_HB=$($DB -t -A -c "select gen_random_uuid();")
V8_STALE="now() + interval '1 day'"
V8_TOTAL=$(svc "select count(*) from list_memorial_videos_to_reconcile_v1($V8_STALE, 200);")
# Two runs at the very same moment, each asking for everything.
( svc "select video_id from claim_memorial_videos_for_reconcile_v1('$V8_HA', $V8_STALE, 100);" > "$PGDATA_DIR/v8_a.txt" ) &
( svc "select video_id from claim_memorial_videos_for_reconcile_v1('$V8_HB', $V8_STALE, 100);" > "$PGDATA_DIR/v8_b.txt" ) &
wait
check "VID-08: two simultaneous runs share the rows, never the same row twice" "$V8_TOTAL|0" \
  "$(( $(grep -c . "$PGDATA_DIR/v8_a.txt") + $(grep -c . "$PGDATA_DIR/v8_b.txt") ))|$(sort "$PGDATA_DIR/v8_a.txt" "$PGDATA_DIR/v8_b.txt" | uniq -d | grep -c .)"
check "VID-08: while claimed, nothing is offered again (safe pagination by claim)" "0" \
  "$(svc "select count(*) from claim_memorial_videos_for_reconcile_v1(gen_random_uuid(), $V8_STALE, 100);")"
V8_XH=$($DB -t -A -c "select reconcile_claimed_by from memorial_videos where id='$V8_X';")
V8_XO=$([ "$V8_XH" = "$V8_HA" ] && echo "$V8_HB" || echo "$V8_HA")
check "VID-08: another run cannot finish a row it does not hold; the holder can (retry -> attempts 1, next try later)" "not_claimed|finished|1|true" \
  "$(svc "select finish_memorial_video_reconcile_v1('$V8_XO','$V8_X','retry');")|$(svc "select finish_memorial_video_reconcile_v1('$V8_XH','$V8_X','retry');")|$($DB -t -A -c "select reconcile_attempts || '|' || (reconcile_next_at > now()) from memorial_videos where id='$V8_X';")"
$DB -c "select finish_memorial_video_reconcile_v1(v.reconcile_claimed_by, v.id, 'done') from memorial_videos v where v.reconcile_claimed_by is not null;" >/dev/null
check "VID-08: a row waiting for its next try is not offered (no useless Mux call)" "0" \
  "$(svc "select count(*) from claim_memorial_videos_for_reconcile_v1(gen_random_uuid(), $V8_STALE, 100) where video_id='$V8_X';")"
$DB -c "select finish_memorial_video_reconcile_v1(v.reconcile_claimed_by, v.id, 'done') from memorial_videos v where v.reconcile_claimed_by is not null;" >/dev/null
$DB -c "update memorial_videos set reconcile_next_at = now() - interval '1 second' where id='$V8_X';" >/dev/null
check "VID-08: once due, it is offered again; limit respected" "1|1" \
  "$(svc "select count(*) from claim_memorial_videos_for_reconcile_v1('$V8_HA', $V8_STALE, 100) where video_id='$V8_X';")|$(svc "select count(*) from claim_memorial_videos_for_reconcile_v1('$V8_HB', $V8_STALE, 1);" | awk '{print ($1<=1)?1:0}')"
$DB -c "update memorial_videos set reconcile_claimed_until = now() - interval '1 second' where id='$V8_X';" >/dev/null
check "VID-08: an abandoned claim (crashed run) expires and is taken over; the old holder can no longer finish it" "1|not_claimed" \
  "$(svc "select count(*) from claim_memorial_videos_for_reconcile_v1('$V8_HB', $V8_STALE, 100) where video_id='$V8_X';")|$(svc "select finish_memorial_video_reconcile_v1('$V8_HA','$V8_X','done');")"
check "VID-08: done resets the counter; an unknown result is refused" "finished|0|invalid" \
  "$(svc "select finish_memorial_video_reconcile_v1('$V8_HB','$V8_X','done');")|$($DB -t -A -c "select reconcile_attempts from memorial_videos where id='$V8_X';")|$(svc "select finish_memorial_video_reconcile_v1('$V8_HB','$V8_X','oops');")"
$DB -c "select finish_memorial_video_reconcile_v1(v.reconcile_claimed_by, v.id, 'done') from memorial_videos v where v.reconcile_claimed_by is not null;" >/dev/null
check "VID-08: a ready video is never a reconciliation candidate" "0" \
  "$(svc "select count(*) from claim_memorial_videos_for_reconcile_v1(gen_random_uuid(), $V8_STALE, 100) where video_id='$V8_P2';")"
$DB -c "select finish_memorial_video_reconcile_v1(v.reconcile_claimed_by, v.id, 'done') from memorial_videos v where v.reconcile_claimed_by is not null;" >/dev/null
check "VID-08: orphan sweep — only the asset ids HERITAGE still knows are returned" "{as-$V8_P2}" \
  "$(svc "select memorial_video_known_assets_v1(array['as-$V8_P2','as-never-seen']);")"

# --- V8-4. Rollback ----------------------------------------------------------
$PSQL -d postgres -c "create database vid08_down template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d vid08_down -f "$f" >/dev/null 2>&1; done
# Rollbacks run newest first: VID-09, then VID-08.
$PSQL -d vid08_down -f "$REPO_ROOT/supabase/rollbacks/20261126090000_vid09_published_replacement.down.sql" >/dev/null 2>&1
check "VID-08 rollback: columns and RPCs removed, VID-07 public read kept, then the migration re-applies" "0|0|t|0|1" \
  "$($PSQL -d vid08_down -f "$V8_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d vid08_down -t -A -c "select count(*) from information_schema.columns where table_name='memorial_videos' and column_name in ('ready_at','reconcile_claimed_by','reconcile_claimed_until','reconcile_attempts','reconcile_next_at');")|$($PSQL -d vid08_down -t -A -c "select to_regprocedure('public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer)') is null and to_regprocedure('public.read_public_memorial_videos_v1(text)') is not null;")|$($PSQL -d vid08_down -v ON_ERROR_STOP=1 -f "$V8_MIG" >/dev/null 2>&1; echo $?)|$($PSQL -d vid08_down -t -A -c "select count(*) from pg_trigger where tgname='memorial_videos_stamp_ready';")"
$PSQL -d postgres -c "drop database vid08_down;" >/dev/null

echo "== VID-09: replacing a PUBLISHED video keeps the old one public until republication (20261126090000, NOT applied) =="
V9_MIG="$MIGRATIONS_DIR/20261126090000_vid09_published_replacement.sql"
V9_DOWN="$REPO_ROOT/supabase/rollbacks/20261126090000_vid09_published_replacement.down.sql"

# --- V9-1. Privileges, graded on a migrations-only clone --------------------
$PSQL -d postgres -c "create database v9_fresh template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d v9_fresh -f "$f" >/dev/null 2>&1; done
V9F="$PSQL -d v9_fresh -t -A"
for fn in "public.release_superseded_memorial_videos_v1(uuid,integer)" "public.memorial_video_superseded_stats_v1()" "public.reserve_memorial_video_upload_v1(uuid,uuid,text,integer)" "public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer)" "public.request_memorial_video_removal_v1(uuid,uuid,text)" "public.read_public_memorial_videos_v1(text)"; do
  check "VID-09: $fn executable by service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
    "$($V9F -c "select has_function_privilege('anon','$fn','EXECUTE') || '|' || has_function_privilege('authenticated','$fn','EXECUTE') || '|' || has_function_privilege('service_role','$fn','EXECUTE') || '|' || p.prosecdef || '|' || (p.proconfig @> array['search_path=\"\"']) from pg_proc p where p.oid = '$fn'::regprocedure;")"
done
check "VID-09: the internal version check is executable by no role" "false|false|false" \
  "$($V9F -c "select has_function_privilege('anon','public.memorial_video_version_published_v1(uuid,text,timestamptz)','EXECUTE') || '|' || has_function_privilege('authenticated','public.memorial_video_version_published_v1(uuid,text,timestamptz)','EXECUTE') || '|' || has_function_privilege('service_role','public.memorial_video_version_published_v1(uuid,text,timestamptz)','EXECUTE');")"
$PSQL -d postgres -c "drop database v9_fresh;" >/dev/null

# --- V9-2. A published memorial with three souvenirs (3 x 200 s) -------------
V9_PUB=$(e1_complet "$V7_OWNER" vid09-pub "" '"video":{"items":[{"id":"v-a","title":null,"durationSeconds":200},{"id":"v-b","title":null,"durationSeconds":200},{"id":"v-c","title":null,"durationSeconds":200}]}')
V9_A1=$(v7_ready "$V9_PUB" "v-a" 200000)
v7_ready "$V9_PUB" "v-b" 200000 >/dev/null
v7_ready "$V9_PUB" "v-c" 200000 >/dev/null
$DB -c "update memorial_published_snapshots set published_at = now() where memorial_id='$V9_PUB';" >/dev/null
check "VID-09: published -> the three souvenirs are public" "3|pb-$V9_A1" \
  "$(svc "select count(*) || '|' || max(playback_id) filter (where draft_video_id='v-a') from read_public_memorial_videos_v1('vid09-pub');")"

check "VID-09: a replacement over 10 min in total is refused before any upload; the published version stays ready and public" "refused_duration|-|ready|3" \
  "$(v7_reserve "$V7_OWNER" "$V9_PUB" "v-a" 250000)|$($DB -t -A -c "select status from memorial_videos where id='$V9_A1';")|$(svc "select count(*) from read_public_memorial_videos_v1('vid09-pub');")"

V9_A2=$(v7_ready "$V9_PUB" "v-a" 150000)
check "VID-09: replacement accepted -> old version kept (superseded), no asset handed for deletion, still the public one" "ready|superseded|3|pb-$V9_A1" \
  "$($DB -t -A -c "select status from memorial_videos where id='$V9_A2';")|$($DB -t -A -c "select status from memorial_videos where id='$V9_A1';")|$(svc "select count(*) || '|' || max(playback_id) filter (where draft_video_id='v-a') from read_public_memorial_videos_v1('vid09-pub');")"
check "VID-09: the family sees both: the new version ready, the old one superseded" "superseded,ready" \
  "$(svc "select string_agg(status, ',' order by status desc) from list_memorial_videos_v1('$V7_OWNER','$V9_PUB') where draft_video_id='v-a' and status in ('ready','superseded');")"
check "VID-09: the kept old version never opens a 4th place (reservation refused_too_many)" "refused_too_many|-" \
  "$(v7_reserve "$V7_OWNER" "$V9_PUB" "v-d" 1000)"
check "VID-09: a late webhook for the old version is ignored; it never comes back to life" "ignored|-|-|superseded" \
  "$(v7_event "ev-v9-late" asset_ready "'$V9_A1'" null "'as-$V9_A1'" "'pb-$V9_A1'" 200000)|$($DB -t -A -c "select status from memorial_videos where id='$V9_A1';")"
check "VID-09: the same replacement webhook delivered twice -> duplicate" "duplicate|-|-" \
  "$(v7_event "ev-ready-$V9_A2" asset_ready "'$V9_A2'" null "'as-$V9_A2'" "'pb-$V9_A2'" 150000)"
check "VID-09: before republication, nothing is released (no premature deletion)" "0|superseded" \
  "$(svc "select count(*) from release_superseded_memorial_videos_v1(null, 200);")|$($DB -t -A -c "select status from memorial_videos where id='$V9_A1';")"

# Two releases at the same moment after the republication: the old version is released once.
$DB -c "update memorial_published_snapshots set published_at = now() where memorial_id='$V9_PUB';" >/dev/null
( svc "select count(*) from release_superseded_memorial_videos_v1('$V9_PUB', 50);" > "$PGDATA_DIR/v9_r1.txt" ) &
( svc "select count(*) from release_superseded_memorial_videos_v1('$V9_PUB', 50);" > "$PGDATA_DIR/v9_r2.txt" ) &
wait
check "VID-09: republished -> the new version is public; two simultaneous releases free the old one exactly once" "3|pb-$V9_A2|1|deletion_requested|as-$V9_A1" \
  "$(svc "select count(*) || '|' || max(playback_id) filter (where draft_video_id='v-a') from read_public_memorial_videos_v1('vid09-pub');")|$(( $(cat "$PGDATA_DIR/v9_r1.txt") + $(cat "$PGDATA_DIR/v9_r2.txt") ))|$($DB -t -A -c "select status || '|' || mux_asset_id from memorial_videos where id='$V9_A1';")"
check "VID-09: the released old version is offered to the global reconciliation (asset deletion pending)" "1" \
  "$(svc "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 200) where video_id='$V9_A1';")"

# --- V9-3. The kept old version still counts while its slot has no ready version
V9_B2=$(v7_ready "$V9_PUB" "v-b" 100000)
V9_B1=$($DB -t -A -c "select id from memorial_videos where memorial_id='$V9_PUB' and draft_video_id='v-b' and status='superseded';")
v7_event "ev-v9-b2-del" asset_deleted null null "'as-$V9_B2'" >/dev/null
check "VID-09: the new version deleted at Mux -> the old one is still public, and still holds its place" "deleted|superseded|3|refused_too_many|-" \
  "$($DB -t -A -c "select status from memorial_videos where id='$V9_B2';")|$($DB -t -A -c "select status from memorial_videos where id='$V9_B1';")|$(svc "select count(*) from read_public_memorial_videos_v1('vid09-pub');")|$(v7_reserve "$V7_OWNER" "$V9_PUB" "v-d" 1000)"
V9_CX=$(v7_id "$(v7_reserve "$V7_OWNER" "$V9_PUB" "v-c" 100000)")
svc "select attach_memorial_video_upload_v1('$V9_CX','up-$V9_CX', now() + interval '1 hour');" >/dev/null
check "VID-09: ... and its duration still counts at final acceptance (declared 100 s, measured 300 s: 150+200+300 > 600 -> rejected)" "rejected|as-$V9_CX|-|rejected|over_total_duration" \
  "$(v7_event "ev-v9-cx" asset_ready "'$V9_CX'" null "'as-$V9_CX'" "'pb-$V9_CX'" 300000)|$(v7_status "$V9_CX")"

# --- V9-4. Republication without the slot, removal by the family -------------
$DB -c "update memorial_published_snapshots set content = jsonb_set(content, '{video,items}', '[{\"id\":\"v-a\",\"title\":null,\"durationSeconds\":150},{\"id\":\"v-c\",\"title\":null,\"durationSeconds\":200}]'::jsonb), published_at = now() where memorial_id='$V9_PUB';" >/dev/null
check "VID-09: republished WITHOUT the slot -> its kept old version is released; the public page has 2 souvenirs" "1|deletion_requested|2" \
  "$(svc "select count(*) from release_superseded_memorial_videos_v1('$V9_PUB', 50);")|$($DB -t -A -c "select status from memorial_videos where id='$V9_B1';")|$(svc "select count(*) from read_public_memorial_videos_v1('vid09-pub');")"
V9_C2=$(v7_ready "$V9_PUB" "v-c" 100000)
check "VID-09/11-D: removing a replaced slot touches no provider object while the public copy still refers to it" "0|2" \
  "$(svc "select count(*) from request_memorial_video_removal_v1('$V7_OWNER','$V9_PUB','v-c');")|$(svc "select count(*) from read_public_memorial_videos_v1('vid09-pub');")"
check "VID-09: an unpublished memorial's replacement still deletes the old version at once (no needless storage)" "deletion_requested" \
  "$(V9_DR=$(v7_complet_draft "$V7_OWNER"); V9_D1=$(v7_ready "$V9_DR" "v-z" 1000); v7_ready "$V9_DR" "v-z" 2000 >/dev/null; $DB -t -A -c "select status from memorial_videos where id='$V9_D1';")"
check "VID-09: monitoring — kept old versions are counted, without any personal data" "t" \
  "$(svc "select kept >= 0 and memorials >= 0 from memorial_video_superseded_stats_v1();")"

# --- V9-5. Rollback ----------------------------------------------------------
$PSQL -d postgres -c "create database vid09_down template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d vid09_down -f "$f" >/dev/null 2>&1; done
check "VID-09 rollback: release RPC removed, constraint back without superseded, then the migration re-applies" "0|t|f|0|t" \
  "$($PSQL -d vid09_down -v ON_ERROR_STOP=1 -f "$V9_DOWN" >/dev/null 2>&1; echo $?)|$($PSQL -d vid09_down -t -A -c "select to_regprocedure('public.release_superseded_memorial_videos_v1(uuid,integer)') is null;")|$($PSQL -d vid09_down -t -A -c "select pg_get_constraintdef(oid) like '%superseded%' from pg_constraint where conname='memorial_videos_status_check';")|$($PSQL -d vid09_down -v ON_ERROR_STOP=1 -f "$V9_MIG" >/dev/null 2>&1; echo $?)|$($PSQL -d vid09_down -t -A -c "select pg_get_constraintdef(oid) like '%superseded%' from pg_constraint where conname='memorial_videos_status_check';")"
$PSQL -d postgres -c "drop database vid09_down;" >/dev/null

$DB -c "update memorial_access_settings set complete_video_slots=6, complete_video_total_ms=1200000;" >/dev/null

echo "== 06-F1: premium publication and recovery =="
F1_OWNER=$(q8_owner f1-owner)
F1_AUTH=$($DB -t -A -c "select auth_user_id from owners where id='$F1_OWNER';")
F1_DRAFT=$(v7_complet_draft "$F1_OWNER")
F1_SLUG=06f100000001
check "F1: initial complete draft carries no term" "t" \
  "$($DB -t -A -c "select complete_until is null from memorials where id='$F1_DRAFT';")"
q8_ready "$F1_DRAFT" "$F1_SLUG" '{}'
svc "$(q8_v2_sql "$F1_DRAFT" "$F1_OWNER" "$F1_SLUG" complet '{}')" >/dev/null
check "F1: publication anchors ten UTC calendar years and the next two periods" "t|t|t|t" \
  "$($DB -t -A -c "set time zone 'UTC'; select (complete_started_at=first_published_at)::text || '|' || (complete_until=complete_started_at+interval '10 years')::text || '|' || (complete_recovery_until=complete_until+interval '3 months')::text || '|' || (complete_archive_until=complete_recovery_until+interval '12 months')::text from memorials where id='$F1_DRAFT';" | sed 's/true/t/g;s/false/f/g')"
F1_TERM=$($DB -t -A -c "select complete_started_at || '|' || complete_until from memorials where id='$F1_DRAFT';")
$DB -c "update memorials set status='editing' where id='$F1_DRAFT';" >/dev/null
F1_FIRST=$($DB -t -A -c "select first_published_at from memorials where id='$F1_DRAFT';")
F1_REV=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$F1_DRAFT';")
svc "select * from commit_memorial_publication_v2('$F1_DRAFT','$F1_OWNER',$F1_REV,'editing','$F1_FIRST','fr','intemporel','light','$F1_SLUG','complet','{}','{}');" >/dev/null
check "F1: republication preserves the contract" "$F1_TERM" \
  "$($DB -t -A -c "select complete_started_at || '|' || complete_until from memorials where id='$F1_DRAFT';")"

F1_FREE=$(q8_draft "$F1_OWNER")
F1_FREE_SLUG=06f100000002
# Install an old, expired free publication using fixture-only trigger bypass.
$DB -c "insert into memorial_published_snapshots (memorial_id,content,published_at) values ('$F1_FREE','{}',now()-interval '50 days'); set session_replication_role=replica; update memorials set slug='$F1_FREE_SLUG', language='fr', status='published', first_published_at=now()-interval '50 days', free_public_until=now()-interval '5 days',free_private_until=now()+interval '2 days' where id='$F1_FREE';" >/dev/null
check "F1: expired free publication is hidden" "0" "$(svc "select count(*) from read_public_memorial_v1('$F1_FREE_SLUG');")"
# 14-T2 (F1): the historical expectation « upgrading restores visibility
# without republication » contradicted A3.2. The ENGINE was corrected
# (memorials_conversion_continuity_v1, common to Stripe, administration and
# keys): an expired-but-recoverable free tribute stays private after the
# conversion, dated at conversion. That private state is NOT a voluntary
# withdrawal (A3.2, T0/T5-A): it has its own column, and no withdrawal is
# recorded on the family's behalf.
check "F1: upgrading keeps an expired free publication private (A3.2; the family decides republication)" "upgraded|0|t|t" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$F1_FREE','$F1_OWNER','direct_payment','test-06f1-published');")|$(svc "select count(*) from read_public_memorial_v1('$F1_FREE_SLUG');")|$($DB -t -A -c "select (conversion_kept_private_at = access_level_changed_at)::text || '|' || (voluntarily_withdrawn_at is null)::text from memorials where id='$F1_FREE';" | sed 's/true/t/g')"
check "F1: upgrade replay keeps both historical and contract clocks" "already_complete|t" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$F1_FREE','$F1_OWNER','direct_payment','test-06f1-published');")|$($DB -t -A -c "select first_published_at < complete_started_at and complete_started_at=access_level_changed_at from memorials where id='$F1_FREE';")"
# 14-T2: only the family puts the converted tribute back online. The sections
# below (rollback, R2) need an ACTIVE, PUBLIC premium tribute: record that
# explicit family choice here. Fixture write, because this snapshot ('{}')
# carries no Hero for set_memorial_withdrawal_v1's checks; the RPC path
# itself is exercised in scripts/db/premium-conversion-contract.sh.
$DB -c "update memorials set conversion_kept_private_at=null, publication_visibility_revision=publication_visibility_revision+1 where id='$F1_FREE';" >/dev/null
check "F1: once the family puts it back online, the converted tribute is public" "1" "$(svc "select count(*) from read_public_memorial_v1('$F1_FREE_SLUG');")"
F1_SECOND_OWNER=$(q8_owner f1-second-owner)
F1_UNPUBLISHED=$(q8_draft "$F1_SECOND_OWNER")
check "F1: upgrading an unpublished draft waits for publication" "upgraded|t" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$F1_UNPUBLISHED','$F1_SECOND_OWNER','admin','test-06f1-draft');")|$($DB -t -A -c "select complete_until is null and complete_pending_publication from memorials where id='$F1_UNPUBLISHED';")"
$DB -c "set time zone 'Pacific/Auckland'; update memorials set status='published', first_published_at='2016-02-29 13:00:00+00' where id='$F1_UNPUBLISHED';" >/dev/null
check "F1: February 29 clamps in UTC and the cutoff is exclusive to the microsecond" "t|t|f" \
  "$($DB -t -A -c "select (complete_until='2026-02-28 13:00:00+00')::text || '|' || public.memorial_publicly_visible_v1(id,complete_until-interval '1 microsecond')::text || '|' || public.memorial_publicly_visible_v1(id,complete_until)::text from memorials where id='$F1_UNPUBLISHED';" | sed 's/true/t/g;s/false/f/g')"

# Move a synthetic published tribute into its recovery period, retaining all content.
F1_GESTURE=$(svc "select gen_random_uuid();")
check "F1: a public tribute accepts an offering before the deadline" "recorded" \
  "$(svc "select outcome from record_symbolic_offering_v1('$F1_SLUG','lys','$F1_GESTURE');")"
$DB -c "set session_replication_role=replica; update memorials set first_published_at=now()-interval '12 years',complete_started_at=now()-interval '10 years 1 month',complete_until=now()-interval '1 month',complete_recovery_until=now()+interval '2 months', complete_archive_until=now()+interval '14 months' where id='$F1_DRAFT';" >/dev/null
check "F1: expired public readers and writers cannot use the published tribute" "0|0|0|refused|refused" \
  "$(svc "select (select count(*) from read_public_memorial_v1('$F1_SLUG')) || '|' || (select count(*) from read_public_memorial_videos_v1('$F1_SLUG')) || '|' || (select count(*) from read_public_contributions_v2('$F1_SLUG',24,null,null,null)) || '|' || (select outcome from record_symbolic_offering_v1('$F1_SLUG','lys',gen_random_uuid())) || '|' || (select outcome from sign_symbolic_offering_v1('$F1_SLUG','$F1_GESTURE','Test'));")"
check "F1: authenticated owner alone can read the recoverable draft" "1|0" \
  "$($DB -t -A -c "set role authenticated; set request.jwt.claim.sub='$F1_AUTH'; select count(*) from memorial_drafts where memorial_id='$F1_DRAFT';")|$($DB -t -A -c "set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001'; select count(*) from memorial_drafts where memorial_id='$F1_DRAFT';")"
expect_refused "F1: expired snapshot cannot be republished" \
  "update memorial_published_snapshots set published_at=now() where memorial_id='$F1_DRAFT';" "premium publication expired"
expect_refused "F1: premium end cannot be reset by an update" \
  "update memorials set complete_until=null where id='$F1_DRAFT';" "premium term is server managed"
check "F1: public client roles cannot execute the privileged RPCs" "false|false|false" \
  "$($DB -t -A -c "select has_function_privilege('anon','public.read_public_memorial_v1(text)','EXECUTE') || '|' || has_function_privilege('authenticated','public.upgrade_memorial_access_v1(uuid,uuid,text,text)','EXECUTE') || '|' || has_function_privilege('authenticated','public.set_memorial_complete_term_v1()','EXECUTE');")"
expect_refused "F1: direct anon call cannot bypass the public server boundary" \
  "set role anon; select * from public.read_public_memorial_v1('$F1_SLUG');" "permission denied"
$DB -c "set session_replication_role=replica; update memorials set complete_recovery_until=now(),complete_archive_until=now()+interval '12 months' where id='$F1_DRAFT';" >/dev/null
check "F1: archive boundary closes family access and keeps the rows" "0|1|1" \
  "$($DB -t -A -c "set role authenticated; set request.jwt.claim.sub='$F1_AUTH'; select count(*) from memorial_drafts where memorial_id='$F1_DRAFT';")|$($DB -t -A -c "select count(*) from memorial_drafts where memorial_id='$F1_DRAFT';")|$($DB -t -A -c "select count(*) from memorial_published_snapshots where memorial_id='$F1_DRAFT';")"
F1_DOWN="$REPO_ROOT/supabase/rollbacks/20261127214203_premium_term_foundation.down.sql"
F1_RETENTION="select md5(jsonb_build_array(to_jsonb(m), to_jsonb(d), to_jsonb(s))::text)
  from memorials m join memorial_drafts d on d.memorial_id=m.id
  join memorial_published_snapshots s on s.memorial_id=m.id where m.id='$F1_DRAFT';"
F1_BEFORE=$($DB -t -A -c "$F1_RETENTION")
F1_ACTIVE_FREE_OWNER=$(q8_owner f1-free-rollback)
F1_ACTIVE_FREE=$(q8_draft "$F1_ACTIVE_FREE_OWNER")
F1_ACTIVE_FREE_SLUG=06f100000003
F1_ACTIVE_FREE_CONTENT='{"hero":{"displayName":"Avis test","photo":null}}'
svc "select outcome from anchor_free_memorial_v1('$F1_ACTIVE_FREE','$F1_ACTIVE_FREE_OWNER');" >/dev/null
q8_ready "$F1_ACTIVE_FREE" "$F1_ACTIVE_FREE_SLUG" "$F1_ACTIVE_FREE_CONTENT"
svc "$(q8_v2_sql "$F1_ACTIVE_FREE" "$F1_ACTIVE_FREE_OWNER" "$F1_ACTIVE_FREE_SLUG" avis "$F1_ACTIVE_FREE_CONTENT")" >/dev/null
check "F1: rollback gate accepts intact guards" "ok" \
  "$($DB -f "$F1_DOWN" >/dev/null && echo ok)"
check "F1: rollback keeps the expired tribute and the family archive closed and active premium and free tributes visible" "0|0|1|1" \
  "$(svc "select count(*) from read_public_memorial_v1('$F1_SLUG');")|$($DB -t -A -c "set role authenticated; set request.jwt.claim.sub='$F1_AUTH'; select count(*) from memorial_drafts where memorial_id='$F1_DRAFT';")|$(svc "select count(*) from read_public_memorial_v1('$F1_FREE_SLUG');")|$(svc "select count(*) from read_public_memorial_v1('$F1_ACTIVE_FREE_SLUG');")"
check "F1: rollback preserves the memorial, all contract dates, draft and snapshot" "$F1_BEFORE" \
  "$($DB -t -A -c "$F1_RETENTION")"
check "F1: rollback gate refuses a missing protection" "1" \
  "$($DB -c 'begin;' -c 'alter table memorials disable trigger memorials_set_complete_term;' -f "$F1_DOWN" 2>&1 | grep -c '06-F1 rollback refused: a premium contract guard is missing' || true)"

echo "== 06-F1-R2: media signing and family contributions =="
check "R2: fresh media authorization exposes only public terms, including unchanged free access" "0|1|1" \
  "$(svc "select count(*) from read_public_media_term_v1('$F1_SLUG');")|$(svc "select count(*) from read_public_media_term_v1('$F1_FREE_SLUG') where complete_until is not null;")|$(svc "select count(*) from read_public_media_term_v1('$F1_ACTIVE_FREE_SLUG') where complete_until is null;")"
check "R2: media authorization refuses the exact public deadline" "0" \
  "$($DB -t -A -c "begin; set local session_replication_role=replica; update memorials set complete_until=statement_timestamp() where id='$F1_FREE'; select count(*) from read_public_media_term_v1('$F1_FREE_SLUG'); rollback;")"
check "R2: only the server role can execute the media and family RPCs" "t" \
  "$($DB -t -A -c "select bool_and(not has_function_privilege('anon', f, 'EXECUTE') and not has_function_privilege('authenticated', f, 'EXECUTE') and has_function_privilege('service_role', f, 'EXECUTE')) from unnest(array['public.read_public_media_term_v1(text)','public.count_pending_contributions_v1(uuid,uuid)','public.moderate_contribution_v1(uuid,uuid,text)','public.remove_contribution_v1(uuid,uuid)']) as f;")"

F2_PENDING=$($DB -t -A -c "insert into messages (memorial_id,message_type,author_name,content,status,visible) values ('$F1_DRAFT','testimonial','Famille','Souvenir','pending',false) returning id;")
F2_ACTIVE=$($DB -t -A -c "insert into messages (memorial_id,message_type,author_name,content,status,visible) values ('$F1_FREE','testimonial','Famille','Souvenir','pending',false) returning id;")
F2_FREE=$($DB -t -A -c "insert into messages (memorial_id,message_type,author_name,content,status,visible) values ('$F1_ACTIVE_FREE','condolence','Famille','Souvenir','pending',false) returning id;")
F2_COUNT="select pending_total from count_pending_contributions_v1('$F1_OWNER','$F1_DRAFT');"
F2_MOD="select outcome from moderate_contribution_v1('$F1_OWNER','$F2_PENDING','approve');"
F2_REMOVE="select outcome from remove_contribution_v1('$F1_OWNER','$F2_PENDING');"
check "R2: during recovery the owner retains count, moderation and explicit removal permissions" "1|updated|removed" \
  "$($DB -t -A -c 'begin;' -c "set local session_replication_role=replica; update memorials set complete_recovery_until=now()+interval '1 minute' where id='$F1_DRAFT'; set local session_replication_role=origin;" -c "set local role service_role; $F2_COUNT $F2_MOD $F2_REMOVE" -c 'rollback;' | paste -sd'|')"
check "R2: at recovery deadline both scoped and account counts omit the memorial and mutations are refused" "0|0|refused|refused" \
  "$($DB -t -A -c "begin; set local session_replication_role=replica; update memorials set complete_recovery_until=statement_timestamp() where id='$F1_DRAFT'; set local session_replication_role=origin; set local role service_role; select count(*) from count_pending_contributions_v1('$F1_OWNER','$F1_DRAFT'); select count(*) from count_pending_contributions_v1('$F1_OWNER') where memorial_id='$F1_DRAFT'; $F2_MOD $F2_REMOVE rollback;" | paste -sd'|')"
check "R2: archived contribution remains unchanged and another owner cannot moderate or remove" "pending|refused|refused" \
  "$($DB -t -A -c "select status from messages where id='$F2_PENDING';")|$(svc "select outcome from moderate_contribution_v1('$F1_SECOND_OWNER','$F2_ACTIVE','approve');")|$(svc "select outcome from remove_contribution_v1('$F1_SECOND_OWNER','$F2_ACTIVE');")"
check "R2: active premium and free operations retain their prior outcomes" "1|updated|removed|1|updated|removed" \
  "$($DB -t -A -c 'begin;' -c "set local role service_role; select pending_total from count_pending_contributions_v1('$F1_OWNER','$F1_FREE'); select outcome from moderate_contribution_v1('$F1_OWNER','$F2_ACTIVE','approve'); select outcome from remove_contribution_v1('$F1_OWNER','$F2_ACTIVE'); select pending_total from count_pending_contributions_v1('$F1_ACTIVE_FREE_OWNER','$F1_ACTIVE_FREE'); select outcome from moderate_contribution_v1('$F1_ACTIVE_FREE_OWNER','$F2_FREE','approve'); select outcome from remove_contribution_v1('$F1_ACTIVE_FREE_OWNER','$F2_FREE');" -c 'rollback;' | paste -sd'|')"
check "R2: all synthetic contributions survive the rolled-back test mutations" "3" \
  "$($DB -t -A -c "select count(*) from messages where id in ('$F2_PENDING','$F2_ACTIVE','$F2_FREE') and status='pending';")"
F2_PREMIUM_PHOTO=$(svc "select gen_random_uuid();")
F2_FREE_PHOTO=$(svc "select gen_random_uuid();")
check "R2: album pages and photo renewals carry the premium marker and preserve free signatures" "true|false|true|false" \
  "$($DB -t -A -c 'begin;' -c "
    insert into memorial_contribution_categories (memorial_id, condolences, stories, photos)
      values ('$F1_FREE',true,true,true), ('$F1_ACTIVE_FREE',true,true,true)
      on conflict (memorial_id) do update set photos=true;
    insert into media (id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes) values
      ('$F2_PREMIUM_PHOTO','$F1_FREE','$F1_OWNER','$F1_FREE/$F2_PREMIUM_PHOTO/original.webp','photo','contribution','ready','image/webp',100),
      ('$F2_FREE_PHOTO','$F1_ACTIVE_FREE','$F1_ACTIVE_FREE_OWNER','$F1_ACTIVE_FREE/$F2_FREE_PHOTO/original.webp','photo','contribution','ready','image/webp',100);
    insert into messages (id,memorial_id,message_type,author_name,media_id,status,visible,published_at) values
      ('$F2_PREMIUM_PHOTO','$F1_FREE','photo','Famille','$F2_PREMIUM_PHOTO','published',true,now()),
      ('$F2_FREE_PHOTO','$F1_ACTIVE_FREE','photo','Famille','$F2_FREE_PHOTO','published',true,now());" -c "
    set local role service_role;
    select media->>'requires_term_recheck' from read_public_contributions_v2('$F1_FREE_SLUG',24,null,null,array['photo']);
    select media->>'requires_term_recheck' from read_public_contributions_v2('$F1_ACTIVE_FREE_SLUG',24,null,null,array['photo']);
    select media->>'requires_term_recheck' from read_public_contributions_by_ids_v1('$F1_FREE_SLUG',array['$F2_PREMIUM_PHOTO'::uuid]);
    select media->>'requires_term_recheck' from read_public_contributions_by_ids_v1('$F1_ACTIVE_FREE_SLUG',array['$F2_FREE_PHOTO'::uuid]);" -c 'rollback;' | paste -sd'|')"

# =====================================================================
# Chef 10 — 10-B2 : durées et cycle de vie, rattrapage sécurisé
# =====================================================================
# A dedicated throwaway database is brought to the state JUST BEFORE the
# 10-B2 migration, filled with one case of each kind (drafts and free
# publications at every point of their life, a zero window, an inherited
# anchor, an archived draft, an M1-A window, a window of unprovable
# length, a waiver, a Premium memorial), simulated, migrated, then graded:
# each window's own recorded length, the backfill and its idempotence,
# what it must never touch, the exact limits, privileges, and both
# rollbacks (commercial parameters, then full structure) with a family at
# J12, replacements, second drafts, waivers and re-application.
echo ""
echo "== Chef 10 — 10-B2: durations, per-window length, lifecycle and safe backfill =="
B2_MIGRATION="20261201090000_chef10_b2_durations_lifecycle.sql"
B2_DB_NAME="heritage_b2_backfill_test"
$PSQL -d postgres -c "create database $B2_DB_NAME template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do
  [ "$(basename "$f")" = "$B2_MIGRATION" ] && break
  $PSQL -d $B2_DB_NAME -f "$f" >/dev/null 2>&1
done
B2_MAIN_DB="$DB"
DB="$PSQL -d $B2_DB_NAME"
# Same QG 004-B bench fixture as the main database (outside public).
$DB -q <<'SQL'
create schema bench_fixture;
create function bench_fixture.autoverify_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.auth_user_id is not null then
    insert into public.owner_email_verifications (owner_id, auth_user_id, email_normalized, method)
    values (new.id, new.auth_user_id, lower(btrim(new.email)), 'email_otp')
    on conflict (owner_id) do update
       set auth_user_id = excluded.auth_user_id, email_normalized = excluded.email_normalized;
  end if;
  return new;
end;
$$;
create trigger zz_bench_autoverify_owner after insert or update of auth_user_id on public.owners
  for each row execute function bench_fixture.autoverify_owner();
SQL

b2_owner() { $DB -t -A -c "insert into owners (auth_user_id, email) values (gen_random_uuid(), '$1@example.test') returning id;"; }
b2_draft() { svc "select memorial_id from create_free_memorial_v1('$1','intemporel','light');"; }
b2_anchor() { svc "select outcome from anchor_free_memorial_v1('$1','$2');"; }
b2_hours() { $DB -t -A -c "select extract(epoch from ($2))::bigint / 3600 from memorials where id='$1';"; }
b2_win() {
  # $1 owner — recorded lengths of the owner's window openings, oldest first (hours or "null")
  $DB -t -A -c "select coalesce(string_agg(coalesce((extract(epoch from window_length)::bigint / 3600)::text, 'null'), ',' order by created_at), '-') from memorial_access_events where owner_id='$1' and event='free.window_opened';"
}
b2_status() {
  # $1 owner, $2 draft — official status, and whether its date is the draft's stored deadline
  $DB -t -A -c "select s.free_status || '|' || s.window_status || '|' || coalesce((s.window_until = m.free_publish_until)::text, 'no date') from owner_free_publication_status_v1('$1') s, memorials m where m.id='$2';"
}
b2_grant() { svc "select outcome from grant_free_publication_waiver_v1('$1','$B2_ADMIN','$2','Deuxieme deces dans la famille');"; }
b2_shift_all() {
  # $1 interval — moves EVERY owner's free history back in time (the whole clock moves forward)
  local o
  for o in $($DB -t -A -c "select id from owners;"); do m1a_age "$o" "$1"; done
  $DB -c "update free_publication_waivers set granted_at = granted_at - interval '$1', window_opened_at = window_opened_at - interval '$1';" >/dev/null
}
B2_ADMIN=$($DB -t -A -c "select gen_random_uuid();")

check "10-B2 pre-state: the preflight grades the V8 state (zero ECHEC)" "0" \
  "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_preflight.sql" 2>&1 | grep -c "ECHEC" || true)"

# D1 — a fresh draft, window of 10 days still open.
B2_O1=$(b2_owner b2-d1); B2_D1=$(b2_draft "$B2_O1"); b2_anchor "$B2_D1" "$B2_O1" >/dev/null
# D2 — anchored 12 days ago: closed under V8, open under 10-B2.
B2_O2=$(b2_owner b2-d2); B2_D2=$(b2_draft "$B2_O2"); b2_anchor "$B2_D2" "$B2_O2" >/dev/null; m1a_age "$B2_O2" '12 days'
# D3 — anchored 16 days ago: closed under both.
B2_O3=$(b2_owner b2-d3); B2_D3=$(b2_draft "$B2_O3"); b2_anchor "$B2_D3" "$B2_O3" >/dev/null; m1a_age "$B2_O3" '16 days'
# D4 — a zero window: the address already used its free publication (P4b).
B2_O4=$(b2_owner b2-d4); B2_P4B=$(b2_draft "$B2_O4"); b2_anchor "$B2_P4B" "$B2_O4" >/dev/null
m1a_ready "$B2_P4B" "b2-quota"; m1a_publish "$B2_P4B" "$B2_O4" b2-quota >/dev/null
B2_D4=$(b2_draft "$B2_O4")
check "10-B2 fixture: the second draft of a used address is anchored without free window" "anchored_without_free_publication" "$(b2_anchor "$B2_D4" "$B2_O4")"
# D5 — a replacement draft inherits the address's anchor (3 days ago).
B2_O5=$(b2_owner b2-d5); B2_D5A=$(b2_draft "$B2_O5"); b2_anchor "$B2_D5A" "$B2_O5" >/dev/null; m1a_age "$B2_O5" '3 days'
B2_D5B=$(b2_draft "$B2_O5"); b2_anchor "$B2_D5B" "$B2_O5" >/dev/null
check "10-B2 fixture: the replacement inherits the address's anchor and window" "true|true" \
  "$($DB -t -A -c "select (a.free_anchor_at = b.free_anchor_at)::text || '|' || (a.free_publish_until = b.free_publish_until)::text from memorials a, memorials b where a.id='$B2_D5A' and b.id='$B2_D5B';")"
# D6 — an archived draft, anchored 2 days ago.
B2_O6=$(b2_owner b2-d6); B2_D6=$(b2_draft "$B2_O6"); b2_anchor "$B2_D6" "$B2_O6" >/dev/null; m1a_age "$B2_O6" '2 days'
$DB -c "update memorials set status='archived' where id='$B2_D6';" >/dev/null
# D7 — a window of the M1-A length (7 days), still open.
B2_O7=$(b2_owner b2-d7); B2_D7=$(b2_draft "$B2_O7"); b2_anchor "$B2_D7" "$B2_O7" >/dev/null
$DB -c "update memorials set free_publish_until = free_anchor_at + interval '168 hours' where id='$B2_D7';" >/dev/null
# DU — a window whose length no deadline proves (200 h), 13 months ago: it must stay unknown.
B2_OU=$(b2_owner b2-unknown); B2_DU=$(b2_draft "$B2_OU"); b2_anchor "$B2_DU" "$B2_OU" >/dev/null
$DB -c "update memorials set free_publish_until = free_anchor_at + interval '200 hours' where id='$B2_DU';" >/dev/null
m1a_age "$B2_OU" '13 months'
# A1 (closed) — a window of the 12-month cycle that no deadline proves (200 h), opened 20 days ago:
# closed whatever its length, reported "sans effet", its length never attributed.
B2_OA=$(b2_owner b2-a1-closed); B2_DA=$(b2_draft "$B2_OA"); b2_anchor "$B2_DA" "$B2_OA" >/dev/null
$DB -c "update memorials set free_publish_until = free_anchor_at + interval '200 hours' where id='$B2_DA';" >/dev/null
m1a_age "$B2_OA" '20 days'
# P1..P4 — free publications at each point of their life.
b2_published() {
  # $1 label, $2 age — a free tribute published, then moved back in time
  local o m
  o=$(b2_owner "$1"); m=$(b2_draft "$o"); b2_anchor "$m" "$o" >/dev/null
  m1a_ready "$m" "$1"; m1a_publish "$m" "$o" "$1" >/dev/null
  [ "$2" != "0" ] && m1a_age "$o" "$2"
  echo "$m"
}
B2_P1=$(b2_published b2-p1 0)           # still public
B2_P2=$(b2_published b2-p2 '50 days')   # public ended 5 d ago, V8 private keeping running
B2_P3=$(b2_published b2-p3 '55 days')   # V8 keeping over 3 d ago, new one still running
B2_P4=$(b2_published b2-p4 '100 days')  # even the new keeping ended 10 d ago
# W — a waiver window opened under V8: the address published (WP), then a waiver opens a window for WD.
B2_OW=$(b2_owner b2-waiver); B2_WP=$(b2_draft "$B2_OW"); b2_anchor "$B2_WP" "$B2_OW" >/dev/null
m1a_ready "$B2_WP" "b2-waiver-pub"; m1a_publish "$B2_WP" "$B2_OW" b2-waiver-pub >/dev/null
check "10-B2 fixture: the waiver is granted under V8" "granted" "$(b2_grant "$B2_OW" b2-w-ref-1)"
B2_WD=$(b2_draft "$B2_OW")
check "10-B2 fixture: the waiver opens a 10-day window under V8" "anchored|240" \
  "$(b2_anchor "$B2_WD" "$B2_OW")|$(b2_hours "$B2_WD" "free_publish_until - free_anchor_at")"
# P5 — a Premium memorial (Etsy).
B2_O9=$(b2_owner b2-premium)
B2_ETSY_ENT=$($DB -t -A -c "insert into entitlements (access_level, source, offer_id, external_order_id) values ('complet','etsy','intemporel','b2-etsy-order') returning id;")
B2_PREMIUM=$(svc "select memorial_id from redeem_entitlement('$B2_ETSY_ENT','$B2_O9','person','intemporel','light');")
# A contribution on a free publication, to prove it survives.
$DB -c "insert into messages (memorial_id, message_type, author_name, content) values ('$B2_P2','condolence','Un proche','Pensées.');" >/dev/null 2>&1 || true

check "10-B2 fixture: V8 shapes before the migration (D2 closed, P2 keeping 7 d)" "false|168" \
  "$($DB -t -A -c "select (free_publish_until > now())::text from memorials where id='$B2_D2';")|$(b2_hours "$B2_P2" "free_private_until - free_public_until")"

B2_SIM_BEFORE=$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_rattrapage_simulation.sql" 2>&1)
echo "$B2_SIM_BEFORE" | sed 's/^/    simulation: /'
check "10-B2 simulation (read only): 9 windows, 5 draft deadlines and 5 publications to extend, case by case" \
  "B1 brouillon, fenêtre de 10 j encore ouverte|prolongé : ancre historique + 15 j|4,B2 brouillon, 10 j dépassés mais pas 15|prolongé : ancre historique + 15 j|1,B3 brouillon, 15 j dépassés|inchangé|1,B4 brouillon sans droit gratuit (fenêtre nulle)|inchangé|1,B5 brouillon, fenêtre d'une autre forme (M1-A)|inchangé|3,B7 brouillon archivé|inchangé|1,C1 hommage Premium (jamais touché)|inchangé|1,F1 fenêtre de 10 j encore dans ses 15 j|prolongée : ouverture historique + 15 j|8,F1 fenêtre de 10 j encore dans ses 15 j (dérogation)|prolongée : ouverture historique + 15 j|1,F2 fenêtre de 10 j au-delà de 15 j|inchangé|4,F3 fenêtre d'une autre durée (M1-A)|inchangé|1,F5 fenêtre de durée non établie (jamais attribuée)|inchangé|2,P1 hommage gratuit encore public|prolongé : fin publique historique + 45 j|3,P2 conservation privée de 7 j en cours|prolongé : fin publique historique + 45 j|1,P3 7 j terminés, nouvelle échéance non dépassée|prolongé : fin publique historique + 45 j|1,P4 nouvelle échéance (fin publique + 45 j) déjà dépassée|inchangé|1,TOTAL à prolonger||19" \
  "$(echo "$B2_SIM_BEFORE" | paste -sd',')"
B2_SIM_RO=$($DB -t -A -c "select md5(string_agg(row(id, free_publish_until, free_private_until, updated_at)::text, ',' order by id)) from memorials;")
$DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_rattrapage_simulation.sql" >/dev/null 2>&1
check "10-B2 simulation changes nothing" "$B2_SIM_RO" \
  "$($DB -t -A -c "select md5(string_agg(row(id, free_publish_until, free_private_until, updated_at)::text, ',' order by id)) from memorials;")"

# Ambiguities A1 to A5 (official read-only verification) and the blocking guard.
B2_AMB_FILE="$REPO_ROOT/supabase/verifications/chef10_b2_ambiguites.sql"
b2_amb() { $DB -t -A -f "$B2_AMB_FILE" 2>&1; }
b2_amb_line() { b2_amb | grep "^$1" | grep "|$2|" | cut -d'|' -f3; }
check "ambiguities before the migration: the closed A1 window is reported without effect; nothing blocks" "6|1|TOTAL bloquant|t|0" \
  "$(b2_amb | grep -c '|t|0$')|$(b2_amb_line 'A1 ' f)|$(b2_amb | grep '^TOTAL')"
b2_dump() {
  # $1 database — fingerprint of its whole schema and data (fails loudly if pg_dump fails)
  local dump
  dump=$("$PG_BINDIR/pg_dump" -h "$SOCKET_DIR" -U postgres -d "$1") || { echo "pg_dump-failed-$RANDOM$RANDOM"; return 0; }
  # pg_dump >= 16.10 frames the dump with a random \restrict key: drop those two lines only
  printf '%s' "$dump" | grep -v '^\\\(un\)\?restrict ' | md5sum | cut -d' ' -f1
}
b2_refused() {
  # $1 label, $2 database holding blocking ambiguities — the migration must refuse and leave the dump identical
  local before out
  before=$(b2_dump "$2")
  out=$($PSQL -d "$2" -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$B2_MIGRATION" 2>&1 || true)
  check "$1: the migration is refused, nothing changed (identical dump)" "1|$before" \
    "$(echo "$out" | grep -c '10-B2 refused: ' || true)|$(b2_dump "$2")"
}
b2_extra_draft() {
  # $1 owner, $2 sibling draft, $3 hours — a second avis draft in the sibling's window, ending at opening + $3
  local m
  m=$(m1a_avis_draft "$1")
  $DB -c "update memorials n set free_anchor_at = s.free_anchor_at, free_publish_until = s.free_anchor_at + interval '$3 hours', free_draft_until = s.free_draft_until from memorials s where s.id='$2' and n.id='$m';" >/dev/null
  echo "$m"
}
b2_case() {
  # $1 database name — a copy of the pre-migration state; DB now points to it
  $PSQL -d postgres -c "create database $1 template $B2_DB_NAME;" >/dev/null
  DB="$PSQL -d $1"
}
b2_case_end() { DB="$PSQL -d $B2_DB_NAME"; $PSQL -d postgres -c "drop database $1;" >/dev/null; }

# A1 (blocking) — dedicated case: a window opened today that no deadline proves.
b2_case heritage_b2_a1
B2_X=$(b2_owner b2-a1-open); B2_XD=$(b2_draft "$B2_X"); b2_anchor "$B2_XD" "$B2_X" >/dev/null
$DB -c "update memorials set free_publish_until = free_anchor_at + interval '200 hours' where id='$B2_XD';" >/dev/null
check "A1: a window still within 15 days without any proof of length blocks (verification)" "1|1" "$(b2_amb_line 'A1 ' t)|$(b2_amb | grep '^TOTAL' | cut -d'|' -f3)"
b2_refused "A1" heritage_b2_a1
check "A1: after the refusal, no 10-B2 object exists and the V8 settings are intact" "true|240:00:00|0" \
  "$($DB -t -A -c "select (to_regprocedure('public.chef10_b2_ambiguities_v1()') is null and to_regprocedure('public.free_window_length_v1(uuid,timestamptz)') is null and to_regprocedure('public.chef10_b2_backfill_durations_v1()') is null)::text || '|' || free_publish_window from memorial_access_settings;")|$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_preflight.sql" 2>&1 | grep -c ECHEC || true)"
b2_case_end heritage_b2_a1

# A2 + A4 — contradictory proofs (240 h and 168 h): the V8 draft's window has no established 10 days.
b2_case heritage_b2_a2
B2_X=$(b2_owner b2-a2); B2_XD=$(b2_draft "$B2_X"); b2_anchor "$B2_XD" "$B2_X" >/dev/null
b2_extra_draft "$B2_X" "$B2_XD" 168 >/dev/null
check "A2 and A4: contradictory proofs block (verification: A2 1, A4 1, total 2)" "1|1|2" \
  "$(b2_amb_line 'A2 ' t)|$(b2_amb_line 'A4 ' t)|$(b2_amb | grep '^TOTAL' | cut -d'|' -f3)"
b2_refused "A2/A4" heritage_b2_a2
b2_case_end heritage_b2_a2

# A3 — a V8 draft whose window opening was never journaled.
b2_case heritage_b2_a3
B2_X=$(b2_owner b2-a3); B2_XD=$(b2_draft "$B2_X"); b2_anchor "$B2_XD" "$B2_X" >/dev/null
$DB -c "delete from memorial_access_events where owner_id='$B2_X' and event='free.window_opened';" >/dev/null
check "A3: a V8 draft without journaled opening blocks (verification)" "1|1" "$(b2_amb_line 'A3 ' t)|$(b2_amb | grep '^TOTAL' | cut -d'|' -f3)"
b2_refused "A3" heritage_b2_a3
b2_case_end heritage_b2_a3

# A5 — a 10-day window to extend while one of its open drafts keeps another deadline (100 h).
b2_case heritage_b2_a5
B2_X=$(b2_owner b2-a5); B2_XD=$(b2_draft "$B2_X"); b2_anchor "$B2_XD" "$B2_X" >/dev/null
b2_extra_draft "$B2_X" "$B2_XD" 100 >/dev/null
check "A5: a window to extend with a draft keeping another deadline blocks (verification)" "1|1" "$(b2_amb_line 'A5 ' t)|$(b2_amb | grep '^TOTAL' | cut -d'|' -f3)"
b2_refused "A5" heritage_b2_a5
b2_case_end heritage_b2_a5
DB="$PSQL -d $B2_DB_NAME"

# What the backfill must never touch: everything but the deadlines it is allowed to move.
b2_frozen() {
  $DB -t -A -c "select md5(string_agg(row(id, owner_id, entitlement_id, status, slug, access_level, access_level_changed_at, first_published_at, free_anchor_at, free_draft_until, free_draft_recovery_until, free_public_until, free_corrections_until, complete_started_at, complete_until, complete_recovery_until, complete_archive_until, complete_pending_publication, created_at, updated_at)::text, ',' order by id)) from memorials;"
}
b2_others() {
  $DB -t -A -c "select (select count(*) || ':' || coalesce(md5(string_agg(row(m.*)::text, ',' order by m.id)), '-') from messages m) || '|' || (select count(*) || ':' || coalesce(md5(string_agg(row(s.*)::text, ',' order by s.memorial_id)), '-') from memorial_published_snapshots s) || '|' || (select count(*) || ':' || coalesce(md5(string_agg(row(d.*)::text, ',' order by d.memorial_id)), '-') from memorial_drafts d) || '|' || (select count(*) || ':' || coalesce(md5(string_agg(row(e.id, e.memorial_id, e.owner_id, e.event, e.from_level, e.to_level, e.source, e.external_reference, e.created_at)::text, ',' order by e.id)), '-') from memorial_access_events e) || '|' || (select count(*) || ':' || coalesce(md5(string_agg(row(w.id, w.owner_id, w.reference, w.granted_at, w.window_opened_at, w.consumed_at, w.revoked_at)::text, ',' order by w.id)), '-') from free_publication_waivers w) || '|' || (select count(*) from entitlements) || '|' || (select count(*) from media);"
}
B2_FROZEN_BEFORE=$(b2_frozen); B2_OTHERS_BEFORE=$(b2_others)
B2_DEADLINES_BEFORE=$($DB -t -A -c "select string_agg(id || '=' || coalesce(free_publish_until::text, '-') || '/' || coalesce(free_private_until::text, '-'), ',' order by id) from memorials where id in ('$B2_D3','$B2_D4','$B2_D6','$B2_D7','$B2_DU','$B2_P4','$B2_PREMIUM');")

B2_APPLY=$($PSQL -d $B2_DB_NAME -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$B2_MIGRATION" 2>&1; echo "exit=$?")
check "10-B2 migration applies and reports its backfill (9 windows, 5 drafts, 5 publications)" "1|exit=0" \
  "$(echo "$B2_APPLY" | grep -c "10-B2 backfill: 9 window(s) extended to 15 days, 5 draft deadline(s) extended to 15 days, 5 free publication(s) given 45 days of private keeping" || true)|$(echo "$B2_APPLY" | tail -1)"
check "the migration changed nothing but the allowed deadlines and window lengths: anchors, first publications, public ends, recoveries, Premium terms, updated_at, journal, waivers, drafts, snapshots, contributions, rights and media are byte-identical" "$B2_FROZEN_BEFORE|$B2_OTHERS_BEFORE" "$(b2_frozen)|$(b2_others)"
check "10-B2 postflight: zero ECHEC after the migration" "0" \
  "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_postflight.sql" 2>&1 | grep -c "ECHEC" || true)"
check "10-B2 postflight grades every expected control (20 OK)" "20" \
  "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_postflight.sql" 2>&1 | grep -c "|OK$" || true)"
check "10-B2 preflight now refuses to migrate again from scratch (the V8 state is gone)" "1" \
  "$( [ "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_preflight.sql" 2>&1 | grep -c "ECHEC" || true)" -gt 0 ] && echo 1 || echo 0)"
check "the postflight flags an open window whose length is unknown (never silently attributed)" "1" \
  "$($DB -t -A -c "begin;" -c "update memorial_access_events set window_length = null where owner_id='$B2_O1' and event='free.window_opened';" -f "$REPO_ROOT/supabase/verifications/chef10_b2_postflight.sql" -c "rollback;" 2>&1 | grep "sans durée établie" | grep -c "ECHEC" || true)"

check "after the migration: the official verification and the migration's own guard give the same answer" \
  "$(b2_amb | grep -v '^TOTAL')" "$($DB -t -A -c "select cas, bloquant, nombre from chef10_b2_ambiguities_v1() order by 1, 2;")"
check "after the migration: nothing blocks; the closed A1 window keeps an unknown length (never attributed)" "TOTAL bloquant|t|0|1|null" \
  "$(b2_amb | grep '^TOTAL')|$(b2_amb_line 'A1 ' f)|$(b2_win "$B2_OA")"
# Each window's own length.
check "windows: 10 days still within 15 -> 360 h; past 15 days -> 240 h kept; M1-A -> 168 h; unprovable -> null" "360|240|168|null" \
  "$(b2_win "$B2_O1")|$(b2_win "$B2_O3")|$(b2_win "$B2_O7")|$(b2_win "$B2_OU")"
check "the waiver's window keeps its own length too (journal and waiver: 15 days)" "360,360|360" \
  "$(b2_win "$B2_OW")|$($DB -t -A -c "select extract(epoch from window_length)::bigint / 3600 from free_publication_waivers where owner_id='$B2_OW';")"
check "the waiver's draft ends with its window; the official status agrees" "360|window_open|waiver_inherit|true" \
  "$(b2_hours "$B2_WD" "free_publish_until - free_anchor_at")|$(b2_status "$B2_OW" "$B2_WD")"
# Drafts.
check "D1: a 10-day window becomes 15 days from its historical anchor" "360" "$(b2_hours "$B2_D1" "free_publish_until - free_anchor_at")"
check "D2: beyond 10 days but within 15, the draft is eligible again (anchor unchanged)" "360|true|already_anchored" \
  "$(b2_hours "$B2_D2" "free_publish_until - free_anchor_at")|$($DB -t -A -c "select (free_publish_until > now())::text from memorials where id='$B2_D2';")|$(b2_anchor "$B2_D2" "$B2_O2")"
check "D2: the official status agrees with its stored deadline" "window_open|inherit|true" "$(b2_status "$B2_O2" "$B2_D2")"
check "D2: its free publication now succeeds, with 45 days of private keeping" "published|1080|1080" \
  "$(m1a_ready "$B2_D2" b2-d2; m1a_publish "$B2_D2" "$B2_O2" b2-d2 >/dev/null; $DB -t -A -c "select status from memorials where id='$B2_D2';")|$(b2_hours "$B2_D2" "free_public_until - first_published_at")|$(b2_hours "$B2_D2" "free_private_until - free_public_until")"
check "D3: beyond 15 days, nothing reopens" "240" "$(b2_hours "$B2_D3" "free_publish_until - free_anchor_at")"
m1a_ready "$B2_D3" b2-d3
svc_expect_error "D3: a draft past 15 days cannot be published for free" "$(m1a_publish_sql "$B2_D3" "$B2_O3" b2-d3)" "free publication window closed"
check "D4: a zero window stays a zero window and gains no free right; the quota is not reset" "0|used|1" \
  "$(b2_hours "$B2_D4" "free_publish_until - free_anchor_at")|$(svc "select free_status from owner_free_publication_status_v1('$B2_O4');")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$B2_O4' and event='free.first_published';")"
check "D5: the inherited anchor is preserved; both drafts get the same 15-day window" "true|true|360" \
  "$($DB -t -A -c "select (a.free_anchor_at = b.free_anchor_at)::text || '|' || (a.free_publish_until = b.free_publish_until)::text from memorials a, memorials b where a.id='$B2_D5A' and b.id='$B2_D5B';")|$(b2_hours "$B2_D5A" "free_publish_until - free_anchor_at")"
check "D5: the stored deadline and the address's official status agree" "window_open|inherit|true" "$(b2_status "$B2_O5" "$B2_D5A")"
check "D6, D7, D3, D4, DU, P4, Premium: deadlines untouched" "$B2_DEADLINES_BEFORE" \
  "$($DB -t -A -c "select string_agg(id || '=' || coalesce(free_publish_until::text, '-') || '/' || coalesce(free_private_until::text, '-'), ',' order by id) from memorials where id in ('$B2_D3','$B2_D4','$B2_D6','$B2_D7','$B2_DU','$B2_P4','$B2_PREMIUM');")"
# Publications.
check "P1, P2, P3: 45 days of private keeping from the HISTORICAL public end" "1080|1080|1080" \
  "$(b2_hours "$B2_P1" "free_private_until - free_public_until")|$(b2_hours "$B2_P2" "free_private_until - free_public_until")|$(b2_hours "$B2_P3" "free_private_until - free_public_until")"
check "P4: a keeping whose new end is already past is never reopened" "168" "$(b2_hours "$B2_P4" "free_private_until - free_public_until")"
check "Premium: no free deadline, its 06-F term untouched" "true|true" \
  "$($DB -t -A -c "select (free_private_until is null and free_publish_until is null)::text || '|' || (complete_started_at is null)::text from memorials where id='$B2_PREMIUM';")"

# Idempotence and privileges.
B2_FROZEN_POST=$(b2_frozen); B2_OTHERS_POST=$(b2_others)
B2_LENGTHS_POST=$($DB -t -A -c "select md5(string_agg(coalesce(window_length::text,'-'), ',' order by id)) from memorial_access_events;")
check "a second backfill extends nothing more" "0|0|0" "$($DB -t -A -c "select windows_extended || '|' || drafts_extended || '|' || publications_extended from chef10_b2_backfill_durations_v1();")"
check "after the second backfill every column is byte-identical" "$B2_FROZEN_POST|$B2_OTHERS_POST|$B2_LENGTHS_POST" \
  "$(b2_frozen)|$(b2_others)|$($DB -t -A -c "select md5(string_agg(coalesce(window_length::text,'-'), ',' order by id)) from memorial_access_events;")"
check "after the migration, the simulation finds nothing left to extend" "TOTAL à prolonger||0" \
  "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_rattrapage_simulation.sql" 2>&1 | grep '^TOTAL')"
check "backfill, guard, window-length and recording functions are refused to anon, authenticated and service_role" "false|false|false|false|false|false|false|false|false|false|false|false" \
  "$($DB -t -A -c "select string_agg(has_function_privilege(r, f, 'execute')::text, '|' order by f, r) from unnest(array['anon','authenticated','service_role']) r, unnest(array['public.chef10_b2_ambiguities_v1()','public.chef10_b2_backfill_durations_v1()','public.free_window_length_v1(uuid,timestamptz)','public.record_free_window_length_v1()']) f;")"
svc_expect_error "service_role cannot run the backfill" "select * from chef10_b2_backfill_durations_v1();" "permission denied"
check "the journal, the waivers and the settings stay closed to anon and authenticated (RLS on, no grant)" "false|false|false|false|false|false|true|true" \
  "$($DB -t -A -c "select has_table_privilege('anon','public.memorial_access_events','select')::text || '|' || has_table_privilege('authenticated','public.memorial_access_events','select')::text || '|' || has_table_privilege('anon','public.free_publication_waivers','select')::text || '|' || has_table_privilege('authenticated','public.free_publication_waivers','select')::text || '|' || has_table_privilege('anon','public.memorial_access_settings','select')::text || '|' || has_table_privilege('authenticated','public.memorial_access_settings','select')::text || '|' || (select relrowsecurity from pg_class where oid='public.memorial_access_events'::regclass)::text || '|' || (select relrowsecurity from pg_class where oid='public.free_publication_waivers'::regclass)::text;")"

# A blocking ambiguity appearing after the migration (A4: a V8-shaped draft in a 15-day window)
# makes the replayable backfill refuse too, before any change.
B2_OX=$(b2_owner b2-a4-after); B2_DX=$(b2_draft "$B2_OX"); b2_anchor "$B2_DX" "$B2_OX" >/dev/null
$DB -c "update memorials set free_publish_until = free_anchor_at + interval '240 hours' where id='$B2_DX';" >/dev/null
B2_DUMP_BEFORE=$(b2_dump $B2_DB_NAME)
check "after the migration, an A4 draft makes the backfill refuse, nothing changed (identical dump)" "1|$B2_DUMP_BEFORE" \
  "$($DB -t -A -c "select * from chef10_b2_backfill_durations_v1();" 2>&1 | grep -c 'backfill refused: unresolved ambiguities' || true)|$(b2_dump $B2_DB_NAME)"
check "the postflight reports the blocking ambiguity" "1" \
  "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_postflight.sql" 2>&1 | grep 'D. garde-fou' | grep -c ECHEC || true)"
$DB -c "update memorials set status='archived' where id='$B2_DX';" >/dev/null

# New windows after the migration: their own 15 days; exact limits.
B2_OL=$(b2_owner b2-limit-a); B2_DLA=$(b2_draft "$B2_OL"); b2_anchor "$B2_DLA" "$B2_OL" >/dev/null
check "a new window: 15 days recorded; a new draft: 15 days to publish, 45 of preparation, 7 more of recovery" "360|360|1080|168" \
  "$(b2_win "$B2_OL")|$(b2_hours "$B2_DLA" "free_publish_until - free_anchor_at")|$(b2_hours "$B2_DLA" "free_draft_until - free_anchor_at")|$(b2_hours "$B2_DLA" "free_draft_recovery_until - free_draft_until")"
m1a_age "$B2_OL" '14 days 23 hours 59 minutes'; m1a_ready "$B2_DLA" b2-limit-a
check "one minute before 15 days, the free publication succeeds" "published" \
  "$(m1a_publish "$B2_DLA" "$B2_OL" b2-limit-a >/dev/null; $DB -t -A -c "select status from memorials where id='$B2_DLA';")"
B2_OM=$(b2_owner b2-limit-b); B2_DLB=$(b2_draft "$B2_OM"); b2_anchor "$B2_DLB" "$B2_OM" >/dev/null
m1a_age "$B2_OM" '15 days'; m1a_ready "$B2_DLB" b2-limit-b
svc_expect_error "at exactly 15 days, the free publication is refused" "$(m1a_publish_sql "$B2_DLB" "$B2_OM" b2-limit-b)" "free publication window closed"
check "at exactly 15 days, the official status says expired" "expired" "$(svc "select free_status from owner_free_publication_status_v1('$B2_OM');")"

# =============== Rollbacks ===============
B2_OLD_DOWN="$REPO_ROOT/supabase/rollbacks/20261201090000_chef10_b2_durations_lifecycle.down.sql"
B2_PARAMS_DOWN="$REPO_ROOT/supabase/rollbacks/20261201090000_chef10_b2_parameters.down.sql"
B2_STRUCT_DOWN="$REPO_ROOT/supabase/rollbacks/20261201090000_chef10_b2_structure.down.sql"
B2_SETTINGS=$($DB -t -A -c "select free_publish_window || '/' || free_private_extension from memorial_access_settings;")
check "the former (incoherent) rollback is neutralized: it refuses and changes nothing" "1|$B2_SETTINGS" \
  "$($PSQL -d $B2_DB_NAME -v ON_ERROR_STOP=1 -f "$B2_OLD_DOWN" 2>&1 | grep -c 'neutralized' || true)|$($DB -t -A -c "select free_publish_window || '/' || free_private_extension from memorial_access_settings;")"
check "the structure rollback refuses while the 10-B2 parameters are in force, and changes nothing" "1|$B2_SETTINGS" \
  "$($PSQL -d $B2_DB_NAME -v ON_ERROR_STOP=1 -f "$B2_STRUCT_DOWN" 2>&1 | grep -c 'apply 20261201090000_chef10_b2_parameters.down.sql first' || true)|$($DB -t -A -c "select free_publish_window || '/' || free_private_extension from memorial_access_settings;")"

# Families living under 10-B2 when the parameters roll back (each 12 days into its window).
B2_RF=$(b2_owner b2-rb-family); B2_RFD=$(b2_draft "$B2_RF"); b2_anchor "$B2_RFD" "$B2_RF" >/dev/null
B2_RR=$(b2_owner b2-rb-replace); B2_RRA=$(b2_draft "$B2_RR"); b2_anchor "$B2_RRA" "$B2_RR" >/dev/null
B2_RH=$(b2_owner b2-rb-second); B2_RHA=$(b2_draft "$B2_RH"); b2_anchor "$B2_RHA" "$B2_RH" >/dev/null
B2_RJ=$(b2_owner b2-rb-j15a); B2_RJD=$(b2_draft "$B2_RJ"); b2_anchor "$B2_RJD" "$B2_RJ" >/dev/null
B2_RK=$(b2_owner b2-rb-j15b); B2_RKD=$(b2_draft "$B2_RK"); b2_anchor "$B2_RKD" "$B2_RK" >/dev/null
B2_RW=$(b2_owner b2-rb-waiver); B2_RWP=$(b2_draft "$B2_RW"); b2_anchor "$B2_RWP" "$B2_RW" >/dev/null
m1a_ready "$B2_RWP" "b2-rb-waiver-pub"; m1a_publish "$B2_RWP" "$B2_RW" b2-rb-waiver-pub >/dev/null
b2_grant "$B2_RW" b2-rb-w-ref >/dev/null
B2_RWD=$(b2_draft "$B2_RW"); b2_anchor "$B2_RWD" "$B2_RW" >/dev/null
for o in "$B2_RF" "$B2_RR" "$B2_RH" "$B2_RW"; do m1a_age "$o" '12 days'; done
# Chef 10 J: same UTC rule as m1a_age, so that the waiver and the memorial of
# this owner move by the SAME absolute duration (288 h) whatever the session
# timezone and the date of the run.
$DB -c "set timezone = 'UTC'; update free_publication_waivers set granted_at = granted_at - interval '12 days', window_opened_at = window_opened_at - interval '12 days' where owner_id='$B2_RW';" >/dev/null
m1a_age "$B2_RJ" '359 hours 59 minutes'; m1a_age "$B2_RK" '360 hours'

$PSQL -d postgres -c "create database heritage_b2_params template $B2_DB_NAME;" >/dev/null
DB="$PSQL -d heritage_b2_params"
check "the parameters rollback applies" "0" "$($PSQL -d heritage_b2_params -v ON_ERROR_STOP=1 -f "$B2_PARAMS_DOWN" >/dev/null 2>&1; echo $?)"
check "after the parameters rollback: V8 durations for the future, the structure kept, drafts' recovery 7 days" "240:00:00|168:00:00|168:00:00|false|true" \
  "$($DB -t -A -c "select free_publish_window || '|' || free_private_extension || '|' || free_draft_recovery_extension || '|' || (to_regprocedure('public.free_window_length_v1(uuid,timestamptz)') is null)::text || '|' || exists (select 1 from pg_attribute where attrelid='public.memorial_access_events'::regclass and attname='window_length' and not attisdropped)::text from memorial_access_settings;")"
check "J12 after rollback: the stored 15-day deadline, an open window and the official status all agree" "360|true|window_open|inherit|true" \
  "$(b2_hours "$B2_RFD" "free_publish_until - free_anchor_at")|$($DB -t -A -c "select (free_publish_until > now())::text from memorials where id='$B2_RFD';")|$(b2_status "$B2_RF" "$B2_RFD")"
m1a_ready "$B2_RFD" "b2-rb-family"
check "J12 after rollback: the free publication really succeeds, consuming the quota once" "published|1|used" \
  "$(m1a_publish "$B2_RFD" "$B2_RF" b2-rb-family >/dev/null; $DB -t -A -c "select status from memorials where id='$B2_RFD';")|$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$B2_RF' and event='free.first_published';")|$(svc "select free_status from owner_free_publication_status_v1('$B2_RF');")"
$DB -c "update memorials set status='archived' where id='$B2_RRA';" >/dev/null
B2_RRB=$(b2_draft "$B2_RR")
check "J12 after rollback: a replacement inherits the historical window (same anchor, 15 days), no new anchor" "anchored|true|360|window_open|inherit|true" \
  "$(b2_anchor "$B2_RRB" "$B2_RR")|$($DB -t -A -c "select (a.free_anchor_at = b.free_anchor_at)::text from memorials a, memorials b where a.id='$B2_RRA' and b.id='$B2_RRB';")|$(b2_hours "$B2_RRB" "free_publish_until - free_anchor_at")|$(b2_status "$B2_RR" "$B2_RRB")"
check "J12 after rollback: the replacement opens no new window" "1" "$($DB -t -A -c "select count(*) from memorial_access_events where owner_id='$B2_RR' and event='free.window_opened';")"
B2_RHB=$(b2_draft "$B2_RH")
check "J12 after rollback: a second draft (first kept) inherits the same 15-day window" "anchored|360|360|true" \
  "$(b2_anchor "$B2_RHB" "$B2_RH")|$(b2_hours "$B2_RHB" "free_publish_until - free_anchor_at")|$(b2_hours "$B2_RHA" "free_publish_until - free_anchor_at")|$($DB -t -A -c "select (a.free_publish_until = b.free_publish_until)::text from memorials a, memorials b where a.id='$B2_RHA' and b.id='$B2_RHB';")"
check "J12 after rollback: the waiver window keeps its 15 days and the status agrees" "360|window_open|waiver_inherit|true" \
  "$($DB -t -A -c "select extract(epoch from window_length)::bigint / 3600 from free_publication_waivers where owner_id='$B2_RW';")|$(b2_status "$B2_RW" "$B2_RWD")"
m1a_ready "$B2_RJD" b2-rb-j15a
check "after rollback, one minute before the recorded 15 days: published" "published" \
  "$(m1a_publish "$B2_RJD" "$B2_RJ" b2-rb-j15a >/dev/null; $DB -t -A -c "select status from memorials where id='$B2_RJD';")"
m1a_ready "$B2_RKD" b2-rb-j15b
svc_expect_error "after rollback, at exactly 15 days: refused" "$(m1a_publish_sql "$B2_RKD" "$B2_RK" b2-rb-j15b)" "free publication window closed"
check "after rollback, at exactly 15 days: the official status says expired" "expired" "$(svc "select free_status from owner_free_publication_status_v1('$B2_RK');")"
B2_RN=$(b2_owner b2-rb-new); B2_RND=$(b2_draft "$B2_RN")
check "after rollback, a NEW family gets a 10-day window, recorded, and a coherent status" "anchored|240|240|window_open|inherit|true" \
  "$(b2_anchor "$B2_RND" "$B2_RN")|$(b2_win "$B2_RN")|$(b2_hours "$B2_RND" "free_publish_until - free_anchor_at")|$(b2_status "$B2_RN" "$B2_RND")"
m1a_ready "$B2_RND" b2-rb-new; m1a_publish "$B2_RND" "$B2_RN" b2-rb-new >/dev/null
check "after rollback, a NEW publication is kept 7 days; P2's 45 days already given are kept" "168|1080" \
  "$(b2_hours "$B2_RND" "free_private_until - free_public_until")|$(b2_hours "$B2_P2" "free_private_until - free_public_until")"
B2_RV=$(b2_owner b2-rb-new-waiver); B2_RVP=$(b2_draft "$B2_RV"); b2_anchor "$B2_RVP" "$B2_RV" >/dev/null
m1a_ready "$B2_RVP" b2-rb-new-waiver; m1a_publish "$B2_RVP" "$B2_RV" b2-rb-new-waiver >/dev/null
b2_grant "$B2_RV" b2-rb-new-w-ref >/dev/null; B2_RVD=$(b2_draft "$B2_RV"); b2_anchor "$B2_RVD" "$B2_RV" >/dev/null
check "after rollback, a NEW waiver window is recorded at 10 days" "240|240" \
  "$($DB -t -A -c "select extract(epoch from window_length)::bigint / 3600 from free_publication_waivers where owner_id='$B2_RV';")|$(b2_hours "$B2_RVD" "free_publish_until - free_anchor_at")"
check "after rollback, a new draft's recovery is still 7 days" "168" "$(b2_hours "$B2_RND" "free_draft_recovery_until - free_draft_until")"
check "after rollback, the deadlines given under 10-B2 are kept (D1 15 days, P2 45 days)" "360|1080" \
  "$(b2_hours "$B2_D1" "free_publish_until - free_anchor_at")|$(b2_hours "$B2_P2" "free_private_until - free_public_until")"

# Re-application after the parameters rollback.
$PSQL -d postgres -c "create database heritage_b2_reapply template heritage_b2_params;" >/dev/null
check "after the parameters rollback, the migration re-applies cleanly (postflight zero ECHEC)" "0|0" \
  "$($PSQL -d heritage_b2_reapply -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$B2_MIGRATION" >/dev/null 2>&1; echo $?)|$($PSQL -d heritage_b2_reapply -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_postflight.sql" 2>&1 | grep -c "ECHEC" || true)"
check "re-applied: the 10-day windows opened meanwhile get their 15 days (PO backfill), nothing else moves twice" "360|360|0|0|0" \
  "$($PSQL -d heritage_b2_reapply -t -A -c "select extract(epoch from max(window_length))::bigint / 3600 from memorial_access_events where owner_id='$B2_RN' and event='free.window_opened';")|$($PSQL -d heritage_b2_reapply -t -A -c "select extract(epoch from window_length)::bigint / 3600 from free_publication_waivers where owner_id='$B2_RV';")|$($PSQL -d heritage_b2_reapply -t -A -c "select windows_extended || '|' || drafts_extended || '|' || publications_extended from chef10_b2_backfill_durations_v1();")"
$PSQL -d postgres -c "drop database heritage_b2_reapply;" >/dev/null
$PSQL -d postgres -c "create database heritage_b2_reapply_refused template heritage_b2_params;" >/dev/null
DB="$PSQL -d heritage_b2_reapply_refused"
B2_OY=$(b2_owner b2-a3-rollback); B2_DY=$(b2_draft "$B2_OY"); b2_anchor "$B2_DY" "$B2_OY" >/dev/null
$DB -c "delete from memorial_access_events where owner_id='$B2_OY' and event='free.window_opened';" >/dev/null
check "after the parameters rollback, an A3 draft is reported as blocking" "1" "$(b2_amb_line 'A3 ' t)"
b2_refused "re-application after the parameters rollback, with an A3 draft" heritage_b2_reapply_refused
DB="$PSQL -d heritage_b2_params"
$PSQL -d postgres -c "drop database heritage_b2_reapply_refused;" >/dev/null

# Structure rollback: refused while a window depends on its recorded length; bounded.
check "the structure rollback is refused while a 15-day window is open, and changes nothing" "1|true" \
  "$($PSQL -d heritage_b2_params -v ON_ERROR_STOP=1 -f "$B2_STRUCT_DOWN" 2>&1 | grep -c 'still depend on their recorded length' || true)|$($DB -t -A -c "select (to_regprocedure('public.free_window_length_v1(uuid,timestamptz)') is not null)::text;")"
b2_shift_all '16 days'
B2_RC=$(b2_owner b2-rb-continuous); B2_RCD=$(b2_draft "$B2_RC"); b2_anchor "$B2_RCD" "$B2_RC" >/dev/null
check "a family that keeps creating drafts after the parameters rollback (10-day window, open now) never blocks it" "240|true" \
  "$(b2_win "$B2_RC")|$($DB -t -A -c "select (free_publish_until > now())::text from memorials where id='$B2_RCD';")"
check "15 days after the parameters rollback at most, the structure rollback applies" "0" \
  "$($PSQL -d heritage_b2_params -v ON_ERROR_STOP=1 -f "$B2_STRUCT_DOWN" >/dev/null 2>&1; echo $?)"
check "after the structure rollback: the exact V8 state (preflight zero ECHEC)" "0" \
  "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_preflight.sql" 2>&1 | grep -c "ECHEC" || true)"
check "after the structure rollback: the four functions read the general setting again; the continuing family's status agrees" "4|window_open|inherit|true" \
  "$($DB -t -A -c "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('free_window_status_v1','anchor_free_memorial_v1','owner_free_publication_status_v1','preview_free_draft_save_v1') and p.prosrc like '%v_settings.free_publish_window%' and p.prosrc not like '%free_window_length_v1%';")|$(b2_status "$B2_RC" "$B2_RCD")"
check "after the structure rollback: the V8 privileges are back, exactly (service_role on the three entry points only)" "false|false|true|false|false|true|false|false|true|false|false|false|false|false|false" \
  "$($DB -t -A -c "select string_agg(has_function_privilege(r, f, 'execute')::text, '|' order by o, r) from unnest(array['public.anchor_free_memorial_v1(uuid,uuid)','public.owner_free_publication_status_v1(uuid)','public.preview_free_draft_save_v1(uuid,text)','public.free_window_status_v1(uuid,timestamptz)','public.memorials_derive_free_recovery_v1()']) with ordinality as x(f, o), unnest(array['anon','authenticated','service_role']) r;")"
check "after the structure rollback: deadlines already given are never shortened (D1 15 days, P2 45 days)" "360|1080" \
  "$(b2_hours "$B2_D1" "free_publish_until - free_anchor_at")|$(b2_hours "$B2_P2" "free_private_until - free_public_until")"
B2_SR=$(b2_owner b2-sr-new); B2_SRD=$(b2_draft "$B2_SR"); b2_anchor "$B2_SRD" "$B2_SR" >/dev/null
check "after the structure rollback: a new draft has 10 days and a 7-day recovery" "240|168" \
  "$(b2_hours "$B2_SRD" "free_publish_until - free_anchor_at")|$(b2_hours "$B2_SRD" "free_draft_recovery_until - free_draft_until")"
check "after the structure rollback, the 10-B2 migration re-applies cleanly (postflight zero ECHEC, second backfill 0|0|0)" "0|0|0|0|0" \
  "$($PSQL -d heritage_b2_params -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$B2_MIGRATION" >/dev/null 2>&1; echo $?)|$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef10_b2_postflight.sql" 2>&1 | grep -c "ECHEC" || true)|$($DB -t -A -c "select windows_extended || '|' || drafts_extended || '|' || publications_extended from chef10_b2_backfill_durations_v1();")"
check "re-applied after the structure rollback: the open 10-day window gets its 15 days, history proven again" "360|360" \
  "$(b2_win "$B2_RC")|$(b2_hours "$B2_RCD" "free_publish_until - free_anchor_at")"

DB="$PSQL -d $B2_DB_NAME"
$PSQL -d postgres -c "drop database heritage_b2_params;" >/dev/null
DB="$B2_MAIN_DB"
$PSQL -d postgres -c "drop database $B2_DB_NAME;" >/dev/null

echo "== 11-B: concurrent withdrawal, republication, activation, conversion and A15 =="
source "$REPO_ROOT/scripts/db/voluntary-withdrawal-races.sh"

echo "== 11-C: permanent deletion and restartable purge =="
$DB -f "$REPO_ROOT/scripts/db/permanent-deletion-contract.sql"
source "$REPO_ROOT/scripts/db/permanent-deletion-races.sh"

echo "== 11-D: private post-publication edits and media cleanup =="
$DB -f "$REPO_ROOT/scripts/db/post-publication-media-contract.sql"
source "$REPO_ROOT/scripts/db/post-publication-media-races.sh"

echo "== 10-B3-A+B: photo capacity, replacement intents, album variants and paginated public reads =="
$DB -f "$REPO_ROOT/scripts/db/photo-capacity-contract.sql"
$DB -f "$REPO_ROOT/scripts/db/photo-capacity-renewal-contract.sql"
source "$REPO_ROOT/scripts/db/photo-capacity-races.sh"
$DB -f "$REPO_ROOT/scripts/db/photo-publication-500-contract.sql"

echo "== 10-B3-C+D: video capacity (6 videos, 1 200 s measured, physical guard of 18), lowered settings, withdrawal and deletion =="
source "$REPO_ROOT/scripts/db/video-capacity-contract.sh"

echo "== 10-C.1-A: commerce foundations (orders, events, ledger, incidents; races, idempotency, test/live isolation) =="
source "$REPO_ROOT/scripts/db/commerce-contract.sh"

echo "== 13-L1: Épure collection foundation, D-B4 private/published collection, races, historical upgrade and conditional rollback =="
source "$REPO_ROOT/scripts/db/epure-collection-contract.sh"

echo "== 13-L1-R1: S5 rollback stability (locks before the guard, cases A to E) =="
source "$REPO_ROOT/scripts/db/epure-rollback-s5-contract.sh"

echo "== 13-L2: Épure crop storage (hero.photo.cropsBySkin), zoom floors after publication, republication, rollback =="
source "$REPO_ROOT/scripts/db/hero-crops-contract.sh"

echo "== 13-B.02: artistic identity (collection × universe): choice, publication, republication, history, rollback =="
source "$REPO_ROOT/scripts/db/artistic-identity-contract.sh"

echo "== UX-H: atomic artistic confirmation (identity + draft): both or neither, races, snapshot, rollback =="
source "$REPO_ROOT/scripts/db/artistic-confirmation-contract.sh"

echo "== 13-B.06: life story chapters (3 000 characters each, saved, published and republished whole), earlier texts, rollback =="
source "$REPO_ROOT/scripts/db/life-story-limit-contract.sh"

echo "== 13-B.10: cultural symbolic gestures (published universe, own kinds, historical gestures, rollback) =="
source "$REPO_ROOT/scripts/db/cultural-gestures-contract.sh"

echo "== QG-QUAL-01: conflict code =="
source "$REPO_ROOT/scripts/db/conflict-code-contract.sh"

echo "== COR-02/07: unfinished uploads, draft size, account requests (limits, races, existing data, rollbacks) =="
source "$REPO_ROOT/scripts/db/bounded-resources-contract.sh"

echo "== 14-T2: common Premium conversion (Stripe, gift and professional keys, historical keys), F1, races =="
source "$REPO_ROOT/scripts/db/premium-conversion-contract.sh"

echo "== 07-MUSIQUE: the song of a life (import, declaration, publication, moderation, reports, cleanup, purge, rollbacks) =="
source "$REPO_ROOT/scripts/db/music-contract.sh"

echo "== 09-Q: first publication mail and family digest (rhythm, unknown outcomes, races, exact rollbacks) =="
source "$REPO_ROOT/scripts/db/family-mail-contract.sh"

echo "== INFLUENCE-01: partner program (codes, commissions, payouts, races, rebuild, rollback) =="
(
  INF_DB_NAME="heritage_influence01_test"
  $PSQL -d postgres -c "create database $INF_DB_NAME template $STANDINS_DB;"
  # Texte et droits de toutes les fonctions hors programme de partenariats.
  INF_ENGINE="select count(*) || ':' || md5(string_agg(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, ''), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace in ('public'::regnamespace, 'heritage_hh1'::regnamespace) and p.prokind = 'f' and p.proname !~ 'partner' and p.proname <> 'begin_checkout_order_v3';"
  for f in "$MIGRATIONS_DIR"/*.sql; do
    case "$f" in *_chef10_influence01_partner_tables.sql) INF_ENGINE_BEFORE="$($PSQL -d "$INF_DB_NAME" -Atc "$INF_ENGINE")";; esac
    if ! $PSQL -d "$INF_DB_NAME" -f "$f" >"$PGDATA_DIR/inf-migration.log" 2>&1; then
      cat "$PGDATA_DIR/inf-migration.log"
      exit 1
    fi
    # L'empreinte compare l'avant et l'après de CES deux migrations : une mission
    # postérieure a le droit de changer une fonction, et le prouve dans ses propres contrôles.
    case "$f" in *_chef10_influence01_partner_functions.sql) break;; esac
  done
  source "$REPO_ROOT/scripts/db/partner-program-contract.sh"
)
PASS=$((PASS + 1))

echo "== S2-B: independent Premium journal engine and recovery =="
(
  # An isolated migrated database avoids collisions with historical fixtures.
  S2B_DB_NAME="heritage_s2b_test"
  $PSQL -d postgres -c "create database $S2B_DB_NAME template $STANDINS_DB;"
  DB="$PSQL -d $S2B_DB_NAME"
  C5_ENGINE="select md5(string_agg(pg_get_functiondef(oid) || coalesce(proacl::text, ''), '' order by proname, oid)) from pg_proc where (pronamespace = 'heritage_hh1'::regnamespace and proname <> 'writes_open') or proname in ('consume_activation_key_v2', 'replay_premium_grant_v1', 'restore_premium_term_v1', 'admin_revoke_entitlement', 'admin_mutate_activation_key');"
  for f in "$MIGRATIONS_DIR"/*.sql; do
    case "$f" in
      *_chef12_gifts_s2.sql) C5_BEFORE="$($DB -Atc "$C5_ENGINE")";;
      *_chef10_s2_recovery_guard.sql) C5_BEFORE_GUARD="$($DB -Atc "$C5_ENGINE")";;
    esac
    if ! $DB -f "$f" >"$PGDATA_DIR/s2b-migration.log" 2>&1; then
      cat "$PGDATA_DIR/s2b-migration.log"
      exit 1
    fi
  done
  source "$REPO_ROOT/scripts/db/premium-journal-contract.sh"
  echo "== 12-C.4-A: administrative notifications =="
  source "$REPO_ROOT/scripts/db/admin-notifications-contract.sh"
  echo "== 12-C.4-B: technical watch =="
  source "$REPO_ROOT/scripts/db/technical-watch-contract.sh"
  echo "== 12-C.5: Premium gifts =="
  source "$REPO_ROOT/scripts/db/premium-gifts-contract.sh"
)
PASS=$((PASS + 1))

echo "== Results: $PASS passed, $FAIL failed =="
if [ "$FAIL" -ne 0 ]; then
  exit 1
fi
