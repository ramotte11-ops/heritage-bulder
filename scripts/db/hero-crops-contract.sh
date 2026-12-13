# Sourced by test-local.sh (13-L2, Chef 13). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, q8_*, l1_published_tribute). Nothing
# here is a migration; nothing reaches a real Supabase project.
#
#   1. definition and effective privileges of the one function 13-L2 changes;
#   2. post-publication contract of hero.photo.cropsBySkin.epure and of the
#      zoom floors (Intemporel 0,85, Épure 0,86, ceiling 3), through the real
#      RPC commit_memorial_draft_edit_v1 under service_role;
#   3. the Épure crop reaches the public copy only by voluntary republication;
#   4. pre/postflight, conditional rollback, re-application.

L2_MIGRATION="20261215090000_chef13_l2_hero_crops_by_skin.sql"
L2_DOWN="$REPO_ROOT/supabase/rollbacks/${L2_MIGRATION%.sql}.down.sql"
L2_PRE="$REPO_ROOT/supabase/verifications/chef13_l2_preflight.sql"
L2_POST="$REPO_ROOT/supabase/verifications/chef13_l2_postflight.sql"
L2_FN="public.check_post_publication_content_v1(uuid,uuid,jsonb,jsonb,jsonb)"

echo "-- 13-L2.1 definition and privileges --"
check "13-L2 postflight: every row OK after the migration" "0" \
  "$($DB -t -A -f "$L2_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "13-L2 ACL: nobody but the owner may EXECUTE the check (unchanged from 11-D)" "f|f|f|f" \
  "$($DB -t -A -c "select has_function_privilege('anon','$L2_FN','execute') || '|' || has_function_privilege('authenticated','$L2_FN','execute') || '|' || has_function_privilege('service_role','$L2_FN','execute') || '|' || (select prosecdef from pg_proc where oid='$L2_FN'::regprocedure);" | sed 's/true/t/g; s/false/f/g')"

l2_edit() {
  # $1 memorial, $2 owner, $3 content (JSON) -> empty on success, else the error line
  local rev
  rev=$($DB -t -A -c "select revision from memorial_drafts where memorial_id='$1';")
  $DB -t -A -c "begin; set local role service_role;
    select revision from public.commit_memorial_draft_edit_v1('$1','$2',$rev,(select status from public.memorials where id='$1'),
      (select first_published_at from public.memorials where id='$1'),'$3'::jsonb,'content.saved',array['content.hero.photo.crop']);
    commit;" 2>&1 >/dev/null | grep -m1 'ERROR' || true
}

l2_photo() {
  # $1 displayName, $2 mediaId, $3 crop JSON, $4 extra photo members (may be empty)
  echo "{\"hero\":{\"displayName\":\"$1\",\"photo\":{\"mediaId\":\"$2\",\"crop\":$3$4}},\"guidedFlow\":{\"T08\":{\"status\":\"completed\"}}}"
}

echo "-- 13-L2.2 post-publication contract --"
L2_T=$(l1_published_tribute l2-crops e0e000000d01 intemporel light complet)
L2_OWNER=$(echo "$L2_T" | cut -d'|' -f1); L2_MEM=$(echo "$L2_T" | cut -d'|' -f3)
L2_HERO=$($DB -t -A -c "select content #>> '{hero,photo,mediaId}' from memorial_drafts where memorial_id='$L2_MEM';")
L2_NEUTRAL='{"focalX":0.5,"focalY":0.5,"zoom":1}'

check "13-L2 an Épure crop (zoom 0,86) is accepted after publication" "" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalX":0.5,"focalY":0,"zoom":0.86}}')")"
check "13-L2 the stored draft keeps it exactly" '{"epure": {"zoom": 0.86, "focalX": 0.5, "focalY": 0}}' \
  "$($DB -t -A -c "select content #> '{hero,photo,cropsBySkin}' from memorial_drafts where memorial_id='$L2_MEM';")"
check "13-L2 Épure below its floor (0,85) is refused" "1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalX":0.5,"focalY":0,"zoom":0.85}}')" | grep -c 'invalid photo crop' || true)"
check "13-L2 Intemporel at its floor (0,85) is accepted" "" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" '{"focalX":0.5,"focalY":0.5,"zoom":0.85}' ',"cropsBySkin":{"epure":{"focalX":0.5,"focalY":0,"zoom":3}}')")"
check "13-L2 Intemporel below its floor (0,84) is refused (was accepted: zoom > 0)" "1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" '{"focalX":0.5,"focalY":0.5,"zoom":0.84}' '')" | grep -c 'invalid photo crop' || true)"
check "13-L2 a zoom above the ceiling (3,01) is refused, Intemporel and Épure" "1|1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" '{"focalX":0.5,"focalY":0.5,"zoom":3.01}' '')" | grep -c 'invalid photo crop' || true)|$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalX":0.5,"focalY":0,"zoom":3.01}}')" | grep -c 'invalid photo crop' || true)"
check "13-L2 an unknown collection key, a null and a non-object cropsBySkin are refused" "1|1|1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"intemporel":{"focalX":0.5,"focalY":0.5,"zoom":1}}')" | grep -c 'invalid photo crop' || true)|$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":null')" | grep -c 'invalid photo crop' || true)|$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":[1]')" | grep -c 'invalid photo crop' || true)"
check "13-L2 a malformed Épure crop is refused (focal out of range, string zoom, missing focal)" "1|1|1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalX":1.5,"focalY":0,"zoom":1}}')" | grep -c 'invalid photo crop' || true)|$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalX":0.5,"focalY":0,"zoom":"1"}}')" | grep -c 'invalid photo crop' || true)|$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalY":0,"zoom":1}}')" | grep -c 'invalid photo crop' || true)"
check "13-L2 any other photo key stays refused (11-D unchanged)" "1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"url":"https://example.test/x.jpg"')" | grep -c 'main photo unavailable' || true)"
check "13-L2 the Hero's other fields stay locked after publication" "1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-renamed "$L2_HERO" "$L2_NEUTRAL" '')" | grep -c 'protected field' || true)"
check "13-L2 a foreign or unready media stays refused with an Épure crop" "1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$($DB -t -A -c "select gen_random_uuid();")" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalX":0.5,"focalY":0,"zoom":1}}')" | grep -c 'main photo unavailable' || true)"
check "13-L2 refusals changed nothing: the draft still holds the last accepted crops" '{"crop": {"zoom": 0.85, "focalX": 0.5, "focalY": 0.5}, "cropsBySkin": {"epure": {"zoom": 3, "focalX": 0.5, "focalY": 0}}}' \
  "$($DB -t -A -c "select (content #> '{hero,photo}') - 'mediaId' from memorial_drafts where memorial_id='$L2_MEM';")"

# A historical published tribute (no cropsBySkin, crop zoom 1) whose photo is
# not touched is never re-judged: an unrelated edit still passes.
L2_H=$(l1_published_tribute l2-historic e0e000000d02 intemporel light complet)
L2_H_OWNER=$(echo "$L2_H" | cut -d'|' -f1); L2_H_MEM=$(echo "$L2_H" | cut -d'|' -f3)
check "13-L2 a historical tribute keeps saving unrelated edits (photo untouched, no cropsBySkin)" "" \
  "$(l2_edit "$L2_H_MEM" "$L2_H_OWNER" "$($DB -t -A -c "select (content || '{\"personWords\":{\"text\":\"Souvenir\"}}')::text from memorial_drafts where memorial_id='$L2_H_MEM';")")"

echo "-- 13-L2.3 public copy only by voluntary republication --"
check "13-L2 before republication the public copy has no Épure crop" "f" \
  "$($DB -t -A -c "select (content #> '{hero,photo}') ? 'cropsBySkin' from memorial_published_snapshots where memorial_id='$L2_MEM';" | sed 's/true/t/; s/false/f/')"
L2_BASIS=$(svc "select read_memorial_republication_v1('$L2_MEM','$L2_OWNER');")
L2_DRAFT=$($DB -t -A -c "select content::text from memorial_drafts where memorial_id='$L2_MEM';")
check "13-L2 republication carries the Épure crop into the public copy" "" \
  "$($DB -t -A -c "begin; set local role service_role; select commit_memorial_republication_v1('$L2_MEM','$L2_OWNER','$L2_BASIS'::jsonb,'$L2_DRAFT'::jsonb,'{}'::jsonb); commit;" 2>&1 >/dev/null | grep -m1 ERROR || true)"
check "13-L2 the public copy now holds exactly the draft's crops" "t" \
  "$($DB -t -A -c "select (s.content #> '{hero,photo}') = (d.content #> '{hero,photo}') from memorial_published_snapshots s join memorial_drafts d using (memorial_id) where memorial_id='$L2_MEM';" | sed 's/true/t/; s/false/f/')"

echo "-- 13-L2.4 rollback and re-application --"
check "13-L2 rollback is refused while an Épure crop is stored, and changes nothing" "1|84ad6b6d3843f796997c5f01e6609447" \
  "$($DB -f "$L2_DOWN" 2>&1 | grep -c '13-L2 rollback refused' || true)|$($DB -t -A -c "select md5(prosrc) from pg_proc where oid='$L2_FN'::regprocedure;")"
# Disposable cluster only: remove the Épure crops so the rollback may proceed.
$DB -c "set session_replication_role=replica;
  update memorial_drafts set content = content #- '{hero,photo,cropsBySkin}' where content #> '{hero,photo}' ? 'cropsBySkin';
  update memorial_published_snapshots set content = content #- '{hero,photo,cropsBySkin}' where content #> '{hero,photo}' ? 'cropsBySkin';" >/dev/null
check "13-L2 rollback restores the 11-D body byte for byte and its privileges; the preflight then passes" "0|ec88e4ac776afc29385bfff969930c1e|f|0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$L2_DOWN" >/dev/null 2>&1; echo $?)|$($DB -t -A -c "select md5(prosrc) from pg_proc where oid='$L2_FN'::regprocedure;")|$($DB -t -A -c "select has_function_privilege('service_role','$L2_FN','execute');" | sed 's/true/t/; s/false/f/')|$($DB -t -A -f "$L2_PRE" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
check "13-L2 after rollback the 11-D rule is back (cropsBySkin refused)" "1" \
  "$(l2_edit "$L2_MEM" "$L2_OWNER" "$(l2_photo l2-crops "$L2_HERO" "$L2_NEUTRAL" ',"cropsBySkin":{"epure":{"focalX":0.5,"focalY":0,"zoom":1}}')" | grep -c 'main photo unavailable' || true)"
check "13-L2 re-application succeeds and the postflight passes again" "0|0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/$L2_MIGRATION" >/dev/null 2>&1; echo $?)|$($DB -t -A -f "$L2_POST" 2>&1 | grep -c 'ECHEC\|ERROR' || true)"
