# shellcheck shell=bash
# Sourced by test-local.sh (07-MUSIQUE, Chef 07). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, b2_*, uh_*). Nothing here is a
# migration; nothing reaches a real Supabase project. Files are never read
# here: only the database rules about them.
MU_MAIN="20270101090000_chef07_music"
MU_NOTE="20270101100000_chef07_music_notifications"
MU_PRE="$REPO_ROOT/supabase/verifications/chef07_music_preflight.sql"
MU_POST="$REPO_ROOT/supabase/verifications/chef07_music_postflight.sql"
MU_ADMIN="a0700000-0000-4000-8000-000000000001"

mu_q() { $DB -t -A -c "$1"; }
mu_sha() { printf '%s' "$1" | sha256sum | cut -d' ' -f1; }
# $1 memorial, $2 owner, $3 label -> outcome|id
mu_begin() { svc "select concat_ws('|', r->>'outcome', r->>'id') from begin_memorial_music_v1('$1','$2','$(mu_sha "$3")',${4:-2880000},${5:-180000},'$3') r;"; }
# $1 music, $2 memorial, $3 owner, $4 auth
mu_complete() { svc "select complete_memorial_music_v1('$1','$2','$3','$4','2027-01','fr');"; }
# A song imported and declared, exactly as the server does: its id.
mu_song() { local id; id=$(mu_begin "$1" "$2" "$4"); id=${id#*|}; mu_complete "$id" "$1" "$2" "$3" >/dev/null; echo "$id"; }
# The Builder's save. $1 memorial, $2 owner, $3 song id, or "-" for none, $4 another change of the family (optional)
mu_save() {
  $DB -t -A -c "select format('select commit_memorial_draft_edit_v1(%L,%L,%s,%L,%L,%L,''content.saved'',array[''content.music.trackId'',''content.guidedFlow.A17''])', m.id, m.owner_id, d.revision, m.status, m.first_published_at,
      case when '$3'='-' then d.content - 'music' else d.content || jsonb_build_object('music', jsonb_build_object('trackId','$3')) end
        || case when '${4:-}'='' then '{}'::jsonb else jsonb_build_object('personWords', jsonb_build_object('text','${4:-}')) end)
    from memorials m join memorial_drafts d on d.memorial_id=m.id where m.id='$1';" | { read -r sql; $DB -t -A -c "set role service_role; $sql;" >/dev/null 2>"$PGDATA_DIR/mu-err" && echo saved || { grep -o 'music unavailable' "$PGDATA_DIR/mu-err" || cat "$PGDATA_DIR/mu-err"; }; }
}
# A voluntary republication of the whole draft (the application drops what cannot be published).
mu_republish() {
  local c; c=$(mu_q "select quote_literal(${3:-content}) from memorial_drafts where memorial_id='$1';")
  svc "select commit_memorial_republication_v1('$1','$2',read_memorial_republication_v1('$1','$2'),$c,'{}');" >/dev/null 2>"$PGDATA_DIR/mu-err" && echo republished || { grep -o 'music unavailable\|avis' "$PGDATA_DIR/mu-err" | head -1; }
}
mu_heard() { svc "select coalesce((select music_id::text from read_public_memorial_music_v1('$1')),'silence');"; }
mu_status() { mu_q "select status || case when withdrawn_at is null then '' else '+withdrawn' end from memorial_music where id='$1';"; }
mu_admin() { svc "select admin_music_moderate_v1('$1','$MU_ADMIN','$2',$3,$4);"; }
mu_report() { svc "select report_memorial_music_v1('$1','rights','Bonjour','a@b.fr');"; }
# What a visitor's browser asks for: one playable address, counted.
mu_listen() { svc "select coalesce((select music_id::text from issue_public_memorial_music_v1('$1')),'silence');"; }
mu_limits() { $DB -c "update memorial_music_limits set daily_watch=$1, daily_max=$2, monthly_watch=$3, monthly_max=$4;" >/dev/null; }
# A second tribute of the same account (a free account prepares one; Premium ones are several).
mu_second() { local o a m; IFS='|' read -r o a m <<<"$(b2_draft "$1")"; $DB -c "set session_replication_role=replica; update memorials set owner_id='$2' where id='$m'; update media set owner_id='$2' where memorial_id='$m';" >/dev/null; echo "$m"; }
mu_clean() { svc "select coalesce(string_agg(music_id::text, ',' order by music_id), '-') from claim_memorial_music_cleanup_v1($1, 50);"; }

echo "-- 07-MUSIQUE.1 nothing is reachable except through the ten server functions --"
check "07-MUSIQUE postflight: zero ECHEC" "0" "$(uh_verdicts "$MU_POST")"
IFS='|' read -r MU_O MU_A MU_M <<<"$(b2_draft mu-family)"
IFS='|' read -r MU_XO MU_XA MU_XM <<<"$(b2_draft mu-other)"
for role in anon authenticated service_role; do
  check "07-MUSIQUE: $role reads no music table directly" "6" "$(for t in memorial_music memorial_music_declarations memorial_music_moderation memorial_music_reports memorial_music_traffic memorial_music_limits; do $DB -t -A -c "set role $role; select count(*) from $t;" 2>&1; done | grep -c 'permission denied')"
done
check "07-MUSIQUE: a family calls no music function from the browser" "permission denied" "$($DB -t -A -c "set role authenticated; select begin_memorial_music_v1('$MU_M','$MU_O','$(mu_sha a)',1,1000,null);" 2>&1 | grep -o 'permission denied')"

echo "-- 07-MUSIQUE.2 import: verified, stored, declared, in that order --"
svc_expect_error "07-MUSIQUE: another family cannot import into this tribute" "select begin_memorial_music_v1('$MU_M','$MU_XO','$(mu_sha a)',100,1000,null);" "memorial music refused"
svc_expect_error "07-MUSIQUE: more than three minutes is refused" "select begin_memorial_music_v1('$MU_M','$MU_O','$(mu_sha a)',100,180001,null);" "duration_ms"
svc_expect_error "07-MUSIQUE: too heavy a file is refused" "select begin_memorial_music_v1('$MU_M','$MU_O','$(mu_sha a)',2900001,1000,null);" "size_bytes"
MU_1=$(mu_begin "$MU_M" "$MU_O" valse); MU_1=${MU_1#*|}
check "07-MUSIQUE: a file not yet declared cannot enter the draft" "music unavailable" "$(mu_save "$MU_M" "$MU_O" "$MU_1")"
svc_expect_error "07-MUSIQUE: another family cannot declare it" "select complete_memorial_music_v1('$MU_1','$MU_M','$MU_XO','$MU_XA','2027-01','fr');" "memorial music refused"
check "07-MUSIQUE: ... nor through its own tribute" "f" "$(mu_complete "$MU_1" "$MU_XM" "$MU_XO" "$MU_XA")"
svc_expect_error "07-MUSIQUE: a declaration without its text version stores nothing" "select complete_memorial_music_v1('$MU_1','$MU_M','$MU_O','$MU_A',null,'fr');" "text_version"
check "07-MUSIQUE: ... and the file stays unusable" "pending" "$(mu_status "$MU_1")"
check "07-MUSIQUE: declared once, never twice" "t|f" "$(mu_complete "$MU_1" "$MU_M" "$MU_O" "$MU_A")|$(mu_complete "$MU_1" "$MU_M" "$MU_O" "$MU_A")"
check "07-MUSIQUE: the proof: who, which tribute, which file, when, which text" "$MU_A|$MU_O|$MU_M|$(mu_sha valse)|2027-01|fr|t" \
  "$(mu_q "select concat_ws('|', auth_user_id, owner_id, memorial_id, content_sha256, text_version, language) || '|' || case when declared_at > now()-interval '1 minute' then 't' else 'f' end from memorial_music_declarations where music_id='$MU_1';")"
expect_error "07-MUSIQUE: a declaration cannot be changed, even by the database owner" "update memorial_music_declarations set text_version='x' where music_id='$MU_1';"
expect_error "07-MUSIQUE: ... nor erased while the tribute exists" "delete from memorial_music_declarations where music_id='$MU_1';"
check "07-MUSIQUE: another tribute cannot use this song" "music unavailable" "$(mu_save "$MU_XM" "$MU_XO" "$MU_1")"
check "07-MUSIQUE: the family keeps it in its draft" "saved|valse|true" "$(mu_save "$MU_M" "$MU_O" "$MU_1")|$(svc "select concat_ws('|', r #>> '{draft,title}', r #>> '{draft,available}') from read_memorial_music_v1('$MU_M','$MU_O') r;")"
check "07-MUSIQUE: another family reads nothing" "" "$(svc "select read_memorial_music_v1('$MU_M','$MU_XO');")"
for bad in '{"trackId":"x"}' "{\"trackId\":\"$MU_1\",\"url\":\"https://x\"}" 'null' '"x"'; do
  expect_error "07-MUSIQUE: a forged reference is refused: $bad" "update memorial_drafts set content=content||'{\"music\":$bad}' where memorial_id='$MU_M';"
done

echo "-- 07-MUSIQUE.3 free: published without its music, nothing lost; Premium: heard after confirmation only --"
expect_error "07-MUSIQUE: a free public copy can never carry the song" "$(b2_publish "$MU_M" "$MU_O" avis null)"
MU_S=$(mu_q "select format('select outcome || ''|'' || slug from commit_memorial_publication_v5(%L,%L,%s,%L,%L,%L,null,''avis'',%L,%L,null);', m.id, m.owner_id, d.revision, m.language, m.skin_id, m.skin_variant, d.content, d.content - 'music') from memorials m join memorial_drafts d on d.memorial_id=m.id where m.id='$MU_M';")
MU_S=$(svc "$MU_S"); MU_S=${MU_S#*|}
check "07-MUSIQUE: published free: silence, and the preparation is kept" "silence|$MU_1" "$(mu_heard "$MU_S")|$(mu_q "select content #>> '{music,trackId}' from memorial_drafts where memorial_id='$MU_M';")"
check "07-MUSIQUE: the Premium conversion alone changes nothing in public" "upgraded|silence" "$(svc "select outcome from upgrade_memorial_access_v1('$MU_M','$MU_O','direct_payment','mu-upgrade');")|$(mu_heard "$MU_S")"
check "07-MUSIQUE: the confirmed republication brings the prepared song" "republished|$MU_1" "$(mu_republish "$MU_M" "$MU_O")|$(mu_heard "$MU_S")"

echo "-- 07-MUSIQUE.4 the workshop never changes the public song early --"
MU_2=$(mu_song "$MU_M" "$MU_O" "$MU_A" berceuse)
check "07-MUSIQUE: replaced in the workshop, unchanged in public" "saved|$MU_1|ready" "$(mu_save "$MU_M" "$MU_O" "$MU_2")|$(mu_heard "$MU_S")|$(mu_status "$MU_1")"
check "07-MUSIQUE: republished: the new song, the former one retired" "republished|$MU_2|retired" "$(mu_republish "$MU_M" "$MU_O")|$(mu_heard "$MU_S")|$(mu_status "$MU_1")"
check "07-MUSIQUE: a retired song cannot come back into the draft" "music unavailable" "$(mu_save "$MU_M" "$MU_O" "$MU_1")"
check "07-MUSIQUE: removed in the workshop, still heard until the republication" "saved|$MU_2" "$(mu_save "$MU_M" "$MU_O" -)|$(mu_heard "$MU_S")"
check "07-MUSIQUE: ... then silence" "republished|silence|retired" "$(mu_republish "$MU_M" "$MU_O")|$(mu_heard "$MU_S")|$(mu_status "$MU_2")"
MU_3=$(mu_song "$MU_M" "$MU_O" "$MU_A" ballade); mu_save "$MU_M" "$MU_O" "$MU_3" >/dev/null; mu_republish "$MU_M" "$MU_O" >/dev/null

echo "-- 07-MUSIQUE.5 suspension and withdrawal by HERITAGE --"
MU_TRIBUTE=$(svc "select count(*) from read_public_memorial_v1('$MU_S');")
check "07-MUSIQUE: suspended at once, the tribute stays online" "done|silence|$MU_TRIBUTE|unchanged" "$(mu_admin "$MU_M" suspend null "'courrier'")|$(mu_heard "$MU_S")|$(svc "select count(*) from read_public_memorial_v1('$MU_S');")|$(mu_admin "$MU_M" suspend null null)"
check "07-MUSIQUE: an ordinary republication never brings it back" "saved|republished|silence" "$(mu_save "$MU_M" "$MU_O" "$MU_3" "Un souvenir")|$(mu_republish "$MU_M" "$MU_O")|$(mu_heard "$MU_S")"
MU_4=$(mu_song "$MU_M" "$MU_O" "$MU_A" prelude)
check "07-MUSIQUE: ... nor another song from the family" "saved|republished|silence|true" "$(mu_save "$MU_M" "$MU_O" "$MU_4")|$(mu_republish "$MU_M" "$MU_O")|$(mu_heard "$MU_S")|$(svc "select read_memorial_music_v1('$MU_M','$MU_O')->>'suspended';")"
check "07-MUSIQUE: lifted by the administration only" "done|$MU_4" "$(mu_admin "$MU_M" resume null null)|$(mu_heard "$MU_S")"
check "07-MUSIQUE: withdrawn: silence, the tribute stays, the file is due for erasure" "done|silence|$MU_TRIBUTE|retired+withdrawn|unchanged" \
  "$(mu_admin "$MU_M" withdraw "'$MU_4'" null)|$(mu_heard "$MU_S")|$(svc "select count(*) from read_public_memorial_v1('$MU_S');")|$(mu_status "$MU_4")|$(mu_admin "$MU_M" withdraw "'$MU_4'" null)"
check "07-MUSIQUE: the family can still save and republish everything else" "saved|republished|silence" "$(mu_save "$MU_M" "$MU_O" "$MU_4" "Un autre souvenir")|$(mu_republish "$MU_M" "$MU_O" "content - 'music'")|$(mu_heard "$MU_S")"
check "07-MUSIQUE: ... but the withdrawn song cannot be published again, nor the same file imported again" "music unavailable|withdrawn" "$(mu_republish "$MU_M" "$MU_O")|$(mu_begin "$MU_M" "$MU_O" prelude)"
MU_M2=$(mu_second mu-family-second "$MU_O")
check "07-MUSIQUE: ... nor imported again in another tribute of the same account; another family is not concerned" "withdrawn|reserved" "$(mu_begin "$MU_M2" "$MU_O" prelude)|$(mu_begin "$MU_XM" "$MU_XO" prelude | cut -d'|' -f1)"
check "07-MUSIQUE: ... nor the song of another tribute withdrawn from here" "unchanged" "$(mu_admin "$MU_XM" withdraw "'$MU_3'" null)"
MU_5=$(mu_song "$MU_M" "$MU_O" "$MU_A" nocturne)
check "07-MUSIQUE: another song, newly declared, is heard" "saved|republished|$MU_5" "$(mu_save "$MU_M" "$MU_O" "$MU_5")|$(mu_republish "$MU_M" "$MU_O")|$(mu_heard "$MU_S")"
check "07-MUSIQUE: every intervention is in the audit log, with its author and note" "music.suspended:courrier,music.resumed:,music.withdrawn:$MU_4|1" \
  "$(mu_q "select string_agg(action || ':' || coalesce(context->>'note', context->>'musicId', ''), ',' order by created_at) || '|' || count(distinct admin_auth_user_id) from admin_audit_events where target_type='memorial_music' and target_id='$MU_M';")"
svc_expect_error "07-MUSIQUE: an unknown intervention is refused" "select admin_music_moderate_v1('$MU_M','$MU_ADMIN','delete',null,null);" "invalid music intervention"
svc_expect_error "07-MUSIQUE: an intervention always has an author" "select admin_music_moderate_v1('$MU_M',null,'suspend',null,null);" "invalid music intervention"

echo "-- 07-MUSIQUE.6 Premium term, voluntary withdrawal, back online --"
$DB -c "update memorials set complete_until=now()-interval '1 day' where id='$MU_M';" >/dev/null 2>&1 || true
MU_TERM=$(mu_q "select complete_until < now() from memorials where id='$MU_M';")
if [ "$MU_TERM" = t ]; then
  check "07-MUSIQUE: Premium ended: silence, decided by the database" "silence" "$(mu_heard "$MU_S")"
  $DB -c "update memorials set complete_until=null where id='$MU_M';" >/dev/null 2>&1 || true
fi
MU_REV=$(mu_q "select publication_visibility_revision from memorials where id='$MU_M';")
svc "select set_memorial_withdrawal_v1('$MU_M','$MU_O','$MU_A',true,$MU_REV);" >/dev/null
check "07-MUSIQUE: tribute withdrawn: no song, no report" "silence|unavailable" "$(mu_heard "$MU_S")|$(mu_report "$MU_S")"
svc "select set_memorial_withdrawal_v1('$MU_M','$MU_O','$MU_A',false,$((MU_REV + 1)));" >/dev/null
check "07-MUSIQUE: back online: the same song" "$MU_5" "$(mu_heard "$MU_S")"

echo "-- 07-MUSIQUE.7 reports --"
check "07-MUSIQUE: no song, no report; an unknown address neither" "unavailable|unavailable" "$(mu_report inconnu)|$(svc "select report_memorial_music_v1(null,'rights',null,null);")"
check "07-MUSIQUE: five a day per tribute, then a polite limit" "recorded recorded recorded recorded recorded limited" "$(for i in 1 2 3 4 5 6; do mu_report "$MU_S"; done | paste -sd' ')"
MU_READ=$(svc "select jsonb_build_object('t', r->'total', 'i', (select i from jsonb_array_elements(r->'items') i)) from admin_music_read_v1('$MU_S',20,0) r;")
check "07-MUSIQUE: the administration identifies tribute, song, declaration and reports" "1|$MU_M|mu-family|$MU_5|2027-01|5|5" \
  "$(mu_q "select concat_ws('|', r->>'t', r#>>'{i,memorialId}', r#>>'{i,name}', r#>>'{i,publishedMusicId}', r#>>'{i,tracks,0,declaration,textVersion}', r#>>'{i,openReports}', jsonb_array_length(r#>'{i,reports}')) from (select \$mu\$$MU_READ\$mu\$::jsonb r) x;")"
check "07-MUSIQUE: a tribute with an open report comes first" "$MU_M" "$(svc "select admin_music_read_v1(null,1,0) #>> '{items,0,memorialId}';")"
check "07-MUSIQUE: each report is one administrative notification" "5" "$(mu_q "select count(*) from admin_notification_facts_v1(now()-interval '1 hour','infinity',null,100) where kind='music_report' and memorial_id='$MU_M';")"
check "07-MUSIQUE: closed with their trace" "done|0|unchanged" "$(mu_admin "$MU_M" close_reports null null)|$(mu_q "select count(*) from memorial_music_reports where memorial_id='$MU_M' and closed_at is null;")|$(mu_admin "$MU_M" close_reports null null)"
$DB -c "update memorial_music_reports set closed_at=now()-interval '13 months', created_at=now()-interval '14 months' where id=(select id from memorial_music_reports where memorial_id='$MU_M' limit 1);" >/dev/null
$DB -c "update memorial_music set cleanup_next_at='infinity' where status='retired';" >/dev/null
mu_clean null >/dev/null
check "07-MUSIQUE: message and address are erased twelve months after closing, the report stays" "1|4" "$(mu_q "select count(*) filter (where message is null and contact is null) || '|' || count(*) filter (where message is not null and contact is not null) from memorial_music_reports where memorial_id='$MU_M';")"
$DB -c "insert into memorial_music_reports(memorial_id,reason,created_at) select '$MU_XM','other',now() from generate_series(1,200);" >/dev/null
IFS='|' read -r MU_CO MU_CA MU_CM <<<"$(b2_draft mu-ceiling)"
svc "select outcome from upgrade_memorial_access_v1('$MU_CM','$MU_CO','direct_payment','mu-ceiling');" >/dev/null
MU_C1=$(mu_song "$MU_CM" "$MU_CO" "$MU_CA" choral); mu_save "$MU_CM" "$MU_CO" "$MU_C1" >/dev/null
MU_CS=$(svc "$(b2_publish "$MU_CM" "$MU_CO" complet null)"); MU_CS=${MU_CS#*|}
check "07-MUSIQUE: a first Premium publication carries its song; the site-wide ceiling protects the mailbox" "$MU_C1|limited" "$(mu_heard "$MU_CS")|$(mu_report "$MU_CS")"
$DB -c "delete from memorial_music_reports where memorial_id='$MU_XM';" >/dev/null

echo "-- 07-MUSIQUE.7b listens: counted without any visitor, watched, then capped; the tribute always stays online --"
mu_count() { mu_q "select coalesce((select issued from memorial_music_traffic where memorial_id is not distinct from $1 and day = $2), 0);"; }
MU_DAY="(now() at time zone 'utc')::date"; MU_MONTH="date_trunc('month', now() at time zone 'utc')::date"
$DB -c "delete from memorial_music_traffic;" >/dev/null
mu_heard "$MU_S" >/dev/null; mu_listen inconnu >/dev/null
check "07-MUSIQUE: reading the page, or an unknown address, counts nothing" "0|0" "$(mu_count "'$MU_M'" "$MU_DAY")|$(mu_q "select count(*) from memorial_music_traffic;")"
MU_PIDS=; for i in $(seq 1 12); do mu_listen "$MU_S" >/dev/null & MU_PIDS="$MU_PIDS $!"; done; wait $MU_PIDS
check "07-MUSIQUE race: twelve listens at once are twelve, for the tribute and for the site" "12|12" "$(mu_count "'$MU_M'" "$MU_DAY")|$(mu_count null "$MU_MONTH")"
check "07-MUSIQUE: nothing about a visitor is kept" "day,id,issued,memorial_id,stopped_at,watch_at" "$(mu_q "select string_agg(column_name, ',' order by column_name) from information_schema.columns where table_schema='public' and table_name='memorial_music_traffic';")"
mu_limits 14 15 1000 2000
check "07-MUSIQUE: unusual traffic is noticed, and still heard" "$MU_5|f|$MU_5|t|f" "$(mu_listen "$MU_S")|$(mu_q "select watch_at is not null from memorial_music_traffic where memorial_id='$MU_M';")|$(mu_listen "$MU_S")|$(mu_q "select (watch_at is not null) || '|' || (stopped_at is not null) from memorial_music_traffic where memorial_id='$MU_M';" | sed 's/true/t/;s/false/f/')"
check "07-MUSIQUE: the daily ceiling of one tribute: silence for it, the page stays online, the others are heard" "$MU_5|silence|silence|$MU_TRIBUTE|$MU_C1|15" \
  "$(mu_listen "$MU_S")|$(mu_listen "$MU_S")|$(mu_heard "$MU_S")|$(svc "select count(*) from read_public_memorial_v1('$MU_S');")|$(mu_listen "$MU_CS")|$(mu_count "'$MU_M'" "$MU_DAY")"
check "07-MUSIQUE: the administration sees it: listens of the day and of the month, for the tribute and the site" "15|15|16|15|2000" \
  "$(svc "select concat_ws('|', r #>> '{items,0,listensToday}', r #>> '{items,0,listensThisMonth}', r #>> '{listens,month}', r #>> '{listens,dailyMax}', r #>> '{listens,monthlyMax}') from admin_music_read_v1('$MU_S',20,0) r;")"
check "07-MUSIQUE: ... and is notified once per step" "memorial_ceiling|memorial_listens" "$(mu_q "select string_agg(detail, '|' order by detail) from admin_notification_facts_v1(now()-interval '1 hour','infinity',null,100) where kind='music_traffic' and memorial_id='$MU_M';")"
check "07-MUSIQUE: ... and can mark it as read" "1" "$(mu_q "with f as (select id from admin_notification_facts_v1(now()-interval '1 hour','infinity',null,100) where kind='music_traffic' and detail='memorial_ceiling') select count(*) from f where id ~ '^ceiling:[0-9a-f-]{36}$';")"
$DB -c "update memorial_music_traffic set day = day - 1 where memorial_id='$MU_M';" >/dev/null
check "07-MUSIQUE: the next day, heard again" "$MU_5|1" "$(mu_listen "$MU_S")|$(mu_count "'$MU_M'" "$MU_DAY")"
mu_limits 500 5000 18 19
check "07-MUSIQUE: the monthly ceiling of the site: silence everywhere, every tribute online, two site notifications" "$MU_5|$MU_C1|silence|silence|$MU_TRIBUTE|site_ceiling,site_listens" \
  "$(mu_listen "$MU_S")|$(mu_listen "$MU_CS")|$(mu_listen "$MU_S")|$(mu_heard "$MU_CS")|$(svc "select count(*) from read_public_memorial_v1('$MU_S');")|$(mu_q "select string_agg(detail, ',' order by detail) from admin_notification_facts_v1(now()-interval '1 hour','infinity',null,100) where kind='music_traffic' and memorial_id is null;")"
mu_op() { $DB -t -A -f "$REPO_ROOT/supabase/operations/chef07_musique_$1.sql" | cut -d'|' -f1; }
mu_limits 500 5000 25000 50000
MU_STOP="$(mu_op arreter)|$(mu_listen "$MU_S")|$(mu_listen "$MU_CS")|$(mu_op remettre)"
check "07-MUSIQUE: the emergency stop: one file cuts every song at once, another gives them back" "ARRÊTÉE|silence|silence|REMISE|$MU_5|$MU_C1|500 5000 25000 50000" \
  "$MU_STOP|$(mu_heard "$MU_S")|$(mu_heard "$MU_CS")|$(mu_q "select concat_ws(' ', daily_watch, daily_max, monthly_watch, monthly_max) from memorial_music_limits;")"
$DB -c "insert into memorial_music_traffic(memorial_id,day,issued) values ('$MU_M', current_date-91, 5), (null, date '2026-01-01', 9);" >/dev/null
mu_clean null >/dev/null
check "07-MUSIQUE: the daily counts are erased after ninety days, the monthly total of the site is kept" "0|1" "$(mu_q "select count(*) filter (where memorial_id is not null and day < current_date-90) || '|' || count(*) filter (where memorial_id is null and day='2026-01-01') from memorial_music_traffic;")"

echo "-- 07-MUSIQUE.8 cleanup: useless files only, one worker at a time --"
$DB -c "update memorial_music set cleanup_next_at=null;" >/dev/null
IFS='|' read -r MU_LO MU_LA MU_LM <<<"$(b2_draft mu-clean)"
MU_L1=$(mu_begin "$MU_LM" "$MU_LO" abandon); MU_L1=${MU_L1#*|}
MU_L2=$(mu_song "$MU_LM" "$MU_LO" "$MU_LA" jamais-gardee)
MU_L3=$(mu_song "$MU_LM" "$MU_LO" "$MU_LA" gardee); mu_save "$MU_LM" "$MU_LO" "$MU_L3" >/dev/null
check "07-MUSIQUE: a recent import is left alone" "-" "$(mu_clean "'$MU_LM'")"
$DB -c "update memorial_music set created_at=now()-interval '25 hours', ready_at=case when ready_at is null then null else now()-interval '25 hours' end where memorial_id='$MU_LM';" >/dev/null
check "07-MUSIQUE: an old reservation can no longer be declared" "f" "$(mu_complete "$MU_L1" "$MU_LM" "$MU_LO" "$MU_LA")"
for i in 1 2 3; do mu_clean "'$MU_LM'" >"$PGDATA_DIR/mu-clean-$i" & MU_PIDS="${MU_PIDS:-} $!"; done; wait $MU_PIDS
check "07-MUSIQUE race: abandoned and never kept, claimed once in all; the kept song never" "$(printf '%s\n' "$MU_L1" "$MU_L2" | sort | paste -sd,)" "$(cat "$PGDATA_DIR"/mu-clean-[1-3] | tr ',' '\n' | grep -v '^-$' | sort | paste -sd,)"
mu_finish() { svc "select finish_memorial_music_cleanup_v1('$1',(select $2),$3);"; }
MU_K1=$(mu_q "select cleanup_claim from memorial_music where id='$MU_L1';"); MU_K2=$(mu_q "select cleanup_claim from memorial_music where id='$MU_L2';")
check "07-MUSIQUE: a stranger's claim finishes nothing; success is recorded once; failure is retried later" "f|t|f|t|deleted|retired|t|-" \
  "$(mu_finish "$MU_L1" "gen_random_uuid()" true)|$(mu_finish "$MU_L1" "'$MU_K1'::uuid" true)|$(mu_finish "$MU_L1" "'$MU_K1'::uuid" true)|$(mu_finish "$MU_L2" "'$MU_K2'::uuid" false)|$(mu_status "$MU_L1")|$(mu_status "$MU_L2")|$(mu_q "select cleanup_next_at > now() + interval '5 minutes' from memorial_music where id='$MU_L2';")|$(mu_clean "'$MU_LM'")"
$DB -c "insert into memorial_music(memorial_id,owner_id,storage_path,content_sha256,size_bytes,duration_ms,id) select '$MU_LM','$MU_LO','$MU_LM/'||i||'/song.mp3','$(mu_sha x)',1,1000,i from (select gen_random_uuid() i from generate_series(1,20)) g;" >/dev/null
check "07-MUSIQUE: twenty imports a day per tribute, then a limit" "too_many" "$(mu_begin "$MU_LM" "$MU_LO" encore)"
MU_L4=$(mu_second mu-clean-second "$MU_LO"); MU_L5=$(mu_second mu-clean-third "$MU_LO")
check "07-MUSIQUE: another tribute of the account still can" "reserved" "$(mu_begin "$MU_L4" "$MU_LO" encore | cut -d'|' -f1)"
$DB -c "insert into memorial_music(memorial_id,owner_id,storage_path,content_sha256,size_bytes,duration_ms,id) select '$MU_L4','$MU_LO','$MU_L4/'||i||'/song.mp3','$(mu_sha x)',1,1000,i from (select gen_random_uuid() i from generate_series(1, 39 - (select count(*)::int from memorial_music where owner_id='$MU_LO' and created_at > now()-interval '24 hours'))) g;" >/dev/null
MU_PIDS=; for i in 1 2 3 4; do mu_begin "$MU_L5" "$MU_LO" "course-$i" >"$PGDATA_DIR/mu-many-$i" & MU_PIDS="$MU_PIDS $!"; mu_begin "$MU_L4" "$MU_LO" "course-bis-$i" >"$PGDATA_DIR/mu-many-b$i" & MU_PIDS="$MU_PIDS $!"; done; wait $MU_PIDS
check "07-MUSIQUE race: forty imports a day per account, however many tributes it holds" "1 reserved 7 too_many 40" "$(cat "$PGDATA_DIR"/mu-many-* | cut -d'|' -f1 | sort | uniq -c | xargs) $(mu_q "select count(*) from memorial_music where owner_id='$MU_LO' and created_at > now()-interval '24 hours';")"

echo "-- 07-MUSIQUE.9 permanent deletion --"
mu_del() { echo "owner_memorial_deletion_v1('$MU_CM','$MU_CO','$MU_CA','$1','published',$2,'mu-ceiling@example.test'${3:+,$3})"; }
MU_INTENT="'$(svc "select $(mu_del open null)->>'intent';")'"
svc "select $(mu_del send "$MU_INTENT");" >/dev/null
MU_TRY=$(svc "select $(mu_del check "$MU_INTENT")->>'attempt';")
svc "select $(mu_del prove "$MU_INTENT" "$MU_TRY");" >/dev/null
check "07-MUSIQUE: the tribute deleted for good: silence at once, no import, its files left to the existing purge" "closed|silence|-" \
  "$(svc "select confirm_memorial_deletion_fixture('$MU_CM','$MU_CO','$MU_CA','published',$MU_INTENT,'mu-ceiling@example.test')->>'outcome';")|$(mu_heard "$MU_CS")|$(mu_clean "'$MU_CM'")"
svc_expect_error "07-MUSIQUE: ... and nothing can be imported any more" "select begin_memorial_music_v1('$MU_CM','$MU_CO','$(mu_sha z)',100,1000,null);" "memorial music refused"
$DB -c "update memorial_deletion_queue set storage_check_after=clock_timestamp()-interval '1 second', next_attempt_at='2000-01-01' where memorial_id='$MU_CM';" >/dev/null
IFS='|' read -r MU_QM MU_QC MU_QR <<<"$(mu_q "select concat_ws('|', q->>'memorial_id', q->>'claim', q->>'revision') from claim_memorial_deletion_purge_v1() q;")"
check "07-MUSIQUE: ... and the purge, once proved, erases every music row, declaration included" "$MU_CM|t|0|0" \
  "$MU_QM|$(mu_q "select finish_memorial_deletion_purge_v1('$MU_CM','$MU_QC',$MU_QR,'finished');")|$(mu_q "select count(*) from memorial_music where memorial_id='$MU_CM';")|$(mu_q "select count(*) from memorial_music_declarations where memorial_id='$MU_CM';")"
check "07-MUSIQUE: ... and its listens" "0" "$(mu_q "select count(*) from memorial_music_traffic where memorial_id='$MU_CM';")"

echo "-- 07-MUSIQUE.10 rollbacks and re-application, on a tribute-free database --"
check "07-MUSIQUE rollback refuses while a song exists; nothing changes" "1|0" "$($DB -v ON_ERROR_STOP=1 -f "$REPO_ROOT/supabase/rollbacks/$MU_MAIN.down.sql" 2>&1 | grep -c 'rollback refused')|$(uh_verdicts "$MU_POST")"
MU_MAIN_DB="$DB"
$PSQL -d postgres -c "create database heritage_mu_test template $STANDINS_DB;"
DB="$PSQL -d heritage_mu_test"
mu_shape() { mu_q "select md5((select string_agg(pg_get_functiondef(oid) || coalesce(proacl::text,''), '' order by oid::regprocedure::text) from pg_proc where pronamespace='public'::regnamespace and prokind='f') || (select string_agg(pg_get_triggerdef(oid), '' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal) || (select string_agg(conrelid::regclass || conname || pg_get_constraintdef(oid), '' order by conrelid::regclass::text, conname) from pg_constraint where connamespace='public'::regnamespace) || (select string_agg(allowed_mime_types::text, '') from storage.buckets));"; }
for f in "$MIGRATIONS_DIR"/*.sql; do
  [[ "$(basename "$f")" < "$MU_MAIN" ]] || break
  $DB -f "$f" >"$PGDATA_DIR/mu-migration.log" 2>&1 || { cat "$PGDATA_DIR/mu-migration.log"; exit 1; }
done
check "07-MUSIQUE preflight on the previous state: zero ECHEC" "0" "$(uh_verdicts "$MU_PRE")"
MU_SHAPE=$(mu_shape)
$DB -f "$MIGRATIONS_DIR/$MU_MAIN.sql"; $DB -f "$MIGRATIONS_DIR/$MU_NOTE.sql"
MU_NEW=$(mu_shape)
check "07-MUSIQUE applied: zero ECHEC, and the preflight now refuses" "0|t" "$(uh_verdicts "$MU_POST")|$([ "$(uh_verdicts "$MU_PRE")" -gt 0 ] && echo t)"
$DB -f "$REPO_ROOT/supabase/rollbacks/$MU_NOTE.down.sql"; $DB -f "$REPO_ROOT/supabase/rollbacks/$MU_MAIN.down.sql"
check "07-MUSIQUE rolled back: functions, triggers, constraints and bucket identical to the previous state" "$MU_SHAPE|0" "$(mu_shape)|$(uh_verdicts "$MU_PRE")"
$DB -f "$MIGRATIONS_DIR/$MU_MAIN.sql"; $DB -f "$MIGRATIONS_DIR/$MU_NOTE.sql"
check "07-MUSIQUE re-applied: identical" "$MU_NEW|0" "$(mu_shape)|$(uh_verdicts "$MU_POST")"
DB="$MU_MAIN_DB"
