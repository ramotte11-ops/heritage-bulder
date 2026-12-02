# Sourced by test-local.sh after the 10-B2 contract. Uses its disposable database.
run_withdrawal_races() {
  local owner auth memorial slug basis content key_hash entitlement results worker activation
  local withdraw_pid republish_pid upgrade_pid submit_pid
  owner=$(q8_owner 11b-races)
  auth=$($DB -t -A -c "select auth_user_id from owners where id='$owner';")
  svc "select record_owner_email_verification_v1('$auth','11b-races@example.test','email_otp');" >/dev/null
  memorial=$(q8_draft "$owner")
  q8_anchor "$memorial" "$owner" >/dev/null
  slug=11b000000002
  content='{"hero":{"displayName":"11-B concurrency fixture"}}'
  q8_ready "$memorial" "$slug" "$content"
  svc "$(q8_v2_sql "$memorial" "$owner" "$slug" avis "$content")" >/dev/null
  basis=$(svc "select read_memorial_republication_v1('$memorial','$owner');")
  key_hash=$(random_hash)
  entitlement=$($DB -t -A -c "insert into entitlements (access_level,source,offer_id,activation_key_hash)
    values ('complet','etsy','intemporel','$key_hash') returning id;")
  results=$(mktemp -d "$PGDATA_DIR/11b-races.XXXXXXXX")

  PGAPPNAME=chef11-withdrawing $DB -t -A -c "begin; set local role service_role;
    select set_memorial_withdrawal_v1('$memorial','$owner','$auth',true,0);
    select pg_sleep(4); commit;" >"$results/withdraw" 2>"$results/withdraw.err" &
  withdraw_pid=$!
  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11-withdrawing' and wait_event='PgSleep';") = 1 ]] && break
    sleep 0.03
  done
  check "11-B race: withdrawal holds the memorial lock before competitors arrive" "1" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11-withdrawing' and wait_event='PgSleep';")"

  (PGAPPNAME=chef11-08c $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select commit_memorial_republication_v1('$memorial','$owner','$basis','$content','{}');" || true) \
    >"$results/08c" 2>"$results/08c.err" &
  republish_pid=$!
  PGAPPNAME=chef11-conversion $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select outcome from upgrade_memorial_access_v1('$memorial','$owner','direct_payment','11b-race-convert');" \
    >"$results/upgrade" 2>"$results/upgrade.err" &
  upgrade_pid=$!
  PGAPPNAME=chef11-a15 $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select outcome from submit_contribution_v1('$slug','condolence','Ancien formulaire','En souvenir',gen_random_uuid());" \
    >"$results/submit" 2>"$results/submit.err" &
  submit_pid=$!

  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name in ('chef11-08c','chef11-conversion','chef11-a15') and wait_event_type='Lock';") = 3 ]] && break
    sleep 0.03
  done
  check "11-B race: 08-C, conversion and A15 actually wait for the in-flight withdrawal" "3" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name in ('chef11-08c','chef11-conversion','chef11-a15') and wait_event_type='Lock';")"

  activation=$($DB -t -A -c "set statement_timeout='2s'; set role service_role;
    select outcome from redeem_entitlement_with_activation_key('$entitlement','$key_hash','$owner','person','intemporel','light');")
  check "11-B race: activation of a different tribute can complete for the same owner" "redeemed" "$activation"
  wait "$withdraw_pid"
  wait "$republish_pid"
  wait "$upgrade_pid"
  wait "$submit_pid"
  check "11-B race: withdrawal succeeds; stale 08-C and the open A15 form are refused" "confirmed|1|refused" \
    "$(head -n 1 "$results/withdraw")|$(grep -c 'memorial republication window closed' "$results/08c.err" || true)|$(cat "$results/submit")"
  check "11-B race: conversion starts its ten years and leaves the original tribute private" "upgraded|t" \
    "$(cat "$results/upgrade")|$($DB -t -A -c "select status='published' and voluntarily_withdrawn_at is not null
      and publication_visibility_revision=1 and complete_started_at=access_level_changed_at
      and complete_until=complete_started_at+interval '10 years'
      and not memorial_publicly_visible_v1(id,clock_timestamp()) from memorials where id='$memorial';")"
}

run_withdrawal_races
