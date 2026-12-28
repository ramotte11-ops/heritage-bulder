# Sourced by test-local.sh (13-B.10, Chef 13-B). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, b2_*, uh_*). Nothing here is a
# migration; nothing reaches a real Supabase project.
B10_NAME="20261227090000_chef13_b10_cultural_gestures"
B10_UP="$MIGRATIONS_DIR/$B10_NAME.sql"
B10_DOWN="$REPO_ROOT/supabase/rollbacks/$B10_NAME.down.sql"
B10_PRE="$REPO_ROOT/supabase/verifications/chef13_b10_preflight.sql"
B10_POST="$REPO_ROOT/supabase/verifications/chef13_b10_postflight.sql"

b10_deposit() { svc "select outcome from record_symbolic_offering_v1('$1','$2',${3:-gen_random_uuid()});"; }
b10_all() { local k out=""; for k in lys coeur bougie douaa pierre diya graine; do out+="$k=$(b10_deposit "$1" "$k") "; done; echo "${out% }"; }
b10_rows() { $DB -t -A -c "select coalesce(string_agg(kind || '=' || n, ' ' order by kind), '-') from (select kind, count(*) as n from symbolic_offerings where memorial_id='$1' group by kind) g;"; }
b10_print() { $DB -t -A -c "select coalesce(md5(string_agg(to_jsonb(o)::text, '' order by o.id)), '-') from symbolic_offerings o where memorial_id='$1';"; }
b10_counters() { $DB -t -A -c "select coalesce(max(hour_count || '/' || day_count), '0/0') from symbolic_offering_rate_limits where memorial_id='$1';"; }
b10_republish() {
  local c; c=$($DB -t -A -c "select quote_literal(content) from memorial_drafts where memorial_id='$1';")
  svc "select commit_memorial_republication_v1('$1','$2',read_memorial_republication_v1('$1','$2'),$c,'{}');" >/dev/null
}
b10_expected() {
  # $1 the universe's own gesture -> what each of the seven kinds must answer
  local k out=""
  for k in lys coeur bougie douaa pierre diya graine; do
    if [ "$k" = lys ] || [ "$k" = coeur ] || [ "$k" = "$1" ]; then out+="$k=recorded "; else out+="$k=refused "; fi
  done
  echo "${out% }"
}

echo "-- 13-B.10.1 the twelve identities: only their own three gestures --"
for pair in null:bougie chretien:bougie musulman:douaa juif:pierre indien:diya africain:graine; do
  for skin in intemporel epure; do
    u=${pair%%:*}; own=${pair##*:}
    IFS='|' read -r B10_O _ B10_M <<<"$(b2_draft "b10-$skin-$u")"
    if [ "$skin/$u" != intemporel/null ]; then svc "$(b2_choose "$B10_M" "$B10_O" intemporel null light "$skin" "$u" light)" >/dev/null; fi
    B10_S=$(svc "$(b2_publish "$B10_M" "$B10_O" avis "$u")"); B10_S=${B10_S#*|}
    check "13-B.10: $skin/$u accepts lys, coeur and $own, refuses the others" "$(b10_expected "$own")" "$(b10_all "$B10_S")"
    check "13-B.10: ... each stored under its own kind; refusals are never counted" "$(printf '%s\n' coeur "$own" lys | sort | sed 's/$/=1/' | paste -sd' ')|3/3" "$(b10_rows "$B10_M")|$(b10_counters "$B10_M")"
  done
done

echo "-- 13-B.10.2 one gesture, one row; the browser decides nothing --"
IFS='|' read -r B10_O B10_A B10_M <<<"$(b2_draft b10-family)"
svc "$(b2_choose "$B10_M" "$B10_O" intemporel null light epure indien light)" >/dev/null
B10_S=$(svc "$(b2_publish "$B10_M" "$B10_O" avis indien)"); B10_S=${B10_S#*|}
B10_K="'11111111-aaaa-4aaa-8aaa-000000000b10'"
check "13-B.10: a retry of the same gesture never counts twice" "recorded|duplicate|diya=1|1/1" "$(b10_deposit "$B10_S" diya "$B10_K")|$(b10_deposit "$B10_S" diya "$B10_K")|$(b10_rows "$B10_M")|$(b10_counters "$B10_M")"
for i in 1 2 3 4; do b10_deposit "$B10_S" diya "'22222222-aaaa-4aaa-8aaa-000000000b10'" >"$PGDATA_DIR/b10-$i" 2>/dev/null & B10_PIDS="${B10_PIDS:-} $!"; done
wait $B10_PIDS
check "13-B.10 race: four simultaneous clicks, one row" "duplicate duplicate duplicate recorded|diya=2|2/2" "$(cat "$PGDATA_DIR"/b10-[1-4] | sort | paste -sd' ')|$(b10_rows "$B10_M")|$(b10_counters "$B10_M")"
svc_expect_error "13-B.10: an unknown gesture is an invalid request" "select outcome from record_symbolic_offering_v1('$B10_S','encens',gen_random_uuid());" "invalid symbolic offering request"
check "13-B.10: neither the visitor nor the family calls the engine or the catalogue" "false" \
  "$($DB -t -A -c "select bool_or(has_function_privilege(r,f,'execute')) from unnest(array['anon','authenticated']) r, unnest(array['public.record_symbolic_offering_v1(text,text,uuid)','public.symbolic_gesture_offered_v1(text,text)']) f;" | sed 's/^f$/false/')"
check "13-B.10: a signature attaches to a cultural gesture" "signed|Rose" "$(svc "select outcome from sign_symbolic_offering_v1('$B10_S',$B10_K,'Rose');")|$($DB -t -A -c "select signature from symbolic_offerings where memorial_id='$B10_M' and idempotency_key=$B10_K;")"

echo "-- 13-B.10.3 a change of universe: private, then published; earlier gestures intact --"
B10_BEFORE=$(b10_print "$B10_M")
svc "$(b2_choose "$B10_M" "$B10_O" epure indien light intemporel africain light)" >/dev/null
check "13-B.10: while the change is private, the published universe rules" "refused|$B10_BEFORE" "$(b10_deposit "$B10_S" graine)|$(b10_print "$B10_M")"
b10_republish "$B10_M" "$B10_O"
check "13-B.10: once republished: the seed is offered, the diya no longer; nothing converted or lost" "intemporel/africain/light|$B10_BEFORE|refused|recorded|diya=2 graine=1" \
  "$(b2_public "$B10_S")|$(b10_print "$B10_M")|$(b10_deposit "$B10_S" diya)|$(b10_deposit "$B10_S" graine)|$(b10_rows "$B10_M")"
check "13-B.10: a gesture recorded just before the change stays acquired" "duplicate" "$(b10_deposit "$B10_S" diya "$B10_K")"
check "13-B.10: the family still reads every gesture" "diya,diya,graine" \
  "$($DB -t -A -c "begin; set local role authenticated; set local request.jwt.claims = '{\"sub\":\"$B10_A\",\"role\":\"authenticated\"}'; set local request.jwt.claim.sub = '$B10_A'; select string_agg(kind, ',' order by kind) from symbolic_offerings where memorial_id='$B10_M'; commit;" | grep -v '^\(BEGIN\|SET\|COMMIT\)$')"

echo "-- 13-B.10.4 withdrawal, back online, Premium, plafonds, deletion --"
B10_ROWS=$(b10_print "$B10_M"); B10_REV=$($DB -t -A -c "select publication_visibility_revision from memorials where id='$B10_M';")
svc "select set_memorial_withdrawal_v1('$B10_M','$B10_O','$B10_A',true,$B10_REV);" >/dev/null
check "13-B.10: withdrawn: refused, gestures kept" "refused|$B10_ROWS" "$(b10_deposit "$B10_S" graine)|$(b10_print "$B10_M")"
svc "select set_memorial_withdrawal_v1('$B10_M','$B10_O','$B10_A',false,$((B10_REV + 1)));" >/dev/null
check "13-B.10: back online: open again, gestures kept" "$B10_ROWS|recorded" "$(b10_print "$B10_M")|$(b10_deposit "$B10_S" graine)"
B10_ROWS=$(b10_print "$B10_M")
check "13-B.10: the Premium conversion changes neither the gestures nor the offer" "upgraded|$B10_ROWS|recorded|refused" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$B10_M','$B10_O','direct_payment','b10-upgrade');")|$(b10_print "$B10_M")|$(b10_deposit "$B10_S" graine)|$(b10_deposit "$B10_S" pierre)"
B10_ROWS=$(b10_rows "$B10_M")
$DB -c "update symbolic_offering_rate_limits set hour_count=(select max_per_hour from symbolic_offering_settings where id) where memorial_id='$B10_M';" >/dev/null
check "13-B.10: the hourly ceiling protects the new gestures too" "rate_limited|$B10_ROWS" "$(b10_deposit "$B10_S" graine)|$(b10_rows "$B10_M")"
IFS='|' read -r B10_DO B10_DA B10_DM <<<"$(b2_draft b10-delete)"
svc "$(b2_choose "$B10_DM" "$B10_DO" intemporel null light epure juif light)" >/dev/null
B10_DS=$(svc "$(b2_publish "$B10_DM" "$B10_DO" avis juif)"); B10_DS=${B10_DS#*|}
b10_deposit "$B10_DS" pierre >/dev/null; b10_deposit "$B10_DS" lys >/dev/null
# A published tribute is erased only after the family's e-mail proof (11-C).
b10_del() { echo "owner_memorial_deletion_v1('$B10_DM','$B10_DO','$B10_DA','$1','published',$2,'b10-delete@example.test'${3:+,$3})"; }
B10_INTENT="'$(svc "select $(b10_del open null)->>'intent';")'"
svc "select $(b10_del send "$B10_INTENT");" >/dev/null
B10_TRY=$(svc "select $(b10_del check "$B10_INTENT")->>'attempt';")
svc "select $(b10_del prove "$B10_INTENT" "$B10_TRY");" >/dev/null
check "13-B.10: a permanent deletion closes the tribute at once: no gesture is accepted any more" "lys=1 pierre=1|closed|refused" \
  "$(b10_rows "$B10_DM")|$(svc "select confirm_memorial_deletion_fixture('$B10_DM','$B10_DO','$B10_DA','published',$B10_INTENT,'b10-delete@example.test')->>'outcome';")|$(b10_deposit "$B10_DS" pierre)"
# The purge (11-E) then erases the rows, whatever their kind.
$DB -c "update memorial_deletion_queue set storage_check_after=clock_timestamp()-interval '1 second', next_attempt_at='2000-01-01' where memorial_id='$B10_DM';" >/dev/null
B10_CLAIM=$($DB -t -A -c "select concat_ws('|', q->>'memorial_id', q->>'claim', q->>'revision') from claim_memorial_deletion_purge_v1() q;")
IFS='|' read -r B10_QM B10_QC B10_QR <<<"$B10_CLAIM"
check "13-B.10: ... and its purge erases cultural gestures like the others" "$B10_DM|t|-" \
  "$B10_QM|$($DB -t -A -c "select finish_memorial_deletion_purge_v1('$B10_DM','$B10_QC',$B10_QR,'finished');")|$(b10_rows "$B10_DM")"

echo "-- 13-B.10.5 rollback, re-application, verifications --"
check "13-B.10 postflight: zero ECHEC" "0" "$(uh_verdicts "$B10_POST")"
B10_STATE="$(uh_all)|$($DB -t -A -c "select md5(string_agg(to_jsonb(o)::text, '' order by o.id)) from symbolic_offerings o;")"
check "13-B.10 rollback refuses while a cultural gesture exists; nothing changes" "1|0|$B10_STATE" \
  "$($DB -v ON_ERROR_STOP=1 -f "$B10_DOWN" 2>&1 | grep -c 'rollback refused')|$(uh_verdicts "$B10_POST")|$(uh_all)|$($DB -t -A -c "select md5(string_agg(to_jsonb(o)::text, '' order by o.id)) from symbolic_offerings o;")"
$DB -c "create table b10_kept as select * from symbolic_offerings where kind not in ('bougie','lys','coeur'); delete from symbolic_offerings where kind not in ('bougie','lys','coeur');" >/dev/null
check "13-B.10 rollback applies once none remains, preflight zero ECHEC" "0|0" "$($DB -v ON_ERROR_STOP=1 -f "$B10_DOWN" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$B10_PRE")"
check "13-B.10 re-applies: zero ECHEC" "0|0" "$($DB -v ON_ERROR_STOP=1 -f "$B10_UP" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$B10_POST")"
$DB -c "insert into symbolic_offerings select * from b10_kept; drop table b10_kept;" >/dev/null
check "13-B.10: the historical gestures crossed both ways byte-identical" "$B10_STATE" "$(uh_all)|$($DB -t -A -c "select md5(string_agg(to_jsonb(o)::text, '' order by o.id)) from symbolic_offerings o;")"
