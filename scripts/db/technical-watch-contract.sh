# shellcheck shell=bash
# 12-C.4-B — sourcé par test-local.sh après la recette 12-C.4-A : réutilise
# $PSQL, $S2B_DB_NAME, $PGDATA_DIR et les outils s2_bench.
C4B_DB_NAME="heritage_c4b_test"
$PSQL -d postgres -c "create database $C4B_DB_NAME template $S2B_DB_NAME;"
C4B="$PSQL -d $C4B_DB_NAME"
$C4B -f "$REPO_ROOT/scripts/db/technical-watch-contract.sql"

# Six passages simultanés de même révision : un seul est retenu.
c4b_pids=()
for i in 1 2 3 4 5 6; do
  $C4B -Atc "begin; set local role service_role; select technical_watch_write_v1('{\"revision\":1000,\"incidents\":[]}'); select pg_sleep(0.1); commit;" >"$PGDATA_DIR/c4b-$i" & c4b_pids+=($!)
done
for pid in "${c4b_pids[@]}"; do wait "$pid"; done
[ "$(cat "$PGDATA_DIR"/c4b-[1-6] | grep -c '^t$')" = 1 ] || { echo "FAIL passages simultanés" >&2; exit 1; }
echo "PASS passages simultanés : un seul retenu"

# Retour arrière : fonctions et contrainte 12-C.4-A à l'identique, puis réapplication.
C4B_MIGRATION=20261225100000_chef12_technical_watch
C4B_FUNCTIONS="select md5(string_agg(pg_get_functiondef(oid) || has_function_privilege('service_role', oid, 'execute') || has_function_privilege('anon', oid, 'execute'), '' order by proname)) from pg_proc where pronamespace='public'::regnamespace and proname like 'admin\_notification%';"
C4B_CHECK="select pg_get_constraintdef(oid) from pg_constraint where conname='admin_notification_reads_notification_id_check';"
$PSQL -d postgres -c "create database heritage_c4b_reference template $STANDINS_DB;"
C4B_REFERENCE="$PSQL -d heritage_c4b_reference"
for f in "$MIGRATIONS_DIR"/*.sql; do
  [[ "$(basename "$f")" < "$C4B_MIGRATION" ]] || break
  $C4B_REFERENCE -f "$f" >"$PGDATA_DIR/c4b-migration.log" 2>&1 || { cat "$PGDATA_DIR/c4b-migration.log"; exit 1; }
done
$C4B -f "$REPO_ROOT/supabase/rollbacks/$C4B_MIGRATION.down.sql"
[ "$($C4B -Atc "$C4B_FUNCTIONS")" = "$($C4B_REFERENCE -Atc "$C4B_FUNCTIONS")" ] || { echo "FAIL fonctions 12-C.4-A différentes" >&2; exit 1; }
[ "$($C4B -Atc "$C4B_CHECK")" = "$($C4B_REFERENCE -Atc "$C4B_CHECK")" ]
[ "$($C4B -Atc "select count(*) from pg_class where relname like 'technical\_%';")" = 0 ]
$C4B -f "$MIGRATIONS_DIR/$C4B_MIGRATION.sql"
[ "$($C4B -Atc "select technical_watch_write_v1('{\"revision\":1,\"incidents\":[]}');")" = t ]
echo "PASS retour arrière à l'identique et réapplication"
echo "12-C.4-B TARGETED QUALIFICATION PASSED"
