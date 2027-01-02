# shellcheck shell=bash
# INFLUENCE-01 — sourcé par test-local.sh sur une base neuve entièrement
# migrée ($INF_DB_NAME), avec $PSQL, $PGDATA_DIR, $REPO_ROOT, $MIGRATIONS_DIR.
# $INF_ENGINE_BEFORE : empreinte de toutes les fonctions relevée AVANT les deux migrations.
INF="$PSQL -d $INF_DB_NAME"
INF_1=20270103090000_chef10_influence01_partner_tables
INF_2=20270103100000_chef10_influence01_partner_functions
inf_fail() { echo "FAIL $1" >&2; exit 1; }
inf_wait() { # $1 application_name, $2 condition
  local i
  for i in {1..100}; do
    [ "$($INF -Atc "select count(*) from pg_stat_activity where application_name='$1' and $2;")" = 1 ] && return 0
    sleep 0.03
  done
  inf_fail "attente de $1"
}

# Aucune fonction commerciale, tarifaire, Premium ou S2 n'est redéfinie.
[ "$($INF -Atc "$INF_ENGINE")" = "$INF_ENGINE_BEFORE" ] || inf_fail "une fonction existante a changé"
echo "PASS INF-T20 : toutes les fonctions existantes sont identiques, texte et droits, après les deux migrations"

# Retour arrière et réapplication, base vide de ventes.
$INF -f "$REPO_ROOT/supabase/rollbacks/$INF_2.down.sql" 2>/dev/null
$INF -f "$REPO_ROOT/supabase/rollbacks/$INF_1.down.sql"
[ "$($INF -Atc "$INF_ENGINE")|$($INF -Atc "select count(*) from pg_class where relnamespace='public'::regnamespace and relname ~ '^partner';")|$($INF -Atc "select count(*) from pg_trigger where tgname ~ 'partner';")|$($INF -Atc "select count(*) from pg_proc where proname ~ 'partner' or proname = 'begin_checkout_order_v3';")" = "$INF_ENGINE_BEFORE|0|0|0" ] || inf_fail "retour arrière incomplet"
$INF -f "$MIGRATIONS_DIR/$INF_1.sql"
$INF -f "$MIGRATIONS_DIR/$INF_2.sql"
echo "PASS INF-T20 : retour arrière complet puis réapplication"

$INF -f "$REPO_ROOT/scripts/db/partner-program-contract.sql" 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //'
[ "${PIPESTATUS[0]}" = 0 ] || inf_fail "recette SQL"

# Bout en bout : vrai code applicatif sur ces fonctions, Stripe simulé.
PARTNER_E2E_PSQL="$INF" node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types \
  --import "$REPO_ROOT/scripts/db/commerce-e2e/loader.mjs" "$REPO_ROOT/scripts/db/partner-program-e2e/run.ts" 2>"$PGDATA_DIR/inf-e2e.err" \
  || { grep -v '^<claude-code-hint ' "$PGDATA_DIR/inf-e2e.err" | head -n 12 >&2; inf_fail "bout en bout"; }

# --- Courses : vraies transactions parallèles -----------------------------
$INF -c "select inf_bench.partner('Eva Test','EVA'); select inf_bench.verify(inf_bench.partner_of('EVA')); select inf_bench.vat(2000,'Courses : 20 %'); select inf_bench.settings(30,0); select open_partner_payouts_v1('test',inf_bench.actor(),inf_bench.recovery(),'Courses'); select inf_bench.activate(inf_bench.partner_of('EVA'));
  create table inf_bench.race(n int primary key, o uuid);
  insert into inf_bench.race select n, inf_bench.sale('EVA') from generate_series(1,2) n;
  insert into inf_bench.race select n, inf_bench.opened((inf_bench.begin_order(inf_bench.draft(),'EVA')->>'order_id')::uuid) from generate_series(3,4) n;
  select inf_bench.decide(o,'validate') from inf_bench.race where n <= 2;" >/dev/null

# Huit enregistrements simultanés du même virement : même demande, puis demandes différentes.
inf_pids=()
for i in 1 2 3 4; do
  $INF -Atc "select inf_bench.payout('e0000000-0000-4000-8000-000000000001',inf_bench.partner_of('EVA'),(select array_agg(o) from inf_bench.race where n<=2),3570,'EVA-1');" >"$PGDATA_DIR/inf-p$i" 2>&1 & inf_pids+=($!)
  $INF -Atc "select inf_bench.payout(gen_random_uuid(),inf_bench.partner_of('EVA'),(select array_agg(o) from inf_bench.race where n<=2),3570,'EVA-X$i');" >"$PGDATA_DIR/inf-q$i" 2>&1 & inf_pids+=($!)
done
for pid in "${inf_pids[@]}"; do wait "$pid"; done
[ "$($INF -Atc "select count(*)||'|'||sum(amount_cents)||'|'||(inf_bench.totals(inf_bench.partner_of('EVA'))->>'balance_cents') from partner_payouts where partner_id=inf_bench.partner_of('EVA') and cancelled_at is null;")" = "1|3570|0" ] || { cat "$PGDATA_DIR"/inf-[pq]*; inf_fail "versement en double"; }
echo "PASS INF-T18 : huit enregistrements simultanés, un seul versement"

# Un rapprochement tient la vente : le paiement n'attend pas, le droit est accordé, la commission est rattrapée.
inf_o3=$($INF -Atc "select o from inf_bench.race where n=3;")
PGAPPNAME=inf-hold $INF -Atc "begin; select pg_advisory_xact_lock(hashtextextended('partner-sale:$inf_o3',0)); select pg_sleep(2); commit;" >/dev/null & inf_hold=$!
inf_wait inf-hold "wait_event='PgSleep'"
inf_t0=$(date +%s%3N)
inf_paid=$($INF -Atc "select inf_bench.pay('$inf_o3');")
inf_ms=$(( $(date +%s%3N) - inf_t0 ))
[ "$($INF -Atc "select count(*) from pg_stat_activity where application_name='inf-hold';")" = 1 ] || inf_fail "le verrou s'est libéré trop tôt"
[ "$inf_paid|$($INF -Atc "select inf_bench.commission('$inf_o3')||'|'||(select error_code from partner_sync_failures where order_id='$inf_o3');")" = "paid|granted|aucune|55P03" ] || inf_fail "paiement pendant un rapprochement ($inf_paid)"
wait "$inf_hold"
$INF -Atc "select reconcile_partner_sales_v1('test',null,500);" >/dev/null
[ "$($INF -Atc "select inf_bench.commission('$inf_o3')||'|'||(select count(*) from partner_sync_failures);")" = "1785|pending|1|0" ] || inf_fail "reprise après course"
echo "PASS INF-T20 : paiement et Premium accordés en ${inf_ms} ms pendant un rapprochement, commission rattrapée ensuite"

# Paiement, webhook répété et rapprochements simultanés : une seule commission.
inf_o4=$($INF -Atc "select o from inf_bench.race where n=4;")
inf_pids=()
for i in 1 2 3; do
  $INF -Atc "select inf_bench.pay('$inf_o4');" >/dev/null 2>&1 & inf_pids+=($!)
  $INF -Atc "select reconcile_partner_sales_v1('test',null,500);" >/dev/null 2>&1 & inf_pids+=($!)
done
for pid in "${inf_pids[@]}"; do wait "$pid" || inf_fail "course webhook"; done
$INF -Atc "select reconcile_partner_sales_v1('test',null,500);" >/dev/null
[ "$($INF -Atc "select inf_bench.commission('$inf_o4');")" = "1785|pending|1" ] || inf_fail "commission en double"
echo "PASS INF-T09 : webhooks et rapprochements simultanés, une seule commission"

# Remboursement pendant l'enregistrement d'un versement : jamais perdu.
$INF -Atc "select inf_bench.decide('$inf_o4','validate');" >/dev/null
$INF -Atc "select inf_bench.payout(gen_random_uuid(),inf_bench.partner_of('EVA'),array['$inf_o4']::uuid[],1785,'EVA-2');" >"$PGDATA_DIR/inf-pay" 2>&1 & inf_a=$!
$INF -Atc "select inf_bench.refund('$inf_o4','CourseEva',10710);" >"$PGDATA_DIR/inf-ref" 2>&1 & inf_b=$!
wait "$inf_a"; wait "$inf_b"
$INF -Atc "select reconcile_partner_sales_v1('test',null,500);" >/dev/null
case "$(cat "$PGDATA_DIR/inf-pay")|$($INF -Atc "select inf_bench.commission('$inf_o4')||'|'||(inf_bench.totals(inf_bench.partner_of('EVA'))->>'balance_cents');")" in
  "recorded|false|0|regularisation|2|-1785") echo "PASS INF-T15 : versement d'abord, remboursement ensuite : à déduire" ;;
  "amount_changed|0|0|cancelled|2|0" | "selection_changed|0|cancelled|2|0") echo "PASS INF-T15 : remboursement d'abord : versement refusé" ;;
  *) cat "$PGDATA_DIR/inf-pay"; $INF -Atc "select inf_bench.commission('$inf_o4');"; inf_fail "course versement et remboursement" ;;
esac

# Six renonciations simultanées au même solde négatif : une seule écriture.
$INF -c "select inf_bench.partner('Dette Test','DETTE'), inf_bench.verify(inf_bench.partner_of('DETTE')), inf_bench.activate(inf_bench.partner_of('DETTE'));
  create table inf_bench.debt(o uuid); insert into inf_bench.debt select inf_bench.sale('DETTE');
  select inf_bench.decide(o,'validate') from inf_bench.debt;
  select inf_bench.payout(gen_random_uuid(),inf_bench.partner_of('DETTE'),(select array_agg(o) from inf_bench.debt),1785,'DET-1');
  select inf_bench.refund(o,'CourseDette',10710) from inf_bench.debt;" >/dev/null
inf_pids=()
for i in 1 2 3 4 5 6; do $INF -Atc "select inf_bench.settle(inf_bench.partner_of('DETTE'),'waiver',1785);" >/dev/null 2>&1 & inf_pids+=($!); done
for pid in "${inf_pids[@]}"; do wait "$pid" || inf_fail "course renonciation"; done
[ "$($INF -Atc "select count(*)||'|'||(inf_bench.totals(inf_bench.partner_of('DETTE'))->>'balance_cents') from partner_debt_settlements where partner_id=inf_bench.partner_of('DETTE');")" = "1|0" ] || inf_fail "renonciation en double"
echo "PASS INF-A05 : six renonciations simultanées, une seule"

# Validations simultanées à l'échéance : une seule fois, sans versement.
$INF -c "select inf_bench.age(inf_bench.sale('DETTE'),31) from generate_series(1,6);" >/dev/null
inf_pids=()
for i in 1 2 3 4; do $INF -Atc "select reconcile_partner_sales_v1('test',null,200,'due')->>'validated';" >"$PGDATA_DIR/inf-v$i" 2>&1 & inf_pids+=($!); done
for pid in "${inf_pids[@]}"; do wait "$pid" || inf_fail "course validation"; done
[ "$(cat "$PGDATA_DIR"/inf-v[1-4] | awk '{n+=$1} END {print n}')|$($INF -Atc "select (inf_bench.totals(inf_bench.partner_of('DETTE'))->>'balance_cents')||'|'||count(*) from partner_payouts where partner_id=inf_bench.partner_of('DETTE');")" = "6|10710|1" ] || { cat "$PGDATA_DIR"/inf-v*; inf_fail "validation en double"; }
echo "PASS INF-A02 : quatre passages simultanés, six validations, aucun versement"

# Avec un historique, le retour arrière des tables est refusé.
$INF -f "$REPO_ROOT/supabase/rollbacks/$INF_2.down.sql" 2>/dev/null
if $INF -f "$REPO_ROOT/supabase/rollbacks/$INF_1.down.sql" >/dev/null 2>&1; then inf_fail "historique comptable supprimable"; fi
[ "$($INF -Atc "select (count(*) > 0)::text from partner_payouts;")" = true ] || inf_fail "historique perdu"
echo "PASS INF-T18 : un retour arrière ne supprime jamais l'historique comptable"
echo "INFLUENCE-01 TARGETED QUALIFICATION PASSED"
