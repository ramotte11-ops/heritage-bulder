# Sourced by test-local.sh (UX-H, Chef 13-A), right after artistic-identity-contract.sh
# whose helpers (b2_*) it reuses. Nothing here is a migration; nothing reaches a
# real Supabase project.
UH_NAME="20261226130000_chef13_ux_h_artistic_confirmation"
UH_UP="$MIGRATIONS_DIR/$UH_NAME.sql"
UH_DOWN="$REPO_ROOT/supabase/rollbacks/$UH_NAME.down.sql"
UH_PRE="$REPO_ROOT/supabase/verifications/chef13_ux_h_preflight.sql"
UH_POST="$REPO_ROOT/supabase/verifications/chef13_ux_h_postflight.sql"
UH_FN="commit_memorial_artistic_confirmation_v1"

uh_rev() { $DB -t -A -c "select revision from memorial_drafts where memorial_id='$1';"; }
uh_zoom() { $DB -t -A -c "select content #>> '{hero,photo,crop,zoom}' from memorial_drafts where memorial_id='$1';"; }
uh_state() {
  # Identity, revision, content, audit rows, snapshot: all that a refused confirmation must leave alone.
  echo "$(b2_private "$1")|$(uh_rev "$1")|$(b2_rest "$1")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$1';")|$(b2_snapshot "$1")"
}
uh_confirm() {
  # $1 memorial, $2 owner, $3-5 expected skin universe variant, $6-8 new ones, $9 expected revision, $10 zoom
  local s; s=$($DB -t -A -c "select quote_literal(status) || ',' || coalesce(quote_literal(first_published_at),'null') from memorials where id='$1';")
  local c; c=$($DB -t -A -c "select quote_literal(jsonb_set(content,'{hero,photo,crop,zoom}','${10}')) from memorial_drafts where memorial_id='$1';")
  echo "select revision from $UH_FN('$1','$2',$s,'$3',$(b2_lit "$4"),'$5','$6',$(b2_lit "$7"),'$8',$9,$c,array['content.hero.photo.crop']);"
}
uh_draft() {
  # $1 memorial, $2 owner, $3 revision, $4 zoom -> an ordinary Builder save
  local s; s=$($DB -t -A -c "select quote_literal(status) || ',' || coalesce(quote_literal(first_published_at),'null') from memorials where id='$1';")
  local c; c=$($DB -t -A -c "select quote_literal(jsonb_set(content,'{hero,photo,crop,zoom}','$4')) from memorial_drafts where memorial_id='$1';")
  echo "select revision from commit_memorial_draft_edit_v1('$1','$2',$3,$s,$c,'content.saved',array['content.hero.photo.crop']);"
}

echo "-- UX-H.1 privileges --"
check "UX-H ACL: anon, authenticated, public refused; service_role only; SECURITY DEFINER; empty search_path" "false|false|true|true|true|0" \
  "$($DB -t -A -c "select has_function_privilege('anon',oid,'execute') || '|' || has_function_privilege('authenticated',oid,'execute') || '|' || has_function_privilege('service_role',oid,'execute') || '|' || prosecdef || '|' || (proconfig = array['search_path=\"\"']) || '|' || (select count(*) from aclexplode(proacl) a where a.grantee = 0) from pg_proc where proname='$UH_FN';")"

echo "-- UX-H.2 both writes, or neither --"
IFS='|' read -r UH_O UH_A UH_M <<<"$(b2_draft uh-family)"
UH_R=$(uh_rev "$UH_M"); UH_BEFORE=$(uh_state "$UH_M")
svc_expect_error "UX-H: a stale draft is refused" "$(uh_confirm "$UH_M" "$UH_O" intemporel null light epure musulman light $((UH_R + 7)) 1.4)" "memorial draft changed"
check "UX-H: a conflict leaves as HA409, never as the 40001 PostgREST would replay by itself" "HA409|HA409" \
  "$($DB -t -A -v VERBOSITY=sqlstate -c "$(uh_confirm "$UH_M" "$UH_O" intemporel null light epure musulman light $((UH_R + 7)) 1.4)" 2>&1 | grep -o '[0-9A-Z]\{5\}$')|$($DB -t -A -v VERBOSITY=sqlstate -c "$(uh_confirm "$UH_M" "$UH_O" intemporel juif light epure musulman light "$UH_R" 1.4)" 2>&1 | grep -o '[0-9A-Z]\{5\}$')"
check "UX-H: ... although the identity had been written first, it is rolled back" "$UH_BEFORE" "$(uh_state "$UH_M")"
svc_expect_error "UX-H: an identity changed elsewhere is refused" "$(uh_confirm "$UH_M" "$UH_O" intemporel juif light epure musulman light "$UH_R" 1.4)" "memorial configuration changed"
svc_expect_error "UX-H: another family is refused" "$(uh_confirm "$UH_M" "$(q8_owner uh-intruder)" intemporel null light epure musulman light "$UH_R" 1.4)" "memorial edit refused"
svc_expect_error "UX-H: an unknown universe is refused" "$(uh_confirm "$UH_M" "$UH_O" intemporel null light epure inconnu light "$UH_R" 1.4)" "artistic identity not allowed"
svc_expect_error "UX-H: a historical cultural skin is refused" "$(uh_confirm "$UH_M" "$UH_O" intemporel null light musulman null light "$UH_R" 1.4)" "artistic identity not allowed"
check "UX-H: the refusals changed nothing" "$UH_BEFORE" "$(uh_state "$UH_M")"
$DB -c "create function uh_break() returns trigger language plpgsql as \$\$begin raise exception 'uh break'; end\$\$; create trigger uh_break before update on memorial_drafts for each row execute function uh_break();" >/dev/null
svc_expect_error "UX-H: a failure DURING the second write is reported" "$(uh_confirm "$UH_M" "$UH_O" intemporel null light epure musulman light "$UH_R" 1.4)" "uh break"
$DB -c "drop trigger uh_break on memorial_drafts; drop function uh_break();" >/dev/null
check "UX-H: ... and the first write is undone by the database itself" "$UH_BEFORE" "$(uh_state "$UH_M")"
PGAPPNAME=uh-kill $DB -t -A -c "begin; set local role service_role; $(uh_confirm "$UH_M" "$UH_O" intemporel null light epure musulman light "$UH_R" 1.4) select pg_sleep(20); commit;" >/dev/null 2>&1 &
UH_PID=$!
l1_wait "application_name='uh-kill' and wait_event='PgSleep'" 1
$DB -c "select pg_terminate_backend(pid) from pg_stat_activity where application_name='uh-kill';" >/dev/null
wait "$UH_PID" || true
check "UX-H: a connection killed after both writes, before the commit: nothing is stored" "$UH_BEFORE" "$(uh_state "$UH_M")"
UH_KEEP="select md5((d.content #- '{hero,photo,crop}')::text) || '|' || (d.content #>> '{hero,photo,cropsBySkin}') from memorial_drafts d where memorial_id='$UH_M';"
UH_KEPT=$($DB -t -A -c "$UH_KEEP")
check "UX-H: success writes one revision" "$((UH_R + 1))" "$(svc "$(uh_confirm "$UH_M" "$UH_O" intemporel null light epure musulman light "$UH_R" 1.4)")"
check "UX-H: ... identity and framing together, every other content untouched" "epure/musulman/light|1.4|$UH_KEPT" "$(b2_private "$UH_M")|$(uh_zoom "$UH_M")|$($DB -t -A -c "$UH_KEEP")"
UH_BEFORE=$(uh_state "$UH_M")
svc_expect_error "UX-H: the same request repeated after a lost answer never writes twice" "$(uh_confirm "$UH_M" "$UH_O" intemporel null light epure musulman light "$UH_R" 1.4)" "memorial configuration changed"
check "UX-H: ... and changes nothing" "$UH_BEFORE" "$(uh_state "$UH_M")"

echo "-- UX-H.3 concurrency: same lock order as the other operations --"
UH_R=$(uh_rev "$UH_M")
uh_hold() {
  # A confirmation written but not yet committed.
  PGAPPNAME=uh-hold $DB -t -A -c "begin; set local role service_role; $(uh_confirm "$UH_M" "$UH_O" $1 $2 light $3 $4 light "$UH_R" "$5") select pg_sleep(2); commit;" >/dev/null 2>&1 &
  UH_PID=$!
  l1_wait "application_name='uh-hold' and wait_event='PgSleep'" 1
}
uh_hold epure musulman epure juif 1.5
svc_expect_error "UX-H race: a second confirmation waits, then is refused" "$(uh_confirm "$UH_M" "$UH_O" epure musulman light epure indien light "$UH_R" 1.6)" "changed"
wait "$UH_PID"; UH_R=$(uh_rev "$UH_M")
uh_hold epure juif epure indien 1.6
svc_expect_error "UX-H race: an ordinary content save waits, then is refused" "$(uh_draft "$UH_M" "$UH_O" "$UH_R" 1.9)" "memorial draft changed"
wait "$UH_PID"; UH_R=$(uh_rev "$UH_M")
UH_PUBLISH=$(b2_publish "$UH_M" "$UH_O" avis indien)
uh_hold epure indien epure musulman 1.7
svc_expect_error "UX-H race: a publication prepared before waits, then is refused" "$UH_PUBLISH" "changed"
wait "$UH_PID"
check "UX-H race: only the three winners are stored" "epure/musulman/light|1.7|$((UH_R + 1))|draft" "$(b2_private "$UH_M")|$(uh_zoom "$UH_M")|$(uh_rev "$UH_M")|$($DB -t -A -c "select status from memorials where id='$UH_M';")"
UH_R=$(uh_rev "$UH_M"); UH_PIDS=()
for z in 1.21 1.22 1.23 1.24; do
  svc "$(uh_confirm "$UH_M" "$UH_O" epure musulman light epure juif light "$UH_R" $z)" >"$PGDATA_DIR/uh-$z-a" 2>&1 & UH_PIDS+=($!)
  svc "$(uh_draft "$UH_M" "$UH_O" "$UH_R" $z)" >"$PGDATA_DIR/uh-$z-b" 2>&1 & UH_PIDS+=($!)
done
for p in "${UH_PIDS[@]}"; do wait "$p" || true; done
check "UX-H race: eight simultaneous writes: one winner, seven conflicts, no deadlock, one revision" "1|7|0|$((UH_R + 1))" \
  "$(cat "$PGDATA_DIR"/uh-1.2* | grep -cx "$((UH_R + 1))" || true)|$(cat "$PGDATA_DIR"/uh-1.2* | grep -c 'ERROR:.*changed$' || true)|$(cat "$PGDATA_DIR"/uh-1.2* | grep -ci deadlock || true)|$(uh_rev "$UH_M")"

echo "-- UX-H.4 after publication: private until a republication --"
UH_CUR=$(b2_private "$UH_M"); UH_SKIN=${UH_CUR%%/*}; UH_U=$(echo "$UH_CUR" | cut -d/ -f2)
UH_SLUG=$(svc "$(b2_publish "$UH_M" "$UH_O" avis "$UH_U")"); UH_SLUG=${UH_SLUG#*|}
UH_SNAP=$(b2_snapshot "$UH_M"); UH_R=$(uh_rev "$UH_M")
UH_AUDIT="select coalesce(string_agg(operation, ',' order by operation), '-') from memorial_edit_audit_events where memorial_id='$UH_M';"
svc "$(uh_confirm "$UH_M" "$UH_O" "$UH_SKIN" "$UH_U" light intemporel musulman light "$UH_R" 1.3)" >/dev/null
check "UX-H: published tribute: the private side changes, the snapshot and the public page do not; both edits audited" \
  "intemporel/musulman/light|1.3|$UH_CUR|$UH_SNAP|configuration.artistic_identity,content.saved" \
  "$(b2_private "$UH_M")|$(uh_zoom "$UH_M")|$(b2_public "$UH_SLUG")|$(b2_snapshot "$UH_M")|$($DB -t -A -c "$UH_AUDIT")"
svc "$(uh_confirm "$UH_M" "$UH_O" intemporel musulman light intemporel musulman light $((UH_R + 1)) 1.35)" >/dev/null
check "UX-H: a framing alone keeps the identity and audits only the content" "intemporel/musulman/light|1.35|2" \
  "$(b2_private "$UH_M")|$(uh_zoom "$UH_M")|$($DB -t -A -c "select count(*) from memorial_edit_audit_events where memorial_id='$UH_M' and operation='content.saved';")"
UH_CONTENT=$($DB -t -A -c "select quote_literal(content) from memorial_drafts where memorial_id='$UH_M';")
svc "select commit_memorial_republication_v1('$UH_M','$UH_O',read_memorial_republication_v1('$UH_M','$UH_O'),$UH_CONTENT,'{}');" >/dev/null
check "UX-H: the republication publishes the new identity" "intemporel/musulman/light" "$(b2_public "$UH_SLUG")"

echo "-- UX-H.5 migration, rollback, verifications --"
# Its verifications describe the base just after it: the conflict code (20261228090000), which rewrites the two
# functions it calls, is taken off first and put back last. Last in, first out.
check "UX-H: the conflict code is rolled back first" "0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$REPO_ROOT/supabase/rollbacks/20261228090000_chef14_conflict_code.down.sql" >/dev/null 2>&1; echo $?)"
uh_all() { $DB -t -A -c "select md5((select jsonb_agg(to_jsonb(m) order by m.id)::text from memorials m) || (select jsonb_agg(to_jsonb(d) order by d.memorial_id)::text from memorial_drafts d) || (select jsonb_agg(to_jsonb(s) order by s.memorial_id)::text from memorial_published_snapshots s));"; }
uh_functions() { $DB -t -A -c "select md5(string_agg(pg_get_functiondef(p.oid) || coalesce(p.proacl::text,''), '' order by p.oid::regprocedure::text)) from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind='f' and p.proname <> '$UH_FN';"; }
UH_DATA="$(uh_all)|$(uh_functions)"
uh_verdicts() { $DB -t -A -f "$1" 2>&1 | grep -c 'ECHEC\|ERROR' || true; }
check "UX-H postflight: zero ECHEC" "0" "$(uh_verdicts "$UH_POST")"
check "UX-H rollback applies, preflight zero ECHEC" "0|0" "$($DB -v ON_ERROR_STOP=1 -f "$UH_DOWN" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$UH_PRE")"
check "UX-H without the function: the identity alone and the content alone still save" "$((UH_R + 3))" \
  "$(svc "$(b2_choose "$UH_M" "$UH_O" intemporel musulman light intemporel musulman light)" >/dev/null; svc "$(uh_draft "$UH_M" "$UH_O" $((UH_R + 2)) 1.35)")"
UH_DATA="$(uh_all)|$(uh_functions)"
check "UX-H re-applies: zero ECHEC, no data and no other function changed" "0|0|$UH_DATA" "$($DB -v ON_ERROR_STOP=1 -f "$UH_UP" >/dev/null 2>&1; echo $?)|$(uh_verdicts "$UH_POST")|$(uh_all)|$(uh_functions)"
check "UX-H: the conflict code is put back" "0" \
  "$($DB -v ON_ERROR_STOP=1 -f "$MIGRATIONS_DIR/20261228090000_chef14_conflict_code.sql" >/dev/null 2>&1; echo $?)"
