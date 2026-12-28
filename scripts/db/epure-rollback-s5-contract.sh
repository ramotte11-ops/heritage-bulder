# Sourced by test-local.sh after epure-collection-contract.sh (13-L1-R1,
# Chef 11 reserve 13-L1-S5-01). Reuses its helpers (l1_published_tribute,
# l1_wait, L1_*) and the disposable cluster. Every case runs on its own
# clone of a base built from the migrations (no harness grant), with one
# published Intemporel tribute and NO Épure data, so the rollback is
# admissible unless the case itself creates incompatible data.
#
#   A  admissible rollback, then re-application
#   B  concurrent writer holding the lock BEFORE the guard (incompatible
#      data invisible to the final CHECK: an audited Épure round trip)
#   B' locks unobtainable: bounded wait, clean stop, writer not interrupted
#   C  concurrent writers DURING the rollback (instrumented copy pausing
#      right after the guard; the only difference is that pause)
#   D  incompatible audit or snapshot while no memorial is 'epure'
#   E  privileges, C3, F-I-01 and F-I-02 after rollback and re-application

S5_BASE="heritage_l1_s5_base"
S5_MAIN_DB="$DB"
S5_DOWN_PAUSED="$PGDATA_DIR/l1-down-paused.sql"

s5_clone() { $PSQL -d postgres -c "create database $1 template $S5_BASE;" >/dev/null; DB="$PSQL -d $1"; }
s5_drop() { DB="$S5_MAIN_DB"; $PSQL -d postgres -c "drop database $1;" >/dev/null; }
s5_state() {
  # column | v2 | seed function | CHECK accepts epure | configuration RPC definition
  $PSQL -d "$1" -t -A -c "select (exists (select 1 from pg_attribute where attrelid='public.memorial_published_snapshots'::regclass and attname='skin_id' and not attisdropped))::text
    || '|' || (to_regprocedure('public.begin_guest_draft_transfer_v2(uuid,text,bigint,text,text,text)') is not null)::text
    || '|' || (to_regprocedure('public.seed_published_skin_v1()') is not null)::text
    || '|' || (pg_get_constraintdef((select oid from pg_constraint where conname='memorials_skin_id_check')) like '%epure%')::text
    || '|' || (select md5(prosrc) from pg_proc where oid='public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])'::regprocedure);"
}
S5_L1_STATE="true|true|true|true|41ae224f513583f6b7f35ffed00a3f29"
S5_PRE_STATE="false|false|false|false|202f715d1ce60f8796559ecee8b11c72"
s5_rollback() {
  # $1 database, $2 script, $3 output file — prints the exit code
  local rc=0
  $PSQL -d "$1" -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$2" >"$3" 2>&1 || rc=$?
  echo "$rc"
}
s5_acl_restored() {
  $PSQL -d "$1" -t -A -c "select count(*) from unnest(array[
      'public.create_free_memorial_v1(uuid,text,text)','public.begin_guest_draft_transfer_v1(uuid,text,bigint,text,text)',
      'public.record_symbolic_offering_v1(text,text,uuid)','public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)',
      'public.commit_memorial_configuration_edit_v1(uuid,uuid,text,timestamptz,text,text,text,text[])','public.read_public_memorial_v1(text)',
      'public.read_memorial_republication_v1(uuid,uuid)','public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)']) f
    where (select proacl::text from pg_proc where oid=f::regprocedure) = '{postgres=X/postgres,service_role=X/postgres}'
      and not has_function_privilege('anon',f,'execute') and not has_function_privilege('authenticated',f,'execute');"
}
s5_fi_c3() {
  $PSQL -d "$1" -t -A -c "select has_function_privilege('service_role','public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)','execute')
    and has_function_privilege('service_role','public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)','execute')
    and not has_function_privilege('authenticated','public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)','execute')
    and not has_function_privilege('authenticated','public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)','execute')
    and (select evtenabled from pg_event_trigger where evtname='heritage_c3_close_public_function_acl') = 'O';" | sed 's/^t$/true/; s/^f$/false/'
}

# --- Base: all migrations (13-L1 included), one published Intemporel tribute ---
$PSQL -d postgres -c "create database $S5_BASE template $STANDINS_DB;" >/dev/null
for f in "$MIGRATIONS_DIR"/*.sql; do $PSQL -d $S5_BASE -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1; done
# 13-B.02 redefines two of these functions on top of 13-L1: rollbacks run last
# in, first out. Skipping it is refused and changes nothing (13-B.02.5).
check "S5 base: the conflict code rolled back first, it rewrites functions of every later step" "0" \
  "$($PSQL -d $S5_BASE -v ON_ERROR_STOP=1 -f "$REPO_ROOT/supabase/rollbacks/20261228090000_chef14_conflict_code.down.sql" >/dev/null 2>&1; echo $?)"
check "S5 base: UX-H rolled back before 13-B.02, whose function it calls" "0" \
  "$($PSQL -d $S5_BASE -v ON_ERROR_STOP=1 -f "$REPO_ROOT/supabase/rollbacks/20261226130000_chef13_ux_h_artistic_confirmation.down.sql" >/dev/null 2>&1; echo $?)"
check "S5 base: 13-B.02 rolled back first, no universe stored" "0" \
  "$($PSQL -d $S5_BASE -v ON_ERROR_STOP=1 -f "$REPO_ROOT/supabase/rollbacks/20261226120000_chef13_b02_artistic_identity.down.sql" >/dev/null 2>&1; echo $?)"
DB="$PSQL -d $S5_BASE"
S5_T=$(l1_published_tribute l1-s5 e0e000000d01 intemporel light complet)
S5_OWNER=$(echo "$S5_T" | cut -d'|' -f1); S5_MEM=$(echo "$S5_T" | cut -d'|' -f3); S5_CONTENT=$(echo "$S5_T" | cut -d'|' -f4)
S5_FIRST=$($DB -t -A -c "select first_published_at from memorials where id='$S5_MEM';")
S5_FREE_OWNER=$(q8_owner l1-s5-free)
DB="$S5_MAIN_DB"
check "S5 base: L1 schema, one published Intemporel tribute, no Épure data" "$S5_L1_STATE|0|intemporel" \
  "$(s5_state $S5_BASE)|$($PSQL -d $S5_BASE -t -A -c "select (select count(*) from memorials where skin_id='epure') + (select count(*) from memorial_published_snapshots where skin_id='epure') + (select count(*) from memorial_edit_audit_events where operation='configuration.skin');")|$($PSQL -d $S5_BASE -t -A -c "select skin_id from memorial_published_snapshots where memorial_id='$S5_MEM';")"
s5_edit() { # $1 expected, $2 value (service_role, real RPC)
  echo "select commit_memorial_configuration_edit_v1('$S5_MEM','$S5_OWNER','published','$S5_FIRST','skin','$1','$2',array['configuration.skin']);"
}

# --- A + E: admissible rollback, restored privileges, re-application ---
s5_clone l1_s5_a
check "S5-A: the admissible rollback acquires the locks, passes the guard and commits" "0|1" \
  "$(s5_rollback l1_s5_a "$L1_DOWN" "$PGDATA_DIR/s5-a.out")|$(grep -c '13-L1 rollback: locks held, guard passed' "$PGDATA_DIR/s5-a.out" || true)"
check "S5-A: exact pre-L1 schema and definitions; preflight zero ECHEC; public page intact" "$S5_PRE_STATE|0|intemporel/light" \
  "$(s5_state l1_s5_a)|$($DB -t -A -f "$L1_PRE" 2>&1 | grep -c 'ECHEC\|ERROR' || true)|$(svc "select skin || '/' || skin_variant from read_public_memorial_v1('e0e000000d01');")"
check "S5-E: after rollback, the 8 historical functions have their historical ACL only (service_role, no client)" "8" "$(s5_acl_restored l1_s5_a)"
check "S5-E: after rollback, C3 active, F-I-01 and F-I-02 executable by service_role only" "true" "$(s5_fi_c3 l1_s5_a)"
check "S5-A: re-application after rollback; postflight zero ECHEC" "0|0|$S5_L1_STATE" \
  "$($DB -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$L1_MIGRATION" >/dev/null 2>&1; echo $?)|$($DB -t -A -f "$L1_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)|$(s5_state l1_s5_a)"
check "S5-E: after re-application, C3 active, F-I-01 and F-I-02 preserved" "true" "$(s5_fi_c3 l1_s5_a)"
s5_drop l1_s5_a

check "S5: the rollback refuses to run outside READ COMMITTED and changes nothing" "1|$S5_L1_STATE" \
  "$(PGOPTIONS='-c default_transaction_isolation=repeatable\ read' $PSQL -d $S5_BASE -v ON_ERROR_STOP=1 -f "$L1_DOWN" 2>&1 | grep -c 'requires READ COMMITTED' || true)|$(s5_state $S5_BASE)"

# --- B: a writer holds the lock before the guard; its data is seen afterwards ---
s5_clone l1_s5_b
PGAPPNAME=s5-b-writer $DB -t -A -c "begin; set local role service_role; $(s5_edit intemporel epure) $(s5_edit epure intemporel) select pg_sleep(3); commit;" \
  >"$PGDATA_DIR/s5-b-writer" 2>&1 &
S5_W=$!
l1_wait "application_name='s5-b-writer' and wait_event='PgSleep'" 1
PGAPPNAME=s5-b-rollback $PSQL -d l1_s5_b -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$L1_DOWN" >"$PGDATA_DIR/s5-b.out" 2>&1 &
S5_R=$!
l1_wait "application_name='s5-b-rollback' and wait_event_type='Lock'" 1
check "S5-B: the rollback waits for the in-flight writer before running its guard" "1|0" \
  "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name='s5-b-rollback' and wait_event_type='Lock';")|$(grep -c 'locks held' "$PGDATA_DIR/s5-b.out" || true)"
wait "$S5_W"; S5_RC=0; wait "$S5_R" || S5_RC=$?
check "S5-B: after the writer commits, the guard sees its audited round trip and refuses (SQLSTATE 55000)" "1|1|0" \
  "$([ "$S5_RC" -ne 0 ] && echo 1 || echo 0)|$(grep -c 'ERROR:  55000: 13-L1 rollback refused' "$PGDATA_DIR/s5-b.out" || true)|$(grep -c 'locks held' "$PGDATA_DIR/s5-b.out" || true)"
check "S5-B: L1 schema intact; the concurrent data is kept (2 audit rows, private collection back to Intemporel)" "$S5_L1_STATE|2|intemporel" \
  "$(s5_state l1_s5_b)|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$S5_MEM' and operation='configuration.skin';")|$($DB -t -A -c "select skin_id from memorials where id='$S5_MEM';")"
s5_drop l1_s5_b

# --- B': the locks cannot be obtained in time: clean stop, writer untouched ---
s5_clone l1_s5_lock
PGAPPNAME=s5-lock-holder $DB -t -A -c "begin; set local role service_role;
  select commit_memorial_configuration_edit_v1('$S5_MEM','$S5_OWNER','published','$S5_FIRST','skinVariant','light','dark',array['configuration.skinVariant']);
  select pg_sleep(8); commit;" >"$PGDATA_DIR/s5-lock-holder" 2>&1 &
S5_W=$!
l1_wait "application_name='s5-lock-holder' and wait_event='PgSleep'" 1
S5_T0=$(date +%s)
check "S5-B': the rollback gives up after its bounded wait (55P03 lock timeout)" "3|1" \
  "$(s5_rollback l1_s5_lock "$L1_DOWN" "$PGDATA_DIR/s5-lock.out")|$(grep -c 'ERROR:  55P03' "$PGDATA_DIR/s5-lock.out" || true)"
S5_ELAPSED=$(( $(date +%s) - S5_T0 ))
check "S5-B': it waited about lock_timeout (4-7 s), never ran its guard, changed nothing" "1|0|$S5_L1_STATE" \
  "$([ "$S5_ELAPSED" -ge 4 ] && [ "$S5_ELAPSED" -le 7 ] && echo 1 || echo 0)|$(grep -c 'locks held' "$PGDATA_DIR/s5-lock.out" || true)|$(s5_state l1_s5_lock)"
S5_RC=0; wait "$S5_W" || S5_RC=$?
check "S5-B': the family transaction was not interrupted: it commits its change" "0|dark|1" \
  "$S5_RC|$($DB -t -A -c "select skin_variant from memorials where id='$S5_MEM';")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$S5_MEM' and operation='configuration.skin_variant';")"
check "S5-B': once the writer is gone, the same rollback applies" "0" "$(s5_rollback l1_s5_lock "$L1_DOWN" "$PGDATA_DIR/s5-lock-retry.out")"
s5_drop l1_s5_lock

# --- C: writers arrive DURING the rollback (instrumented pause after the guard) ---
awk '{print} /^\$guard\$;$/ && !done {print "select pg_sleep(3); -- S5-C test instrumentation only"; done=1}' "$L1_DOWN" >"$S5_DOWN_PAUSED"
check "S5-C: the instrumented copy differs from the shipped script by the single pause line" "1|1" \
  "$(diff "$L1_DOWN" "$S5_DOWN_PAUSED" | grep -c '^>' || true)|$(diff "$L1_DOWN" "$S5_DOWN_PAUSED" | grep -c '^> select pg_sleep(3); -- S5-C test instrumentation only$' || true)"
chmod a+r "$S5_DOWN_PAUSED"
s5_clone l1_s5_c
PGAPPNAME=s5-c-rollback $PSQL -d l1_s5_c -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -f "$S5_DOWN_PAUSED" >"$PGDATA_DIR/s5-c.out" 2>&1 &
S5_R=$!
l1_wait "application_name='s5-c-rollback' and wait_event='PgSleep'" 1
(PGAPPNAME=s5-c-edit $DB -t -A -c "set statement_timeout='15s'; set role service_role; $(s5_edit intemporel epure)" || true) >"$PGDATA_DIR/s5-c-edit" 2>&1 &
S5_W1=$!
(PGAPPNAME=s5-c-create $DB -t -A -c "set statement_timeout='15s'; set role service_role; select outcome from create_free_memorial_v1('$S5_FREE_OWNER','epure','light');" || true) >"$PGDATA_DIR/s5-c-create" 2>&1 &
S5_W2=$!
(PGAPPNAME=s5-c-snapshot $DB -t -A -c "set statement_timeout='15s'; update memorial_published_snapshots set skin_id='epure' where memorial_id='$S5_MEM';" || true) >"$PGDATA_DIR/s5-c-snapshot" 2>&1 &
S5_W3=$!
l1_wait "application_name in ('s5-c-edit','s5-c-create','s5-c-snapshot') and wait_event_type='Lock'" 3
check "S5-C: the guard has passed and three incompatible writers (RPC edit, free Épure creation, direct snapshot write) all wait" "1|3" \
  "$(grep -c 'locks held' "$PGDATA_DIR/s5-c.out" || true)|$($DB -t -A -c "select count(*) from pg_stat_activity where application_name in ('s5-c-edit','s5-c-create','s5-c-snapshot') and wait_event_type='Lock';")"
S5_RC=0; wait "$S5_R" || S5_RC=$?; wait "$S5_W1"; wait "$S5_W2"; wait "$S5_W3"
check "S5-C: the rollback commits whole; nothing was interleaved between its guard and its commit" "0|$S5_PRE_STATE|0" \
  "$S5_RC|$(s5_state l1_s5_c)|$($DB -t -A -f "$L1_PRE" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "S5-C: released writers meet the restored schema: each fails, none writes Épure" "1|1|1|0|0|intemporel" \
  "$(grep -c 'ERROR' "$PGDATA_DIR/s5-c-edit" || true)|$(grep -c 'ERROR' "$PGDATA_DIR/s5-c-create" || true)|$(grep -c 'ERROR' "$PGDATA_DIR/s5-c-snapshot" || true)|$($DB -t -A -c "select count(*) from memorials where skin_id='epure';")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where operation='configuration.skin';")|$($DB -t -A -c "select skin_id from memorials where id='$S5_MEM';")"
echo "  [info] S5-C released writers: edit: $(grep ERROR "$PGDATA_DIR/s5-c-edit" | head -1) / create: $(grep ERROR "$PGDATA_DIR/s5-c-create" | head -1) / snapshot: $(grep ERROR "$PGDATA_DIR/s5-c-snapshot" | head -1)"
s5_drop l1_s5_c

# --- D: incompatible audit or snapshot although no memorial is 'epure' ---
s5_refused() { # $1 db, $2 label
  local rc
  rc=$(s5_rollback "$1" "$L1_DOWN" "$PGDATA_DIR/s5-$2.out")
  echo "$([ "$rc" -ne 0 ] && echo 1 || echo 0)|$(grep -c 'ERROR:  55000: 13-L1 rollback refused' "$PGDATA_DIR/s5-$2.out" || true)|$(s5_state "$1")"
}
s5_clone l1_s5_d1
svc "$(s5_edit intemporel epure)" >/dev/null; svc "$(s5_edit epure intemporel)" >/dev/null
check "S5-D1: audited Épure round trip, no 'epure' row anywhere: refused (55000), schema and audit kept" "0|1|1|$S5_L1_STATE|2" \
  "$($DB -t -A -c "select count(*) from memorials where skin_id='epure';")|$(s5_refused l1_s5_d1 d1)|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where operation='configuration.skin';")"
s5_drop l1_s5_d1

s5_clone l1_s5_d2
svc "$(s5_edit intemporel epure)" >/dev/null
S5_BASIS=$(svc "select read_memorial_republication_v1('$S5_MEM','$S5_OWNER');")
svc "select commit_memorial_republication_v1('$S5_MEM','$S5_OWNER','$S5_BASIS','$S5_CONTENT','{}');" >/dev/null
svc "$(s5_edit epure intemporel)" >/dev/null
check "S5-D2: public snapshot Épure, private collection back to Intemporel: refused (55000), published Épure kept" "0|epure|1|1|$S5_L1_STATE|epure" \
  "$($DB -t -A -c "select count(*) from memorials where skin_id='epure';")|$($DB -t -A -c "select skin_id from memorial_published_snapshots where memorial_id='$S5_MEM';")|$(s5_refused l1_s5_d2 d2)|$(svc "select skin from read_public_memorial_v1('e0e000000d01');")"
s5_drop l1_s5_d2

s5_clone l1_s5_d3
$DB -c "set session_replication_role=replica; update memorial_published_snapshots set skin_id=null where memorial_id='$S5_MEM';" >/dev/null
check "S5-D3: snapshot collection not equal to the memorial's (no Épure, no audit): refused (55000), nothing dropped" "0|0|1|1|$S5_L1_STATE" \
  "$($DB -t -A -c "select count(*) from memorial_published_snapshots where skin_id='epure';")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where operation='configuration.skin';")|$(s5_refused l1_s5_d3 d3)"
s5_drop l1_s5_d3

DB="$S5_MAIN_DB"
$PSQL -d postgres -c "drop database $S5_BASE;" >/dev/null
