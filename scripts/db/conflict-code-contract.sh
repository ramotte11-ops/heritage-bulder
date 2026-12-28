# Sourced by test-local.sh after cultural-gestures-contract.sh (QG-QUAL-01, migration 20261228090000).
# A conflict leaves every database function as HA409. 40001 is forbidden: a PostgREST older than 16 replays it
# forever (PostgREST #3673), and production runs 14.18. Reuses uh_rev, uh_draft, uh_state and b2_draft.
check "conflicts: no database function raises 40001 any more" "0" \
  "$($DB -t -A -c "select count(*) from pg_proc where pronamespace::regnamespace::text !~ '^(pg_|information_schema)' and prosrc like '%40001%';")"
check "conflicts: postflight without a single ECHEC" "0" \
  "$($DB -t -A -f "$REPO_ROOT/supabase/verifications/chef14_conflits_postflight.sql" | grep -c 'ECHEC' || true)"
IFS='|' read -r CC_O CC_A CC_M <<<"$(b2_draft cc-family)"
CC_R=$(uh_rev "$CC_M"); CC_BEFORE=$(uh_state "$CC_M")
check "conflicts: a stale draft save is refused as HA409" "HA409" \
  "$($DB -t -A -v VERBOSITY=sqlstate -c "$(uh_draft "$CC_M" "$CC_O" $((CC_R + 7)) 1.4)" 2>&1 | grep -o '[0-9A-Z]\{5\}$')"
check "conflicts: ... and nothing was written" "$CC_BEFORE" "$(uh_state "$CC_M")"
check "conflicts: rollback then migration give back the very same functions" "same|0|21" "$(
  CC_ALL="select md5(string_agg(pg_get_functiondef(oid) || coalesce(proacl::text, ''), '' order by oid)) from pg_proc where pronamespace = 'public'::regnamespace and prokind = 'f'"
  CC_OLD="select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%40001%'"
  A=$($DB -t -A -c "$CC_ALL"); B=$($DB -t -A -c "$CC_OLD")
  $DB -f "$REPO_ROOT/supabase/rollbacks/20261228090000_chef14_conflict_code.down.sql" >/dev/null
  C=$($DB -t -A -c "$CC_OLD")
  $DB -f "$REPO_ROOT/supabase/migrations/20261228090000_chef14_conflict_code.sql" >/dev/null
  D=$($DB -t -A -c "$CC_ALL")
  echo "$([ "$A" = "$D" ] && echo same || echo DIFF)|$B|$C")"
