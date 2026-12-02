# Sourced by test-local.sh. Both sessions use only the disposable database.
run_post_publication_media_race() {
  local owner auth memorial photo hero slug original draft basis output attempt republish_pid cleanup_pid
  owner=$(q8_owner 11d-race)
  auth=$($DB -t -A -c "select auth_user_id from owners where id='$owner';")
  svc "select record_owner_email_verification_v1('$auth','11d-race@example.test','email_otp');" >/dev/null
  memorial=$(q8_draft "$owner")
  q8_anchor "$memorial" "$owner" >/dev/null
  photo=$($DB -t -A -c "select gen_random_uuid();")
  hero=$($DB -t -A -c "select gen_random_uuid();")
  slug=11d000000002
  original=$(cat <<JSON
{"hero":{"displayName":"Camille Exemple","photo":{"mediaId":"$hero"}},"gallery":{"items":[{"mediaId":"$photo","caption":"Souvenir"}]}}
JSON
)
  draft=$(cat <<JSON
{"hero":{"displayName":"Camille Exemple","photo":{"mediaId":"$hero"}},"personWords":{"text":"Correction"}}
JSON
)
  $DB -c "insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,created_at)
    values ('$photo','$memorial','$owner','$memorial/$photo/original.webp','photo','gallery','ready','image/webp',100,now()-interval '1 day'),
           ('$hero','$memorial','$owner','$memorial/$hero/original.webp','photo','hero','ready','image/webp',100,now()-interval '1 day');" >/dev/null
  q8_ready "$memorial" "$slug" "$original"
  svc "$(q8_v2_sql "$memorial" "$owner" "$slug" avis "$original")" >/dev/null
  $DB -c "update memorial_drafts set revision=revision+1,content='$draft' where memorial_id='$memorial';
    update post_publication_photo_cleanup set eligible_after=now()-interval '1 second' where media_id='$photo';" >/dev/null
  basis=$(svc "select read_memorial_republication_v1('$memorial','$owner');")
  output=$(mktemp -d "$PGDATA_DIR/11d-race.XXXXXXXX")

  PGAPPNAME=chef11-11d-publish $DB -t -A -c "begin; set local role service_role;
    select commit_memorial_republication_v1('$memorial','$owner','$basis','$draft','{}');
    select pg_sleep(4); commit;" >"$output/publish" 2>"$output/publish.err" &
  republish_pid=$!
  for attempt in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11-11d-publish' and wait_event='PgSleep';") = 1 ]] && break
    sleep 0.03
  done
  check "11-D race: the old snapshot remains visible while republication holds the memorial lock" "t" \
    "$($DB -t -A -c "select content #>> '{gallery,items,0,mediaId}'='$photo' from memorial_published_snapshots where memorial_id='$memorial';")"
  (PGAPPNAME=chef11-11d-cleanup $DB -t -A -c "set statement_timeout='10s'; set role service_role;
    select claim_id from reserve_pending_media_cleanup_v1('$memorial','$owner','$photo',null);" || true) \
    >"$output/cleanup" 2>"$output/cleanup.err" &
  cleanup_pid=$!
  for attempt in {1..100}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11-11d-cleanup' and wait_event_type='Lock';") = 1 ]] && break
    sleep 0.03
  done
  check "11-D race: cleanup waits for concurrent confirmed republication" "1" \
    "$($DB -t -A -c "select count(*) from pg_stat_activity where application_name='chef11-11d-cleanup' and wait_event_type='Lock';")"
  wait "$republish_pid" || { cat "$output/publish.err"; return 1; }
  wait "$cleanup_pid"
  check "11-D race: stale cleanup finds a new grace period and leaves the photo ready" "1|ready|t" \
    "$(grep -c 'pending media cleanup conflict' "$output/cleanup.err" || true)|$($DB -t -A -c "select status from media where id='$photo';")|$($DB -t -A -c "select content -> 'gallery' is null from memorial_published_snapshots where memorial_id='$memorial';")"
}

run_post_publication_media_race
