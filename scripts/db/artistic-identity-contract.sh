# Sourced by test-local.sh (13-B.02, Chef 13-B). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, q8_*, l1_*, l4_draft). Nothing here is a
# migration; nothing reaches a real Supabase project.
B2_NAME="20261226120000_chef13_b02_artistic_identity"
B2_UP="$MIGRATIONS_DIR/$B2_NAME.sql"
B2_DOWN="$REPO_ROOT/supabase/rollbacks/$B2_NAME.down.sql"
B2_PRE="$REPO_ROOT/supabase/verifications/chef13_b02_preflight.sql"
B2_POST="$REPO_ROOT/supabase/verifications/chef13_b02_postflight.sql"

b2_lit() { if [ "$1" = null ]; then echo null; else echo "'$1'"; fi; }
b2_choose() {
  # $1 memorial, $2 owner, $3-5 expected skin universe variant, $6-8 new skin universe variant ("null" = NULL)
  local s; s=$($DB -t -A -c "select quote_literal(status) || ',' || coalesce(quote_literal(first_published_at),'null') from memorials where id='$1';")
  echo "select commit_memorial_artistic_identity_v1('$1','$2',$s,'$3',$(b2_lit "$4"),'$5','$6',$(b2_lit "$7"),'$8');"
}
b2_private() { $DB -t -A -c "select skin_id || '/' || coalesce(artistic_universe,'-') || '/' || skin_variant from memorials where id='$1';"; }
b2_public() { svc "select skin || '/' || coalesce(artistic_universe,'-') || '/' || skin_variant from read_public_memorial_v1('$1');"; }
b2_rest() {
  # Everything but the artistic choice: contents, crops, rights, dates, media, entitlement.
  $DB -t -A -c "select md5((to_jsonb(m) - array['skin_id','artistic_universe','skin_variant','updated_at'])::text || (select to_jsonb(d)::text from memorial_drafts d where d.memorial_id=m.id) || (select to_jsonb(e)::text from entitlements e where e.id=m.entitlement_id) || coalesce((select jsonb_agg(to_jsonb(x) order by x.id)::text from media x where x.memorial_id=m.id),'')) from memorials m where m.id='$1';"
}
b2_snapshot() { $DB -t -A -c "select md5(to_jsonb(s)::text) from memorial_published_snapshots s where s.memorial_id='$1';"; }
b2_publish() {
  # $1 memorial, $2 owner, $3 level, $4 expected universe -> v5, first publication from the preview
  $DB -t -A -c "select format('select outcome || ''|'' || slug from commit_memorial_publication_v5(%L,%L,%s,%L,%L,%L,null,%L,%L,%L,', m.id, m.owner_id, d.revision, m.language, m.skin_id, m.skin_variant, '$3', d.content, d.content) from memorials m join memorial_drafts d on d.memorial_id=m.id where m.id='$1';" | sed "s/,\$/,$(b2_lit "$4"));/"
}
b2_draft() {
  # $1 label -> "owner|auth|memorial": an anchored free draft, ready to be published, Épure crop included
  local owner auth mem hero
  owner=$(q8_owner "$1"); auth=$($DB -t -A -c "select auth_user_id from owners where id='$owner';")
  svc "select record_owner_email_verification_v1('$auth','$1@example.test','email_otp');" >/dev/null
  mem=$(q8_draft "$owner"); q8_anchor "$mem" "$owner" >/dev/null
  hero=$($DB -t -A -c "select gen_random_uuid();")
  $DB -c "insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,created_at)
    values ('$hero','$mem','$owner','$mem/$hero/original.webp','photo','hero','ready','image/webp',100,now()-interval '1 day');
    update memorials set language='fr' where id='$mem';
    update memorial_drafts set content='{\"hero\":{\"displayName\":\"$1\",\"shortPhrase\":\"Toujours là\",\"photo\":{\"mediaId\":\"$hero\",\"crop\":{\"focalX\":0.4,\"focalY\":0.3,\"zoom\":1.2},\"cropsBySkin\":{\"epure\":{\"focalX\":0.5,\"focalY\":0.6,\"zoom\":1}}}},\"guidedFlow\":{\"T08\":{\"status\":\"completed\"}}}' where memorial_id='$mem';" >/dev/null
  echo "$owner|$auth|$mem"
}

echo "-- 13-B.02.1 privileges --"
for fn in \
  "commit_memorial_artistic_identity_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text)" \
  "begin_guest_draft_transfer_v3(uuid,text,bigint,text,text,text,text)" \
  "commit_memorial_publication_v5(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb,text)" \
  "read_public_memorial_v1(text)" "read_memorial_republication_v1(uuid,uuid)" \
  "commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)"; do
  check "13-B.02 ACL: $fn: service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
    "$($DB -t -A -c "select has_function_privilege('anon',oid,'execute') || '|' || has_function_privilege('authenticated',oid,'execute') || '|' || has_function_privilege('service_role',oid,'execute') || '|' || prosecdef || '|' || (proconfig = array['search_path=\"\"']) from pg_proc where oid='public.$fn'::regprocedure;")"
done
check "13-B.02 ACL: the two trigger functions are executable by no role" "false" \
  "$($DB -t -A -c "select bool_or(has_function_privilege(r,p.oid,'execute')) from pg_proc p, unnest(array['anon','authenticated','service_role']) r where p.proname in ('seed_published_artistic_universe_v1','forget_artistic_universe_v1');" | sed 's/^f$/false/')"
check "13-B.02 ACL: no role writes the universe outside the RPC" "false" \
  "$($DB -t -A -c "select bool_or(has_column_privilege(r,'public.memorials','artistic_universe','UPDATE') or has_table_privilege(r,'public.memorial_published_snapshots','UPDATE')) from unnest(array['anon','authenticated']) r;" | sed 's/^f$/false/')"

echo "-- 13-B.02.2 choice, preview, first publication --"
IFS='|' read -r B2_O B2_A B2_M <<<"$(b2_draft b2-family)"
B2_REST=$(b2_rest "$B2_M")
check "13-B.02: a new draft is universal" "intemporel/-/light" "$(b2_private "$B2_M")"
svc "$(b2_choose "$B2_M" "$B2_O" intemporel null light epure musulman light)" >/dev/null
check "13-B.02: the identity is stored; contents, crops, rights, dates, media and entitlement are byte-identical" "epure/musulman/light|$B2_REST" \
  "$(b2_private "$B2_M")|$(b2_rest "$B2_M")"
svc_expect_error "13-B.02: a stale confirmation (second tab) is refused" "$(b2_choose "$B2_M" "$B2_O" intemporel null light intemporel null dark)" "memorial configuration changed"
svc_expect_error "13-B.02: a stale universe alone is refused" "$(b2_choose "$B2_M" "$B2_O" epure null light epure juif light)" "memorial configuration changed"
svc_expect_error "13-B.02: another family is refused" "$(b2_choose "$B2_M" "$(q8_owner b2-intruder)" epure musulman light epure null light)" "memorial edit refused"
svc_expect_error "13-B.02: an unknown universe is refused" "$(b2_choose "$B2_M" "$B2_O" epure musulman light epure inconnu light)" "artistic identity not allowed"
svc_expect_error "13-B.02: 'universel' is never stored as a value" "$(b2_choose "$B2_M" "$B2_O" epure musulman light epure universel light)" "artistic identity not allowed"
svc_expect_error "13-B.02: a historical cultural skin is not an identity" "$(b2_choose "$B2_M" "$B2_O" epure musulman light musulman null light)" "artistic identity not allowed"
check "13-B.02: the refusals changed nothing" "epure/musulman/light|$B2_REST" "$(b2_private "$B2_M")|$(b2_rest "$B2_M")"
svc_expect_error "13-B.02: publishing with another universe than the previewed one is refused" "$(b2_publish "$B2_M" "$B2_O" avis null)" "memorial lifecycle changed"
check "13-B.02: ... and nothing was published" "draft|0" "$($DB -t -A -c "select status || '|' || (select count(*) from memorial_published_snapshots where memorial_id='$B2_M') from memorials where id='$B2_M';")"
B2_PUB=$(svc "$(b2_publish "$B2_M" "$B2_O" avis musulman)"); B2_SLUG=${B2_PUB#*|}
check "13-B.02: free tribute published; the public page reads the identity from the snapshot" "published|epure/musulman/light" "${B2_PUB%%|*}|$(b2_public "$B2_SLUG")"
check "13-B.02: a double click proves the same publication" "already_published|$B2_SLUG" "$(svc "$(b2_publish "$B2_M" "$B2_O" avis musulman | sed "s/,null,'avis'/,'$B2_SLUG','avis'/")")"
check "13-B.02: offerings stay open on a cultural identity" "recorded" "$(svc "select outcome from record_symbolic_offering_v1('$B2_SLUG','bougie',gen_random_uuid());")"

echo "-- 13-B.02.3 private change, withdrawal, republication, Premium --"
B2_SNAP=$(b2_snapshot "$B2_M"); B2_REST=$(b2_rest "$B2_M")
B2_STALE=$(svc "select read_memorial_republication_v1('$B2_M','$B2_O');")
B2_CONTENT=$($DB -t -A -c "select content from memorial_published_snapshots where memorial_id='$B2_M';")
svc "$(b2_choose "$B2_M" "$B2_O" epure musulman light intemporel musulman dark)" >/dev/null
check "13-B.02: after publication the choice is private: snapshot and public page intact, one audit row" "intemporel/musulman/dark|epure/musulman/light|$B2_SNAP|$B2_REST|1" \
  "$(b2_private "$B2_M")|$(b2_public "$B2_SLUG")|$(b2_snapshot "$B2_M")|$(b2_rest "$B2_M")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$B2_M' and operation='configuration.artistic_identity';")"
svc "$(b2_choose "$B2_M" "$B2_O" intemporel musulman dark intemporel musulman dark)" >/dev/null
check "13-B.02: confirming the stored identity writes nothing" "1" \
  "$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$B2_M' and operation='configuration.artistic_identity';")"
svc_expect_error "13-B.02: a republication prepared before the change is refused" "select commit_memorial_republication_v1('$B2_M','$B2_O','$B2_STALE','$B2_CONTENT','{}');" "memorial republication changed"
B2_REV=$($DB -t -A -c "select publication_visibility_revision from memorials where id='$B2_M';")
check "13-B.02: withdrawn, then back online with the published identity" "confirmed||confirmed|epure/musulman/light" \
  "$(svc "select set_memorial_withdrawal_v1('$B2_M','$B2_O','$B2_A',true,$B2_REV);")|$(b2_public "$B2_SLUG")|$(svc "select set_memorial_withdrawal_v1('$B2_M','$B2_O','$B2_A',false,$((B2_REV + 1)));")|$(b2_public "$B2_SLUG")"
check "13-B.02: the Premium conversion keeps both identities" "upgraded|intemporel/musulman/dark|epure/musulman/light" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$B2_M','$B2_O','direct_payment','b2-upgrade');")|$(b2_private "$B2_M")|$(b2_public "$B2_SLUG")"
svc "select commit_memorial_republication_v1('$B2_M','$B2_O',read_memorial_republication_v1('$B2_M','$B2_O'),'$B2_CONTENT','{}');" >/dev/null
check "13-B.02: the republication alone publishes the new identity; published content identical" "intemporel/musulman/dark|t" \
  "$(b2_public "$B2_SLUG")|$($DB -t -A -c "select content = '$B2_CONTENT'::jsonb from memorial_published_snapshots where memorial_id='$B2_M';")"
svc_expect_error "13-B.02: republishing again is already current" "select commit_memorial_republication_v1('$B2_M','$B2_O',read_memorial_republication_v1('$B2_M','$B2_O'),'$B2_CONTENT','{}');" "memorial already current"
svc "$(b2_choose "$B2_M" "$B2_O" intemporel musulman dark intemporel null dark)" >/dev/null
svc "select commit_memorial_republication_v1('$B2_M','$B2_O',read_memorial_republication_v1('$B2_M','$B2_O'),'$B2_CONTENT','{}');" >/dev/null
check "13-B.02: a change of universe alone is publishable, back to universal" "intemporel/-/dark" "$(b2_public "$B2_SLUG")"
B2_T=$(l1_published_tribute b2-complete e0e000000f01 intemporel light complet)
IFS='|' read -r B2_CO _ B2_CM _ <<<"$B2_T"
svc "$(b2_choose "$B2_CM" "$B2_CO" intemporel null light epure musulman light)" >/dev/null
check "13-B.02: a complete tribute has exactly the same choice" "epure/musulman/light|intemporel/-/light" "$(b2_private "$B2_CM")|$(b2_public e0e000000f01)"

echo "-- 13-B.02.4 race, guest draft, historical offer, deletion --"
PGAPPNAME=b2-pick $DB -t -A -c "begin; set local role service_role; $(b2_choose "$B2_CM" "$B2_CO" epure musulman light intemporel musulman dark) select pg_sleep(2); commit;" >/dev/null 2>&1 &
B2_PID=$!
l1_wait "application_name='b2-pick' and wait_event='PgSleep'" 1
svc_expect_error "13-B.02 race: the second of two simultaneous confirmations waits, then is refused" \
  "$(b2_choose "$B2_CM" "$B2_CO" epure musulman light epure null light)" "memorial configuration changed"
wait "$B2_PID"
B2_GO=$(q8_owner b2-guest); B2_KEY=$($DB -t -A -c "select gen_random_uuid();")
B2_GM=$(svc "select memorial_id from begin_guest_draft_transfer_v3('$B2_GO','$B2_KEY',0,'light','fr','epure','musulman');")
check "13-B.02: a guest draft keeps its identity when it becomes durable" "epure/musulman/light" "$(b2_private "$B2_GM")"
svc "$(b2_choose "$B2_GM" "$B2_GO" epure musulman light epure null light)" >/dev/null
check "13-B.02: resuming the transfer never overwrites a later choice" "resumed|epure/-/light" \
  "$(svc "select outcome from begin_guest_draft_transfer_v3('$B2_GO','$B2_KEY',0,'light','fr','epure','musulman');")|$(b2_private "$B2_GM")"
B2_GM2=$(svc "select memorial_id from begin_guest_draft_transfer_v3('$(q8_owner b2-guest-plain)',gen_random_uuid()::text,0,'dark','fr',null,null);")
check "13-B.02: a guest draft without a choice is universal, as before" "intemporel/-/dark" "$(b2_private "$B2_GM2")"
svc_expect_error "13-B.02: an unknown guest universe creates nothing" "select * from begin_guest_draft_transfer_v3('$(q8_owner b2-guest-bad)',gen_random_uuid()::text,0,'light','fr','epure','inconnu');" "invalid guest draft transfer request"
B2_HO=$(q8_owner b2-historic)
B2_HE=$($DB -t -A -c "insert into entitlements (access_level,source,offer_id) values ('complet','direct','musulman') returning id;")
B2_HM=$(svc "select memorial_id from redeem_entitlement('$B2_HE','$B2_HO','person','musulman','light');")
svc_expect_error "13-B.02: a historical cultural tribute cannot enter the catalogue" "$(b2_choose "$B2_HM" "$B2_HO" musulman null light epure musulman light)" "artistic identity not allowed"
check "13-B.02: ... its historical identifier is kept" "musulman/-/light" "$(b2_private "$B2_HM")"
IFS='|' read -r B2_DO B2_DA B2_DM <<<"$(b2_draft b2-delete)"
svc "$(b2_choose "$B2_DM" "$B2_DO" intemporel null light epure musulman light)" >/dev/null
B2_INTENT=$(svc "select owner_memorial_deletion_v1('$B2_DM','$B2_DO','$B2_DA','open','draft')->>'intent';")
check "13-B.02: a permanent deletion forgets the universe" "closed|epure/-/light" \
  "$(svc "select confirm_memorial_deletion_fixture('$B2_DM','$B2_DO','$B2_DA','draft','$B2_INTENT')->>'outcome';")|$(b2_private "$B2_DM")"

echo "-- 13-B.02.5 historical base, rollback --"
B2_MAIN_DB="$DB"
$PSQL -d postgres -c "create database heritage_b2_upgrade template $STANDINS_DB;" >/dev/null
DB="$PSQL -d heritage_b2_upgrade"
for f in "$MIGRATIONS_DIR"/*.sql; do
  [ "$f" = "$B2_UP" ] && break
  $DB -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1
done
b2_all() { $DB -t -A -c "select md5(coalesce((select jsonb_agg(to_jsonb(m) - 'artistic_universe' order by m.id)::text from memorials m),'') || coalesce((select jsonb_agg(to_jsonb(s) - 'artistic_universe' order by s.memorial_id)::text from memorial_published_snapshots s),'') || (select jsonb_agg(to_jsonb(d) order by d.memorial_id)::text from memorial_drafts d) || (select jsonb_agg(to_jsonb(e) order by e.id)::text from entitlements e));"; }
l1_published_tribute b2-h1 e0e000000f11 intemporel light complet >/dev/null
l1_published_tribute b2-h2 e0e000000f12 intemporel dark free >/dev/null
l1_published_tribute b2-h3 e0e000000f13 epure light free >/dev/null
B2_W=$(l1_published_tribute b2-h4 e0e000000f14 intemporel dark complet)
IFS='|' read -r B2_WO B2_WA B2_WM _ <<<"$B2_W"
svc "select set_memorial_withdrawal_v1('$B2_WM','$B2_WO','$B2_WA',true,0);" >/dev/null
q8_draft "$(q8_owner b2-h5)" >/dev/null
for skin in musulman juif hindou; do
  B2_E=$($DB -t -A -c "insert into entitlements (access_level,source,offer_id) values ('complet','direct','$skin') returning id;")
  svc "select memorial_id from redeem_entitlement('$B2_E','$(q8_owner "b2-h-$skin")','person','$skin','light');" >/dev/null
done
B2_X=$(l1_published_tribute b2-h6 e0e000000f16 epure dark complet | cut -d'|' -f3)
$DB -c "set session_replication_role=replica; update memorials set status='archived', permanently_deleted_at=now() where id='$B2_X';" >/dev/null
B2_READ="select md5(string_agg(to_jsonb(r)::text, '' order by r.slug)) from (select v, x.* from unnest(array['e0e000000f11','e0e000000f12','e0e000000f13']) v, lateral (select memorial_id,slug,skin,skin_variant,language,access_level,first_published_at,published_at,content,media from read_public_memorial_v1(v)) x) r;"
B2_BEFORE="$(b2_all)|$(svc "$B2_READ")"
check "13-B.02 preflight on the historical base: zero ECHEC" "0" "$($DB -t -A -f "$B2_PRE" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "13-B.02 migration applies" "0" "$($DB -v ON_ERROR_STOP=1 -f "$B2_UP" >/dev/null 2>&1; echo $?)"
check "13-B.02 postflight: zero ECHEC" "0" "$($DB -t -A -f "$B2_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "13-B.02 history: nine tributes (published, withdrawn, draft, three cultural offers, deleted) and their public pages byte-identical, none given a universe" "9|0|$B2_BEFORE" \
  "$($DB -t -A -c "select count(*) || '|' || count(artistic_universe) from memorials;")|$(b2_all)|$(svc "$B2_READ")"
B2_L1_TRY=$($DB -v ON_ERROR_STOP=1 -f "$REPO_ROOT/supabase/rollbacks/20261214090000_chef13_l1_epure_collection_foundation.down.sql" >/dev/null 2>&1; echo $?)
check "13-B.02 order: the older 13-L1 rollback cannot run underneath, and changes nothing" "refused|0|$B2_BEFORE" \
  "$([ "$B2_L1_TRY" -ne 0 ] && echo refused)|$($DB -t -A -f "$B2_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)|$(b2_all)|$(svc "$B2_READ")"
check "13-B.02 compatibility: the previous code's transfer v2 and publication v2 still work on the migrated base" "intemporel/-/light" \
  "$(l1_published_tribute b2-old-code e0e000000f17 intemporel light free >/dev/null; b2_public e0e000000f17)"
check "13-B.02 rollback applies while no universe is stored, back to the exact previous state (preflight zero ECHEC)" "0|0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$B2_DOWN" >/dev/null 2>&1; echo $?)|$($DB -t -A -f "$B2_PRE" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "13-B.02 re-applies after its rollback" "0|0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$B2_UP" >/dev/null 2>&1; echo $?)|$($DB -t -A -f "$B2_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
$DB -c "update memorials set artistic_universe='musulman' where slug='e0e000000f11';" >/dev/null
check "13-B.02 rollback is refused once a universe is stored, and changes nothing" "1|intemporel/musulman/light" \
  "$($DB -v ON_ERROR_STOP=1 -f "$B2_DOWN" 2>&1 | grep -c '13-B.02 rollback refused' || true)|$($DB -t -A -c "select skin_id || '/' || artistic_universe || '/' || skin_variant from memorials where slug='e0e000000f11';")"
DB="$B2_MAIN_DB"
$PSQL -d postgres -c "drop database heritage_b2_upgrade;" >/dev/null
