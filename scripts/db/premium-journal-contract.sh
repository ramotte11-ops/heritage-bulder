# S2-B isolated PostgreSQL harness, sourced by the local test bootstrap.
set -euo pipefail

$DB -f "$REPO_ROOT/scripts/db/premium-journal-contract.sql"

wait_for_state() {
  local app="$1" condition="$2"
  for i in {1..120}; do
    if [[ $($DB -Atc "select count(*) from pg_stat_activity where application_name='$app' and $condition") == 1 ]]; then
      return 0
    fi
    sleep 0.05
  done
  echo "FAIL wait for $app" >&2
  return 1
}

PGAPPNAME=s2-first-key $DB -Atc "begin; select s2_bench.race_key(1)->>'kind'; select pg_sleep(3); commit;" > "$PGDATA_DIR/key-first" &
first=$!
wait_for_state s2-first-key "wait_event='PgSleep'"
PGAPPNAME=s2-second-stripe $DB -Atc "select s2_bench.race_grant(1);" > "$PGDATA_DIR/stripe-second" &
second=$!
wait_for_state s2-second-stripe "wait_event_type='Lock'"
wait "$first" "$second"
grep -qx consumed "$PGDATA_DIR/key-first"
grep -qx already_complete "$PGDATA_DIR/stripe-second"

PGAPPNAME=s2-first-stripe $DB -Atc "begin; select s2_bench.race_grant(2); select pg_sleep(3); commit;" > "$PGDATA_DIR/stripe-first" &
first=$!
wait_for_state s2-first-stripe "wait_event='PgSleep'"
PGAPPNAME=s2-second-key $DB -Atc "select s2_bench.race_key(2)->>'reason';" > "$PGDATA_DIR/key-second" &
second=$!
wait_for_state s2-second-key "wait_event_type='Lock'"
wait "$first" "$second"
grep -qx upgraded "$PGDATA_DIR/stripe-first"
grep -qx target_already_complete "$PGDATA_DIR/key-second"

PGAPPNAME=s2-first-stripe-managed $DB -Atc "begin; select s2_bench.race_grant(3); select pg_sleep(3); commit;" > "$PGDATA_DIR/stripe-managed-first" &
first=$!
wait_for_state s2-first-stripe-managed "wait_event='PgSleep'"
PGAPPNAME=s2-second-managed $DB -Atc "select s2_bench.race_key(3)->>'result';" > "$PGDATA_DIR/managed-second" &
second=$!
wait_for_state s2-second-managed "wait_event_type='Lock'"
wait "$first" "$second"
grep -qx upgraded "$PGDATA_DIR/stripe-managed-first"
grep -qx held "$PGDATA_DIR/managed-second"

$DB <<'SQL'
do $$
begin
  assert (select count(*)=3 from public.memorial_access_events ev join s2_bench.races r on ev.memorial_id=r.memorial_id
    where ev.event='access.upgraded');
  assert (select e.status='redeemed' from public.entitlements e join s2_bench.races r on e.id=r.entitlement_id where r.id=1);
  assert (select e.status='available' from public.entitlements e join s2_bench.races r on e.id=r.entitlement_id where r.id=2);
  assert (select e.status='redeemed' and c.outcome='held' from public.entitlements e join s2_bench.races r on e.id=r.entitlement_id
    join heritage_hh1.consumptions c on c.entitlement_id=e.id where r.id=3);
  assert (select count(*)=3 from public.memorials m join s2_bench.races r on m.id=r.memorial_id where m.access_level='complet');
  raise notice 'PASS courses Stripe/HH1 et clé historique, attente de verrou observée, un événement par hommage';
end $$;
SQL
echo "S2-B TARGETED QUALIFICATION PASSED"
