# shellcheck shell=bash
# 12-C.5 et raccordement S2 — sourcé par test-local.sh après la recette 12-C.4-B : réutilise
# $PSQL, $S2B_DB_NAME, $PGDATA_DIR et les outils s2_bench.
C5_DB_NAME="heritage_c5_test"
$PSQL -d postgres -c "create database $C5_DB_NAME template $S2B_DB_NAME;"
C5="$PSQL -d $C5_DB_NAME"
# $C5_ENGINE et $C5_BEFORE : empreinte des moteurs, relevée par test-local.sh juste avant 20261225120000.
$C5 -f "$REPO_ROOT/scripts/db/premium-gifts-contract.sql"

# Double clic : huit envois simultanés de la même demande, un seul cadeau.
C5_COUNT="$($C5 -Atc "select count(*) from heritage_hh1.rights where origin='heritage_gift';")"
c5_pids=()
for i in 1 2 3 4 5 6 7 8; do
  $C5 -Atc "begin; set local role service_role; select admin_gift_issue_v2('c5000000-0000-4000-8000-000000000002','c5000000-0000-4000-8000-000000000012','c5000000-0000-4000-8000-000000000001','intemporel',encode(sha256('double$i'),'hex'),encode(sha256('preuve$i'),'hex'),null,null,null)->>'outcome'; select pg_sleep(0.05); commit;" >"$PGDATA_DIR/c5-$i" & c5_pids+=($!)
done
for pid in "${c5_pids[@]}"; do wait "$pid"; done
[ "$(cat "$PGDATA_DIR"/c5-[1-8] | grep -c '^issued$')" = 1 ] && [ "$(cat "$PGDATA_DIR"/c5-[1-8] | grep -c '^conflict$')" = 7 ] \
  && [ "$($C5 -Atc "select count(*) from heritage_hh1.rights where origin='heritage_gift';")" = "$((C5_COUNT + 1))" ] || { echo "FAIL double envoi" >&2; exit 1; }
echo "PASS double envoi : un seul cadeau"

# Deux familles, une clé : une seule utilisation.
$C5 -c "select c5_bench.issue(gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),'course'); create table c5_bench.o as select n, s2_bench.owner_id() o from generate_series(1,6) n;" >/dev/null
c5_pids=()
for i in 1 2 3 4 5 6; do
  $C5 -Atc "select s2_bench.activate(gen_random_uuid(),e.id,c5_bench.h('course'),(select o from c5_bench.o where n=$i),gen_random_uuid())->>'kind' from entitlements e where activation_key_hash=c5_bench.h('course');" >"$PGDATA_DIR/c5-k$i" & c5_pids+=($!)
done
for pid in "${c5_pids[@]}"; do wait "$pid"; done
[ "$(cat "$PGDATA_DIR"/c5-k[1-6] | sort | uniq -c | xargs)" = "1 consumed 5 consumed_by_other" ] || { cat "$PGDATA_DIR"/c5-k[1-6]; echo "FAIL utilisation simultanée" >&2; exit 1; }
echo "PASS utilisation simultanée : une seule famille"

# Révocation et utilisation au même instant : jamais les deux.
$C5 -c "create table c5_bench.r as select n, gen_random_uuid() g, s2_bench.owner_id() o from generate_series(1,6) n; select c5_bench.issue(gen_random_uuid(),gen_random_uuid(),g,'duel'||n) from c5_bench.r;" >/dev/null
c5_pids=()
for i in 1 2 3 4 5 6; do
  $C5 -Atc "select s2_bench.activate(gen_random_uuid(),g,c5_bench.h('duel$i'),o,gen_random_uuid())->>'kind' from c5_bench.r where n=$i;" >"$PGDATA_DIR/c5-u$i" & c5_pids+=($!)
  $C5 -Atc "select admin_premium_key_change_v1(g,gen_random_uuid(),true,null,null,null) from c5_bench.r where n=$i;" >"$PGDATA_DIR/c5-v$i" & c5_pids+=($!)
done
for pid in "${c5_pids[@]}"; do wait "$pid"; done
for i in 1 2 3 4 5 6; do
  case "$(cat "$PGDATA_DIR/c5-u$i")|$(cat "$PGDATA_DIR/c5-v$i")" in "consumed|not_available"|"refused|revoked") ;; *) echo "FAIL révocation simultanée" >&2; exit 1;; esac
done
echo "PASS révocation et utilisation simultanées : une seule des deux"

# Retour arrière puis réapplication : les moteurs reviennent au texte exact d'avant, les cadeaux restent.
C5_AFTER="$($C5 -Atc "$C5_ENGINE")"
C5_CREATED="$($C5 -Atc "select admin_gifts_read_v1(1,0)->>'created';")"
C5_GIFTS=20261225110000_chef12_premium_gifts
C5_S2=20261225120000_chef12_gifts_s2
C5_GUARD=20261226090000_chef10_s2_recovery_guard
$C5 -f "$REPO_ROOT/supabase/rollbacks/$C5_GUARD.down.sql"
[ "$($C5 -Atc "$C5_ENGINE")" = "$C5_BEFORE_GUARD" ] || { echo "FAIL garde S2 non retirée exactement" >&2; exit 1; }
$C5 -f "$REPO_ROOT/supabase/rollbacks/$C5_S2.down.sql"
[ "$($C5 -Atc "$C5_ENGINE")" = "$C5_BEFORE" ] || { echo "FAIL moteurs non restitués" >&2; exit 1; }
[ "$($C5 -Atc "select admin_gifts_read_v1(1,0)->>'open' || ':' || (admin_gifts_read_v1(1,0)->>'created');")" = "false:$C5_CREATED" ]
$C5 -f "$REPO_ROOT/supabase/rollbacks/$C5_GIFTS.down.sql"
C5_CHECK="$($C5 -At -f "$REPO_ROOT/supabase/verifications/chef12_gifts_preflight.sql")"
[ "$(grep -c '|OK$' <<<"$C5_CHECK")" = 6 ] && ! grep -q ECHEC <<<"$C5_CHECK" || { echo "$C5_CHECK"; echo "FAIL contrôle avant" >&2; exit 1; }
$C5 -f "$MIGRATIONS_DIR/$C5_GIFTS.sql"
$C5 -f "$MIGRATIONS_DIR/$C5_S2.sql"
$C5 -f "$MIGRATIONS_DIR/$C5_GUARD.sql"
C5_CHECK="$($C5 -At -f "$REPO_ROOT/supabase/verifications/chef12_gifts_postflight.sql")"
[ "$(grep -c '|OK$' <<<"$C5_CHECK")" = 9 ] && ! grep -q ECHEC <<<"$C5_CHECK" || { echo "$C5_CHECK"; echo "FAIL contrôle après" >&2; exit 1; }
[ "$($C5 -Atc "$C5_ENGINE")" = "$C5_AFTER" ] || { echo "FAIL réapplication différente" >&2; exit 1; }
[ "$($C5 -Atc "select admin_gifts_read_v1(1,0)->>'created';")" = "$C5_CREATED" ]
echo "PASS retour arrière et réapplication, moteurs restitués à l'identique"
echo "12-C.5 / S2 TARGETED QUALIFICATION PASSED"
