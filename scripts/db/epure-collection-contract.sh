# Sourced by test-local.sh (13-L1, Chef 13). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, q8_*, random_hash). Nothing here is
# a migration; nothing reaches a real Supabase project.
#
#   1. effective privileges under the real roles (anon / authenticated /
#      service_role), after the C3 event trigger;
#   2. the D-B4 owner contract (epure-collection-contract.sql);
#   3. races: collection change vs republication, vs a second confirmation,
#      vs withdrawal, vs permanent deletion, vs conversion;
#   4. historical upgrade: a database stopped at the 85 migrations before
#      L1, with published tributes, graded by the preflight, migrated,
#      graded by the postflight, rolled back, re-migrated;
#   5. the conditional rollback refuses once Épure data exists.

L1_MIGRATION="20261214090000_chef13_l1_epure_collection_foundation.sql"
L1_DOWN="$REPO_ROOT/supabase/rollbacks/${L1_MIGRATION%.sql}.down.sql"
L1_PRE="$REPO_ROOT/supabase/verifications/chef13_l1_preflight.sql"
L1_POST="$REPO_ROOT/supabase/verifications/chef13_l1_postflight.sql"
L1_FUNCS=(
  "public.create_free_memorial_v1(uuid,text,text)"
  "public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)"
  "public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)"
  "public.record_symbolic_offering_v1(text,text,uuid)"
  "public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)"
  "public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])"
  "public.read_public_memorial_v1(text)"
  "public.read_memorial_republication_v1(uuid,uuid)"
  "public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)"
)

l1_role_sql() {
  # $1 role, $2 auth uid (or empty), $3 SQL — prints the error text, if any.
  local claim=""
  [ -n "$2" ] && claim="set local request.jwt.claim.sub = '$2';"
  $DB -t -A -c "begin; set local role $1; $claim $3; rollback;" 2>&1 >/dev/null | head -n 1
}

l1_publish_sql() {
  # $1 memorial, $2 owner, $3 slug, $4 level, $5 skin, $6 variant, $7 content
  local rev content
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$1';")
  content=$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$1';")
  echo "select * from commit_memorial_publication_v2('$1','$2',$rev,'ready',null,'fr','$5','$6','$3','$4','$content','$7');"
}

l1_published_tribute() {
  # $1 owner label, $2 slug (hex), $3 skin, $4 variant, $5 'complet' or 'free' -> "owner|auth|memorial|content"
  local owner auth memorial content hero entitlement
  owner=$(q8_owner "$1")
  auth=$($DB -t -A -c "select auth_user_id from owners where id='$owner';")
  svc "select record_owner_email_verification_v1('$auth','$1@example.test','email_otp');" >/dev/null
  if [ "$5" = complet ]; then
    entitlement=$($DB -t -A -c "insert into entitlements (access_level,source,offer_id) values ('complet','direct','intemporel') returning id;")
    memorial=$(svc "select memorial_id from redeem_entitlement('$entitlement','$owner','person','$3','$4');")
  else
    memorial=$(svc "select memorial_id from create_free_memorial_v1('$owner','$3','$4');")
    q8_anchor "$memorial" "$owner" >/dev/null
  fi
  hero=$($DB -t -A -c "select gen_random_uuid();")
  $DB -c "insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,created_at)
    values ('$hero','$memorial','$owner','$memorial/$hero/original.webp','photo','hero','ready','image/webp',100,now()-interval '1 day');
    update memorials set editorial_context='announcement' where id='$memorial';" >/dev/null
  content="{\"hero\":{\"displayName\":\"$1\",\"photo\":{\"mediaId\":\"$hero\",\"crop\":{\"focalX\":0.5,\"focalY\":0.5,\"zoom\":1}}},\"guidedFlow\":{\"T08\":{\"status\":\"completed\"}}}"
  q8_ready "$memorial" "$2" "$content"
  if [ "$5" = complet ]; then
    svc "$(l1_publish_sql "$memorial" "$owner" "$2" complet "$3" "$4" "$content")" >/dev/null
  else
    svc "$(l1_publish_sql "$memorial" "$owner" "$2" avis "$3" "$4" "$content")" >/dev/null
  fi
  echo "$owner|$auth|$memorial|$content"
}

l1_wait() {
  # $1 SQL count predicate on pg_stat_activity, $2 expected count
  local i
  for i in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where $1;") = "$2" ]] && return 0
    sleep 0.03
  done
}

# ---------------------------------------------------------------------
# 1. Effective privileges under the real roles
# ---------------------------------------------------------------------
echo "-- 13-L1.1 effective privileges after C3 --"
for fn in "${L1_FUNCS[@]}"; do
  check "13-L1 ACL: $fn executable by service_role only, never by PUBLIC, anon or authenticated" "f|f|t|0|f" \
    "$($DB -t -A -c "select has_function_privilege('anon','$fn','execute') || '|' || has_function_privilege('authenticated','$fn','execute') || '|' || has_function_privilege('service_role','$fn','execute') || '|' || (select count(*) from aclexplode((select proacl from pg_proc where oid='$fn'::regprocedure)) where grantee=0) || '|' || coalesce((select bool_or(is_grantable) from aclexplode((select proacl from pg_proc where oid='$fn'::regprocedure)) where grantee<>(select oid from pg_roles where rolname='postgres')),false);" | sed 's/true/t/g; s/false/f/g')"
done
check "13-L1 ACL: the snapshot seed is a trigger only — nobody may EXECUTE it" "{postgres=X/postgres}" \
  "$($DB -t -A -c "select proacl::text from pg_proc where oid='public.seed_published_skin_v1()'::regprocedure;")"
check "13-L1 ACL: F-I-01 and F-I-02 keep their service_role EXECUTE" "t|t" \
  "$($DB -t -A -c "select has_function_privilege('service_role','public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)','execute') || '|' || has_function_privilege('service_role','public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)','execute');" | sed 's/true/t/g')"
check "13-L1 ACL: every L1 function is SECURITY DEFINER with an empty search_path" "10" \
  "$($DB -t -A -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('create_free_memorial_v1','begin_guest_draft_transfer_v2','record_symbolic_offering_v1','set_memorial_withdrawal_v1','commit_memorial_configuration_edit_v1','read_public_memorial_v1','read_memorial_republication_v1','commit_memorial_republication_v1','seed_published_skin_v1','begin_guest_draft_transfer_v1') and p.prosecdef and p.proconfig = array['search_path=\"\"'];")"

L1_ACL=$(l1_published_tribute l1-acl e0e000000a01 intemporel light complet)
L1_ACL_OWNER=$(echo "$L1_ACL" | cut -d'|' -f1); L1_ACL_AUTH=$(echo "$L1_ACL" | cut -d'|' -f2); L1_ACL_MEM=$(echo "$L1_ACL" | cut -d'|' -f3)
check "13-L1 RLS: the family itself cannot write its collection directly (authenticated)" "1" \
  "$(l1_role_sql authenticated "$L1_ACL_AUTH" "update public.memorials set skin_id='epure' where id='$L1_ACL_MEM'" | grep -c 'permission denied' || true)"
check "13-L1 RLS: anon cannot write the collection" "1" \
  "$(l1_role_sql anon "" "update public.memorials set skin_id='epure' where id='$L1_ACL_MEM'" | grep -c 'permission denied' || true)"
check "13-L1 RLS: service_role itself writes the collection only through the RPC" "1" \
  "$(l1_role_sql service_role "" "update public.memorials set skin_id='epure' where id='$L1_ACL_MEM'" | grep -c 'permission denied' || true)"
check "13-L1 RLS: authenticated cannot call the configuration RPC" "1" \
  "$(l1_role_sql authenticated "$L1_ACL_AUTH" "select public.commit_memorial_configuration_edit_v1('$L1_ACL_MEM','$L1_ACL_OWNER','published',now(),'skin','intemporel','epure',array['configuration.skin'])" | grep -c 'permission denied' || true)"
check "13-L1 RLS: authenticated cannot call transfer v2" "1" \
  "$(l1_role_sql authenticated "$L1_ACL_AUTH" "select * from public.begin_guest_draft_transfer_v2('$L1_ACL_OWNER',gen_random_uuid()::text,0,'light','fr','epure')" | grep -c 'permission denied' || true)"
check "13-L1 RLS: anon cannot read the public RPC directly (server only)" "1" \
  "$(l1_role_sql anon "" "select * from public.read_public_memorial_v1('e0e000000a01')" | grep -c 'permission denied' || true)"
check "13-L1 isolation: another family's owner id is refused by the configuration RPC (42501)" "1" \
  "$(l1_role_sql service_role "" "select public.commit_memorial_configuration_edit_v1('$L1_ACL_MEM',gen_random_uuid(),'published',(select first_published_at from public.memorials where id='$L1_ACL_MEM'),'skin','intemporel','epure',array['configuration.skin'])" | grep -c 'memorial edit refused' || true)"
check "13-L1 isolation: another family reads no republication basis" "" \
  "$(svc "select read_memorial_republication_v1('$L1_ACL_MEM',gen_random_uuid());")"
check "13-L1 isolation: the refused calls changed nothing" "intemporel|0" \
  "$($DB -t -A -c "select skin_id || '|' || (select count(*) from memorial_edit_audit_events where memorial_id='$L1_ACL_MEM' and operation='configuration.skin') from memorials where id='$L1_ACL_MEM';")"

# ---------------------------------------------------------------------
# 2. D-B4 owner contract (single transaction, rolled back)
# ---------------------------------------------------------------------
echo "-- 13-L1.2 D-B4 owner contract --"
check "13-L1 D-B4: creation, transfer v2, private change, audit, stale/foreign/cultural refusals, withdrawal, republication, already current, offerings, return to Intemporel, expiry, archive, identity and rights preserved" "0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$REPO_ROOT/scripts/db/epure-collection-contract.sql" >/dev/null 2>"$PGDATA_DIR/l1-contract.err"; echo $?)"
[ -s "$PGDATA_DIR/l1-contract.err" ] && cat "$PGDATA_DIR/l1-contract.err"

# ---------------------------------------------------------------------
# 3. Races
# ---------------------------------------------------------------------
echo "-- 13-L1.3 races --"
run_epure_collection_races() {
  local t owner auth mem content basis dir first p1 p2 rev
  dir=$(mktemp -d "$PGDATA_DIR/13l1-races.XXXXXXXX")

  # R1. Collection change in flight; a confirmation computed before it waits, then is stale.
  t=$(l1_published_tribute l1-race-rep e0e000000b01 intemporel light complet)
  owner=$(echo "$t" | cut -d'|' -f1); mem=$(echo "$t" | cut -d'|' -f3); content=$(echo "$t" | cut -d'|' -f4)
  first=$($DB -t -A -c "select first_published_at from memorials where id='$mem';")
  basis=$(svc "select read_memorial_republication_v1('$mem','$owner');")
  PGAPPNAME=l1-skin $DB -t -A -c "begin; set local role service_role;
    select commit_memorial_configuration_edit_v1('$mem','$owner','published','$first','skin','intemporel','epure',array['configuration.skin']);
    select pg_sleep(3); commit;" >"$dir/r1-skin" 2>"$dir/r1-skin.err" &
  p1=$!
  l1_wait "application_name='l1-skin' and wait_event='PgSleep'" 1
  (PGAPPNAME=l1-rep $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select commit_memorial_republication_v1('$mem','$owner','$basis','$content','{}');" || true) >"$dir/r1-rep" 2>"$dir/r1-rep.err" &
  p2=$!
  l1_wait "application_name='l1-rep' and wait_event_type='Lock'" 1
  check "13-L1 race R1: the republication waits for the in-flight collection change" "1" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name='l1-rep' and wait_event_type='Lock';")"
  wait "$p1"; wait "$p2"
  check "13-L1 race R1: the collection change commits; the stale confirmation is refused (40001); public page unchanged" "epure|1|intemporel" \
    "$($DB -t -A -c "select skin_id from memorials where id='$mem';")|$(grep -c 'memorial republication changed' "$dir/r1-rep.err" || true)|$(svc "select skin from read_public_memorial_v1('e0e000000b01');")"

  # R2. Two confirmations of the same collection change: exactly one wins.
  PGAPPNAME=l1-skin2a $DB -t -A -c "begin; set local role service_role;
    select commit_memorial_configuration_edit_v1('$mem','$owner','published','$first','skin','epure','intemporel',array['configuration.skin']);
    select pg_sleep(2); commit;" >"$dir/r2a" 2>"$dir/r2a.err" &
  p1=$!
  l1_wait "application_name='l1-skin2a' and wait_event='PgSleep'" 1
  (PGAPPNAME=l1-skin2b $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select commit_memorial_configuration_edit_v1('$mem','$owner','published','$first','skin','epure','intemporel',array['configuration.skin']);" || true) >"$dir/r2b" 2>"$dir/r2b.err" &
  p2=$!
  wait "$p1"; wait "$p2"
  check "13-L1 race R2: a duplicated confirmation is stale (40001) and writes one audit row only" "1|2" \
    "$(grep -c 'memorial configuration changed' "$dir/r2b.err" || true)|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$mem' and operation='configuration.skin';")"

  # R3. Withdrawal in flight; the collection change waits, then applies privately only.
  t=$(l1_published_tribute l1-race-wd e0e000000b02 intemporel dark complet)
  owner=$(echo "$t" | cut -d'|' -f1); auth=$(echo "$t" | cut -d'|' -f2); mem=$(echo "$t" | cut -d'|' -f3)
  first=$($DB -t -A -c "select first_published_at from memorials where id='$mem';")
  PGAPPNAME=l1-wd $DB -t -A -c "begin; set local role service_role;
    select set_memorial_withdrawal_v1('$mem','$owner','$auth',true,0);
    select pg_sleep(3); commit;" >"$dir/r3-wd" 2>"$dir/r3-wd.err" &
  p1=$!
  l1_wait "application_name='l1-wd' and wait_event='PgSleep'" 1
  PGAPPNAME=l1-skin3 $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select commit_memorial_configuration_edit_v1('$mem','$owner','published','$first','skin','intemporel','epure',array['configuration.skin']);" >"$dir/r3-skin" 2>"$dir/r3-skin.err" &
  p2=$!
  l1_wait "application_name='l1-skin3' and wait_event_type='Lock'" 1
  check "13-L1 race R3: the collection change waits for the in-flight withdrawal" "1" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name='l1-skin3' and wait_event_type='Lock';")"
  wait "$p1"; wait "$p2"
  check "13-L1 race R3: withdrawal confirmed, private Épure recorded, snapshot untouched, nothing republished" "confirmed|epure|intemporel|t" \
    "$(head -n 1 "$dir/r3-wd")|$($DB -t -A -c "select skin_id from memorials where id='$mem';")|$($DB -t -A -c "select skin_id from memorial_published_snapshots where memorial_id='$mem';")|$($DB -t -A -c "select (voluntarily_withdrawn_at is not null)::text from memorials where id='$mem';" | sed 's/true/t/')"
  check "13-L1 race R3: restoring shows the old public collection (no automatic republication)" "confirmed|intemporel/dark" \
    "$(svc "select set_memorial_withdrawal_v1('$mem','$owner','$auth',false,1);")|$(svc "select skin || '/' || skin_variant from read_public_memorial_v1('e0e000000b02');")"

  # R4. Permanent deletion in flight; the collection change cannot resurrect it.
  owner=$(q8_owner l1-race-del)
  auth=$($DB -t -A -c "select auth_user_id from owners where id='$owner';")
  svc "select record_owner_email_verification_v1('$auth','l1-race-del@example.test','email_otp');" >/dev/null
  mem=$(svc "select memorial_id from begin_guest_draft_transfer_v2('$owner',gen_random_uuid()::text,0,'light','fr','epure');")
  q8_ready "$mem" e0e000000b03 '{"hero":{"displayName":"13-L1 deletion race"}}'
  rev=$(svc "select owner_memorial_deletion_v1('$mem','$owner','$auth','open','draft')->>'intent';")
  PGAPPNAME=l1-del $DB -t -A -c "begin; set local role service_role;
    select confirm_memorial_deletion_fixture('$mem','$owner','$auth','draft','$rev')->>'outcome';
    select pg_sleep(3); commit;" >"$dir/r4-del" 2>"$dir/r4-del.err" &
  p1=$!
  l1_wait "application_name='l1-del' and wait_event='PgSleep'" 1
  (PGAPPNAME=l1-skin4 $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select commit_memorial_configuration_edit_v1('$mem','$owner','ready',null,'skin','epure','intemporel',array['configuration.skin']);" || true) >"$dir/r4-skin" 2>"$dir/r4-skin.err" &
  p2=$!
  wait "$p1"; wait "$p2"
  check "13-L1 race R4: after the deletion commits, the waiting collection change is refused and nothing is resurrected" "1|0|0" \
    "$(grep -c 'memorial lifecycle changed\|memorial edit refused' "$dir/r4-skin.err" || true)|$($DB -t -A -c "select count(*) from memorials where id='$mem' and permanently_deleted_at is null;")|$($DB -t -A -c "select count(*) from memorial_published_snapshots where memorial_id='$mem';")"

  # R5. Conversion (free -> complete) in flight; the chosen collection survives it.
  t=$(l1_published_tribute l1-race-conv e0e000000b04 epure light free)
  owner=$(echo "$t" | cut -d'|' -f1); mem=$(echo "$t" | cut -d'|' -f3)
  check "13-L1 race R5: a free Épure tribute publishes with its collection in the snapshot" "epure|epure" \
    "$($DB -t -A -c "select m.skin_id || '|' || s.skin_id from memorials m join memorial_published_snapshots s on s.memorial_id=m.id where m.id='$mem';")"
  PGAPPNAME=l1-conv $DB -t -A -c "begin; set local role service_role;
    select outcome from upgrade_memorial_access_v1('$mem','$owner','direct_payment','l1-race-convert');
    select pg_sleep(3); commit;" >"$dir/r5-conv" 2>"$dir/r5-conv.err" &
  p1=$!
  l1_wait "application_name='l1-conv' and wait_event='PgSleep'" 1
  first=$($DB -t -A -c "select first_published_at from memorials where id='$mem';")
  PGAPPNAME=l1-skin5 $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select commit_memorial_configuration_edit_v1('$mem','$owner','published','$first','skin','epure','epure',array['configuration.skin']);" >"$dir/r5-skin" 2>"$dir/r5-skin.err" &
  p2=$!
  wait "$p1"; wait "$p2"
  check "13-L1 race R5: conversion upgrades the tribute and never resets the chosen collection" "upgraded|complet|epure|epure" \
    "$(head -n 1 "$dir/r5-conv")|$($DB -t -A -c "select access_level || '|' || skin_id from memorials where id='$mem';")|$($DB -t -A -c "select skin_id from memorial_published_snapshots where memorial_id='$mem';")"
}
run_epure_collection_races

# ---------------------------------------------------------------------
# 4. Historical upgrade: 85 migrations, published tributes, L1, rollback
# ---------------------------------------------------------------------
echo "-- 13-L1.4 historical upgrade, preflight / postflight, rollback, re-apply --"
L1_MAIN_DB="$DB"
L1_UP_DB="heritage_l1_upgrade"
$PSQL -d postgres -c "create database $L1_UP_DB template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do
  [ "$(basename "$f")" = "$L1_MIGRATION" ] && break
  $PSQL -d $L1_UP_DB -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1
done
DB="$PSQL -d $L1_UP_DB"
check "upgrade bench: stopped at the 85 migrations before 13-L1" "85" \
  "$(ls "$MIGRATIONS_DIR"/*.sql | sed -n "1,/$L1_MIGRATION/p" | grep -vc "$L1_MIGRATION")"
L1_H_LIGHT=$(l1_published_tribute l1-hist-light e0e000000c01 intemporel light complet | cut -d'|' -f3)
L1_H_DARK=$(l1_published_tribute l1-hist-dark e0e000000c02 intemporel dark free | cut -d'|' -f3)
L1_H_DEL=$(l1_published_tribute l1-hist-del e0e000000c03 intemporel light complet | cut -d'|' -f3)
$DB -c "set session_replication_role=replica; update memorials set status='archived', permanently_deleted_at=now() where id='$L1_H_DEL';" >/dev/null
check "upgrade bench: three historical publications exist before L1 (one of them permanently deleted)" "3" \
  "$($DB -t -A -c "select count(*) from memorial_published_snapshots where memorial_id in ('$L1_H_LIGHT','$L1_H_DARK','$L1_H_DEL');")"
check "13-L1 preflight on the historical base: zero ECHEC" "0" \
  "$($DB -t -A -f "$L1_PRE" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "13-L1 migration applies on the historical base" "0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$L1_MIGRATION" >/dev/null 2>&1; echo $?)"
check "13-L1 postflight on the migrated historical base: zero ECHEC" "0" \
  "$($DB -t -A -f "$L1_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "13-L1 backfill: observed collections copied, deleted tribute left unattributed, variants intact" "intemporel/light|intemporel/dark|-" \
  "$($DB -t -A -c "select coalesce(s.skin_id || '/' || s.skin_variant,'-') from memorial_published_snapshots s where s.memorial_id='$L1_H_LIGHT';")|$($DB -t -A -c "select coalesce(s.skin_id || '/' || s.skin_variant,'-') from memorial_published_snapshots s where s.memorial_id='$L1_H_DARK';")|$($DB -t -A -c "select coalesce(s.skin_id,'-') from memorial_published_snapshots s where s.memorial_id='$L1_H_DEL';")"
# This database carries the migrations only (no harness grant): the
# privileges below are exactly what a real project would hold.
check "13-L1 privileges as migrated: no client or service_role column write on skin_id; authenticated keeps UPDATE(skin_variant); no client reads snapshots" "f|f|f|t|f|f" \
  "$($DB -t -A -c "select has_column_privilege('anon','public.memorials','skin_id','UPDATE') || '|' || has_column_privilege('authenticated','public.memorials','skin_id','UPDATE') || '|' || has_column_privilege('service_role','public.memorials','skin_id','UPDATE') || '|' || has_column_privilege('authenticated','public.memorials','skin_variant','UPDATE') || '|' || has_table_privilege('anon','public.memorial_published_snapshots','SELECT') || '|' || has_table_privilege('authenticated','public.memorial_published_snapshots','SELECT');" | sed 's/true/t/g; s/false/f/g')"
check "13-L1 backfill: the historical public pages read their collection from the snapshot" "intemporel/light|intemporel/dark" \
  "$(svc "select skin || '/' || skin_variant from read_public_memorial_v1('e0e000000c01');")|$(svc "select skin || '/' || skin_variant from read_public_memorial_v1('e0e000000c02');")"
check "13-L1 rollback applies while no Épure data exists" "0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$L1_DOWN" >/dev/null 2>&1; echo $?)"
check "13-L1 rollback restores the exact pre-L1 state (preflight zero ECHEC, public pages intact)" "0|intemporel/dark" \
  "$($DB -t -A -f "$L1_PRE" 2>&1 | grep -c 'ECHEC\|ERROR' || true)|$(svc "select skin || '/' || skin_variant from read_public_memorial_v1('e0e000000c02');")"
check "13-L1 re-applies after its rollback (postflight zero ECHEC)" "0|0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$L1_MIGRATION" >/dev/null 2>&1; echo $?)|$($DB -t -A -f "$L1_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
DB="$L1_MAIN_DB"
$PSQL -d postgres -c "drop database $L1_UP_DB;" >/dev/null

# ---------------------------------------------------------------------
# 5. The rollback refuses once Épure data exists, and changes nothing
# ---------------------------------------------------------------------
echo "-- 13-L1.5 conditional rollback --"
$PSQL -d postgres -c "create database l1_down_refused template $DB_NAME;" >/dev/null
check "13-L1 rollback is refused once an Épure tribute exists, with its reason" "1" \
  "$($PSQL -d l1_down_refused -v ON_ERROR_STOP=1 -f "$L1_DOWN" 2>&1 | grep -c '13-L1 rollback refused' || true)"
check "13-L1 refused rollback changed nothing (column, v2, seed, CHECK, Épure rows)" "t|t|t|t|t" \
  "$($PSQL -d l1_down_refused -t -A -c "select (exists (select 1 from pg_attribute where attrelid='public.memorial_published_snapshots'::regclass and attname='skin_id' and not attisdropped))::text || '|' || (to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)') is not null)::text || '|' || (to_regprocedure('public.seed_published_skin_v1()') is not null)::text || '|' || (pg_get_constraintdef((select oid from pg_constraint where conname='memorials_skin_id_check')) like '%epure%')::text || '|' || (exists (select 1 from memorials where skin_id='epure'))::text;" | sed 's/true/t/g')"
$PSQL -d postgres -c "drop database l1_down_refused;" >/dev/null
