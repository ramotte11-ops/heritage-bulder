# shellcheck shell=bash
# 12-C.4-A — sourcé par test-local.sh après la recette S2-B, sur sa base :
# réutilise $DB, $PSQL, $S2B_DB_NAME, $PGDATA_DIR et les outils s2_bench.
C4A_DB_NAME="heritage_c4a_test"
$PSQL -d postgres -c "create database $C4A_DB_NAME template $S2B_DB_NAME;"
C4A="$PSQL -d $C4A_DB_NAME"
$C4A -f "$REPO_ROOT/scripts/db/admin-notifications-contract.sql"

# Six « tout marquer » et « marquer » simultanés du même administrateur, plus
# des créations concurrentes : aucune erreur, aucune ligne en double.
C4A_ADMIN=$($C4A -Atc "select gen_random_uuid();")
$C4A -c "update admin_notification_settings set started_at=now()-interval '20 days';"
C4A_TOTAL=$($C4A -Atc "select count(*) from admin_notification_facts_v1((select started_at from admin_notification_settings),'infinity',null,null);")
c4a_pids=()
for i in 1 2 3; do
  $C4A -Atc "begin; set local role service_role; select admin_notifications_mark_all_read_v1('$C4A_ADMIN',now()); select pg_sleep(0.3); commit;" >"$PGDATA_DIR/c4a-all-$i" 2>&1 & c4a_pids+=($!)
  $C4A -Atc "set role service_role; select admin_notifications_mark_read_v1('$C4A_ADMIN',i->>'id',(i->>'at')::timestamptz) from jsonb_array_elements(admin_notifications_read_v1('$C4A_ADMIN',50)->'items') i;" >"$PGDATA_DIR/c4a-one-$i" 2>&1 & c4a_pids+=($!)
done
for pid in "${c4a_pids[@]}"; do wait "$pid"; done
[ "$($C4A -Atc "select count(*)||'|'||(admin_notifications_read_v1('$C4A_ADMIN',50)->>'unread') from admin_notification_reads where admin_auth_user_id='$C4A_ADMIN';")" = "$C4A_TOTAL|0" ] \
  || { echo "FAIL lectures simultanées" >&2; exit 1; }

# Un fait validé APRÈS « tout marquer », mais daté d'avant, reste non lu.
PGAPPNAME=c4a-slow $C4A -Atc "begin; select s2_bench.free(s2_bench.owner_id()); select pg_sleep(1.5); commit;" >/dev/null & c4a_slow=$!
for i in {1..60}; do
  [[ $($C4A -Atc "select count(*) from pg_stat_activity where application_name='c4a-slow' and wait_event='PgSleep'") == 1 ]] && break
  sleep 0.05
done
$C4A -Atc "select admin_notifications_mark_all_read_v1('$C4A_ADMIN',now());" >/dev/null
wait "$c4a_slow"
[ "$($C4A -Atc "select admin_notifications_read_v1('$C4A_ADMIN',50)->>'unread';")" = 1 ] \
  || { echo "FAIL fait validé tardivement perdu" >&2; exit 1; }
echo "PASS lectures simultanées sans doublon, fait validé tardivement conservé"

# Retour arrière puis réapplication ; les données des moteurs sont intactes.
C4A_MIGRATION=20261225090000_chef12_admin_notifications
C4A_FACTS="select (select count(*) from memorials)||'|'||(select count(*) from commerce_orders)||'|'||(select count(*) from memorial_access_events);"
C4A_BEFORE=$($C4A -Atc "$C4A_FACTS")
$C4A -f "$REPO_ROOT/supabase/rollbacks/$C4A_MIGRATION.down.sql"
[ "$($C4A -Atc "select count(*) from pg_class where relname like 'admin\_notification%' or relname in ('memorials_created_at_idx','commerce_orders_live_paid_at_idx');")" = 0 ]
$C4A -f "$MIGRATIONS_DIR/$C4A_MIGRATION.sql"
[ "$($C4A -Atc "$C4A_FACTS")" = "$C4A_BEFORE" ]
[ "$($C4A -Atc "select admin_notifications_read_v1('$C4A_ADMIN',50)->>'unread';")" = 0 ]
echo "PASS retour arrière et réapplication, faits des moteurs intacts"
echo "12-C.4-A TARGETED QUALIFICATION PASSED"
