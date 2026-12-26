# Sourced by test-local.sh (13-B.06, Chef 13-B). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, b2_*, uh_*). Nothing here is a
# migration; nothing reaches a real Supabase project.
B6_NAME="20261226140000_chef13_b06_life_story_limit"
B6_UP="$MIGRATIONS_DIR/$B6_NAME.sql"
B6_DOWN="$REPO_ROOT/supabase/rollbacks/$B6_NAME.down.sql"
B6_PRE="$REPO_ROOT/supabase/verifications/chef13_b06_preflight.sql"
B6_POST="$REPO_ROOT/supabase/verifications/chef13_b06_postflight.sql"
B6_GUARD="memorial_drafts_zz_guard_life_story_length"

# Accents, apostrophes, line breaks, an astral emoji (one code point, two UTF-16 units).
b6_text() { echo "rpad('', $1, 'L’été, « ça » brillait' || chr(10) || chr(10) || '🌿 œuvre')"; }
b6_content() {
  # $1 memorial, $2-4 lengths of the three chapters -> the draft content as SQL
  echo "(select content || jsonb_build_object('personWords', jsonb_build_object('text', $(b6_text "$2")), 'lovedThings', jsonb_build_object('text', $(b6_text "$3")), 'legacy', jsonb_build_object('text', $(b6_text "$4"))) from memorial_drafts where memorial_id='$1')"
}
b6_save() {
  # the Builder's own write: the content is sent, service_role reads no draft
  local c; c=$($DB -t -A -c "select quote_literal($(b6_content "$1" "$3" "$4" "$5"));")
  local s; s=$($DB -t -A -c "select quote_literal(status) || ',' || coalesce(quote_literal(first_published_at),'null') from memorials where id='$1';")
  echo "select revision from commit_memorial_draft_edit_v1('$1','$2',$(uh_rev "$1"),$s,$c,'content.saved',array['content.personWords.text']);"
}
b6_lengths() { $DB -t -A -c "select concat_ws('|', char_length($1 #>> '{personWords,text}'), char_length($1 #>> '{lovedThings,text}'), char_length($1 #>> '{legacy,text}'), md5(($1 #>> '{personWords,text}') || ($1 #>> '{lovedThings,text}') || ($1 #>> '{legacy,text}'))) from $2;"; }
B6_WHOLE="3000|3000|3000|$($DB -t -A -c "select md5(repeat($(b6_text 3000), 3));")"

echo "-- 13-B.06.1 three chapters of 3 000 characters: saved, published, republished whole --"
IFS='|' read -r B6_O _ B6_M <<<"$(b2_draft b6-family)"
for n in 0 1 239 240 241 740 2999; do
  check "13-B.06: a chapter of $n characters is saved whole" "$n" \
    "$(svc "$(b6_save "$B6_M" "$B6_O" "$n" 10 10)" >/dev/null; $DB -t -A -c "select char_length(content #>> '{personWords,text}') from memorial_drafts where memorial_id='$B6_M';")"
done
svc "$(b6_save "$B6_M" "$B6_O" 3000 3000 3000)" >/dev/null
check "13-B.06: 9 000 characters saved, identical" "$B6_WHOLE" "$(b6_lengths content "memorial_drafts where memorial_id='$B6_M'")"
B6_REV=$(uh_rev "$B6_M")
svc_expect_error "13-B.06: 3 001 characters refused (first chapter)" "$(b6_save "$B6_M" "$B6_O" 3001 3000 3000)" "life story chapter too long"
svc_expect_error "13-B.06: 3 001 characters refused (second chapter)" "$(b6_save "$B6_M" "$B6_O" 3000 3001 3000)" "life story chapter too long"
svc_expect_error "13-B.06: 3 001 characters refused (third chapter)" "$(b6_save "$B6_M" "$B6_O" 3000 3000 3001)" "life story chapter too long"
check "13-B.06: the error is HD418; the refusals changed nothing" "HD418|$B6_REV|$B6_WHOLE" \
  "$($DB -v VERBOSITY=verbose -c "update memorial_drafts set content=$(b6_content "$B6_M" 3001 1 1) where memorial_id='$B6_M';" 2>&1 | grep -o 'HD418' | head -1)|$(uh_rev "$B6_M")|$(b6_lengths content "memorial_drafts where memorial_id='$B6_M'")"
B6_SLUG=$(svc "$(b2_publish "$B6_M" "$B6_O" avis null)"); B6_SLUG=${B6_SLUG#*|}
check "13-B.06: a tribute with 9 000 characters is published" "published" "$($DB -t -A -c "select status from memorials where id='$B6_M';")"
b6_republish() {
  local content; content=$($DB -t -A -c "select quote_literal(content) from memorial_drafts where memorial_id='$B6_M';" )
  svc "select commit_memorial_republication_v1('$B6_M','$B6_O',read_memorial_republication_v1('$B6_M','$B6_O'),$content,'{}');" >/dev/null
}
check "13-B.06: the public snapshot holds the 9 000 characters, identical" "$B6_WHOLE" "$(b6_lengths content "memorial_published_snapshots where memorial_id='$B6_M'")"
svc "$(b6_save "$B6_M" "$B6_O" 740 3000 12)" >/dev/null
check "13-B.06: modified after publication: private until the republication" "$B6_WHOLE" "$(b6_lengths content "memorial_published_snapshots where memorial_id='$B6_M'")"
b6_republish
check "13-B.06: republished" "740|3000|12" "$(b6_lengths content "memorial_published_snapshots where memorial_id='$B6_M'" | cut -d'|' -f1-3)"

echo "-- 13-B.06.2 texts written before the limit --"
IFS='|' read -r B6_O2 _ B6_M2 <<<"$(b2_draft b6-before)"
$DB -c "alter table memorial_drafts disable trigger $B6_GUARD; update memorial_drafts set content=$(b6_content "$B6_M2" 4200 10 10) where memorial_id='$B6_M2'; alter table memorial_drafts enable trigger $B6_GUARD;" >/dev/null
svc "$(b6_save "$B6_M2" "$B6_O2" 4200 900 10)" >/dev/null
check "13-B.06: a longer text written before stays whole when another chapter is saved" "4200|900|10" "$(b6_lengths content "memorial_drafts where memorial_id='$B6_M2'" | cut -d'|' -f1-3)"
svc_expect_error "13-B.06: it cannot grow" "$(b6_save "$B6_M2" "$B6_O2" 4201 900 10)" "life story chapter too long"
svc "$(b6_save "$B6_M2" "$B6_O2" 3900 900 10)" >/dev/null
check "13-B.06: it may be shortened step by step" "3900" "$(b6_lengths content "memorial_drafts where memorial_id='$B6_M2'" | cut -d'|' -f1)"
svc "$(b2_publish "$B6_M2" "$B6_O2" avis null)" >/dev/null
check "13-B.06: it does not prevent the publication" "published" "$($DB -t -A -c "select status from memorials where id='$B6_M2';")"

echo "-- 13-B.06.3 migration, rollback, verifications --"
b6_functions() { $DB -t -A -c "select md5(string_agg(pg_get_functiondef(p.oid) || coalesce(p.proacl::text,''), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proname <> 'guard_life_story_length_v1';"; }
B6_STATE="$(uh_all)|$(b6_functions)"
check "13-B.06 postflight: zero ECHEC" "0" "$(uh_verdicts "$B6_POST")"
check "13-B.06 rollback applies, preflight zero ECHEC" "0|0" "$($DB -v ON_ERROR_STOP=1 -f "$B6_DOWN" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$B6_PRE")"
check "13-B.06 re-applies: zero ECHEC, no data and no other function changed" "0|0|$B6_STATE" \
  "$($DB -v ON_ERROR_STOP=1 -f "$B6_UP" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$B6_POST")|$(uh_all)|$(b6_functions)"
