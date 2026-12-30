# shellcheck shell=bash
# Sourced by test-local.sh (09-Q, Chef 09). Uses its disposable cluster and
# helpers (check, svc, svc_expect_error, e1_owner, e1_complet, e1_submit). Its own
# database: these functions look at every family. Nothing reaches a real project.
Q9_DB_NAME="heritage_q9_test"
Q9_1="20261229090000_chef09_publication_confirmation"
Q9_2="20261229100000_chef09_family_digest"
Q9_V="$REPO_ROOT/supabase/verifications/chef09"
Q9_MAIN_DB="$DB"
$PSQL -d postgres -c "create database $Q9_DB_NAME template $STANDINS_DB;"
DB="$PSQL -d $Q9_DB_NAME"
for f in "$MIGRATIONS_DIR"/*.sql; do
  [[ "$(basename "$f")" < "$Q9_1" ]] || break
  $DB -f "$f" >"$PGDATA_DIR/q9-migration.log" 2>&1 || { cat "$PGDATA_DIR/q9-migration.log"; exit 1; }
done
q9_dump() { "$PG_BINDIR/pg_dump" -h "$SOCKET_DIR" -U postgres -s "$Q9_DB_NAME" | grep -v '^\\\(un\)\?restrict '; }
q9_ko() { $DB -t -A -f "$Q9_V"_"$1".sql 2>&1 | grep -c 'ECHEC\|ERROR' || true; }
q9_apply() { $DB -f "$1" >/dev/null 2>&1; echo $?; }
q9_family() {
  # $1 name -> "owner|memorial"; proven address, published tribute, every contribution open
  local o m
  o=$(e1_owner "$1")
  $DB -c "select record_owner_email_verification_v1(auth_user_id, email, 'email_otp') from owners where id='$o';" >/dev/null
  m=$(e1_complet "$o" "$1" "$E1_ALL")
  $DB -c "update memorials set first_published_at='2027-02-27 12:00+01' where id='$m';" >/dev/null
  echo "$o|$m"
}
q9_gift() { $DB -c "insert into symbolic_offerings (memorial_id, kind, idempotency_key, created_at) values ('$1','bougie',gen_random_uuid(),'$2');" >/dev/null; }
q9_words() { # $1 slug, $2 type, $3 when
  local author; author="Proche $(e1_key)"
  e1_submit "$1" "$2" "$author" 'Un mot secret.' "$(e1_key)" >/dev/null
  $DB -c "update messages set created_at='$3' where author_name='$author';" >/dev/null
}
# $1 when -> "email rhythm c/o/s/p,…" for each family
q9_digests() {
  svc "select coalesce(string_agg(split_part(email,'@',1) || ' ' || rhythm || ' ' || (select string_agg((e->>'condolences') || '/' || (e->>'offerings') || '/' || (e->>'stories') || '/' || (e->>'photos'), ',') from jsonb_array_elements(memorials) e), ';' order by email), '-') from claim_family_digests_v1('$1', 100);"
}
q9_mark() { svc "select mark_family_digest_v1((select id), (select mail_key), '$2') from (select null::uuid id, null::uuid mail_key) x where false;" >/dev/null; $DB -t -A -c "select mark_family_digest_v1(id, mail_key, '$2') from contributions_digest_log where owner_id='$1' and status='claimed';"; }
q9_confirm() { svc "select coalesce(string_agg(split_part(email,'@',1), ';' order by email), '-') from claim_publication_confirmations_v1('$1', ${2:-null}, 100);"; }

echo "-- 09-Q.0 two migrations, verifications, rollbacks --"
q9_dump > "$PGDATA_DIR/q9-0.sql"
check "09-Q 1/2: preflight, migration, postflight" "0|0|0" "$(q9_ko q1_preflight)|$(q9_apply "$MIGRATIONS_DIR/$Q9_1.sql")|$(q9_ko q1_postflight)"
q9_dump > "$PGDATA_DIR/q9-1.sql"
# A family that had switched the earlier preparation off, another that had switched it on.
Q9_OFF=$(q9_family q9-off); Q9_ON=$(q9_family q9-on)
svc "select set_contributions_digest_preference_v1('${Q9_OFF%|*}', false); select set_contributions_digest_preference_v1('${Q9_ON%|*}', true);" >/dev/null
check "09-Q 2/2: preflight, migration, postflight" "0|0|0" "$(q9_ko q2_preflight)|$(q9_apply "$MIGRATIONS_DIR/$Q9_2.sql")|$(q9_ko q2_postflight)"
q9_dump > "$PGDATA_DIR/q9-2.sql"
check "09-Q 2/2: rollback restores the exact schema, preflight green" "0|same|0" \
  "$(q9_apply "$REPO_ROOT/supabase/rollbacks/$Q9_2.down.sql")|$(q9_dump | cmp -s - "$PGDATA_DIR/q9-1.sql" && echo same)|$(q9_ko q2_preflight)"
check "09-Q 1/2: rollback restores the exact schema, preflight green" "0|same|0" \
  "$(q9_apply "$REPO_ROOT/supabase/rollbacks/$Q9_1.down.sql")|$(q9_dump | cmp -s - "$PGDATA_DIR/q9-0.sql" && echo same)|$(q9_ko q1_preflight)"
check "09-Q: both re-apply, same schema, postflights green" "0|0|same|0|0" \
  "$(q9_apply "$MIGRATIONS_DIR/$Q9_1.sql")|$(q9_apply "$MIGRATIONS_DIR/$Q9_2.sql")|$(q9_dump | cmp -s - "$PGDATA_DIR/q9-2.sql" && echo same)|$(q9_ko q1_postflight)|$(q9_ko q2_postflight)"
check "09-Q: no function raises 40001" "0" "$($DB -t -A -c "select count(*) from pg_proc where (proname like '%family_digest%' or proname like '%publication_confirmation%') and prosrc ~ '40001|serialization';")"

echo "-- 09-Q.1 first publication mail --"
Q9_C=$(q9_family q9-confirm); Q9_CM=${Q9_C#*|}
check "09-Q: nothing published before the service opened" "-" "$(q9_confirm '2027-03-01 10:00+01')"
$DB -c "update memorials set first_published_at='2027-03-01 10:05+01' where id='$Q9_CM';" >/dev/null
Q9_NP=$(q9_family q9-unproven); Q9_NPM=${Q9_NP#*|}
$DB -c "delete from owner_email_verifications where owner_id='${Q9_NP%|*}'; update memorials set first_published_at='2027-03-01 10:05+01' where id='$Q9_NPM';" >/dev/null
check "09-Q: claimed once, for the asked tribute" "q9-confirm|-" "$(q9_confirm '2027-03-01 10:05:10+01' "'$Q9_CM'")|$(q9_confirm '2027-03-01 10:05:20+01')"
Q9_KEY=$($DB -t -A -c "select mail_key from publication_confirmation_mails where memorial_id='$Q9_CM';")
check "09-Q: unknown outcome, resumed once with the same key, then never" "q9-confirm|t|-|-" \
  "$(q9_confirm '2027-03-01 10:12+01')|$($DB -t -A -c "select mail_key='$Q9_KEY' and attempts=2 from publication_confirmation_mails where memorial_id='$Q9_CM';")|$(q9_confirm '2027-03-01 10:20+01')|$(q9_confirm '2027-03-01 12:00+01')"
$DB -c "update publication_confirmation_mails set attempts=1, claimed_at='2027-03-01 10:05:10+01';" >/dev/null
check "09-Q: unknown outcome older than the provider's memory of the key: never sent again" "-" "$(q9_confirm '2027-03-01 10:19+01')"
check "09-Q: explicit refusal, resumed later with a new key" "updated|-|q9-confirm|t" \
  "$(svc "select mark_publication_confirmation_v1('$Q9_CM','$Q9_KEY','failed');")|$(q9_confirm '2027-03-01 10:08+01')|$(q9_confirm '2027-03-01 10:20+01')|$($DB -t -A -c "select mail_key<>'$Q9_KEY' from publication_confirmation_mails where memorial_id='$Q9_CM';")"
Q9_KEY2=$($DB -t -A -c "select mail_key from publication_confirmation_mails where memorial_id='$Q9_CM';")
check "09-Q: a stale key marks nothing; the right one marks once" "refused|updated|refused" \
  "$(svc "select mark_publication_confirmation_v1('$Q9_CM','$Q9_KEY','sent');")|$(svc "select mark_publication_confirmation_v1('$Q9_CM','$Q9_KEY2','sent','id-1');")|$(svc "select mark_publication_confirmation_v1('$Q9_CM','$Q9_KEY2','sent');")"
check "09-Q: sent once, never again (modification, withdrawal, return online)" "-" \
  "$($DB -c "update memorials set voluntarily_withdrawn_at='2027-03-01 11:00+01' where id='$Q9_CM'; update memorials set voluntarily_withdrawn_at=null where id='$Q9_CM';" >/dev/null; q9_confirm '2027-03-01 11:30+01')"
Q9_W=$(q9_family q9-withdrawn); Q9_WM=${Q9_W#*|}
$DB -c "update memorials set first_published_at='2027-03-01 13:00+01', voluntarily_withdrawn_at='2027-03-01 13:01+01' where id='$Q9_WM';" >/dev/null
check "09-Q: withdrawn before the mail: nothing; back online within 72 h: sent; after: never" "-|q9-withdrawn|-" \
  "$(q9_confirm '2027-03-01 13:02+01')|$($DB -t -A -c "begin; update memorials set voluntarily_withdrawn_at=null where id='$Q9_WM'; select split_part(email,'@',1) from claim_publication_confirmations_v1('2027-03-02 13:00+01', null, 100); rollback;")|$($DB -t -A -c "begin; update memorials set voluntarily_withdrawn_at=null where id='$Q9_WM'; select count(*) from claim_publication_confirmations_v1('2027-03-04 13:01+01', null, 100); rollback;" | sed 's/^0$/-/')"
Q9_R=$(q9_family q9-race); $DB -c "update memorials set first_published_at='2027-03-01 14:00+01' where id='${Q9_R#*|}';" >/dev/null
q9_pids=()
for i in 1 2 3 4 5 6; do
  $DB -Atc "begin; select count(*) from claim_publication_confirmations_v1('2027-03-01 14:00:05+01', null, 100); select pg_sleep(0.15); commit;" >"$PGDATA_DIR/q9c-$i" 2>&1 & q9_pids+=($!)
done
for pid in "${q9_pids[@]}"; do wait "$pid"; done
check "09-Q: six simultaneous passes, one mail" "1" "$(cat "$PGDATA_DIR"/q9c-[1-6] | grep -c '^1$')"

echo "-- 09-Q.2 digest --"
Q9_A=$(q9_family q9-a); Q9_AO=${Q9_A%|*}; Q9_AM=${Q9_A#*|}
Q9_A2M=$(e1_complet "$Q9_AO" q9-a2 "$E1_ALL")
Q9_EMPTY=$(q9_family q9-empty)
q9_gift "$Q9_AM" '2027-02-28 09:00+01'                       # before the service opened
check "09-Q: outside 18 h - 22 h nothing leaves, the service opens" "-|t" "$(q9_digests '2027-03-01 10:00+01')|$($DB -t -A -c "select digests_from='2027-03-01 10:00+01' from family_mail_settings;")"
check "09-Q: nothing retroactive" "-" "$(q9_digests '2027-03-01 18:07+01')"
q9_words q9-a condolence '2027-03-02 09:00+01'; q9_words q9-a testimonial '2027-03-02 10:00+01'
q9_gift "$Q9_AM" '2027-03-02 11:00+01'; q9_gift "$Q9_AM" '2027-03-02 11:10+01'; q9_gift "$Q9_A2M" '2027-03-02 12:00+01'
q9_gift "${Q9_OFF#*|}" '2027-03-02 12:00+01'; q9_gift "${Q9_ON#*|}" '2027-03-02 12:00+01'; q9_gift "$Q9_NPM" '2027-03-02 12:00+01'
check "09-Q: every day by default, one mail per family; switched off and unproven addresses left alone; nothing new: nothing" \
  "q9-a daily 1/2/1/0,0/1/0/0;q9-on daily 0/1/0/0" "$(q9_digests '2027-03-02 18:07+01')"
check "09-Q: only numbers and the tribute's name leave the database" "0" \
  "$($DB -t -A -c "begin; delete from contributions_digest_log; select count(*) from claim_family_digests_v1('2027-03-02 18:07+01', 100) where memorials::text ~ 'secret|Proche'; rollback;")"
check "09-Q: a second pass the same evening: nothing" "-" "$(q9_digests '2027-03-02 18:08+01')"
check "09-Q: marked sent once" "updated|" "$(q9_mark "$Q9_AO" sent)|$(q9_mark "$Q9_AO" sent)"
q9_mark "${Q9_ON%|*}" failed >/dev/null
check "09-Q: explicit refusal resumed once the same evening, then the period joins the next day" "q9-on daily 0/1/0/0|-|q9-on daily 0/2/0/0" \
  "$(q9_digests '2027-03-02 18:17+01')|$(q9_mark "${Q9_ON%|*}" failed >/dev/null; q9_digests '2027-03-02 18:27+01')|$(q9_gift "${Q9_ON#*|}" '2027-03-03 08:00+01'; q9_digests '2027-03-03 18:07+01')"
Q9_DK=$($DB -t -A -c "select mail_key from contributions_digest_log where owner_id='${Q9_ON%|*}' and status='claimed';")
q9_gift "${Q9_ON#*|}" '2027-03-03 18:08+01'
check "09-Q: unknown outcome: same key, same period, once; then never the same news again" "q9-on daily 0/2/0/0|t|-|q9-on daily 0/1/0/0" \
  "$(q9_digests '2027-03-03 18:17+01')|$($DB -t -A -c "select bool_and(mail_key='$Q9_DK') from contributions_digest_log where owner_id='${Q9_ON%|*}' and status='claimed';")|$(q9_digests '2027-03-03 18:27+01')|$(q9_digests '2027-03-04 18:07+01')"

echo "-- 09-Q.3 rhythm --"
check "09-Q: rhythms read (default, earlier off, earlier on)" "daily|none|daily" \
  "$(svc "select read_family_digest_rhythm_v1('${Q9_EMPTY%|*}');")|$(svc "select read_family_digest_rhythm_v1('${Q9_OFF%|*}');")|$(svc "select read_family_digest_rhythm_v1('${Q9_ON%|*}');")"
svc_expect_error "09-Q: unknown rhythm refused" "select set_family_digest_rhythm_v1('$Q9_AO','hourly');" "invalid notification preference"
svc_expect_error "09-Q: unknown family refused" "select set_family_digest_rhythm_v1(gen_random_uuid(),'daily');" "notification preference refused"
svc "select set_family_digest_rhythm_v1('$Q9_AO','weekly');" >/dev/null
q9_gift "$Q9_AM" '2027-03-04 09:00+01'; q9_gift "$Q9_AM" '2027-03-07 17:00+01'
check "09-Q: weekly: nothing on Thursday, one on Sunday, nothing more that week" "-|q9-a weekly 0/2/0/0|-" \
  "$(q9_digests '2027-03-04 18:37+01')|$(q9_digests '2027-03-07 18:07+01')|$(q9_mark "$Q9_AO" sent >/dev/null; q9_gift "$Q9_AM" '2027-03-08 09:00+01'; q9_digests '2027-03-08 18:07+01')"
svc "select set_family_digest_rhythm_v1('$Q9_AO','daily');" >/dev/null
check "09-Q: weekly then daily the same Sunday: still one mail" "-" "$($DB -t -A -c "begin; delete from symbolic_offerings where memorial_id='$Q9_AM'; insert into symbolic_offerings (memorial_id, kind, idempotency_key, created_at) values ('$Q9_AM','lys',gen_random_uuid(),'2027-03-07 19:00+01'); select coalesce(string_agg(email,','),'-') from claim_family_digests_v1('2027-03-07 20:07+01',100); rollback;")"
svc "select set_family_digest_rhythm_v1('$Q9_AO','none');" >/dev/null
check "09-Q: none: nothing" "-" "$(q9_digests '2027-03-08 18:17+01')"
svc "select set_family_digest_rhythm_v1('$Q9_AO','daily');" >/dev/null
check "09-Q: coming back is dated now" "t" "$($DB -t -A -c "select digest_resumed_at > now() - interval '1 minute' from owner_notification_preferences where owner_id='$Q9_AO';")"
$DB -c "update owner_notification_preferences set digest_resumed_at='2027-03-09 10:00+01' where owner_id='$Q9_AO';" >/dev/null
q9_gift "$Q9_AM" '2027-03-09 11:00+01'
check "09-Q: after coming back, what arrived meanwhile is not caught up" "q9-a daily 0/1/0/0" "$(q9_digests '2027-03-09 18:07+01')"
q9_mark "$Q9_AO" sent >/dev/null
svc "select set_family_digest_rhythm_v1('$Q9_AO','weekly');" >/dev/null
q9_gift "$Q9_AM" '2027-03-10 09:00+01'; q9_gift "$Q9_AM" '2027-03-15 09:00+01'
check "09-Q: a missed Sunday is caught up until Wednesday, on Sunday's period" "q9-a weekly 0/1/0/0" "$(q9_digests '2027-03-16 18:07+01')"

echo "-- 09-Q.4 what must stay silent, order, races --"
q9_mark "$Q9_AO" sent >/dev/null
Q9_P=$(q9_family q9-private); q9_gift "${Q9_P#*|}" '2027-03-17 09:00+01'
$DB -c "update memorials set voluntarily_withdrawn_at='2027-03-17 10:00+01' where id='${Q9_P#*|}';" >/dev/null
Q9_X=$(q9_family q9-expired); q9_gift "${Q9_X#*|}" '2027-03-17 09:00+01'
$DB -c "alter table memorials disable trigger user; update memorials set complete_started_at='2027-02-27 12:00+01', complete_until='2027-03-17 10:00+01', complete_recovery_until='2027-06-17 10:00+01', complete_archive_until='2028-06-17 10:00+01' where id='${Q9_X#*|}'; alter table memorials enable trigger user;" >/dev/null
Q9_H=$(q9_family q9-rejected); q9_words q9-rejected testimonial '2027-03-17 09:00+01'
$DB -c "update messages set status='rejected' where memorial_id='${Q9_H#*|}';" >/dev/null
check "09-Q: private, expired, already examined: no mail" "-" "$(q9_digests '2027-03-17 18:07+01')"
check "09-Q: the expired tribute of the previous check really was" "f" "$($DB -t -A -c "select memorial_publicly_visible_v1('${Q9_X#*|}','2027-03-17 18:07+01');")"
# Exactly fourteen days after q9-on's last mail both would have waited since the same instant: a day earlier.
q9_gift "${Q9_ON#*|}" '2027-03-17 09:00+01'; q9_gift "${Q9_EMPTY#*|}" '2027-03-17 09:00+01'
check "09-Q: a cap serves who has waited longest, the other leaves on the next pass" "q9-empty|q9-on" \
  "$(svc "select split_part(email,'@',1) from claim_family_digests_v1('2027-03-17 18:07+01',1);")|$(q9_mark "${Q9_EMPTY%|*}" sent >/dev/null; svc "select split_part(email,'@',1) from claim_family_digests_v1('2027-03-17 18:17+01',1);")"
q9_mark "${Q9_ON%|*}" sent >/dev/null
q9_gift "${Q9_EMPTY#*|}" '2027-03-19 09:00+01'
q9_pids=()
for i in 1 2 3 4 5 6; do
  $DB -Atc "begin; select count(*) from claim_family_digests_v1('2027-03-19 18:07+01', 100); select pg_sleep(0.15); commit;" >"$PGDATA_DIR/q9d-$i" 2>&1 & q9_pids+=($!)
done
for pid in "${q9_pids[@]}"; do wait "$pid"; done
check "09-Q: six simultaneous passes, one digest" "1" "$(cat "$PGDATA_DIR"/q9d-[1-6] | grep -c '^1$')"
check "09-Q: the journals forget after 90 days" "0|0" "$(q9_digests '2027-07-01 18:07+02' >/dev/null; $DB -t -A -c "select (select count(*) from contributions_digest_log where digest_day < '2027-04-02') || '|' || (select count(*) from publication_confirmation_mails);")"

echo "-- 09-Q.5 the founder's two scripts: stop, start --"
q9_op() { $DB -t -A -f "$REPO_ROOT/supabase/operations/chef09_courriels_familles_$1.sql" | cut -d'|' -f1; }
q9_now() { svc "select count(*) from claim_publication_confirmations_v1(now(), (select m.id from memorials m join owners o on o.id = m.owner_id where split_part(o.email,'@',1) = '$1'), 1);"; }
q9_new() { local m; m=$(q9_family "$1"); $DB -c "update memorials set first_published_at=now() where id='${m#*|}';" >/dev/null; }
q9_gift "${Q9_EMPTY#*|}" '2027-07-02 09:00+02'
check "09-Q: stopped: what was waiting stays, nothing leaves" "q9-empty|ARRÊTÉS|-|ARRÊTÉS" \
  "$($DB -t -A -c "begin; select split_part(email,'@',1) from claim_family_digests_v1('2027-07-02 18:07+02', 100); rollback;")|$(q9_op arreter)|$(q9_digests '2027-07-02 18:07+02')|$(q9_op arreter)"
q9_new q9-while-stopped
check "09-Q: published while stopped: no mail, neither then nor after the start" "0|DÉMARRÉS|0" \
  "$(q9_now q9-while-stopped)|$(q9_op demarrer)|$(q9_now q9-while-stopped)"
Q9_SINCE=$($DB -t -A -c "select confirmations_from || '|' || digests_from from family_mail_settings;")
q9_new q9-restarted
check "09-Q: published right after the start: one mail, without waiting for a pass; starting again keeps the date" "1|DÉMARRÉS|same" \
  "$(q9_now q9-restarted)|$(q9_op demarrer)|$([ "$Q9_SINCE" = "$($DB -t -A -c "select confirmations_from || '|' || digests_from from family_mail_settings;")" ] && echo same)"
DB="$Q9_MAIN_DB"
