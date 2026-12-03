# Sourced by test-local.sh — 10-B3-A+B : concurrence à deux sessions
# (courrier Chef 11, Q1 et Q3). Les deux sessions n'utilisent que la base
# jetable ; chaque course a sa propre fixture.

# b3ab_fixture <n photos composées> <ready|published> -> "memorial owner auth slug"
b3ab_fixture() {
  local n="$1" mode="$2" auth owner entitlement memorial slug
  # Valeurs uniques dérivées d'un UUID : la fonction tourne dans un sous-shell.
  auth=$($DB -t -A -c "select gen_random_uuid();")
  slug="b3ab${auth:0:8}"
  owner=$($DB -t -A -c "insert into owners(auth_user_id,email) values('$auth','b3ab-race-$auth@example.test') returning id;")
  $DB -c "select record_owner_email_verification_v1('$auth','b3ab-race-$auth@example.test','email_otp');" >/dev/null
  entitlement=$($DB -t -A -c "insert into entitlements(access_level,source,offer_id) values ('complet','direct','intemporel') returning id;")
  memorial=$($DB -t -A -c "select memorial_id from redeem_entitlement('$entitlement','$owner','person','intemporel','light');")
  $DB -c "update memorials set status='ready',language='fr',slug='$slug',editorial_context='announcement' where id='$memorial';
    insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height,created_at)
      select g,'$memorial','$owner','$memorial/'||g||'/original.webp','photo','gallery','ready','image/webp',300000,1600,1067,now()-interval '1 day'
        from (select gen_random_uuid() g from generate_series(1,$n)) s;
    insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height,created_at)
      select g,'$memorial','$owner','$memorial/'||g||'/original.webp','photo','hero','ready','image/webp',600000,1600,2400,now()-interval '1 day'
        from gen_random_uuid() g;
    update memorial_drafts set content = jsonb_build_object(
      'hero', jsonb_build_object('displayName','Camille Exemple','photo',jsonb_build_object('mediaId',
        (select id from media where memorial_id='$memorial' and purpose='hero'))),
      'gallery', jsonb_build_object('items',
      coalesce((select jsonb_agg(jsonb_build_object('mediaId',id,'caption',null) order by id) from media
                 where memorial_id='$memorial' and purpose='gallery'), '[]'::jsonb)))
     where memorial_id='$memorial';" >/dev/null
  if [ "$mode" = "published" ]; then
    $DB -c "select commit_memorial_publication_v2('$memorial','$owner',(select revision from memorial_drafts where memorial_id='$memorial'),
      'ready',null,'fr','intemporel','light','$slug','complet',(select content from memorial_drafts where memorial_id='$memorial'),
      (select content from memorial_drafts where memorial_id='$memorial'));" >/dev/null
  fi
  echo "$memorial $owner $auth $slug"
}

# b3ab_spare <memorial> <owner> : une photo prête, ancienne, non composée.
b3ab_spare() {
  $DB -t -A -c "insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height,created_at)
    select g,'$1','$2','$1/'||g||'/original.webp','photo','gallery','ready','image/webp',300000,1600,1067,now()-interval '1 day'
      from gen_random_uuid() g returning id;"
}

b3ab_reserve_sql() {
  # $1 memorial $2 owner $3 media
  echo "select id from reserve_memorial_media_upload_v1('$1','$2','$3','$1/$3/original.webp','gallery','image/webp');"
}

# b3ab_hold <app> <sql> <outdir> : session 1 garde ses verrous 3 s.
b3ab_hold() {
  PGAPPNAME="$1" $DB -t -A -c "begin; $2; select pg_sleep(3); commit;" >"$3/$1.out" 2>"$3/$1.err" &
  B3AB_HOLD_PID=$!
  local attempt
  for attempt in {1..150}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='$1' and wait_event='PgSleep';") = 1 ]] && return 0
    sleep 0.03
  done
  echo "b3ab_hold: $1 never reached its sleep" >&2; cat "$3/$1.err" >&2; return 1
}

# b3ab_second <app> <sql> <outdir> : session 2, lancée pendant la session 1.
b3ab_second() {
  (PGAPPNAME="$1" $DB -t -A -c "set statement_timeout='15s'; $2" || true) >"$3/$1.out" 2>"$3/$1.err" &
  B3AB_SECOND_PID=$!
}

b3ab_waits_on_lock() {
  local attempt
  for attempt in {1..150}; do
    [[ $($DB -t -A -c "select count(*) from pg_stat_activity where application_name='$1' and wait_event_type='Lock';") = 1 ]] && { echo waits; return; }
    sleep 0.03
  done
  echo "no-wait"
}

b3ab_finish() {
  wait "$B3AB_HOLD_PID" || true
  wait "$B3AB_SECOND_PID" || true
}

run_photo_capacity_races() {
  local out memorial owner auth slug y1 y2 spare waited
  out=$(mktemp -d "$PGDATA_DIR/b3ab-race.XXXXXXXX")

  # R1. Composition de 499, deux réservations concurrentes : une seule passe.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 499 ready)"
  y1=$($DB -t -A -c "select gen_random_uuid();"); y2=$($DB -t -A -c "select gen_random_uuid();")
  b3ab_hold r1a "set local role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y1")" "$out"
  b3ab_second r1b "set role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y2")" "$out"
  waited=$(b3ab_waits_on_lock r1b); b3ab_finish
  check "10-B3 race R1: two reservations at 499 — the second waits on the memorial lock" "waits" "$waited"
  check "10-B3 race R1: exactly one admitted, the other refused HD414, no orphan" "1|1|0" \
    "$($DB -t -A -c "select count(*) from media where id='$y1';")|$(grep -c 'gallery composition full' "$out/r1b.err" || true)|$($DB -t -A -c "select count(*) from media where id='$y2';")"

  # R2a. Réservation en cours ; écriture DIRECTE du brouillon (authenticated)
  # qui ajouterait la 500e photo : jamais d'entrelacement.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 499 ready)"
  spare=$(b3ab_spare "$memorial" "$owner")
  y1=$($DB -t -A -c "select gen_random_uuid();")
  b3ab_hold r2a "set local role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y1")" "$out"
  b3ab_second r2b "begin; set local role authenticated; set local request.jwt.claim.sub = '$auth';
    update memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId','$spare','caption',null))) where memorial_id='$memorial'; commit;" "$out"
  b3ab_finish
  check "10-B3 race R2a: a direct draft write during a reservation fails fast (NOWAIT), nothing written" "1|499" \
    "$(grep -c -E 'could not obtain lock|gallery composition full' "$out/r2b.err" || true)|$($DB -t -A -c "select gallery_composition_count_v1(content) from memorial_drafts where memorial_id='$memorial';")"
  check "10-B3 race R2a: after the reservation, the same direct write is refused HD414 (place promised)" "1" \
    "$($DB -t -A -c "begin; set local role authenticated; set local request.jwt.claim.sub = '$auth';
      update memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId','$spare','caption',null))) where memorial_id='$memorial'; commit;" 2>&1 | grep -c 'gallery composition full' || true)"

  # R2b. Écriture directe en cours (500e photo) ; réservation concurrente.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 499 ready)"
  spare=$(b3ab_spare "$memorial" "$owner")
  y1=$($DB -t -A -c "select gen_random_uuid();")
  b3ab_hold r2c "set local role authenticated; set local request.jwt.claim.sub = '$auth';
    update memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId','$spare','caption',null))) where memorial_id='$memorial'" "$out"
  b3ab_second r2d "set role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y1")" "$out"
  waited=$(b3ab_waits_on_lock r2d); b3ab_finish
  check "10-B3 race R2b: a reservation waits for a direct draft write holding the memorial" "waits" "$waited"
  check "10-B3 race R2b: the committed 500 composition refuses the reservation, no orphan" "500|1|0" \
    "$($DB -t -A -c "select gallery_composition_count_v1(content) from memorial_drafts where memorial_id='$memorial';")|$(grep -c 'gallery composition full' "$out/r2d.err" || true)|$($DB -t -A -c "select count(*) from media where id='$y1';")"

  # R3. Finalisation concurrente avec une modification de la composition.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 498 ready)"
  y1=$($DB -t -A -c "select gen_random_uuid();")
  svc "$(b3ab_reserve_sql "$memorial" "$owner" "$y1")" >/dev/null
  spare=$(b3ab_spare "$memorial" "$owner")
  local rev next
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$memorial';")
  next=$($DB -t -A -c "select jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId','$spare','caption',null)))::text from memorial_drafts where memorial_id='$memorial';")
  b3ab_hold r3a "set local role service_role; select revision from commit_memorial_draft_edit_v1('$memorial','$owner',
      $rev,'ready',null,'$next','content.saved', array['gallery'])" "$out"
  b3ab_second r3b "set role service_role; select status from finalize_memorial_media_upload_v1('$memorial','$owner','$y1','gallery','image/webp',300000,1600,1067);" "$out"
  waited=$(b3ab_waits_on_lock r3b); b3ab_finish
  check "10-B3 race R3: finalization waits for the composition commit, then both hold (499 + 1 promised)" "waits|499|ready" \
    "$waited|$($DB -t -A -c "select gallery_composition_count_v1(content) from memorial_drafts where memorial_id='$memorial';")|$($DB -t -A -c "select status from media where id='$y1';")"

  # R4. Republication concurrente d'une composition pleine qui libère une place.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 500 published)"
  $DB -c "update memorial_drafts set revision=revision+1, content = jsonb_set(content,'{gallery,items}', (content #> '{gallery,items}') - 0) where memorial_id='$memorial';" >/dev/null
  y1=$($DB -t -A -c "select gen_random_uuid();")
  # Arguments calculés dans la session (500 photos dépassent la ligne de commande).
  b3ab_hold r4a "select commit_memorial_republication_v1('$memorial','$owner',
      read_memorial_republication_v1('$memorial','$owner'),
      (select content from memorial_drafts where memorial_id='$memorial'),'{}')" "$out"
  b3ab_second r4b "set role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y1")" "$out"
  waited=$(b3ab_waits_on_lock r4b); b3ab_finish
  check "10-B3 race R4: a reservation waits for republication and then sees its committed state" "waits|1|499" \
    "$waited|$($DB -t -A -c "select count(*) from media where id='$y1';")|$($DB -t -A -c "select jsonb_array_length(content #> '{gallery,items}') from memorial_published_snapshots where memorial_id='$memorial';")"

  # R5. Réclamation de nettoyage concurrente : la place commerciale se
  # libère à la réclamation, la ligne physique reste comptée.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 499 ready)"
  y1=$($DB -t -A -c "select gen_random_uuid();"); y2=$($DB -t -A -c "select gen_random_uuid();")
  svc "$(b3ab_reserve_sql "$memorial" "$owner" "$y1")" >/dev/null
  b3ab_hold r5a "set local role service_role; select claim_id from reserve_pending_media_cleanup_v1('$memorial','$owner','$y1',null)" "$out"
  b3ab_second r5b "set role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y2")" "$out"
  waited=$(b3ab_waits_on_lock r5b); b3ab_finish
  check "10-B3 race R5: reservation waits for the cleanup claim, then takes the released place; claimed row still physical" "waits|1|501" \
    "$waited|$($DB -t -A -c "select count(*) from media where id='$y2';")|$($DB -t -A -c "select count(*) from media where memorial_id='$memorial' and purpose='gallery';")"

  # R6. Suppression définitive concurrente : aucune admission, aucune variante.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 10 ready)"
  y1=$($DB -t -A -c "select gen_random_uuid();")
  b3ab_hold r6a "update memorials set permanently_deleted_at = clock_timestamp(), status='archived' where id='$memorial'" "$out"
  b3ab_second r6b "set role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y1")" "$out"
  waited=$(b3ab_waits_on_lock r6b); b3ab_finish
  check "10-B3 race R6: a reservation racing permanent deletion waits, then is refused without a row" "waits|1|0" \
    "$waited|$(grep -c -E 'media reservation (lifecycle )?refused|memorial permanently closed' "$out/r6b.err" || true)|$($DB -t -A -c "select count(*) from media where id='$y1';")"

  # R7. Composition pleine, une seule intention, deux réservations concurrentes.
  read -r memorial owner auth slug <<<"$(b3ab_fixture 500 ready)"
  local first
  first=$($DB -t -A -c "select content #>> '{gallery,items,0,mediaId}' from memorial_drafts where memorial_id='$memorial';")
  svc "select declare_gallery_replacement_v1('$memorial','$owner','$first');" >/dev/null
  y1=$($DB -t -A -c "select gen_random_uuid();"); y2=$($DB -t -A -c "select gen_random_uuid();")
  b3ab_hold r7a "set local role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y1")" "$out"
  b3ab_second r7b "set role service_role; $(b3ab_reserve_sql "$memorial" "$owner" "$y2")" "$out"
  waited=$(b3ab_waits_on_lock r7b); b3ab_finish
  check "10-B3 race R7: one replacement intent admits exactly one of two concurrent reservations" "waits|1|1|0" \
    "$waited|$($DB -t -A -c "select count(*) from media where id='$y1';")|$(grep -c 'gallery composition full' "$out/r7b.err" || true)|$($DB -t -A -c "select count(*) from media where id='$y2';")"
}

run_photo_capacity_races
