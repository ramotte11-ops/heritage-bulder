# Sourced by test-local.sh (COR-02 and COR-07). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, b2_*, uh_*). Nothing here is a
# migration; nothing reaches a real Supabase project.
BR_NAME="20270102090000_cor02_bounded_uploads_and_drafts"
BR_UP="$MIGRATIONS_DIR/$BR_NAME.sql"
BR_DOWN="$REPO_ROOT/supabase/rollbacks/$BR_NAME.down.sql"
BR_PRE="$REPO_ROOT/supabase/verifications/cor02_preflight.sql"
BR_POST="$REPO_ROOT/supabase/verifications/cor02_postflight.sql"
BA_NAME="20270102100000_cor07_auth_request_limits"
BA_UP="$MIGRATIONS_DIR/$BA_NAME.sql"
BA_DOWN="$REPO_ROOT/supabase/rollbacks/$BA_NAME.down.sql"
BA_PRE="$REPO_ROOT/supabase/verifications/cor07_preflight.sql"
BA_POST="$REPO_ROOT/supabase/verifications/cor07_postflight.sql"

br_q() { $DB -t -A -c "$1"; }
br_reserve() {
  # $1 memorial, $2 owner, $3 purpose -> one reservation, as the application makes it
  local id; id=$(br_q "select gen_random_uuid();")
  svc "select status from reserve_memorial_media_upload_v1('$1','$2','$id','$1/$id/original.webp','$3','image/webp');" 2>&1
}
br_fill() {
  # $1 memorial, $2 owner, $3 purpose, $4 how many, $5 age -> unfinished uploads
  $DB -c "insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,created_at)
    select i,'$1','$2','$1/'||i||'/original.webp','photo','$3','pending','image/webp',now()-interval '$5' from (select gen_random_uuid() i from generate_series(1,$4)) t;" >/dev/null 2>&1
}
br_pending() { br_q "select count(*) from media where owner_id='$1' and status='pending' and purpose<>'contribution';"; }
br_code() { $DB -v VERBOSITY=verbose -c "$1" 2>&1 | grep -oE 'H[A-Z][0-9]{3}' | head -1; }

echo "-- COR-02.1 unfinished uploads: a limit per account, whatever the tribute and the kind --"
IFS='|' read -r BR_O _ BR_M <<<"$(b2_draft cor02-family)"
BR_M2=$(q8_draft "$BR_O")
IFS='|' read -r BR_O2 _ BR_M3 <<<"$(b2_draft cor02-neighbour)"
br_fill "$BR_M" "$BR_O" hero 30 "1 hour"; br_fill "$BR_M2" "$BR_O" gallery 29 "5 hours"
check "COR-02: the 60th unfinished upload is accepted" "pending" "$(br_reserve "$BR_M" "$BR_O" gallery)"
for br_purpose in hero gallery; do
  check "COR-02: the 61st is refused ($br_purpose), on either tribute" "1|1|60" \
    "$(br_reserve "$BR_M" "$BR_O" "$br_purpose" | grep -c 'too many unfinished uploads')|$(br_reserve "$BR_M2" "$BR_O" "$br_purpose" | grep -c 'too many unfinished uploads')|$(br_pending "$BR_O")"
done
check "COR-02: the code is the one the site already explains" "HD415" \
  "$(br_code "insert into media(memorial_id,owner_id,storage_path,media_type,purpose,mime_type) values ('$BR_M','$BR_O','$BR_M/x/original.webp','photo','hero','image/webp');")"
# 07-MUSIQUE: the song has its own table and limits. Neither rule stops the other.
BR_SONG=$(svc "select begin_memorial_music_v1('$BR_M','$BR_O',repeat('c',64),2879000,179000,'Essai')->>'id';")
check "COR-02 + music: at the photo limit, a song is still imported and declared, and takes no photo place" "t|60" \
  "$(svc "select complete_memorial_music_v1('$BR_SONG','$BR_M','$BR_O',gen_random_uuid(),'2027-01','fr');")|$(br_pending "$BR_O")"
check "COR-02 + music: an abandoned song import leaves photographs alone" "reserved|pending" \
  "$(svc "select begin_memorial_music_v1('$BR_M3','$BR_O2',repeat('d',64),2879000,179000,'Essai')->>'outcome';")|$(br_reserve "$BR_M3" "$BR_O2" gallery)"
check "COR-02 + music: the file ceiling leaves room for the longest song, and MP3 stays accepted" "t|t" \
  "$(br_q "select file_size_limit > 2900000 from storage.buckets where id='memorial-media';")|$(br_q "select 'audio/mpeg' = any (allowed_mime_types) from storage.buckets where id='memorial-media';")"
check "COR-02: another family is not concerned" "pending" "$(br_reserve "$BR_M3" "$BR_O2" gallery)"
check "COR-02: a relative's photograph is not counted, nor stopped here" "ok" \
  "$($DB -v ON_ERROR_STOP=1 -c "insert into media(memorial_id,owner_id,storage_path,media_type,purpose,mime_type) values ('$BR_M','$BR_O','$BR_M/c/original.webp','photo','contribution','image/webp');" >/dev/null 2>&1 && echo ok)"
BR_ONE=$(br_q "select id from media where memorial_id='$BR_M' and purpose='hero' and status='pending' limit 1;")
svc "update media set status='ready', size_bytes=1000 where id='$BR_ONE';" >/dev/null
check "COR-02: a finished upload gives its place back" "60|pending" "$(br_reserve "$BR_M" "$BR_O" hero >/dev/null; br_pending "$BR_O")|$(br_q "delete from media where id=(select id from media where owner_id='$BR_O' and status='pending' and purpose='gallery' limit 1);" >/dev/null; br_reserve "$BR_M" "$BR_O" gallery)"
check "COR-02: a claimed reservation still counts: its bytes may still be there" "60|1" \
  "$(br_q "insert into pending_media_cleanup_claims(media_id,memorial_id,owner_id,storage_path) select id,memorial_id,owner_id,storage_path from media where owner_id='$BR_O' and status='pending' and purpose='gallery' limit 1;" >/dev/null 2>&1; br_pending "$BR_O")|$(br_reserve "$BR_M" "$BR_O" hero | grep -c 'too many unfinished uploads')"

br_q "update media set created_at=now()-interval '8 days' where owner_id='$BR_O' and status='pending';" >/dev/null
check "COR-02: cleanup stopped for a week: the family is not blocked for good" "pending" "$(br_reserve "$BR_M" "$BR_O" gallery)"

echo "-- COR-02.2 reservations at the same instant --"
IFS='|' read -r BR_O4 _ BR_M4 <<<"$(b2_draft cor02-race)"
br_fill "$BR_M4" "$BR_O4" hero 50 "1 hour"
for t in $(seq 1 30); do br_reserve "$BR_M4" "$BR_O4" "$([ $((t % 2)) = 0 ] && echo hero || echo gallery)" >"$PGDATA_DIR/cor02-race-$t" & done; wait
check "COR-02: 30 at once with 10 places left: 10 accepted, 20 refused, never 61" "10|20|60" \
  "$(cat "$PGDATA_DIR"/cor02-race-* | grep -c '^pending$')|$(cat "$PGDATA_DIR"/cor02-race-* | grep -c 'too many unfinished')|$(br_pending "$BR_O4")"
check "COR-02: the setting emptied suspends the rule, no migration needed" "pending" \
  "$(br_q "update memorial_access_settings set pending_uploads_per_owner=null where id;" >/dev/null; br_reserve "$BR_M4" "$BR_O4" hero)"
br_q "update memorial_access_settings set pending_uploads_per_owner=60 where id;" >/dev/null

echo "-- COR-02.3 draft size --"
IFS='|' read -r BR_O5 _ BR_M5 <<<"$(b2_draft cor02-draft)"
# A complete Premium tribute, every field at its limit: 500 captions, 3 x 3 000 characters, accents everywhere.
BR_FULL="(select content || jsonb_build_object('personWords', jsonb_build_object('text', repeat('é',3000)), 'lovedThings', jsonb_build_object('text', repeat('é',3000)), 'legacy', jsonb_build_object('text', repeat('é',3000)), 'deathNotice', jsonb_build_object('text', repeat('é',5000)), 'gallery', jsonb_build_object('items', (select jsonb_agg(jsonb_build_object('mediaId', gen_random_uuid(), 'caption', repeat('é',300))) from generate_series(1,500)))) from memorial_drafts where memorial_id='$BR_M5')"
BR_FULL_BYTES=$(br_q "select octet_length($BR_FULL::text);")
check "COR-02: a complete tribute, every text longer than allowed, stays far below the ceiling ($BR_FULL_BYTES bytes)" "t" "$(br_q "select $BR_FULL_BYTES between 300000 and 400000;")"
br_big() { echo "(select content || jsonb_build_object('personWords', jsonb_build_object('text','a','essai',repeat('a',$2))) from memorial_drafts where memorial_id='$1')"; }
BR_BEFORE="$(uh_rev "$BR_M5")|$(br_q "select md5(content::text) from memorial_drafts where memorial_id='$BR_M5';")"
check "COR-02: above 1 MB: refused with HD419, nothing changed" "HD419|$BR_BEFORE" \
  "$(br_code "update memorial_drafts set content=$(br_big "$BR_M5" 1000000) where memorial_id='$BR_M5';")|$(uh_rev "$BR_M5")|$(br_q "select md5(content::text) from memorial_drafts where memorial_id='$BR_M5';")"
BR_AUTH=$(br_q "select auth_user_id from owners where id='$BR_O5';")
check "COR-02: refused too for a direct write by the signed-in family" "1" \
  "$($DB -t -A -c "set role authenticated; set request.jwt.claim.sub='$BR_AUTH'; set request.jwt.claims='{\"sub\":\"$BR_AUTH\",\"role\":\"authenticated\"}'; update memorial_drafts set content=jsonb_build_object('personWords', jsonb_build_object('essai', repeat('a',2000000))) where memorial_id='$BR_M5' returning 1;" 2>&1 | grep -c 'draft too large')"
$DB -c "alter table memorial_drafts disable trigger memorial_drafts_zz_guard_size; update memorial_drafts set content=$(br_big "$BR_M5" 1500000) where memorial_id='$BR_M5'; alter table memorial_drafts enable trigger memorial_drafts_zz_guard_size;" >/dev/null
check "COR-02: a larger draft saved before stays whole, may shrink, may not grow" "t|HD419|t" \
  "$(br_q "update memorial_drafts set content=content where memorial_id='$BR_M5' returning octet_length(content::text) > 1500000;" | head -1)|$(br_code "update memorial_drafts set content=$(br_big "$BR_M5" 1500001) where memorial_id='$BR_M5';")|$(br_q "update memorial_drafts set content=$(br_big "$BR_M5" 1400000) where memorial_id='$BR_M5' returning octet_length(content::text) between 1400000 and 1500000;" | head -1)"
$DB -c "update memorial_drafts set content=$(br_big "$BR_M5" 10) where memorial_id='$BR_M5';" >/dev/null

echo "-- COR-07.1 account requests: per address, per connection, durable --"
ba_h() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }
ba_take() {
  # $1 kind, $2 address ("#" varies), $3 connection or "", $4 how many -> how many accepted
  local n=null; [ -n "$3" ] && n="'$(ba_h "$3")'"
  svc "select count(*) filter (where ok) from (select take_auth_request_v1('$1', encode(sha256(convert_to(replace('$2','#',i::text),'UTF8')),'hex'), $n) ok from generate_series(1,$4) i) t;"
}
check "COR-07: one address asks 20 e-mails: 6 leave" "6" "$(ba_take mail ba-family ba-home 20)"
check "COR-07: one connection, 100 addresses: 60 pass" "60" "$(ba_take mail 'ba-list-#' ba-office 100)"
check "COR-07: the same addresses still pass from elsewhere: the blocked connection did not use their count" "40" "$(ba_take mail 'ba-list-#' ba-other 100 >/dev/null; svc "select count(*) filter (where ok) from (select take_auth_request_v1('mail', encode(sha256(convert_to('ba-list-'||i,'UTF8')),'hex'), '$(ba_h ba-third)') ok from generate_series(61,100) i) t;")"
check "COR-07: 30 wrong passwords on one address: 10 tried" "10" "$(ba_take attempt ba-target ba-stranger 30)"
check "COR-07: the family of that address still signs in from home" "1" "$(ba_take attempt ba-target ba-home 1)"
check "COR-07: one connection, many addresses: 20 tries in five minutes" "20" "$(ba_take attempt 'ba-spray-#' ba-sprayer 50)"
check "COR-07: an unknown connection keeps the limit per address" "6" "$(ba_take mail ba-unknown '' 20)"
rm -f "$PGDATA_DIR"/cor07-race-*
for t in $(seq 1 30); do ba_take mail ba-race ba-race-home 1 >"$PGDATA_DIR/cor07-race-$t" & done; wait
check "COR-07: 30 requests at the same instant: exactly 6" "6" "$(cat "$PGDATA_DIR"/cor07-race-* | awk '{s+=$1} END {print s}')"
br_q "update auth_request_limits set expires_at=clock_timestamp()-interval '1 second';" >/dev/null
check "COR-07: an expired window opens again; expired rows leave by themselves" "1|0" \
  "$(ba_take mail ba-family ba-home 1)|$(ba_take mail 'ba-clean-#' '' 20 >/dev/null; br_q "select count(*) from auth_request_limits where expires_at<clock_timestamp();")"
check "COR-07: only digests are accepted, and no other role may count or read" "1|1|1|1" \
  "$(svc "select take_auth_request_v1('mail','a@example.test',null);" 2>&1 | grep -c 'invalid auth request')|$(svc "select take_auth_request_v1('other','$(ba_h x)',null);" 2>&1 | grep -c 'invalid auth request')|$($DB -c "set role authenticated; select take_auth_request_v1('mail','$(ba_h x)',null);" 2>&1 | grep -c 'permission denied')|$(svc "select * from auth_request_limits;" 2>&1 | grep -c 'permission denied')"

echo "-- COR-02/07.3 existing data, rollbacks, verifications --"
br_functions() { br_q "select md5(string_agg(pg_get_functiondef(p.oid) || coalesce(p.proacl::text,''), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proname not in ('guard_pending_uploads_v1','guard_draft_size_v1','take_auth_request_v1');"; }
br_media() { br_q "select count(*) || '|' || md5(string_agg(to_jsonb(m)::text,'' order by m.id)) from media m;"; }
BR_STATE="$(uh_all)|$(br_media)|$(br_functions)"
check "COR-02 postflight: zero ECHEC" "0" "$(uh_verdicts "$BR_POST")"
check "COR-07 postflight: zero ECHEC" "0" "$(uh_verdicts "$BA_POST")"
check "COR-07 then COR-02 rollbacks apply, preflights zero ECHEC, no data changed" "0|0|0|0|$BR_STATE" \
  "$($DB -v ON_ERROR_STOP=1 -f "$BA_DOWN" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$BA_PRE")|$($DB -v ON_ERROR_STOP=1 -f "$BR_DOWN" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$BR_PRE")|$(uh_all)|$(br_media)|$(br_functions)"
check "COR-02 and COR-07 re-apply on existing families: zero ECHEC, no data and no other function changed" "0|0|0|0|$BR_STATE" \
  "$($DB -v ON_ERROR_STOP=1 -f "$BR_UP" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$BR_POST")|$($DB -v ON_ERROR_STOP=1 -f "$BA_UP" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$BA_POST")|$(uh_all)|$(br_media)|$(br_functions)"
