# Called by test-local.sh after the 11-C schema and the disposable fixture checks.
run_permanent_deletion_races() {
  local own auth draft slug data intent pub_sql waiting dir deleter editor publisher
  local checks transfer
  own=$(q8_owner 11c-races)
  auth=$($DB -t -A -c "select auth_user_id from owners where id='$own';")
  svc "select record_owner_email_verification_v1('$auth','11c-races@example.test','email_otp');" >/dev/null
  transfer=$($DB -t -A -c "select gen_random_uuid();")
  draft=$(svc "select memorial_id from begin_guest_draft_transfer_v1('$own','$transfer',0,'light','fr');")
  slug=11c000000010
  data='{"hero":{"displayName":"11-C race draft"}}'
  q8_ready "$draft" "$slug" "$data"
  pub_sql=$(q8_v2_sql "$draft" "$own" "$slug" avis "$data")
  intent=$(svc "select owner_memorial_deletion_v1('$draft','$own','$auth','open','draft')->>'intent';")
  dir=$(mktemp -d "$PGDATA_DIR/11c-races.XXXXXXXX")

  PGAPPNAME=chef11c-delete $DB -t -A -c "begin; set local role service_role;
    select owner_memorial_deletion_v1('$draft','$own','$auth','confirm','draft','$intent')->>'outcome';
    select pg_sleep(4); commit;" >"$dir/delete" 2>"$dir/delete.err" &
  deleter=$!
  for waiting in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-delete' and wait_event='PgSleep';") = 1 ]] && break
    sleep 0.03
  done
  check "11-C race: guest transfer refuses contention without inverting the owner lock" "1" \
    "$($DB -t -A -c "set statement_timeout='2s'; set role service_role;
      select * from begin_guest_draft_transfer_v1('$own','$transfer',0,'light','fr');" 2>&1 | grep -c 'could not obtain lock' || true)"
  (PGAPPNAME=chef11c-autosave $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select commit_memorial_draft_edit_v1('$draft','$own',0,'ready',null,'{}','content.saved',array['hero.displayName']);" || true) \
    >"$dir/save" 2>"$dir/save.err" &
  editor=$!
  (PGAPPNAME=chef11c-publish $DB -t -A -c "set statement_timeout='10s'; set role service_role; $pub_sql" || true) \
    >"$dir/publish" 2>"$dir/publish.err" &
  publisher=$!
  for waiting in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name in ('chef11c-autosave','chef11c-publish') and wait_event_type='Lock';") = 2 ]] && break
    sleep 0.03
  done
  checks=$($DB -t -A -c "select count(*) from pg_stat_activity where application_name in ('chef11c-autosave','chef11c-publish') and wait_event_type='Lock';")
  check "11-C race: autosave and publication wait for the same memorial lock" "2" "$checks"
  wait "$deleter"
  wait "$editor"
  wait "$publisher"
  check "11-C race: deletion closes the draft and the stalled autosave and publication are rejected" "closed|1|1|t" \
    "$(head -n 1 "$dir/delete")|$(grep -c 'memorial lifecycle changed' "$dir/save.err" || true)|$(grep -c '^ERROR:' "$dir/publish.err" || true)|$($DB -t -A -c "select status='archived' and permanently_deleted_at is not null and first_published_at is null from memorials where id='$draft';")"
}

run_permanent_deletion_races

run_published_deletion_races() {
  local own auth memorial slug data basis intent attempt dir worker deleter operation sql i
  local -a pids=()
  own=$(q8_owner 11c-published-races)
  auth=$($DB -t -A -c "select auth_user_id from owners where id='$own';")
  svc "select record_owner_email_verification_v1('$auth','11c-published-races@example.test','email_otp');" >/dev/null
  memorial=$(q8_draft "$own")
  q8_anchor "$memorial" "$own" >/dev/null
  slug=11c000000011
  data='{"hero":{"displayName":"11-C published fixture"}}'
  q8_ready "$memorial" "$slug" "$data"
  svc "$(q8_v2_sql "$memorial" "$own" "$slug" avis "$data")" >/dev/null
  basis=$(svc "select read_memorial_republication_v1('$memorial','$own');")
  intent=$(svc "select owner_memorial_deletion_v1('$memorial','$own','$auth','open','published',null,'11c-published-races@example.test')->>'intent';")
  svc "select owner_memorial_deletion_v1('$memorial','$own','$auth','send','published','$intent','11c-published-races@example.test');" >/dev/null
  attempt=$(svc "select owner_memorial_deletion_v1('$memorial','$own','$auth','check','published','$intent','11c-published-races@example.test')->>'attempt';")
  svc "select owner_memorial_deletion_v1('$memorial','$own','$auth','prove','published','$intent','11c-published-races@example.test',$attempt);" >/dev/null
  dir=$(mktemp -d "$PGDATA_DIR/11c-published-races.XXXXXXXX")

  PGAPPNAME=chef11c-final $DB -t -A -c "begin; set local role service_role;
    select owner_memorial_deletion_v1('$memorial','$own','$auth','confirm','published','$intent','11c-published-races@example.test')->>'outcome';
    select pg_sleep(5); commit;" >"$dir/delete" 2>"$dir/delete.err" &
  deleter=$!
  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-final' and wait_event='PgSleep';") = 1 ]] && break
    sleep 0.03
  done
  check "11-C race: purge inventory is invisible before the terminal transaction commits" "0" \
    "$($DB -t -A -c "select count(*) from memorial_deletion_queue where memorial_id='$memorial';")"

  local -a operations=(republish withdrawal restore conversion contribution offering media photo)
  local -a statements=(
    "select commit_memorial_republication_v1('$memorial','$own','$basis','$data','{}');"
    "select set_memorial_withdrawal_v1('$memorial','$own','$auth',true,0);"
    "select set_memorial_withdrawal_v1('$memorial','$own','$auth',false,0);"
    "select outcome from upgrade_memorial_access_v1('$memorial','$own','direct_payment','11c-race-convert');"
    "select outcome from submit_contribution_v1('$slug','condolence','Ancien formulaire','En souvenir',gen_random_uuid());"
    "select outcome from record_symbolic_offering_v1('$slug','lys',gen_random_uuid());"
    "select count(*) from finalize_memorial_media_upload_v1('$memorial','$own',gen_random_uuid(),'gallery','image/webp',100,10,10);"
    "select outcome from finalize_contribution_photo_v1('$slug',gen_random_uuid(),'Ancien formulaire',null,gen_random_uuid(),'image/webp',100,10,10);"
  )
  for i in "${!operations[@]}"; do
    operation=${operations[$i]}
    sql=${statements[$i]}
    (PGAPPNAME="chef11c-race-$operation" $DB -t -A -c "set statement_timeout='12s'; set role service_role; $sql" || true) \
      >"$dir/$operation" 2>"$dir/$operation.err" &
    pids+=("$!")
  done
  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name like 'chef11c-race-%' and wait_event_type='Lock';") = 8 ]] && break
    sleep 0.03
  done
  check "11-C race: all eight published operations contend on the closing memorial" "8" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name like 'chef11c-race-%' and wait_event_type='Lock';")"
  wait "$deleter"
  for worker in "${pids[@]}"; do wait "$worker"; done
  check "11-C race: publication, withdrawal, restore and conversion cannot reopen the memorial" "closed|1|refused|refused|refused" \
    "$(head -n 1 "$dir/delete")|$(grep -c 'memorial republication window closed' "$dir/republish.err" || true)|$(cat "$dir/withdrawal")|$(cat "$dir/restore")|$(cat "$dir/conversion")"
  check "11-C race: contributions, offerings and both media finalizers are refused" "refused|refused|1|refused" \
    "$(cat "$dir/contribution")|$(cat "$dir/offering")|$(grep -c 'media finalization lifecycle refused' "$dir/media.err" || true)|$(cat "$dir/photo")"
}

run_published_deletion_races

run_activation_deletion_races() {
  local own auth entitlement key memorial intent dir worker leader follower
  local activation delete_sql
  own=$(q8_owner 11c-activation-races)
  auth=$($DB -t -A -c "select auth_user_id from owners where id='$own';")
  svc "select record_owner_email_verification_v1('$auth','11c-activation-races@example.test','email_otp');" >/dev/null
  dir=$(mktemp -d "$PGDATA_DIR/11c-activation-races.XXXXXXXX")

  key=$(random_hash)
  entitlement=$($DB -t -A -c "insert into entitlements (access_level,source,offer_id,activation_key_hash)
    values ('complet','etsy','intemporel','$key') returning id;")
  activation="redeem_entitlement_with_activation_key('$entitlement','$key','$own','person','intemporel','light')"
  memorial=$(svc "select memorial_id from $activation;")
  intent=$(svc "select owner_memorial_deletion_v1('$memorial','$own','$auth','open','draft')->>'intent';")
  delete_sql="select owner_memorial_deletion_v1('$memorial','$own','$auth','confirm','draft','$intent')->>'outcome';"
  PGAPPNAME=chef11c-activation-first $DB -t -A -c "begin; set local role service_role;
    select outcome from $activation; select pg_sleep(4); commit;" >"$dir/activation-first" 2>"$dir/activation-first.err" &
  leader=$!
  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-activation-first' and wait_event='PgSleep';") = 1 ]] && break
    sleep 0.03
  done
  PGAPPNAME=chef11c-delete-second $DB -t -A -c "set statement_timeout='10s'; set role service_role; $delete_sql" \
    >"$dir/delete-second" 2>"$dir/delete-second.err" &
  follower=$!
  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-delete-second' and wait_event_type='Lock';") = 1 ]] && break
    sleep 0.03
  done
  check "11-C race: deletion waits for an in-flight replay of the consumed key" "1" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-delete-second' and wait_event_type='Lock';")"
  wait "$leader"; wait "$follower"
  check "11-C race: previous activation survives as consumed history and deletion remains possible" "already_redeemed|closed|redeemed" \
    "$(head -n 1 "$dir/activation-first")|$(cat "$dir/delete-second")|$($DB -t -A -c "select status from entitlements where id='$entitlement';")"

  key=$(random_hash)
  entitlement=$($DB -t -A -c "insert into entitlements (access_level,source,offer_id,activation_key_hash)
    values ('complet','etsy','intemporel','$key') returning id;")
  # A destination restored from a backup may have a still-available key.
  memorial=$($DB -t -A -c "insert into memorials(owner_id,entitlement_id,memorial_type,skin_id,skin_variant)
    values('$own','$entitlement','person','intemporel','light') returning id;")
  activation="redeem_entitlement_with_activation_key('$entitlement','$key','$own','person','intemporel','light')"
  intent=$(svc "select owner_memorial_deletion_v1('$memorial','$own','$auth','open','draft')->>'intent';")
  delete_sql="select owner_memorial_deletion_v1('$memorial','$own','$auth','confirm','draft','$intent')->>'outcome';"
  PGAPPNAME=chef11c-delete-first $DB -t -A -c "begin; set local role service_role;
    $delete_sql select pg_sleep(4); commit;" >"$dir/delete-first" 2>"$dir/delete-first.err" &
  leader=$!
  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-delete-first' and wait_event='PgSleep';") = 1 ]] && break
    sleep 0.03
  done
  (PGAPPNAME=chef11c-activation-second $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select outcome from $activation;" || true) >"$dir/activation-second" 2>"$dir/activation-second.err" &
  follower=$!
  for worker in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-activation-second' and wait_event_type='Lock';") = 1 ]] && break
    sleep 0.03
  done
  check "11-C race: a late activation waits for the destination lock" "1" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11c-activation-second' and wait_event_type='Lock';")"
  wait "$leader"; wait "$follower"
  check "11-C race: a deleted destination refuses activation and keeps the key available" "closed|1|available" \
    "$(head -n 1 "$dir/delete-first")|$(grep -c 'memorial permanently closed' "$dir/activation-second.err" || true)|$($DB -t -A -c "select status from entitlements where id='$entitlement';")"
}

run_activation_deletion_races
