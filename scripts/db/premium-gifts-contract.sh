# shellcheck shell=bash
# 12-C.5 — sourcé par test-local.sh après la recette 12-C.4-B : réutilise
# $PSQL, $S2B_DB_NAME, $PGDATA_DIR et les outils s2_bench.
C5_DB_NAME="heritage_c5_test"
$PSQL -d postgres -c "create database $C5_DB_NAME template $S2B_DB_NAME;"
C5="$PSQL -d $C5_DB_NAME"
C5_HH1="select md5(string_agg(pg_get_functiondef(oid) || coalesce(proacl::text, ''), '' order by oid)) from pg_proc where pronamespace='heritage_hh1'::regnamespace or proname in ('consume_activation_key_v2','admin_revoke_entitlement','admin_mutate_activation_key');"
C5_BEFORE="$($C5 -Atc "$C5_HH1")"
$C5 -f "$REPO_ROOT/scripts/db/premium-gifts-contract.sql"

# Double clic : huit envois simultanés de la même demande, un seul cadeau.
C5_COUNT="$($C5 -Atc "select count(*) from heritage_hh1.rights where origin='heritage_gift';")"
c5_pids=()
for i in 1 2 3 4 5 6 7 8; do
  $C5 -Atc "begin; set local role service_role; select admin_gift_issue_v1('c5000000-0000-4000-8000-000000000001','c5000000-0000-4000-8000-000000000002','intemporel',encode(sha256('double$i'),'hex'))->>'outcome'; select pg_sleep(0.05); commit;" >"$PGDATA_DIR/c5-$i" & c5_pids+=($!)
done
for pid in "${c5_pids[@]}"; do wait "$pid"; done
[ "$(cat "$PGDATA_DIR"/c5-[1-8] | grep -c '^created$')" = 1 ] && [ "$(cat "$PGDATA_DIR"/c5-[1-8] | grep -c '^already_created$')" = 7 ] \
  && [ "$($C5 -Atc "select count(*) from heritage_hh1.rights where origin='heritage_gift';")" = "$((C5_COUNT + 1))" ] || { echo "FAIL double envoi" >&2; exit 1; }
echo "PASS double envoi : un seul cadeau"

# Deux familles, une clé : une seule utilisation.
$C5 -c "select admin_gift_issue_v1(gen_random_uuid(),'c5000000-0000-4000-8000-000000000003','intemporel',c5_bench.h('course')); create table c5_bench.o as select n, s2_bench.owner_id() o from generate_series(1,6) n;" >/dev/null
c5_pids=()
for i in 1 2 3 4 5 6; do
  $C5 -Atc "select s2_bench.activate(gen_random_uuid(),e.id,c5_bench.h('course'),(select o from c5_bench.o where n=$i),gen_random_uuid())->>'kind' from entitlements e where activation_key_hash=c5_bench.h('course');" >"$PGDATA_DIR/c5-k$i" & c5_pids+=($!)
done
for pid in "${c5_pids[@]}"; do wait "$pid"; done
[ "$(cat "$PGDATA_DIR"/c5-k[1-6] | sort | uniq -c | xargs)" = "1 consumed 5 consumed_by_other" ] || { cat "$PGDATA_DIR"/c5-k[1-6]; echo "FAIL utilisation simultanée" >&2; exit 1; }
echo "PASS utilisation simultanée : une seule famille"

# Retour arrière et réapplication : moteurs HH1, journal et Support inchangés, cadeaux conservés.
C5_MIGRATION=20261225110000_chef12_premium_gifts
$C5 -f "$REPO_ROOT/supabase/rollbacks/$C5_MIGRATION.down.sql"
[ "$($C5 -Atc "select count(*) from pg_proc where proname in ('admin_gift_issue_v1','admin_gifts_read_v1','admin_right_is_managed_v1');")" = 0 ]
$C5 -f "$MIGRATIONS_DIR/$C5_MIGRATION.sql"
[ "$($C5 -Atc "$C5_HH1")" = "$C5_BEFORE" ] || { echo "FAIL moteurs HH1 modifiés" >&2; exit 1; }
[ "$($C5 -Atc "select admin_gifts_read_v1(1,0)->>'created';")" = "$((C5_COUNT + 2))" ]
echo "PASS retour arrière et réapplication, moteurs inchangés"
echo "12-C.5 TARGETED QUALIFICATION PASSED"
