# shellcheck shell=bash
# Chef 10 — 10-C.1-A : fondations transactionnelles du commerce Stripe Direct,
# sur la base jetable de scripts/db/test-local.sh.
#
# Sourcé par test-local.sh APRÈS toutes les autres suites : réutilise $DB,
# $PSQL, $PGDATA_DIR, $DB_NAME, check, svc, q8_draft, q8_anchor, q8_ready,
# q8_v2_sql. Aucun appel Stripe : les sessions, remboursements, contestations
# et événements sont construits ici sous la forme normalisée que
# l'application produira après relecture chez Stripe. Aucun identifiant
# Stripe réel : préfixes de forme seulement.
#
# Les courses (créations concurrentes, paiement contre suppression dans les
# deux ordres, conversion par un autre canal) utilisent de VRAIES
# transactions PostgreSQL parallèles : la première garde le verrou (pg_sleep),
# la seconde est observée en attente de verrou dans pg_stat_activity.
#
# Le temps est simulé en reculant les horodatages d'une ligne
# (session_replication_role = replica : déclencheurs de garde suspendus pour
# CETTE instruction de banc seulement, jamais dans une migration).

cm_q() { $DB -t -A -c "$*"; }
cm_err() { $DB -t -A -c "set role service_role; $*" 2>&1 || true; }
CM_PRICE='{"price_id":"price_BenchComplete","product_id":"prod_BenchHeritage","unit_amount":11900,"currency":"eur","tax_behavior":"inclusive","version":"bench-v1"}'
CM_PRICE_V2='{"price_id":"price_BenchComplete2","product_id":"prod_BenchHeritage","unit_amount":11900,"currency":"eur","tax_behavior":"inclusive","version":"bench-v2"}'
CM_ACTOR=$(cm_q "select gen_random_uuid();")

cm_owner() {
  # $1 tag -> owner id, email verified (QG-004B: conversion requires it)
  local own; own=$(cm_q "insert into owners(auth_user_id,email) values(gen_random_uuid(),'$1-'||substr(md5(random()::text),1,8)||'@example.test') returning id;")
  cm_q "select record_owner_email_verification_v1(auth_user_id,email,'email_otp') from owners where id='$own';" >/dev/null
  echo "$own"
}
cm_auth() { cm_q "select auth_user_id from owners where id='$1';"; }
cm_owner_of() { cm_q "select owner_id from memorials where id='$1';"; }
cm_draft() { q8_draft "$(cm_owner "$1")"; }
cm_published() {
  # $1 tag -> published « avis » memorial
  local own mem slug data
  own=$(cm_owner "$1"); mem=$(q8_draft "$own"); q8_anchor "$mem" "$own" >/dev/null
  slug="c1a$(cm_q "select substr(md5(random()::text),1,9);")"
  data='{"hero":{"displayName":"Commerce bench"}}'
  q8_ready "$mem" "$slug" "$data"
  svc "$(q8_v2_sql "$mem" "$own" "$slug" avis "$data")" >/dev/null
  echo "$mem"
}
cm_jf() {
  # $1 SQL expression returning jsonb, then field names -> "f1|f2|..."
  local call="$1"; shift; local expr="" f
  for f in "$@"; do expr="${expr:+$expr || '|' || }coalesce(r->>'$f','-')"; done
  svc "select $expr from (select $call as r) t;"
}
cm_begin_call() { echo "begin_checkout_order_v1('test','$(cm_owner_of "$1")','$1','${2:-$CM_PRICE}'::jsonb,'https://heritage.test/ok','https://heritage.test/cancel')"; }
cm_begin() { cm_jf "$(cm_begin_call "$1" "${2:-}")" "${@:3}"; }
cm_record() {
  cm_jf "record_checkout_session_v1('test','$1',c1a_bench.sid('$1'),'https://checkout.stripe.com/c/pay/'||c1a_bench.sid('$1'),(select requested_expires_at from c1a_bench.order_dates('$1')))" outcome payment_state
}
cm_open() {
  # $1 memorial -> order id of a recorded, open session
  local o
  o=$(cm_begin "$1" "" order_id)
  cm_record "$o" >/dev/null
  echo "$o"
}
cm_session() { local over="${4:-}"; [ -z "$over" ] && over='{}'; cm_q "select c1a_bench.session('$1','$2','$3','$over'::jsonb);"; }
cm_apply() {
  # $1 order, $2 status, $3 payment_status, $4 overrides -> payment|grant
  local s; s=$(cm_session "$1" "$2" "$3" "${4:-}")
  cm_jf "apply_checkout_session_v1('test','$s'::jsonb,'bench')" payment_state grant_state
}
cm_state() { cm_q "select payment_state||'|'||grant_state||'|'||financial_state from commerce_orders where id='$1';"; }
cm_shift() {
  # $1 order, $2 interval : the order's clock moves back
  cm_q "set session_replication_role = replica;
        update commerce_orders set create_started_at = create_started_at - interval '$2',
          last_create_attempt_at = last_create_attempt_at - interval '$2', replay_deadline = replay_deadline - interval '$2',
          requested_expires_at = requested_expires_at - interval '$2', session_expires_at = session_expires_at - interval '$2',
          created_at = created_at - interval '$2', next_reconcile_at = next_reconcile_at - interval '$2'
         where id = '$1';" >/dev/null
}
cm_incident() { cm_q "select coalesce(string_agg(priority||':'||state||':'||blocks_new_checkout||':'||recommended_action, ',' order by created_at),'-') from commerce_incidents where order_id='$1' and incident_type='$2';"; }
cm_wait() {
  # $1 application_name, $2 'sleep' | 'lock'
  local i cond
  if [ "$2" = sleep ]; then cond="wait_event='PgSleep'"; else cond="wait_event_type='Lock'"; fi
  for i in {1..200}; do
    [[ $(cm_q "select count(*) from pg_stat_activity where application_name='$1' and $cond;") -ge 1 ]] && return 0
    sleep 0.03
  done
  return 0
}
# 10-C.1-I — contrat Chef 11 intégré (11-E.3-B.5/B.6) : l'opération historique
# `confirm` de owner_memorial_deletion_v1 est désormais REFUSÉE. Une fermeture
# définitive passe par :
#   prepare  : prepare_memorial_deletion_v2 (préparation durable = ÉTAT B :
#              hommage masqué, pierre tombale, permanently_deleted_at posés) ;
#   finalize : reçu réclamé dans le registre indépendant, scellé, vérifié par
#              son empreinte, puis finalisation (armement de la purge) ;
#   close    : les deux, par la fixture du Chef 11 confirm_memorial_deletion_fixture
#              (scripts/db/deletion-register-fixture.sql), qui n'emprunte QUE
#              les fonctions réelles du registre : aucun contournement.
# Époque et empreinte de configuration : celles de la fixture du Chef 11.
CM_REG_EPOCH='9b1df332-5e14-4bf1-8c30-2a9619af9905'
cm_delete_sql() {
  # $1 memorial, $2 operation (open|close|prepare|cancel…), $3 intent -> SQL returning the outcome
  local own auth; own=$(cm_owner_of "$1"); auth=$(cm_auth "$own")
  case "$2" in
    close) echo "select confirm_memorial_deletion_fixture('$1','$own','$auth','draft','$3')->>'outcome'" ;;
    prepare) echo "select prepare_memorial_deletion_v2('$1','$own','$auth','draft','$3',null,'$CM_REG_EPOCH',repeat('a',64))->>'outcome'" ;;
    *) echo "select owner_memorial_deletion_v1('$1','$own','$auth','$2','draft'${3:+,'$3'})->>'outcome'" ;;
  esac
}
cm_finalize_sql() {
  # $1 operation id (= intent) -> 'finalized' once its receipt is claimed, sealed, verified and finished
  echo "select c1a_bench.finalize_deletion('$1')"
}
cm_intent() { svc "select r->>'intent' from (select owner_memorial_deletion_v1('$1','$(cm_owner_of "$1")','$(cm_auth "$(cm_owner_of "$1")")','open','draft') r) t;"; }

# Outils de banc, hors du schéma public (la liste blanche C3 ne les voit pas).
$DB >/dev/null <<'SQL'
create schema c1a_bench;
-- 10-C.1-I : finalisation d'une opération préparée, par les SEULES fonctions
-- réelles du registre (réclamation du rang, scellement, empreinte, fin).
create function c1a_bench.finalize_deletion(p_id uuid) returns text language plpgsql as $$
declare
  epoch constant uuid := '9b1df332-5e14-4bf1-8c30-2a9619af9905';
  claimed jsonb;
  sealed text;
begin
  claimed := public.claim_memorial_deletion_receipt_v2(epoch,repeat('a',64));
  if (claimed->>'id')::uuid is distinct from p_id then return 'claimed_other:'||coalesce(claimed->>'id','none'); end if;
  sealed := public.seal_memorial_deletion_receipt_v1(p_id,'bench:'||p_id);
  if not public.finish_memorial_deletion_receipt_v2(epoch,repeat('a',64),p_id,encode(sha256(convert_to(sealed,'UTF8')),'hex'))
    then return 'not_finished'; end if;
  return 'finalized';
end;
$$;
create function c1a_bench.sid(o uuid) returns text language sql immutable
  as $$ select 'cs_test_' || replace(o::text, '-', '') $$;
create function c1a_bench.order_dates(o uuid) returns table (requested_expires_at timestamptz)
  language sql stable security definer set search_path = ''
  as $$ select c.requested_expires_at from public.commerce_orders c where c.id = o $$;
create function c1a_bench.session(p_order uuid, p_status text, p_pay text, p_over jsonb) returns jsonb
  language sql stable set search_path = ''
  as $$
    select jsonb_build_object(
      'id', coalesce(o.checkout_session_id, c1a_bench.sid(o.id)), 'livemode', o.environment = 'live',
      'mode', 'payment', 'status', p_status, 'payment_status', p_pay,
      'client_reference_id', o.id::text, 'metadata_order_id', o.id::text,
      'metadata_memorial_id', o.memorial_id::text, 'metadata_environment', o.environment,
      'currency', 'eur', 'line_count', 1, 'price_id', o.price_ref, 'product_id', o.product_ref, 'quantity', 1,
      'amount_subtotal', o.unit_amount_cents, 'amount_discount', 0, 'amount_tax', 0, 'amount_total', o.unit_amount_cents,
      'payment_intent_id', case when p_pay = 'paid' then 'pi_' || substr(md5(o.id::text), 1, 24) end,
      'discount_count', 0, 'async_payment_failed', false) || p_over
    from public.commerce_orders o where o.id = p_order
  $$;
grant usage on schema c1a_bench to service_role;
grant execute on function c1a_bench.sid(uuid), c1a_bench.order_dates(uuid) to service_role;
SQL

# ---------------------------------------------------------------------
echo "-- C1A-0 : posture (environnement fermé par défaut, RLS, droits)"
check "C1A: without a declared environment every commerce function refuses (fail closed)" "1|1|1" \
  "$(cm_err "select $(cm_begin_call "$(cm_draft c1a-closed)");" | grep -c 'commerce environment not configured')|$(cm_err "select record_stripe_event_v1('test','evt_bench0','checkout.session.completed','checkout.session','cs_test_x0',now(),false);" | grep -c 'not configured')|$(cm_q "select count(*) from commerce_orders;" | grep -c '^0$')"
cm_q "insert into commerce_settings(environment) values ('test');" >/dev/null
check "C1A: a test database cannot be removed nor switched live then back to test" "1|1" \
  "$($DB -c "delete from commerce_settings;" 2>&1 | grep -c 'cannot be removed' || true)|$($DB -c "begin; update commerce_settings set environment='live'; update commerce_settings set environment='test'; rollback;" 2>&1 | grep -c 'never returns to test' || true)"
check "C1A: the wrong environment is refused (HC403)" "1" \
  "$(cm_err "select $(cm_begin_call "$(cm_draft c1a-env)" | sed "s/('test'/('live'/");" | grep -c 'commerce environment mismatch')"
check "C1A: 9 foundational commerce tables (R1: commerce_payments), RLS enabled on all, no privilege for anon, authenticated or service_role" "9|9|0" \
  "$(cm_q "select count(*) || '|' || count(*) filter (where c.relrowsecurity) || '|' || count(*) filter (where exists (
      select 1 from unnest(array['anon','authenticated','service_role']) r, unnest(array['select','insert','update','delete','truncate','references','trigger']) p
       where has_table_privilege(r, c.oid, p)))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and (c.relname like 'commerce\_%' or c.relname like 'stripe\_%')
     and c.relname not like 'commerce\_price\_%'
     and c.relname not like 'commerce\_refund\_request%';")"
check "C1A: identity sequences of the journals are closed to every client role" "0" \
  "$(cm_q "select count(*) from pg_class s join pg_namespace n on n.oid = s.relnamespace, unnest(array['anon','authenticated','service_role']) r
            where n.nspname = 'public' and s.relkind = 'S' and (s.relname like 'commerce\_%') and has_sequence_privilege(r, s.oid, 'usage');")"
CM_ENTRY="begin_checkout_order_v1 record_checkout_session_v1 mark_checkout_order_unknown_v1 mark_checkout_create_failed_v1 begin_checkout_replay_v1 resolve_checkout_order_absent_v1 apply_checkout_session_v1 decide_held_commerce_order_v1 claim_checkout_orders_for_reconcile_v1 read_checkout_order_for_owner_v1 record_stripe_event_v1 claim_stripe_event_v1 claim_stripe_events_v1 finish_stripe_event_v1 record_commerce_refund_v1 record_commerce_dispute_v1 resolve_commerce_incident_v1 authorize_commerce_promotion_v1 revoke_commerce_promotion_v1 read_commerce_incidents_v1 read_commerce_order_admin_v1"
CM_INTERNAL="commerce_require_environment_v1 commerce_check_payload_v1 commerce_open_incident_v1 commerce_set_order_states_v1 commerce_memorial_checkout_block_v1 commerce_lock_order_v1 commerce_decide_grant_v1 commerce_recompute_financial_v1 commerce_record_financial_object_v1 guard_commerce_settings_v1 guard_commerce_append_only_v1 guard_commerce_order_immutables_v1 commerce_open_incident_v2 commerce_record_payment_v1 commerce_recompute_payment_v1 commerce_payment_incompatibility_v1 guard_commerce_payment_v1"
cm_in() { local w out=""; for w in $1; do out="${out:+$out,}'$w'"; done; echo "$out"; }
check "C1A: 21 entry points, SECURITY DEFINER, search_path empty, service_role only" "21|21|0|21" \
  "$(cm_q "select count(*) || '|' || count(*) filter (where p.prosecdef and p.proconfig @> array['search_path=\"\"']) || '|' ||
      count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) || '|' ||
      count(*) filter (where has_function_privilege('service_role', p.oid, 'execute'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ($(cm_in "$CM_ENTRY"));")"
check "C1A: 17 internal helpers (R1: +5) executable by no client role, not even service_role" "17|0" \
  "$(cm_q "select count(*) || '|' || count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ($(cm_in "$CM_INTERNAL"));")"
check "C1A: anon and authenticated cannot read an order nor open a checkout" "1|1|1" \
  "$($DB -c "set role authenticated; select count(*) from commerce_orders;" 2>&1 | grep -c 'permission denied' || true)|$($DB -c "set role anon; select count(*) from stripe_webhook_events;" 2>&1 | grep -c 'permission denied' || true)|$($DB -c "set role authenticated; select $(cm_begin_call "$(cm_draft c1a-client)");" 2>&1 | grep -c 'permission denied' || true)"
check "C1A: no personal-data column in commerce tables (email, name, address, phone, payload)" "0" \
  "$(cm_q "select count(*) from information_schema.columns where table_schema='public' and (table_name like 'commerce\_%' or table_name like 'stripe\_%')
            and column_name ~ '(^|_)(email|e_mail|name|address|phone|payload|body|raw|ip)(_|$)';")"
check "C1A: no foreign key from commerce tables cascades or nulls on delete" "0" \
  "$(cm_q "select count(*) from pg_constraint c join pg_class t on t.oid = c.conrelid where c.contype='f' and (t.relname like 'commerce\_%' or t.relname like 'stripe\_%') and c.confdeltype <> 'r';")"

# ---------------------------------------------------------------------
echo "-- C1A-1 : paiement et activation (R-A)"
CM_M1=$(cm_draft c1a-s1)
CM_R1=$(svc "select $(cm_begin_call "$CM_M1");")
CM_O1=$(cm_q "select '$CM_R1'::jsonb->>'order_id';")
check "C1A A1: creation returns the order, its idempotency key and the exact create parameters" "create|heritage-checkout:$CM_O1|$CM_O1|1|true|payment|true" \
  "$(cm_q "select r->>'outcome' || '|' || (r->>'idempotency_key') || '|' || (r#>>'{create_params,client_reference_id}') || '|' ||
      jsonb_array_length(r#>'{create_params,line_items}') || '|' || (r#>>'{create_params,allow_promotion_codes}') || '|' || (r#>>'{create_params,mode}') || '|' ||
      ((r#>>'{create_params,expires_at}')::bigint = extract(epoch from o.requested_expires_at)::bigint)
      from (select '$CM_R1'::jsonb r) x, commerce_orders o where o.id = '$CM_O1';")"
check "C1A A1: stored create parameters = returned ones; absolute expiry 2 h, whole second; replay deadline before Stripe's 30 min floor" "true|true|true|true" \
  "$(cm_q "select (create_params = '$CM_R1'::jsonb->'create_params') || '|' || (requested_expires_at = date_trunc('second', requested_expires_at)) || '|' ||
      (requested_expires_at - create_started_at between interval '1 hour 59 minutes' and interval '2 hours') || '|' ||
      (replay_deadline = least(create_started_at + interval '20 hours', requested_expires_at - interval '35 minutes'))
      from commerce_orders where id='$CM_O1';" | tr -d ' ')"
check "C1A A1: the session is recorded, the order opens" "recorded|open" "$(cm_record "$CM_O1")"
check "C1A A3: a second click reuses the same session URL" "reuse|$CM_O1|https://checkout.stripe.com/c/pay/$(cm_q "select c1a_bench.sid('$CM_O1');")" \
  "$(cm_begin "$CM_M1" "" outcome order_id checkout_url)"
check "C1A A8: the owner reads the order state; another owner reads nothing" "found|open|not_found" \
  "$(cm_jf "read_checkout_order_for_owner_v1('test','$CM_O1','$(cm_owner_of "$CM_M1")')" outcome payment_state)|$(cm_jf "read_checkout_order_for_owner_v1('test','$CM_O1','$(cm_owner c1a-stranger)')" outcome)"
check "C1A A5: a verified paid session grants Premium through upgrade_memorial_access_v1" "paid|granted" "$(cm_apply "$CM_O1" complete paid)"
check "C1A A5: unpublished memorial becomes complet, pending publication, never published" "complet|draft|true|true|true" \
  "$(cm_q "select access_level||'|'||status||'|'||(first_published_at is null)||'|'||complete_pending_publication||'|'||(complete_started_at is null) from memorials where id='$CM_M1';")"
check "C1A A5: one upgrade journaled, source direct_payment, reference stripe:<session>" "1|direct_payment" \
  "$(cm_q "select count(*)||'|'||max(source) from memorial_access_events where memorial_id='$CM_M1' and event='access.upgraded' and external_reference='stripe:'||c1a_bench.sid('$CM_O1');")"
for i in 1 2 3; do cm_apply "$CM_O1" complete paid >/dev/null; done
check "C1A I6: the session replayed three times changes nothing (one ledger entry, one upgrade)" "1|1|paid|granted|collected|11900" \
  "$(cm_q "select (select count(*) from commerce_ledger_entries where order_id='$CM_O1')||'|'||(select count(*) from memorial_access_events where memorial_id='$CM_M1' and event='access.upgraded')||'|'||payment_state||'|'||grant_state||'|'||financial_state||'|'||amount_collected from commerce_orders where id='$CM_O1';")"
check "C1A: every axis transition is journaled (creating>open>paid, pending>granted, none>collected)" "financial:none>collected,grant:pending>granted,payment:creating>open,payment:open>paid" \
  "$(cm_q "select string_agg(axis||':'||from_state||'>'||to_state, ',' order by axis, id) from commerce_order_transitions where order_id='$CM_O1';")"
check "C1A B1: a complete memorial cannot open a new attempt" "refused|already_complete" "$(cm_begin "$CM_M1" "" outcome reason)"

CM_M2=$(cm_published c1a-s2); CM_O2=$(cm_open "$CM_M2")
check "C1A R-A2: published memorial: granted, still published, ten years start at payment" "paid|granted|complet|published|true|false" \
  "$(cm_apply "$CM_O2" complete paid)|$(cm_q "select access_level||'|'||status||'|'||(complete_started_at is not null)||'|'||complete_pending_publication from memorials where id='$CM_M2';")"

CM_M3=$(cm_published c1a-s3); CM_OW3=$(cm_owner_of "$CM_M3")
svc "select set_memorial_withdrawal_v1('$CM_M3','$CM_OW3','$(cm_auth "$CM_OW3")',true,$(cm_q "select publication_visibility_revision from memorials where id='$CM_M3';"));" >/dev/null
CM_O3=$(cm_open "$CM_M3")
check "C1A R-A3: withdrawn memorial: converted, STAYS withdrawn, ten years start at payment, not public" "paid|granted|complet|true|true|false" \
  "$(cm_apply "$CM_O3" complete paid)|$(cm_q "select access_level||'|'||(voluntarily_withdrawn_at is not null)||'|'||(complete_started_at is not null)||'|'||memorial_publicly_visible_v1(id, now()) from memorials where id='$CM_M3';")"

# ---------------------------------------------------------------------
CM_M5=$(cm_draft c1a-s5); CM_OW5=$(cm_owner_of "$CM_M5")
cm_q "delete from owner_email_verifications where owner_id='$CM_OW5';" >/dev/null
check "C1A A1: an owner without a verified address cannot open an attempt (QG-004B, before any payment)" "refused|email_not_verified|0" \
  "$(cm_begin "$CM_M5" "" outcome reason)|$(cm_q "select count(*) from commerce_orders where memorial_id='$CM_M5';")"
CM_M5B=$(cm_draft c1a-s5b); CM_O5B=$(cm_open "$CM_M5B")
cm_q "delete from owner_email_verifications where owner_id='$(cm_owner_of "$CM_M5B")';" >/dev/null
check "C1A I8: verification lapsed before the payment: the engine refuses, payment kept, held + incident, never lost" "paid|held|1|P2:open:true:verify_payment|avis" \
  "$(cm_apply "$CM_O5B" complete paid)|$(cm_q "select count(*) from commerce_ledger_entries where order_id='$CM_O5B' and entry_type='payment';")|$(cm_incident "$CM_O5B" upgrade_refused)|$(cm_q "select access_level from memorials where id='$CM_M5B';")"
CM_M5C=$(cm_draft c1a-s5c); CM_O5C=$(cm_begin "$CM_M5C" "" order_id)
check "C1A A5: paid before the session was even recorded (webhook first): granted; the late record is a no-op" "paid|granted|noop|paid" \
  "$(cm_apply "$CM_O5C" complete paid)|$(cm_record "$CM_O5C")"
CM_M5D=$(cm_draft c1a-s5d); CM_O5D=$(cm_open "$CM_M5D"); CM_S5D=$(cm_session "$CM_O5D" complete paid)
for t in 1 2 3; do PGAPPNAME=c1a-par-$t $DB -t -A -c "set role service_role; select r->>'grant_state' from (select apply_checkout_session_v1('test','$CM_S5D'::jsonb,'parallel') r) t;" >"$PGDATA_DIR/c1a-par-$t" 2>&1 & done; wait
check "C1A I6: webhook, return page and reconciliation apply the same payment in parallel: one grant, one ledger entry" "granted|1|1|0" \
  "$(sort -u "$PGDATA_DIR"/c1a-par-? | tr '\n' ' ' | sed 's/ $//')|$(cm_q "select count(*) from commerce_ledger_entries where order_id='$CM_O5D';")|$(cm_q "select count(*) from memorial_access_events where memorial_id='$CM_M5D' and event='access.upgraded';")|$(grep -c ERROR "$PGDATA_DIR"/c1a-par-? | awk -F: '{s+=$2} END {print s}')"
# R1 (attendu corrigé par 10-C.1-A-R1) : le second encaissement est un paiement
# excédentaire rattaché, avec son PROPRE incident visant CE paiement.
check "C1A I8/R1: a second paid session for the same order: no grant, excess payment attached, its own P2 refund incident" "session_conflict|2|excess:collected|P2:open:true:refund_full_payment:excess" \
  "$(cm_jf "apply_checkout_session_v1('test','$(cm_session "$CM_O5D" complete paid '{"id":"cs_test_SecondBench","payment_intent_id":"pi_SecondBench"}')'::jsonb,'bench')" outcome)|$(cm_q "select count(*) from commerce_ledger_entries where order_id='$CM_O5D';")|$(cm_q "select role||':'||financial_state from commerce_payments where payment_intent_id='pi_SecondBench';")|$(cm_q "select coalesce(string_agg(i.priority||':'||i.state||':'||i.blocks_new_checkout||':'||i.recommended_action||':'||p.role, ','),'-') from commerce_incidents i join commerce_payments p on p.id=i.payment_id where i.order_id='$CM_O5D' and i.incident_type='excess_payment';")"

echo "-- C1A-2 : créations concurrentes et double paiement (R-B)"
CM_M4=$(cm_draft c1a-s4); CM_DIR=$(mktemp -d "$PGDATA_DIR/c1a.XXXXXXXX")
PGAPPNAME=c1a-begin-a $DB -t -A -c "begin; set local role service_role; select r->>'outcome' from (select $(cm_begin_call "$CM_M4") r) t; select pg_sleep(3); commit;" >"$CM_DIR/a" 2>"$CM_DIR/a.err" &
CM_PA=$!; cm_wait c1a-begin-a sleep
PGAPPNAME=c1a-begin-b $DB -t -A -c "set role service_role; select r->>'outcome' || ':' || coalesce(r->>'reason','-') from (select $(cm_begin_call "$CM_M4") r) t;" >"$CM_DIR/b" 2>"$CM_DIR/b.err" &
CM_PB=$!; cm_wait c1a-begin-b lock
check "C1A R-B11: the second concurrent creation waits on the memorial lock" "1" \
  "$(cm_q "select count(*) from pg_stat_activity where application_name='c1a-begin-b' and wait_event_type='Lock';")"
wait "$CM_PA"; wait "$CM_PB"
check "C1A R-B11: two concurrent creations -> one order; the second sees it in progress" "create|in_progress:attempt_in_progress|1|0" \
  "$(head -n 1 "$CM_DIR/a")|$(head -n 1 "$CM_DIR/b")|$(cm_q "select count(*) from commerce_orders where memorial_id='$CM_M4';")|$(cat "$CM_DIR/a.err" "$CM_DIR/b.err" | grep -c 'ERROR' || true)"
CM_O4=$(cm_q "select id from commerce_orders where memorial_id='$CM_M4';"); cm_record "$CM_O4" >/dev/null
for t in x y; do svc "select r->>'outcome' || ':' || coalesce(r->>'checkout_url','-') from (select $(cm_begin_call "$CM_M4") r) t;" >"$CM_DIR/$t" & done; wait
check "C1A R-B11: two simultaneous tabs on an open session get the same URL, still one order" "1|reuse|1" \
  "$(sort -u "$CM_DIR/x" "$CM_DIR/y" | wc -l | tr -d ' ')|$(cut -d: -f1 "$CM_DIR/x")|$(cm_q "select count(*) from commerce_orders where memorial_id='$CM_M4';")"
check "C1A I3: the database itself refuses a second pre-payment attempt" "1" \
  "$($DB -c "insert into commerce_orders (environment,memorial_id,owner_id,price_ref,product_ref,price_version,unit_amount_cents,currency,tax_behavior,idempotency_key,create_params,requested_expires_at,replay_deadline,create_started_at,last_create_attempt_at,id)
      select 'test',memorial_id,owner_id,price_ref,product_ref,price_version,unit_amount_cents,currency,tax_behavior,'heritage-checkout:'||x.id,'{}',requested_expires_at,replay_deadline,create_started_at,last_create_attempt_at,x.id
      from commerce_orders, (select gen_random_uuid() id) x where commerce_orders.id='$CM_O4';" 2>&1 | grep -c 'commerce_orders_one_attempt_per_memorial' || true)"
check "C1A R-B12: tariff changed -> expire first (session named), never a second session" "expire_first|$(cm_q "select c1a_bench.sid('$CM_O4');")" \
  "$(cm_begin "$CM_M4" "$CM_PRICE_V2" outcome session_id)"
cm_q "update commerce_orders set session_expires_at = now() + interval '5 minutes' where id='$CM_O4';" >/dev/null
check "C1A R-B12: session too close to its expiry -> expire first" "expire_first" "$(cm_begin "$CM_M4" "" outcome)"
check "C1A R-B13: the expiry fails because the session was already paid -> A5, no new session" "paid|granted|refused|already_complete|1" \
  "$(cm_apply "$CM_O4" complete paid)|$(cm_begin "$CM_M4" "" outcome reason)|$(cm_q "select count(*) from commerce_orders where memorial_id='$CM_M4';")"
CM_M4B=$(cm_draft c1a-s4b); CM_O4B=$(cm_open "$CM_M4B")
check "C1A R-B12: expired session applied, then a new attempt opens" "expired|not_applicable|create" \
  "$(cm_apply "$CM_O4B" expired unpaid)|$(cm_begin "$CM_M4B" "$CM_PRICE_V2" outcome)"

echo "-- C1A-3 : créations ambiguës et abandonnées (correction C)"
CM_M6=$(cm_draft c1a-s6); CM_R6=$(svc "select $(cm_begin_call "$CM_M6");"); CM_O6=$(cm_q "select '$CM_R6'::jsonb->>'order_id';")
check "C1A B3: no response -> unknown, still blocking" "unknown|in_progress|attempt_in_progress" \
  "$(cm_jf "mark_checkout_order_unknown_v1('test','$CM_O6','timeout')" payment_state)|$(cm_begin "$CM_M6" "" outcome reason)"
check "C1A C: an ambiguous creation is never classed as a definitive failure" "refused|ambiguous|unknown" \
  "$(cm_jf "mark_checkout_create_failed_v1('test','$CM_O6','invalid_request')" outcome reason payment_state)"
check "C1A C: proof of absence refused before the replay window closes and before the requested expiry" "insufficient_proof" \
  "$(cm_jf "resolve_checkout_order_absent_v1('test','$CM_O6',jsonb_build_object('complete',true,'created_from',(now()-interval '1 day')::text,'created_to',now()::text,'sessions_examined',0,'matched',0))" outcome)"
CM_RP6=$(svc "select begin_checkout_replay_v1('test','$CM_O6');")
check "C1A C: replay = same key, byte-identical parameters (same absolute expiry), attempt counted" "replay|true|true|2" \
  "$(cm_q "select r->>'outcome' || '|' || (r->>'idempotency_key' = '$CM_R6'::jsonb->>'idempotency_key') || '|' || (r->'create_params' = '$CM_R6'::jsonb->'create_params') || '|' || o.create_attempts from (select '$CM_RP6'::jsonb r) x, commerce_orders o where o.id='$CM_O6';")"
check "C1A C: after a replay, even a 4xx is not a proof of failure" "refused|ambiguous" \
  "$(cm_jf "mark_checkout_create_failed_v1('test','$CM_O6','invalid_request')" outcome reason)"
check "C1A B3: the replay finds the session -> open" "recorded|open" "$(cm_record "$CM_O6")"

CM_M6B=$(cm_draft c1a-s6b); CM_O6B=$(cm_begin "$CM_M6B" "" order_id)
check "C1A C: a fresh 'creating' order is not claimed by the reconciliation" "0" \
  "$(svc "select count(*) from claim_checkout_orders_for_reconcile_v1('test',100) where order_id='$CM_O6B';")"
cm_shift "$CM_O6B" '3 minutes'
check "C1A C: an abandoned 'creating' order is claimed, then marked unknown (never failed)" "creating|unknown" \
  "$(svc "select payment_state from claim_checkout_orders_for_reconcile_v1('test',100) where order_id='$CM_O6B';")|$(cm_jf "mark_checkout_order_unknown_v1('test','$CM_O6B','stale_creating')" payment_state)"
check "C1A C: the reconciliation lease holds (the same order is not claimed twice in a row)" "0" \
  "$(svc "select count(*) from claim_checkout_orders_for_reconcile_v1('test',100) where order_id='$CM_O6B';")"
cm_shift "$CM_O6B" '2 hours 10 minutes'
check "C1A C: past its deadline the replay is closed; the order still blocks (no release by time)" "replay_closed|in_progress" \
  "$(cm_jf "begin_checkout_replay_v1('test','$CM_O6B')" outcome)|$(cm_begin "$CM_M6B" "" outcome)"
CM_INV="jsonb_build_object('complete',true,'created_from',(o.create_started_at-interval '10 minutes')::text,'created_to',(o.last_create_attempt_at+interval '10 minutes')::text,'sessions_examined',7,'matched',0)"
cm_absent() { cm_jf "resolve_checkout_order_absent_v1('test','$1',(select $2 from c1a_bench.orders o where o.id='$1'))" outcome payment_state; }
cm_q "create view c1a_bench.orders as select id, create_started_at, last_create_attempt_at from public.commerce_orders; grant select on c1a_bench.orders to service_role;" >/dev/null
check "C1A B3: incomplete inventory proves nothing" "insufficient_proof|unknown" \
  "$(cm_absent "$CM_O6B" "$(echo "$CM_INV" | sed "s/'complete',true/'complete',false/")")"
check "C1A B3: an inventory window that misses the attempts proves nothing" "insufficient_proof|unknown" \
  "$(cm_absent "$CM_O6B" "$(echo "$CM_INV" | sed "s/create_started_at-interval '10 minutes'/create_started_at+interval '1 minute'/")")"
check "C1A B3: a matching session is not absence" "session_found|unknown" \
  "$(cm_absent "$CM_O6B" "$(echo "$CM_INV" | sed "s/'matched',0/'matched',1/")")"
check "C1A B3: complete covering inventory, replay closed, expiry passed -> absence proven, memorial released" "absent|create_failed|absence_proven|create" \
  "$(cm_absent "$CM_O6B" "$CM_INV")|$(cm_q "select kind from commerce_order_transitions where order_id='$CM_O6B' and axis='payment' and to_state='create_failed';")|$(cm_begin "$CM_M6B" "" outcome)"
check "C1A B: a session later found PAID on the 'absent' order is a correction: paid, granted once, incident" "paid|granted|correction|P3:open:false:none" \
  "$(cm_apply "$CM_O6B" complete paid)|$(cm_q "select kind from commerce_order_transitions where order_id='$CM_O6B' and axis='payment' and to_state='paid';")|$(cm_incident "$CM_O6B" late_payment_correction)"
CM_M6C=$(cm_draft c1a-s6c); CM_O6C=$(cm_begin "$CM_M6C" "" order_id)
check "C1A A1: a definitive 4xx on the FIRST call fails the order and frees the memorial" "create_failed|create_failed|not_applicable|create" \
  "$(cm_jf "mark_checkout_create_failed_v1('test','$CM_O6C','invalid_request')" payment_state)|$(cm_state "$CM_O6C" | cut -d'|' -f1,2)|$(cm_begin "$CM_M6C" "" outcome)"
CM_M6D=$(cm_draft c1a-s6d); CM_O6D=$(cm_begin "$CM_M6D" "" order_id)
cm_jf "mark_checkout_order_unknown_v1('test','$CM_O6D','timeout')" payment_state >/dev/null
cm_shift "$CM_O6D" '3 days'
check "C1A I10: three days later an unproven creation still blocks and opens an incident" "insufficient_proof|in_progress|P2:open:false:investigate" \
  "$(cm_absent "$CM_O6D" "$(echo "$CM_INV" | sed "s/'complete',true/'complete',false/")" | cut -d'|' -f1)|$(cm_begin "$CM_M6D" "" outcome)|$(cm_incident "$CM_O6D" creation_unresolved)"

echo "-- C1A-4 : paiement tardif, différé, encaissé non traité (corrections A et B)"
CM_M7=$(cm_draft c1a-s7); CM_O7=$(cm_open "$CM_M7")
cm_apply "$CM_O7" expired unpaid >/dev/null
CM_O7B=$(cm_open "$CM_M7")
check "C1A B: payment confirmed AFTER expiry is never lost: correction, granted, incident, journaled" "paid|granted|correction|correction|P3:open:false:none|complet" \
  "$(cm_apply "$CM_O7" complete paid)|$(cm_q "select string_agg(kind, '|' order by axis) from commerce_order_transitions where order_id='$CM_O7' and ((axis='payment' and to_state='paid') or (axis='grant' and from_state='not_applicable'));")|$(cm_incident "$CM_O7" late_payment_correction)|$(cm_q "select access_level from memorials where id='$CM_M7';")"
check "C1A B4: the second session paid later is a duplicate: no second grant, P2, full refund recommended" "paid|refused_duplicate|P2:open:true:refund_full_payment|1|2" \
  "$(cm_apply "$CM_O7B" complete paid)|$(cm_incident "$CM_O7B" duplicate_payment)|$(cm_q "select count(*) from memorial_access_events where memorial_id='$CM_M7' and event='access.upgraded';")|$(cm_q "select count(*) from commerce_ledger_entries l join commerce_orders o on o.id=l.order_id where o.memorial_id='$CM_M7' and l.entry_type='payment';")"
check "C1A I4: the database refuses a second granted order on one memorial" "1" \
  "$($DB -c "set session_replication_role = replica; update commerce_orders set grant_state='granted', granted_at=now() where id='$CM_O7B';" 2>&1 | grep -c 'commerce_orders_one_grant_per_memorial' || true)"
CM_M8=$(cm_draft c1a-s8); CM_O8=$(cm_open "$CM_M8")
check "C1A A6: deferred payment -> processing, still blocking; async success -> granted" "processing|pending|in_progress|paid|granted" \
  "$(cm_apply "$CM_O8" complete unpaid)|$(cm_begin "$CM_M8" "" outcome)|$(cm_apply "$CM_O8" complete paid)"
CM_M8B=$(cm_draft c1a-s8b); CM_O8B=$(cm_open "$CM_M8B"); cm_apply "$CM_O8B" complete unpaid >/dev/null
check "C1A A6: async failure -> failed, frees the memorial" "failed|not_applicable|create" \
  "$(cm_apply "$CM_O8B" complete unpaid '{"async_payment_failed":true}')|$(cm_begin "$CM_M8B" "" outcome)"
check "C1A 3.1: a stale 'open' or 'expired' read never moves a settled order back" "paid|granted|paid|granted" \
  "$(cm_apply "$CM_O8" open unpaid)|$(cm_apply "$CM_O8" expired unpaid)"

echo "-- C1A-5 : droits suspendus, résolution explicite (correction A) ; promotions (correction F)"
CM_M9=$(cm_draft c1a-s9); CM_O9=$(cm_open "$CM_M9")
check "C1A A5: amount mismatch -> held, P2 blocking incident, nothing granted" "paid|held|P2:open:true:verify_payment|avis" \
  "$(cm_apply "$CM_O9" complete paid '{"amount_subtotal":9900,"amount_total":9900}')|$(cm_incident "$CM_O9" payment_mismatch)|$(cm_q "select access_level from memorials where id='$CM_M9';")"
check "C1A A (correction): paid + held forbids a new attempt" "in_progress|payment_under_review" "$(cm_begin "$CM_M9" "" outcome reason)"
check "C1A E: the held payment is still proven in the ledger" "1|9900|collected" \
  "$(cm_q "select count(*)||'|'||max(l.amount_cents)||'|'||max(o.financial_state) from commerce_ledger_entries l join commerce_orders o on o.id=l.order_id where l.order_id='$CM_O9' and l.entry_type='payment';")"
check "C1A A: refusal decision -> refused_mismatch, incident awaits a refund and keeps blocking" "decided|refused_mismatch|P2:awaiting_po:true:refund_full_payment|refused|incident_open" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_O9','refuse','$CM_ACTOR','amount_mismatch')" outcome grant_state)|$(cm_incident "$CM_O9" payment_mismatch)|$(cm_begin "$CM_M9" "" outcome reason)"
CM_I9=$(cm_q "select id from commerce_incidents where order_id='$CM_O9' and incident_type='payment_mismatch';")
check "C1A A: the incident cannot be closed as resolved without a verified full refund" "refused|refund_not_verified" \
  "$(cm_jf "resolve_commerce_incident_v1('test','$CM_I9','resolved','$CM_ACTOR','refunded_in_full','re_BenchNine')" outcome reason)"
CM_PI9=$(cm_q "select payment_intent_id from commerce_orders where id='$CM_O9';")
check "C1A A: full refund recorded, then the incident closes with its execution reference and the memorial is free" "refunded|updated|resolved|create" \
  "$(cm_jf "record_commerce_refund_v1('test','{\"object_id\":\"re_BenchNine\",\"payment_intent_id\":\"$CM_PI9\",\"amount\":9900,\"currency\":\"eur\",\"status\":\"succeeded\"}'::jsonb,now())" financial_state)|$(cm_jf "resolve_commerce_incident_v1('test','$CM_I9','resolved','$CM_ACTOR','refunded_in_full','re_BenchNine')" outcome state)|$(cm_begin "$CM_M9" "" outcome)"
check "C1A A: every human decision is in admin_audit_events (decision + incident)" "2" \
  "$(cm_q "select count(*) from admin_audit_events where admin_auth_user_id='$CM_ACTOR' and action in ('commerce.held_order_decided','commerce.incident_resolved');")"
CM_M9B=$(cm_draft c1a-s9b); CM_O9B=$(cm_open "$CM_M9B")
check "C1A A5: tax not zero -> held; grant decision -> granted through the same point, incident resolved" "paid|held|decided|granted|complet|resolved:granted_after_review" \
  "$(cm_apply "$CM_O9B" complete paid '{"amount_tax":1983}')|$(cm_jf "decide_held_commerce_order_v1('test','$CM_O9B','grant','$CM_ACTOR','verified_by_po')" outcome grant_state)|$(cm_q "select access_level from memorials where id='$CM_M9B';")|$(cm_q "select state||':'||decision from commerce_incidents where order_id='$CM_O9B';")"
for over in '{"currency":"usd"}' '{"line_count":2}' '{"quantity":2}' '{"price_id":"price_Other"}' '{"metadata_memorial_id":"00000000-0000-0000-0000-000000000000"}' '{"mode":"subscription"}' '{"amount_total":100}'; do
  m=$(cm_draft c1a-mm); o=$(cm_open "$m")
  check "C1A A5: $over -> held, never granted" "paid|held|avis" "$(cm_apply "$o" complete paid "$over")|$(cm_q "select access_level from memorials where id='$m';")"
done
CM_DISC='{"amount_discount":1190,"amount_total":10710,"discount_count":1,"promotion_code_id":"promo_BenchTen","promotion_code_text":"BENCHTEN","coupon_id":"bench10"}'
CM_M9C=$(cm_draft c1a-s9c); CM_O9C=$(cm_open "$CM_M9C")
check "C1A F: a discount from an unregistered code never activates automatically" "paid|held|P2:open:true:verify_payment" \
  "$(cm_apply "$CM_O9C" complete paid "$CM_DISC")|$(cm_incident "$CM_O9C" unauthorized_discount)"
check "C1A F: a code is authorized (journaled), not twice" "authorized|already_registered" \
  "$(cm_jf "authorize_commerce_promotion_v1('test','{\"promotion_code_id\":\"promo_BenchTen\",\"coupon_id\":\"bench10\",\"code_text\":\"BENCHTEN\",\"max_discount_basis_points\":1000,\"valid_from\":\"2020-01-01T00:00:00Z\"}'::jsonb,'$CM_ACTOR')" outcome)|$(cm_jf "authorize_commerce_promotion_v1('test','{\"promotion_code_id\":\"promo_BenchTen\",\"coupon_id\":\"bench10\",\"code_text\":\"BENCHTEN\",\"max_discount_basis_points\":1000,\"valid_from\":\"2020-01-01T00:00:00Z\"}'::jsonb,'$CM_ACTOR')" outcome)"
CM_M9D=$(cm_draft c1a-s9d); CM_O9D=$(cm_open "$CM_M9D")
check "C1A F1: authorized code -> granted; attribution frozen on the order (107,10 EUR, 11,90 EUR off)" "paid|granted|promo_BenchTen|BENCHTEN|bench10|1190|10710|true|true" \
  "$(cm_apply "$CM_O9D" complete paid "$CM_DISC")|$(cm_q "select promotion_code_id||'|'||promotion_code_text||'|'||coupon_id||'|'||amount_discount||'|'||amount_total||'|'||discount_authorized||'|'||(attribution_frozen_at is not null) from commerce_orders where id='$CM_O9D';")"
check "C1A F1: frozen attribution is immutable" "1" \
  "$($DB -c "update commerce_orders set promotion_code_id='promo_Other' where id='$CM_O9D';" 2>&1 | grep -c '^ERROR:.*immutable' || true)"
cm_jf "authorize_commerce_promotion_v1('test','{\"promotion_code_id\":\"promo_BenchSixty\",\"coupon_id\":\"bench60\",\"code_text\":\"BENCHSIXTY\",\"max_discount_basis_points\":10000,\"valid_from\":\"2020-01-01T00:00:00Z\"}'::jsonb,'$CM_ACTOR')" outcome >/dev/null
CM_M9E=$(cm_draft c1a-s9e); CM_O9E=$(cm_open "$CM_M9E")
check "C1A B5: discount above the technical cap (60 % > 50 %) -> held even for an authorized code" "paid|held" \
  "$(cm_apply "$CM_O9E" complete paid '{"amount_discount":7140,"amount_total":4760,"discount_count":1,"promotion_code_id":"promo_BenchSixty","promotion_code_text":"BENCHSIXTY","coupon_id":"bench60"}')"
CM_M9EB=$(cm_draft c1a-s9eb); CM_O9EB=$(cm_open "$CM_M9EB")
check "C1A B5: authorized code but coupon mismatch -> held" "paid|held" \
  "$(cm_apply "$CM_O9EB" complete paid "$(echo "$CM_DISC" | sed 's/"bench10"/"bench99"/')")"
cm_jf "revoke_commerce_promotion_v1('test','promo_BenchTen','$CM_ACTOR')" outcome >/dev/null
CM_M9F=$(cm_draft c1a-s9f); CM_O9F=$(cm_open "$CM_M9F")
check "C1A F: a revoked code no longer activates" "paid|held" "$(cm_apply "$CM_O9F" complete paid "$CM_DISC")"
CM_M9G=$(cm_draft c1a-s9g); CM_O9G=$(cm_open "$CM_M9G")
check "C1A A5: no_payment_required never activates: held, blocking, no ledger" "no_charge|held|in_progress|P2:open:true:verify_payment|0" \
  "$(cm_apply "$CM_O9G" complete no_payment_required '{"amount_discount":11900,"amount_total":0,"discount_count":1,"promotion_code_id":"promo_BenchSixty","promotion_code_text":"BENCHSIXTY","coupon_id":"bench60"}')|$(cm_begin "$CM_M9G" "" outcome)|$(cm_incident "$CM_O9G" no_payment_required)|$(cm_q "select count(*) from commerce_ledger_entries where order_id='$CM_O9G';")"
# R4 (attendu corrigé par 10-C.1-A-R1) : aucun Premium Stripe sans paiement.
check "C1A R4: a PO grant on a no-charge order is refused: still held, no rights, audited" "still_held|no_payment|0|avis|1" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_O9G','grant','$CM_ACTOR','gift_validated')" outcome reason)|$(cm_q "select count(*) from memorial_access_events where memorial_id='$CM_M9G' and event='access.upgraded';")|$(cm_q "select access_level from memorials where id='$CM_M9G';")|$(cm_q "select count(*) from admin_audit_events where target_id='$CM_O9G' and action='commerce.held_grant_blocked';")"
check "C1A R4: refusing it closes the order without rights, traceably, and frees the memorial" "refused_mismatch|resolved:refused_nothing_collected|create" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_O9G','refuse','$CM_ACTOR','no_gift_via_stripe')" grant_state)|$(cm_q "select state||':'||decision from commerce_incidents where order_id='$CM_O9G' and incident_type='no_payment_required';")|$(cm_begin "$CM_M9G" "" outcome)"

echo "-- C1A-6 : paiement et suppression (R-C, contrat C)"
CM_M10A=$(cm_draft c1a-s10a); CM_INT10A=$(cm_intent "$CM_M10A")
check "C1A C2: an open deletion intent forbids a new attempt; once expired, it no longer does" "refused|deletion_pending|create" \
  "$(cm_begin "$CM_M10A" "" outcome reason)|$(cm_q "update memorial_deletion_intents set expires_at = now() - interval '1 second' where id='$CM_INT10A';" >/dev/null; cm_begin "$CM_M10A" "" outcome)"
CM_M10B=$(cm_draft c1a-s10b); CM_O10B=$(cm_open "$CM_M10B"); CM_INT10B=$(cm_intent "$CM_M10B")
check "C1A C1: an open session never prevents the family's deletion" "closed" "$(svc "$(cm_delete_sql "$CM_M10B" close "$CM_INT10B");")"
check "C1A C4: reconciliation claims the open order of the deleted memorial; its expiry is applied" "open|true|expired|not_applicable" \
  "$(svc "select payment_state||'|'||memorial_deleted from claim_checkout_orders_for_reconcile_v1('test',100) where order_id='$CM_O10B';")|$(cm_apply "$CM_O10B" expired unpaid)"
CM_M10C=$(cm_draft c1a-s10c); CM_O10C=$(cm_open "$CM_M10C"); CM_INT10C=$(cm_intent "$CM_M10C")
svc "$(cm_delete_sql "$CM_M10C" close "$CM_INT10C");" >/dev/null
check "C1A R-C19: payment after deletion: refused_deleted, P1, payment kept in ledger, memorial untouched" "paid|refused_deleted|P1:open:true:refund_full_payment|1|avis|true|0" \
  "$(cm_apply "$CM_O10C" complete paid)|$(cm_incident "$CM_O10C" deleted_memorial_payment)|$(cm_q "select count(*) from commerce_ledger_entries where order_id='$CM_O10C' and entry_type='payment';")|$(cm_q "select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='$CM_M10C';")|$(cm_q "select count(*) from memorial_access_events where memorial_id='$CM_M10C' and event='access.upgraded';")"
check "C1A C5: the deleted memorial's commerce traces survive and cannot be removed" "1|1" \
  "$($DB -c "delete from commerce_orders where id='$CM_O10C';" 2>&1 | grep -c '^ERROR:.*never deleted' || true)|$($DB -c "delete from commerce_ledger_entries where order_id='$CM_O10C';" 2>&1 | grep -c '^ERROR:.*append-only' || true)"

# R-C20, deletion first: the deletion holds the memorial lock, the payment waits.
CM_M10D=$(cm_draft c1a-s10d); CM_O10D=$(cm_open "$CM_M10D"); CM_INT10D=$(cm_intent "$CM_M10D")
CM_S10D=$(cm_session "$CM_O10D" complete paid)
PGAPPNAME=c1a-del-first $DB -t -A -c "begin; set local role service_role; $(cm_delete_sql "$CM_M10D" close "$CM_INT10D"); select pg_sleep(3); commit;" >"$CM_DIR/d1" 2>"$CM_DIR/d1.err" &
CM_PA=$!; cm_wait c1a-del-first sleep
PGAPPNAME=c1a-pay-second $DB -t -A -c "set role service_role; select r->>'grant_state' from (select apply_checkout_session_v1('test','$CM_S10D'::jsonb,'race') r) t;" >"$CM_DIR/p1" 2>"$CM_DIR/p1.err" &
CM_PB=$!; cm_wait c1a-pay-second lock
check "C1A R-C20 (deletion first): the payment waits on the memorial lock" "1" \
  "$(cm_q "select count(*) from pg_stat_activity where application_name='c1a-pay-second' and wait_event_type='Lock';")"
wait "$CM_PA"; wait "$CM_PB"
check "C1A R-C20 (deletion first): deletion closes, payment refused_deleted, no deadlock, no resurrection" "closed|refused_deleted|0|avis|true" \
  "$(head -n 1 "$CM_DIR/d1")|$(head -n 1 "$CM_DIR/p1")|$(cat "$CM_DIR/d1.err" "$CM_DIR/p1.err" | grep -c 'ERROR' || true)|$(cm_q "select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='$CM_M10D';")"

# R-C20, activation first: the payment holds the memorial lock, the deletion waits.
CM_M10E=$(cm_draft c1a-s10e); CM_O10E=$(cm_open "$CM_M10E"); CM_INT10E=$(cm_intent "$CM_M10E")
CM_S10E=$(cm_session "$CM_O10E" complete paid)
PGAPPNAME=c1a-pay-first $DB -t -A -c "begin; set local role service_role; select r->>'grant_state' from (select apply_checkout_session_v1('test','$CM_S10E'::jsonb,'race') r) t; select pg_sleep(3); commit;" >"$CM_DIR/p2" 2>"$CM_DIR/p2.err" &
CM_PA=$!; cm_wait c1a-pay-first sleep
PGAPPNAME=c1a-del-second $DB -t -A -c "set role service_role; $(cm_delete_sql "$CM_M10E" close "$CM_INT10E");" >"$CM_DIR/d2" 2>"$CM_DIR/d2.err" &
CM_PB=$!; cm_wait c1a-del-second lock
check "C1A R-C20 (activation first): the deletion waits on the memorial lock" "1" \
  "$(cm_q "select count(*) from pg_stat_activity where application_name='c1a-del-second' and wait_event_type='Lock';")"
wait "$CM_PA"; wait "$CM_PB"
check "C1A R-C20 (activation first): granted; the stale intent is refused (to renew), nothing deleted, no deadlock" "granted|refused|0|complet|true" \
  "$(head -n 1 "$CM_DIR/p2")|$(head -n 1 "$CM_DIR/d2")|$(cat "$CM_DIR/p2.err" "$CM_DIR/d2.err" | grep -c 'ERROR' || true)|$(cm_q "select access_level||'|'||(permanently_deleted_at is null) from memorials where id='$CM_M10E';")"
CM_INT10E2=$(cm_intent "$CM_M10E")
check "C1A C3: the family renews its intent and the deletion of the converted memorial succeeds; rights stay granted" "closed|granted" \
  "$(svc "$(cm_delete_sql "$CM_M10E" close "$CM_INT10E2");")|$(cm_state "$CM_O10E" | cut -d'|' -f2)"

echo "-- C1A-7 : conversion concurrente par un autre canal (B4)"
CM_M11=$(cm_draft c1a-s11); CM_O11=$(cm_open "$CM_M11"); CM_OW11=$(cm_owner_of "$CM_M11")
CM_S11=$(cm_session "$CM_O11" complete paid)
PGAPPNAME=c1a-admin-first $DB -t -A -c "begin; set local role service_role; select outcome from upgrade_memorial_access_v1('$CM_M11','$CM_OW11','admin','bench-admin-11'); select pg_sleep(3); commit;" >"$CM_DIR/a11" 2>"$CM_DIR/a11.err" &
CM_PA=$!; cm_wait c1a-admin-first sleep
PGAPPNAME=c1a-pay-after-admin $DB -t -A -c "set role service_role; select r->>'grant_state' from (select apply_checkout_session_v1('test','$CM_S11'::jsonb,'race') r) t;" >"$CM_DIR/p11" 2>"$CM_DIR/p11.err" &
CM_PB=$!; cm_wait c1a-pay-after-admin lock
wait "$CM_PA"; wait "$CM_PB"
check "C1A R-B17: admin conversion wins the race: payment refused_duplicate, P2 refund, Premium untouched, one upgrade" "upgraded|refused_duplicate|P2:open:true:refund_full_payment|1|admin|0" \
  "$(head -n 1 "$CM_DIR/a11")|$(head -n 1 "$CM_DIR/p11")|$(cm_incident "$CM_O11" duplicate_payment)|$(cm_q "select count(*)||'|'||max(source) from memorial_access_events where memorial_id='$CM_M11' and event='access.upgraded';")|$(cat "$CM_DIR/a11.err" "$CM_DIR/p11.err" | grep -c 'ERROR' || true)"

echo "-- C1A-8 : journal des événements (correction D)"
cm_ev() { cm_jf "record_stripe_event_v1('test','$1','${2:-checkout.session.completed}','${3:-checkout.session}','${4:-cs_test_Bench1}',now(),false)" action state; }
check "C1A D: received once, recorded once, to process" "process|received" "$(cm_ev evt_Bench1)"
for t in 1 2 3; do cm_ev evt_BenchPar >"$CM_DIR/ev$t" & done; wait
check "C1A D: the same event delivered three times in parallel -> one row" "1" "$(cm_q "select count(*) from stripe_webhook_events where event_id='evt_BenchPar';")"
CM_TOK=$(svc "select claim_stripe_event_v1('test','evt_Bench1')->>'claim_token';")
check "C1A D: claimed -> not claimable again while leased" "claimed|t" \
  "$(cm_q "select state from stripe_webhook_events where event_id='evt_Bench1';")|$(svc "select claim_stripe_event_v1('test','evt_Bench1') is null;")"
cm_q "update stripe_webhook_events set lease_until = now() - interval '1 second' where event_id='evt_Bench1';" >/dev/null
CM_TOK2=$(svc "select claim_stripe_event_v1('test','evt_Bench1')->>'claim_token';")
check "C1A D: interrupted (lease expired) -> reclaimed; the old holder can no longer close it" "lost_claim|2" \
  "$(cm_jf "finish_stripe_event_v1('test','evt_Bench1','$CM_TOK','applied')" outcome)|$(cm_q "select attempts from stripe_webhook_events where event_id='evt_Bench1';")"
check "C1A D: deferred is NOT processed; it waits, then the batch reclaims it" "rescheduled|deferred|f|0|1" \
  "$(cm_jf "finish_stripe_event_v1('test','evt_Bench1','$CM_TOK2','deferred','order_unknown')" outcome state)|$(cm_q "select processed_at is not null from stripe_webhook_events where event_id='evt_Bench1';")|$(svc "select count(*) from claim_stripe_events_v1('test',100) where event_id='evt_Bench1';")|$(cm_q "update stripe_webhook_events set next_attempt_at = now() where event_id='evt_Bench1';" >/dev/null; svc "select count(*) from claim_stripe_events_v1('test',100) where event_id='evt_Bench1';")"
CM_TOK3=$(cm_q "select claim_token from stripe_webhook_events where event_id='evt_Bench1';")
check "C1A D: processed definitively; a redelivery is 'done' and cannot be claimed" "processed|done|t" \
  "$(cm_jf "finish_stripe_event_v1('test','evt_Bench1','$CM_TOK3','applied')" state)|$(cm_ev evt_Bench1 | cut -d'|' -f1)|$(svc "select claim_stripe_event_v1('test','evt_Bench1') is null;")"
cm_ev evt_BenchRetry >/dev/null
for i in $(seq 1 12); do
  tok=$(svc "select claim_stripe_event_v1('test','evt_BenchRetry')->>'claim_token';")
  last=$(cm_jf "finish_stripe_event_v1('test','evt_BenchRetry','$tok','retry','provider_timeout')" outcome)
done
check "C1A D: retryable failures until the ceiling, then intervention + incident, never 'processed'" "intervention|intervention|false|1|intervention" \
  "$last|$(cm_q "select state||'|'||(processed_at is not null) from stripe_webhook_events where event_id='evt_BenchRetry';")|$(cm_q "select count(*) from commerce_incidents where incident_type='event_unprocessable' and subject_ref='evt_BenchRetry';")|$(cm_ev evt_BenchRetry | cut -d'|' -f1)"
check "C1A D: an untracked type is recorded as ignored and processed" "ignore|processed|ignored_type" \
  "$(cm_jf "record_stripe_event_v1('test','evt_BenchIgn','customer.created',null,null,now(),false)" action)|$(cm_q "select state||'|'||outcome from stripe_webhook_events where event_id='evt_BenchIgn';")"
check "C1A D: same event id with another object is refused" "1" \
  "$(cm_err "select record_stripe_event_v1('test','evt_Bench1','checkout.session.completed','checkout.session','cs_test_Other',now(),false);" | grep -c 'identity mismatch')"
check "C1A D: no payload kept (no json column in the event journal)" "0" \
  "$(cm_q "select count(*) from information_schema.columns where table_schema='public' and table_name='stripe_webhook_events' and data_type in ('json','jsonb','text') and column_name not in ('environment','event_id','event_type','object_type','object_id','state','outcome','last_error_code');")"

echo "-- C1A-9 : remboursements et contestations (correction E, R-D)"
CM_M13=$(cm_draft c1a-s13); CM_O13=$(cm_open "$CM_M13")
CM_PI13=$(cm_q "select 'pi_' || substr(md5('$CM_O13'),1,24);")
cm_ref() { cm_jf "record_commerce_refund_v1('test','{\"object_id\":\"$1\",\"payment_intent_id\":\"$CM_PI13\",\"amount\":$2,\"currency\":\"eur\",\"status\":\"$3\"}'::jsonb,${4:-now()})" outcome financial_state; }
check "C1A R-D25: a refund received before its payment is deferred, nothing written" "deferred|-|0" \
  "$(cm_ref re_BenchA 5000 pending)|$(cm_q "select count(*) from commerce_financial_objects where stripe_object_id='re_BenchA';")"
cm_apply "$CM_O13" complete paid >/dev/null
check "C1A E: partial refund pending, then succeeded: two ledger facts, partially_refunded, rights unchanged" "applied|collected|applied|partially_refunded|2|granted|complet" \
  "$(cm_ref re_BenchA 5000 pending)|$(cm_ref re_BenchA 5000 succeeded)|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='re_BenchA';")|$(cm_state "$CM_O13" | cut -d'|' -f2)|$(cm_q "select access_level from memorials where id='$CM_M13';")"
check "C1A E: replay and an older 'pending' read do not move the refund back, no new ledger fact" "partially_refunded|succeeded|2" \
  "$(cm_ref re_BenchA 5000 pending "now() - interval '1 hour'" | cut -d'|' -f2)|$(cm_q "select status from commerce_financial_objects where stripe_object_id='re_BenchA';")|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='re_BenchA';")"
check "C1A E: a succeeded refund that later fails is a legitimate evolution" "collected|3" \
  "$(cm_ref re_BenchA 5000 failed | cut -d'|' -f2)|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='re_BenchA';")"
check "C1A E: complete refund -> refunded; P3 review incident per refund; no automatic action on rights" "refunded|2|granted" \
  "$(cm_ref re_BenchB 11900 succeeded | cut -d'|' -f2)|$(cm_q "select count(*) from commerce_incidents where order_id='$CM_O13' and incident_type='refund_recorded';")|$(cm_state "$CM_O13" | cut -d'|' -f2)"
check "C1A E: refunds exceeding the payment open a financial_mismatch incident" "1" \
  "$(cm_ref re_BenchC 100 pending >/dev/null; cm_q "select count(*) from commerce_incidents where order_id='$CM_O13' and incident_type='financial_mismatch';")"
CM_M14=$(cm_draft c1a-s14); CM_O14=$(cm_open "$CM_M14"); cm_apply "$CM_O14" complete paid >/dev/null
CM_PI14=$(cm_q "select payment_intent_id from commerce_orders where id='$CM_O14';")
cm_dis() { cm_jf "record_commerce_dispute_v1('test','{\"object_id\":\"du_Bench14\",\"payment_intent_id\":\"$CM_PI14\",\"amount\":11900,\"currency\":\"eur\",\"status\":\"$1\"}'::jsonb,${2:-now()}${3:+,'$3'})" financial_state; }
check "C1A R-D24: dispute opened -> disputed, P1 incident, rights unchanged" "disputed|P1:open:false:review_dispute|granted" \
  "$(cm_dis needs_response)|$(cm_incident "$CM_O14" dispute_opened)|$(cm_state "$CM_O14" | cut -d'|' -f2)"
check "C1A E: funds withdrawn then (won) reinstated are distinct ledger facts; won -> collected again" "disputed|collected|1|1" \
  "$(cm_dis needs_response 'now()' withdrawn)|$(cm_dis won 'now()' reinstated)|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='du_Bench14' and entry_type='dispute_funds_withdrawn';")|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='du_Bench14' and entry_type='dispute_funds_reinstated';")"
check "C1A R-D25: an out-of-order older 'under_review' read does not reopen a won dispute" "collected|won" \
  "$(cm_dis under_review "now() - interval '2 hours'")|$(cm_q "select status from commerce_financial_objects where stripe_object_id='du_Bench14';")"
CM_M15=$(cm_draft c1a-s15); CM_O15=$(cm_open "$CM_M15"); cm_apply "$CM_O15" complete paid >/dev/null
check "C1A R-D24: lost dispute -> dispute_lost, rights unchanged in C.1" "dispute_lost|granted" \
  "$(cm_jf "record_commerce_dispute_v1('test','{\"object_id\":\"du_Bench15\",\"payment_intent_id\":\"$(cm_q "select payment_intent_id from commerce_orders where id='$CM_O15';")\",\"amount\":11900,\"currency\":\"eur\",\"status\":\"lost\"}'::jsonb,now())" financial_state)|$(cm_state "$CM_O15" | cut -d'|' -f2)"
check "C1A F2: a refund of a discounted order is tied to it; the frozen attribution is unchanged" "refunded|promo_BenchTen|BENCHTEN|1190|1" \
  "$(cm_jf "record_commerce_refund_v1('test','{\"object_id\":\"re_BenchDisc\",\"payment_intent_id\":\"$(cm_q "select payment_intent_id from commerce_orders where id='$CM_O9D';")\",\"amount\":10710,\"currency\":\"eur\",\"status\":\"succeeded\"}'::jsonb,now())" financial_state)|$(cm_q "select promotion_code_id||'|'||promotion_code_text||'|'||amount_discount from commerce_orders where id='$CM_O9D';")|$(cm_q "select count(*) from commerce_financial_objects where stripe_object_id='re_BenchDisc' and order_id='$CM_O9D';")"

echo "-- C1A-10 : protection des traces et séparation des environnements (corrections E, G)"
check "C1A: ledger and transitions refuse update, delete and truncate" "1|1|1|1" \
  "$($DB -c "update commerce_ledger_entries set amount_cents = 1 where order_id='$CM_O1';" 2>&1 | grep -c '^ERROR:.*append-only' || true)|$($DB -c "truncate commerce_ledger_entries;" 2>&1 | grep -c '^ERROR:.*append-only' || true)|$($DB -c "delete from commerce_order_transitions where order_id='$CM_O1';" 2>&1 | grep -c '^ERROR:.*append-only' || true)|$($DB -c "truncate commerce_orders cascade;" 2>&1 | grep -c '^ERROR:.*append-only' || true)"
check "C1A: the price snapshot is immutable; a paid order never leaves 'paid'; a granted one never leaves 'granted'" "1|1|1" \
  "$($DB -c "update commerce_orders set unit_amount_cents = 1 where id='$CM_O1';" 2>&1 | grep -c '^ERROR:.*immutable' || true)|$($DB -c "update commerce_orders set payment_state='expired', grant_state='not_applicable' where id='$CM_O1';" 2>&1 | grep -c '^ERROR:.*final' || true)|$($DB -c "update commerce_orders set grant_state='held' where id='$CM_O1';" 2>&1 | grep -c '^ERROR:.*final' || true)"
check "C1A G: a live session, a livemode event or a live session id are refused on a test database (HC403)" "1|1|1" \
  "$(cm_err "select apply_checkout_session_v1('test','$(cm_session "$CM_O1" complete paid '{"livemode":true}')'::jsonb,'x');" | grep -c 'environment mismatch')|$(cm_err "select record_stripe_event_v1('test','evt_BenchLive','checkout.session.completed','checkout.session','cs_live_X',now(),true);" | grep -c 'environment mismatch')|$(cm_err "select apply_checkout_session_v1('test','$(cm_session "$CM_O1" complete paid '{"id":"cs_live_Abc"}')'::jsonb,'x');" | grep -c 'environment mismatch')"
CM_M16=$(cm_draft c1a-s16); CM_O16=$(cm_open "$CM_M16")
CM_S16LIVE=$(cm_session "$CM_O16" complete paid '{"id":"cs_live_BenchSixteen","livemode":true,"metadata_environment":"live"}')
$PSQL -d postgres -c "drop database if exists c1a_live_bench;" >/dev/null
$PSQL -d postgres -c "create database c1a_live_bench template $DB_NAME;" >/dev/null
CM_LIVE="$PSQL -d c1a_live_bench -t -A"
$CM_LIVE -c "update commerce_settings set environment='live';" >/dev/null
check "C1A G: the switched-live clone refuses every 'test' call" "1|1" \
  "$($CM_LIVE -c "set role service_role; select apply_checkout_session_v1('test','$(cm_session "$CM_O16" complete paid)'::jsonb,'x');" 2>&1 | grep -c 'environment mismatch' || true)|$($CM_LIVE -c "set role service_role; select record_stripe_event_v1('test','evt_BenchT','checkout.session.completed','checkout.session','cs_test_X',now(),false);" 2>&1 | grep -c 'environment mismatch' || true)"
check "C1A G: a live payment naming a TEST order grants nothing on the live base (P1 orphan incident)" "unknown_order|avis|1|1" \
  "$($CM_LIVE -c "set role service_role; select apply_checkout_session_v1('live','$CM_S16LIVE'::jsonb,'x')->>'outcome';")|$($CM_LIVE -c "select access_level from memorials where id='$CM_M16';")|$($CM_LIVE -c "select count(*) from commerce_incidents where incident_type='orphan_session' and environment='live';")|$($CM_LIVE -c "update commerce_settings set environment='test';" 2>&1 | grep -c 'never returns to test' || true)"
$PSQL -d postgres -c "drop database c1a_live_bench;" >/dev/null
check "C1A G: on the test base the live-mode session for the test order is refused, the order untouched" "1|open|pending" \
  "$(cm_err "select apply_checkout_session_v1('test','$CM_S16LIVE'::jsonb,'x');" | grep -c 'environment mismatch')|$(cm_state "$CM_O16" | cut -d'|' -f1,2)"

echo "-- C1A-11 : lectures d'administration"
check "C1A: the open-incident list is ordered by priority and returns only open/awaiting ones" "t|0" \
  "$(svc "select bool_and(state in ('open','awaiting_po')) from read_commerce_incidents_v1('test');")|$(svc "select count(*) from read_commerce_incidents_v1('test') where state in ('resolved','dismissed');")"
check "C1A: the admin order view carries transitions and ledger, never the checkout URL nor create params" "found|true|true|false|false" \
  "$(svc "select (r->>'outcome')||'|'||(jsonb_array_length(r->'transitions')>0)||'|'||(jsonb_array_length(r->'ledger')>0)||'|'||(r->'order' ? 'checkout_url')||'|'||(r->'order' ? 'create_params') from (select read_commerce_order_admin_v1('test','$CM_O1') r) t;")"

# ---------------------------------------------------------------------
# 10-C.1-A-R1 : consolidation transactionnelle (réserves R1 à R6)
# ---------------------------------------------------------------------
cm_pay() { cm_q "select coalesce(string_agg(role||':'||amount_cents||':'||currency||':'||financial_state, ',' order by recorded_at),'-') from commerce_payments where $1;"; }
cm_pi() { cm_q "select payment_intent_id from commerce_orders where id='$1';"; }
cm_fin() {
  # $1 kind refund|dispute, $2 object, $3 pi, $4 amount, $5 currency, $6 status -> outcome|financial_state|payment_role
  local fn=record_commerce_refund_v1; [ "$1" = dispute ] && fn=record_commerce_dispute_v1
  cm_jf "$fn('test','{\"object_id\":\"$2\",\"payment_intent_id\":\"$3\",\"amount\":$4,\"currency\":\"$5\",\"status\":\"$6\"}'::jsonb,now())" outcome financial_state payment_role
}
cm_iid() { cm_q "select id from commerce_incidents where incident_type='$1' and subject_ref='$2';"; }
cm_resolve() { cm_jf "resolve_commerce_incident_v1('test','$1','resolved','$CM_ACTOR','$2'${3:+,'$3'})" outcome ${4:-state}; }
cm_ts() { cm_q "select to_json($1)#>>'{}' from commerce_orders where id='$2';"; }

echo "-- C1A-R1 : plusieurs encaissements pour une commande (R1)"
CM_MR1=$(cm_draft c1a-r1); CM_OR1=$(cm_open "$CM_MR1"); cm_apply "$CM_OR1" complete paid >/dev/null
CM_SR1=$(cm_session "$CM_OR1" complete paid '{"id":"cs_test_ReOneExcess","payment_intent_id":"pi_ReOneExcess"}')
check "C1A R1: an excess payment is attached to the order as 'excess'; the legitimate purchase stays primary and granted" "session_conflict|primary:11900:eur:collected,excess:11900:eur:collected|granted|complet" \
  "$(cm_jf "apply_checkout_session_v1('test','$CM_SR1'::jsonb,'bench')" outcome)|$(cm_pay "order_id='$CM_OR1'")|$(cm_state "$CM_OR1" | cut -d'|' -f2)|$(cm_q "select access_level from memorials where id='$CM_MR1';")"
check "C1A R1: replaying the excess session records nothing twice (one payment, one ledger fact)" "1|1" \
  "$(cm_jf "apply_checkout_session_v1('test','$CM_SR1'::jsonb,'bench')" outcome >/dev/null; cm_q "select count(*) from commerce_payments where payment_intent_id='pi_ReOneExcess';")|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='pi_ReOneExcess';")"
CM_IR1=$(cm_iid excess_payment pi_ReOneExcess)
check "C1A R1: the excess incident cannot close before ITS payment is refunded" "refused|refund_not_verified" \
  "$(cm_resolve "$CM_IR1" refunded_excess re_ReOneExcess reason)"
check "C1A R1: a refund of the excess payment is attached to it; the order's purchase is untouched" "applied|refunded|excess|collected|0|granted" \
  "$(cm_fin refund re_ReOneExcess pi_ReOneExcess 11900 eur succeeded)|$(cm_state "$CM_OR1" | cut -d'|' -f3)|$(cm_q "select amount_refunded from commerce_orders where id='$CM_OR1';")|$(cm_state "$CM_OR1" | cut -d'|' -f2)"
check "C1A R1: a refund of the LEGITIMATE purchase is never accepted as proof for the excess incident" "refused|refund_not_verified" \
  "$(cm_fin refund re_ReOneLegit "$(cm_pi "$CM_OR1")" 100 eur pending >/dev/null; cm_q "set session_replication_role = replica; update commerce_financial_objects set status='succeeded' where stripe_object_id='re_ReOneLegit';" >/dev/null; CM_IR1B=$(cm_iid excess_payment pi_ReOneExcess); cm_resolve "$CM_IR1B" refunded_excess re_ReOneLegit reason)"
check "C1A R1: the excess incident closes on its own refund, without refunding the purchase; Premium untouched" "updated|resolved|complet|primary:11900:eur:collected" \
  "$(cm_resolve "$CM_IR1" refunded_excess re_ReOneExcess)|$(cm_q "select access_level from memorials where id='$CM_MR1';")|$(cm_pay "order_id='$CM_OR1' and role='primary'")"
CM_SR1B=$(cm_session "$CM_OR1" complete paid '{"id":"cs_test_ReOneExcessB","payment_intent_id":"pi_ReOneExcessB"}')
cm_jf "apply_checkout_session_v1('test','$CM_SR1B'::jsonb,'bench')" outcome >/dev/null
check "C1A R1: a dispute on an excess payment is tied to THAT payment; the order's financial state is unchanged" "applied|disputed|excess|collected|1" \
  "$(cm_fin dispute du_ReOneExcessB pi_ReOneExcessB 11900 eur needs_response)|$(cm_state "$CM_OR1" | cut -d'|' -f3)|$(cm_q "select count(*) from commerce_financial_objects f join commerce_payments p on p.id=f.payment_id where f.stripe_object_id='du_ReOneExcessB' and p.payment_intent_id='pi_ReOneExcessB' and f.order_id='$CM_OR1';")"
check "C1A R1: an unpaid conflicting session still opens a plain session_conflict incident, no payment" "session_conflict|1|0" \
  "$(cm_jf "apply_checkout_session_v1('test','$(cm_session "$CM_OR1" open unpaid '{"id":"cs_test_ReOneOpen"}')'::jsonb,'bench')" outcome)|$(cm_q "select count(*) from commerce_incidents where incident_type='session_conflict' and subject_ref='cs_test_ReOneOpen';")|$(cm_q "select count(*) from commerce_payments where checkout_session_id='cs_test_ReOneOpen';")"

echo "-- C1A-R2 : encaissements orphelins (R2)"
CM_SR2=$(cm_session "$CM_O1" complete paid '{"id":"cs_test_ReTwoOrphan","client_reference_id":null,"payment_intent_id":"pi_ReTwoOrphan","currency":"usd","amount_subtotal":13000,"amount_total":13000}')
check "C1A R2: an orphan payment keeps durable proof: provider id, REAL amount and currency (never EUR), environment" "unknown_order|orphan:13000:usd:collected|test|payment:13000:usd" \
  "$(cm_jf "apply_checkout_session_v1('test','$CM_SR2'::jsonb,'bench')" outcome)|$(cm_pay "payment_intent_id='pi_ReTwoOrphan'")|$(cm_q "select environment from commerce_payments where payment_intent_id='pi_ReTwoOrphan';")|$(cm_q "select entry_type||':'||amount_cents||':'||currency from commerce_ledger_entries where stripe_object_id='pi_ReTwoOrphan';")"
check "C1A R2: the orphan has a P1 incident targeting the payment, creates no order, no memorial, no right" "P1:open:false:investigate|0|0" \
  "$(cm_q "select priority||':'||state||':'||blocks_new_checkout||':'||recommended_action from commerce_incidents i join commerce_payments p on p.id=i.payment_id where i.incident_type='orphan_session' and p.payment_intent_id='pi_ReTwoOrphan';")|$(cm_q "select count(*) from commerce_orders where checkout_session_id='cs_test_ReTwoOrphan';")|$(cm_q "select count(*) from memorial_access_events where external_reference='stripe:cs_test_ReTwoOrphan';")"
check "C1A R2: replaying the orphan never counts it twice" "unknown_order|1|1" \
  "$(cm_jf "apply_checkout_session_v1('test','$CM_SR2'::jsonb,'bench')" outcome)|$(cm_q "select count(*) from commerce_payments where payment_intent_id='pi_ReTwoOrphan';")|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='pi_ReTwoOrphan';")"
check "C1A R2: a refund of an orphan is kept in its real currency and attached to it" "applied|refunded|orphan|usd" \
  "$(cm_fin refund re_ReTwoOrphan pi_ReTwoOrphan 13000 usd succeeded)|$(cm_q "select currency from commerce_ledger_entries where stripe_object_id='re_ReTwoOrphan';")"
check "C1A R2: the orphan incident closes only once refunded (or reconciled)" "updated|resolved" \
  "$(cm_resolve "$(cm_iid orphan_session pi_ReTwoOrphan)" orphan_refunded re_ReTwoOrphan)"
CM_MR2=$(cm_draft c1a-r2); CM_OR2=$(cm_begin "$CM_MR2" "" order_id)
CM_SR2B=$(cm_session "$CM_OR2" complete paid '{"client_reference_id":null}')
CM_PIR2=$(echo "$CM_SR2B" | sed 's/.*"payment_intent_id": "\([^"]*\)".*/\1/')
check "C1A R2: a paid session arriving before its order is identifiable is an orphan, no right" "unknown_order|orphan:11900:eur:collected|avis" \
  "$(cm_jf "apply_checkout_session_v1('test','$CM_SR2B'::jsonb,'bench')" outcome)|$(cm_pay "payment_intent_id='$CM_PIR2'")|$(cm_q "select access_level from memorials where id='$CM_MR2';")"
check "C1A R2: the orphan incident cannot close while neither reconciled nor refunded" "refused|orphan_not_reconciled_nor_refunded" \
  "$(cm_resolve "$(cm_iid orphan_session "$CM_PIR2")" reconciled "" reason)"
cm_record "$CM_OR2" >/dev/null
check "C1A R2: later reconciliation by session attaches the SAME payment as primary: one payment, one ledger fact, granted" "paid|granted|primary:11900:eur:collected|1|1|t" \
  "$(cm_jf "apply_checkout_session_v1('test','$CM_SR2B'::jsonb,'bench')" payment_state grant_state)|$(cm_pay "payment_intent_id='$CM_PIR2'")|$(cm_q "select count(*) from commerce_payments where order_id='$CM_OR2';")|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='$CM_PIR2';")|$(cm_q "select reconciled_at is not null from commerce_payments where payment_intent_id='$CM_PIR2';")"
check "C1A R2: once reconciled, the orphan incident can be closed" "updated|resolved" \
  "$(cm_resolve "$(cm_iid orphan_session "$CM_PIR2")" reconciled)"
CM_MR2C=$(cm_draft c1a-r2c); CM_OR2C=$(cm_begin "$CM_MR2C" "" order_id)
CM_SR2C=$(cm_session "$CM_OR2C" complete paid '{"client_reference_id":null}')
CM_PIR2C=$(echo "$CM_SR2C" | sed 's/.*"payment_intent_id": "\([^"]*\)".*/\1/')
cm_jf "apply_checkout_session_v1('test','$CM_SR2C'::jsonb,'bench')" outcome >/dev/null
cm_fin refund re_ReTwoEarly "$CM_PIR2C" 11900 eur pending >/dev/null
cm_record "$CM_OR2C" >/dev/null
check "C1A R2/R3: an orphan refunded before reconciliation never grants once attached: held, refund kept on the order" "paid|held|P2:open:true:verify_payment|11900|avis" \
  "$(cm_jf "apply_checkout_session_v1('test','$CM_SR2C'::jsonb,'bench')" payment_state grant_state)|$(cm_incident "$CM_OR2C" financial_incompatibility)|$(cm_q "select amount_refund_pending from commerce_orders where id='$CM_OR2C';")|$(cm_q "select access_level from memorials where id='$CM_MR2C';")"
check "C1A R2: a payment proof is immutable and never deleted" "1|1" \
  "$($DB -c "update commerce_payments set amount_cents=1 where payment_intent_id='pi_ReTwoOrphan';" 2>&1 | grep -c '^ERROR:.*immutable' || true)|$($DB -c "delete from commerce_payments where payment_intent_id='pi_ReTwoOrphan';" 2>&1 | grep -c '^ERROR:.*never deleted' || true)"
check "C1A R2: a paid session without payment proof (no payment intent) is refused, nothing recorded" "1" \
  "$(cm_err "select apply_checkout_session_v1('test','$(cm_session "$CM_O1" complete paid '{"id":"cs_test_ReTwoNoProof","client_reference_id":null,"payment_intent_id":null}')'::jsonb,'bench');" | grep -c 'without payment proof')"

echo "-- C1A-R3 : décision sur une commande suspendue, paiement incompatible (R3)"
cm_held() { local m o; m=$(cm_draft "$1"); o=$(cm_open "$m"); cm_apply "$o" complete paid "$2" >/dev/null; echo "$o"; }
CM_OR3A=$(cm_held c1a-r3a '{"price_id":"price_Other"}')
cm_fin refund re_ReThreeA "$(cm_pi "$CM_OR3A")" 11900 eur succeeded >/dev/null
check "C1A R3: a fully refunded payment blocks a 'grant' decision: still held, audited, no right" "still_held|refund_recorded|held|avis|1" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3A','grant','$CM_ACTOR','po_review')" outcome reason grant_state)|$(cm_q "select access_level from memorials m join commerce_orders o on o.memorial_id=m.id where o.id='$CM_OR3A';")|$(cm_q "select count(*) from admin_audit_events where target_id='$CM_OR3A' and action='commerce.held_grant_blocked' and context->>'reason'='refund_recorded';")"
CM_OR3B=$(cm_held c1a-r3b '{"price_id":"price_Other"}')
cm_fin refund re_ReThreeB "$(cm_pi "$CM_OR3B")" 500 eur pending >/dev/null
check "C1A R3: even a pending partial refund blocks the grant" "still_held|refund_recorded" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3B','grant','$CM_ACTOR','po_review')" outcome reason)"
CM_OR3C=$(cm_held c1a-r3c '{"price_id":"price_Other"}')
cm_fin dispute du_ReThreeC "$(cm_pi "$CM_OR3C")" 11900 eur needs_response >/dev/null
check "C1A R3: an open dispute blocks the grant (distinct reason)" "still_held|disputed" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3C','grant','$CM_ACTOR','po_review')" outcome reason)"
cm_fin dispute du_ReThreeC "$(cm_pi "$CM_OR3C")" 11900 eur lost >/dev/null
check "C1A R3: a lost dispute blocks the grant (distinct reason)" "still_held|dispute_lost" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3C','grant','$CM_ACTOR','po_review')" outcome reason)"
CM_OR3D=$(cm_held c1a-r3d '{"amount_subtotal":9900,"amount_total":9900}')
check "C1A R3: an insufficient payment blocks the grant (distinct reason)" "still_held|insufficient_payment" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3D','grant','$CM_ACTOR','po_review')" outcome reason)"
CM_OR3E=$(cm_held c1a-r3e '{"currency":"usd"}')
check "C1A R3: a payment in another currency is kept as such and blocks the grant" "usd|still_held|currency_mismatch" \
  "$(cm_q "select currency from commerce_payments where order_id='$CM_OR3E';")|$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3E','grant','$CM_ACTOR','po_review')" outcome reason)"
check "C1A R3: arbitration stays possible: refusing a blocked order recommends refunding what is left" "refused_mismatch|awaiting_po:refund_full_payment" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3D','refuse','$CM_ACTOR','insufficient')" grant_state)|$(cm_q "select state||':'||recommended_action from commerce_incidents where order_id='$CM_OR3D' and incident_type='payment_mismatch';")"
CM_OR3F=$(cm_held c1a-r3f '{"price_id":"price_Other"}')
check "C1A R3: a compatible held payment can still be granted after review (control)" "decided|granted|complet" \
  "$(cm_jf "decide_held_commerce_order_v1('test','$CM_OR3F','grant','$CM_ACTOR','po_review')" outcome grant_state)|$(cm_q "select access_level from memorials m join commerce_orders o on o.memorial_id=m.id where o.id='$CM_OR3F';")"
check "C1A R3: no automatic revocation: a refund AFTER a legitimate grant leaves the right in place" "refunded|granted|complet" \
  "$(cm_fin refund re_ReThreeF "$(cm_pi "$CM_OR3F")" 11900 eur succeeded | cut -d'|' -f2)|$(cm_state "$CM_OR3F" | cut -d'|' -f2)|$(cm_q "select access_level from memorials m join commerce_orders o on o.memorial_id=m.id where o.id='$CM_OR3F';")"

echo "-- C1A-R4 : aucun Premium Stripe sans paiement légitime (R4)"
check "C1A R4: the Stripe engine never wrote a non-payment source (no 'admin' grant from a Stripe order)" "0" \
  "$(cm_q "select count(*) from memorial_access_events where external_reference like 'stripe:%' and source <> 'direct_payment';")"

echo "-- C1A-R5 : promotion évaluée à la date du paiement (R5)"
CM_DR5='{"amount_discount":1190,"amount_total":10710,"discount_count":1,"promotion_code_id":"promo_BenchRFive","promotion_code_text":"BENCHRFIVE","coupon_id":"benchr5"}'
cm_jf "authorize_commerce_promotion_v1('test','{\"promotion_code_id\":\"promo_BenchRFive\",\"coupon_id\":\"benchr5\",\"code_text\":\"BENCHRFIVE\",\"max_discount_basis_points\":1000,\"valid_from\":\"2020-01-01T00:00:00Z\"}'::jsonb,'$CM_ACTOR')" outcome >/dev/null
CM_MR5A=$(cm_draft c1a-r5a); CM_OR5A=$(cm_open "$CM_MR5A")
CM_MR5B=$(cm_draft c1a-r5b); CM_OR5B=$(cm_open "$CM_MR5B")
CM_MR5C=$(cm_draft c1a-r5c); CM_OR5C=$(cm_open "$CM_MR5C")
CM_MR5D=$(cm_draft c1a-r5d); CM_OR5D=$(cm_open "$CM_MR5D")
CM_MR5E=$(cm_draft c1a-r5e); CM_OR5E=$(cm_open "$CM_MR5E")
CM_PAIDR5A=$(cm_ts create_started_at "$CM_OR5A")
check "C1A R5: before revocation, without a provider date, the code is valid over the whole possible window -> granted" "paid|granted" \
  "$(cm_apply "$CM_OR5D" complete paid "$CM_DR5")"
cm_jf "revoke_commerce_promotion_v1('test','promo_BenchRFive','$CM_ACTOR')" outcome >/dev/null
cm_q "select record_stripe_event_v1('test','evt_BenchRFive','checkout.session.completed','checkout.session',c1a_bench.sid('$CM_OR5A'),now(),false);" >/dev/null
CM_OVR5A=$(echo "$CM_DR5" | sed "s/}\$/,\"payment_confirmed_at\":\"$CM_PAIDR5A\"}/")
check "C1A R5: paid BEFORE the revocation, processed after: attribution kept (provider date), granted" "paid|granted|t|t" \
  "$(cm_jf "apply_checkout_session_v1('test','$(cm_session "$CM_OR5A" complete paid "$CM_OVR5A")'::jsonb,'evt_BenchRFive')" payment_state grant_state)|$(cm_q "select discount_authorized from commerce_orders where id='$CM_OR5A';")|$(cm_q "select provider_paid_at = '$CM_PAIDR5A'::timestamptz and paid_at > provider_paid_at from commerce_orders where id='$CM_OR5A';")"
check "C1A R5: three distinct dates: provider payment, event reception (from the event journal), processing" "t|t" \
  "$(cm_q "select payment_event_received_at = (select received_at from stripe_webhook_events where event_id='evt_BenchRFive') from commerce_orders where id='$CM_OR5A';")|$(cm_q "select paid_at >= payment_event_received_at from commerce_orders where id='$CM_OR5A';")"
check "C1A R5: without a provider date the revoked code is arbitrated (held), and no date is invented" "paid|held|P2:open:true:verify_payment|t|t" \
  "$(cm_apply "$CM_OR5B" complete paid "$CM_DR5")|$(cm_incident "$CM_OR5B" unauthorized_discount)|$(cm_q "select provider_paid_at is null and payment_event_received_at is null from commerce_orders where id='$CM_OR5B';")|$(cm_q "select paid_at is not null from commerce_orders where id='$CM_OR5B';")"
CM_OVR5C=$(echo "$CM_DR5" | sed "s/}\$/,\"payment_confirmed_at\":\"$(cm_q "select to_json(clock_timestamp())#>>'{}';")\"}/")
check "C1A R5: paid AFTER the revocation -> held" "paid|held" \
  "$(cm_apply "$CM_OR5C" complete paid "$CM_OVR5C")"
CM_OVR5E=$(echo "$CM_DR5" | sed "s/}\$/,\"payment_confirmed_at\":\"2020-06-01T00:00:00Z\"}/")
check "C1A R5: an implausible provider date (before the order existed) is no proof -> held as mismatch" "paid|held|P2:open:true:verify_payment" \
  "$(cm_apply "$CM_OR5E" complete paid "$CM_OVR5E")|$(cm_incident "$CM_OR5E" payment_mismatch)"
check "C1A R5: the provider date of a paid order is immutable" "1" \
  "$($DB -c "update commerce_orders set provider_paid_at = now() where id='$CM_OR5A';" 2>&1 | grep -c '^ERROR:.*immutable' || true)"

echo "-- C1A-R6 : priorité des incidents bloquants, rejeux après suppression (R6)"
CM_MR6=$(cm_draft c1a-r6); CM_OR6A=$(cm_open "$CM_MR6"); cm_apply "$CM_OR6A" expired unpaid >/dev/null
CM_OR6B=$(cm_open "$CM_MR6")
cm_apply "$CM_OR6A" complete paid '{"price_id":"price_Other"}' >/dev/null
cm_jf "decide_held_commerce_order_v1('test','$CM_OR6A','refuse','$CM_ACTOR','mismatch')" grant_state >/dev/null
check "C1A R6: an open session is NEVER reused while a blocking financial incident is open" "open|refused|incident_open|0" \
  "$(cm_state "$CM_OR6B" | cut -d'|' -f1)|$(cm_begin "$CM_MR6" "" outcome reason)|$(cm_q "select count(*) from commerce_orders where memorial_id='$CM_MR6' and id not in ('$CM_OR6A','$CM_OR6B');")"
check "C1A R6: the reconciliation claim flags that open session for expiry" "open|true" \
  "$(svc "select payment_state||'|'||must_expire from claim_checkout_orders_for_reconcile_v1('test',100) where order_id='$CM_OR6B';")"
CM_MR6D=$(cm_draft c1a-r6d); CM_OR6D=$(cm_begin "$CM_MR6D" "" order_id)
cm_jf "mark_checkout_order_unknown_v1('test','$CM_OR6D','timeout')" payment_state >/dev/null
CM_INT6D=$(cm_intent "$CM_MR6D"); svc "$(cm_delete_sql "$CM_MR6D" close "$CM_INT6D");" >/dev/null
check "C1A R6: after permanent deletion an ambiguous creation is never replayed (no new payable session)" "replay_refused|memorial_closed|unknown|0" \
  "$(cm_jf "begin_checkout_replay_v1('test','$CM_OR6D')" outcome reason payment_state)|$(cm_q "select create_attempts - 1 from commerce_orders where id='$CM_OR6D';")"
cm_shift "$CM_OR6D" '3 minutes'
check "C1A R6: the claim still returns it for reconciliation by inventory, replay closed, memorial deleted" "unknown|true|false" \
  "$(svc "select payment_state||'|'||memorial_deleted||'|'||replay_open from claim_checkout_orders_for_reconcile_v1('test',100) where order_id='$CM_OR6D';")"
check "C1A R6: a session found PAID after deletion is reconciled without resurrection (refused_deleted, P1 refund)" "paid|refused_deleted|P1:open:true:refund_full_payment|1" \
  "$(cm_apply "$CM_OR6D" complete paid)|$(cm_incident "$CM_OR6D" deleted_memorial_payment)|$(cm_q "select count(*) from memorials where id='$CM_MR6D' and permanently_deleted_at is not null;")"
CM_MR6E=$(cm_draft c1a-r6e); CM_OR6E=$(cm_begin "$CM_MR6E" "" order_id)
cm_jf "mark_checkout_order_unknown_v1('test','$CM_OR6E','timeout')" payment_state >/dev/null
svc "select outcome from upgrade_memorial_access_v1('$CM_MR6E','$(cm_owner_of "$CM_MR6E")','admin','bench-admin-r6e');" >/dev/null
check "C1A R6: a memorial already complete by another channel is never offered a replayed payment" "replay_refused|already_complete" \
  "$(cm_jf "begin_checkout_replay_v1('test','$CM_OR6E')" outcome reason)"

echo "-- C1B-SQL : adaptations additives du contrat (10-C.1-B)"
check "C1B: 2 new entry points (offerable, orphan claim), SECURITY DEFINER, search_path empty, service_role only" "2|2|0|2" \
  "$(cm_q "select count(*) || '|' || count(*) filter (where p.prosecdef and p.proconfig @> array['search_path=\"\"']) || '|' ||
      count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) || '|' ||
      count(*) filter (where has_function_privilege('service_role', p.oid, 'execute'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('commerce_checkout_offerable_v1','claim_commerce_orphan_payments_v1');")"
CM_MB1=$(cm_draft c1b-sql1); CM_RB1=$(svc "select $(cm_begin_call "$CM_MB1");"); CM_OB1=$(cm_q "select '$CM_RB1'::jsonb->>'order_id';")
check "C1B: create parameters pin card only and disable adaptive pricing (no currency conversion); the removed payment_method_types is absent" "[\"card\"]|false|false" \
  "$(cm_q "select (r#>'{create_params,allowed_payment_method_types}')::text || '|' || (r#>>'{create_params,adaptive_pricing,enabled}') || '|' || ((r->'create_params') ? 'payment_method_types') from (select '$CM_RB1'::jsonb r) x;")"
check "C1B: create parameters stored = returned, including the new keys" "t" \
  "$(cm_q "select create_params = '$CM_RB1'::jsonb->'create_params' from commerce_orders where id='$CM_OB1';")"
check "C1B CI-11-01: offerable refuses an order still being created (no URL yet), an unknown order, the wrong environment" "false|not_open|false|unknown_order|1" \
  "$(cm_jf "commerce_checkout_offerable_v1('test','$CM_OB1')" offerable reason)|$(cm_jf "commerce_checkout_offerable_v1('test',gen_random_uuid())" offerable reason)|$(cm_err "select commerce_checkout_offerable_v1('live','$CM_OB1');" | grep -c 'commerce environment mismatch')"
cm_record "$CM_OB1" >/dev/null
check "C1B CI-11-01: an open session of an open memorial is offerable with its URL" "true|https://checkout.stripe.com/c/pay/$(cm_q "select c1a_bench.sid('$CM_OB1');")" \
  "$(cm_jf "commerce_checkout_offerable_v1('test','$CM_OB1')" offerable checkout_url)"
CM_INTB1=$(cm_intent "$CM_MB1")
check "C1B CI-11-01: once a deletion intent is open the same session is no longer offerable; once confirmed, the memorial is closed" "false|deletion_pending|closed|false|memorial_closed" \
  "$(cm_jf "commerce_checkout_offerable_v1('test','$CM_OB1')" offerable reason)|$(svc "$(cm_delete_sql "$CM_MB1" close "$CM_INTB1");")|$(cm_jf "commerce_checkout_offerable_v1('test','$CM_OB1')" offerable reason)"
check "C1B CI-11-01: a memorial complete by payment is no longer offerable (already_complete)" "false|already_complete" \
  "$(cm_jf "commerce_checkout_offerable_v1('test','$CM_O1')" offerable reason)"
check "C1B: refund.failed is a tracked event type (processed, not ignored)" "process" \
  "$(cm_jf "record_stripe_event_v1('test','evt_C1bRefundFailed','refund.failed','refund','re_C1bFailed',now(),false)" action)"
CM_PIB=$(cm_q "select payment_intent_id from commerce_payments where order_id='$CM_O2' and role='primary';")
check "C1B: dispute appeal statuses are accepted and count as an open dispute; an unknown status is refused" "disputed|1" \
  "$(cm_q "set role service_role; select record_commerce_dispute_v1('test','{\"object_id\":\"du_C1bAppeal\",\"payment_intent_id\":\"$CM_PIB\",\"amount\":11900,\"currency\":\"eur\",\"status\":\"appeal_needs_response\"}'::jsonb,now());" >/dev/null; cm_q "select financial_state from commerce_payments where payment_intent_id='$CM_PIB';")|$(cm_err "select record_commerce_dispute_v1('test','{\"object_id\":\"du_C1bBad\",\"payment_intent_id\":\"$CM_PIB\",\"amount\":11900,\"currency\":\"eur\",\"status\":\"appealed\"}'::jsonb,now());" | grep -c 'invalid commerce dispute')"
CM_ORPH_DUE=$(cm_q "select count(*) from commerce_payments where role='orphan' and environment='test' and next_check_at <= now();")
check "C1B B6: the orphan claim is bounded, leases by postponing (5 min backoff), and never returns a claimed orphan twice" "1|0|1|t" \
  "$(svc "select count(*) from claim_commerce_orphan_payments_v1('test',1);")|$(cm_q "select count(*) from commerce_payments where role<>'orphan' and check_attempts>0;")|$(cm_q "select count(*) from commerce_payments where role='orphan' and check_attempts=1;")|$(cm_q "select bool_and(next_check_at between now() + interval '4 minutes' and now() + interval '6 minutes') from commerce_payments where role='orphan' and check_attempts=1;")"
check "C1B B6: a second claim takes the remaining orphans only" "$((CM_ORPH_DUE - 1))" "$(svc "select count(*) from claim_commerce_orphan_payments_v1('test',100);")"

echo "-- C1B-R1-R4 : observations financières désordonnées (10-C.1-B-R1)"
check "C1B R4: the transition helper is internal (no client role, not even service_role)" "0" \
  "$(cm_q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace, unnest(array['anon','authenticated','service_role']) r
            where n.nspname='public' and p.proname='commerce_financial_transition_ok_v1' and has_function_privilege(r, p.oid, 'execute');")"
CM_MR4=$(cm_draft c1b-r4); CM_OR4=$(cm_open "$CM_MR4"); cm_apply "$CM_OR4" complete paid >/dev/null
CM_PIR4=$(cm_q "select payment_intent_id from commerce_orders where id='$CM_OR4';")
cm_rf() { # $1 status, $2 observed_at expression, $3 amount -> outcome|observation-or-reason
  svc "select (r->>'outcome')||'|'||coalesce(r->>'observation', r->>'reason') from (select record_commerce_refund_v1('test','{\"object_id\":\"re_C1bR4\",\"payment_intent_id\":\"$CM_PIR4\",\"amount\":${3:-4000},\"currency\":\"eur\",\"status\":\"$1\"}'::jsonb,$2) r) t;"
}
cm_rstate() { cm_q "select f.status||'|'||p.financial_state||'|'||p.amount_refunded||'|'||p.amount_refund_pending from commerce_financial_objects f join commerce_payments p on p.id=f.payment_id where f.stripe_object_id='re_C1bR4';"; }
check "C1B R4: pending then succeeded (later observation): the legitimate evolution is applied" "applied|new|applied|new|succeeded|partially_refunded|4000|0" \
  "$(cm_rf pending "now() - interval '10 minutes'")|$(cm_rf succeeded "now() - interval '5 minutes'")|$(cm_rstate)"
check "C1B R4: an OLDER observation arriving late never overwrites (fact kept in the ledger once)" "applied|older|succeeded|partially_refunded|4000|0|2" \
  "$(cm_rf pending "now() - interval '20 minutes'")|$(cm_rstate)|$(cm_q "select count(*) from commerce_ledger_entries where stripe_object_id='re_C1bR4';")"
check "C1B R4: a NEWER observation that would regress (stale read) is not applied: reread requested" "reread|status_regression|succeeded|partially_refunded|4000|0" \
  "$(cm_rf pending "now() - interval '1 minute'")|$(cm_rstate)"
check "C1B R4: a changed amount is never applied: reread requested" "reread|amount_changed|succeeded" \
  "$(cm_rf succeeded "now()" 5000)|$(cm_rstate | cut -d'|' -f1)"
check "C1B R4: a succeeded refund that later fails is a legitimate evolution: no longer counted" "applied|new|failed|collected|0|0" \
  "$(cm_rf failed "now()")|$(cm_rstate)"
check "C1B R4: replaying the same observation is idempotent; an observation dated in the future is refused" "applied|0|1" \
  "$(cm_rf failed "now()" | cut -d'|' -f1)|$(cm_q "select count(*) - 3 from commerce_ledger_entries where stripe_object_id='re_C1bR4';")|$(cm_err "select record_commerce_refund_v1('test','{\"object_id\":\"re_C1bR4\",\"payment_intent_id\":\"$CM_PIR4\",\"amount\":4000,\"currency\":\"eur\",\"status\":\"failed\"}'::jsonb, now() + interval '1 hour');" | grep -c 'invalid commerce financial object')"
cm_du() { svc "select (r->>'outcome')||'|'||coalesce(r->>'observation', r->>'reason') from (select record_commerce_dispute_v1('test','{\"object_id\":\"du_C1bR4\",\"payment_intent_id\":\"$CM_PIR4\",\"amount\":11900,\"currency\":\"eur\",\"status\":\"$1\"}'::jsonb,$2) r) t;"; }
check "C1B R4: dispute lost then an older needs_response, then a stale newer under_review, then a legitimate appeal" "applied|new|applied|older|reread|status_regression|applied|new|appeal_needs_response|disputed" \
  "$(cm_du lost "now() - interval '3 minutes'")|$(cm_du needs_response "now() - interval '9 minutes'")|$(cm_du under_review "now() - interval '2 minutes'")|$(cm_du appeal_needs_response "now() - interval '1 minute'")|$(cm_q "select f.status||'|'||p.financial_state from commerce_financial_objects f join commerce_payments p on p.id=f.payment_id where f.stripe_object_id='du_C1bR4';")"

echo "-- C1I : CI-11-01 sur le candidat combiné — contrat de fermeture Chef 11 intégré (10-C.1-I)"
# État B = préparation durable (prepare_memorial_deletion_v2). Ordre des verrous
# (doctrine) : hommage → commande → encaissement → écritures et incidents. Le
# registre du Chef 11 se prend AVANT l'hommage et n'est jamais pris par le commerce.
check "C1I E: lock order — no commerce function touches the closure register, queue or recovery; no Chef 11 closure function touches commerce" "0|0" \
  "$(cm_q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname ~ '(commerce|checkout|stripe)' and p.prosrc ~ 'memorial_deletion_(register|operations|queue|recovery_replays)';")|$(cm_q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname ~ '(memorial_deletion|ordinary_memorial_cleanup|deletion_register)' and p.prosrc ~ '(commerce_|stripe_webhook)';")"
check "C1I: no closure operation is pending before the CI-11-01 races (the register serializes receipts)" "0" \
  "$(cm_q "select count(*) from memorial_deletion_operations where finalized_at is null;")"

# C.2 en base : la préparation durable tient le verrou de l'hommage, le paiement attend.
CM_MI2=$(cm_draft c1i-s2); CM_OI2=$(cm_open "$CM_MI2"); CM_INTI2=$(cm_intent "$CM_MI2")
CM_SI2=$(cm_session "$CM_OI2" complete paid)
PGAPPNAME=c1i-prep-first $DB -t -A -c "begin; set local role service_role; $(cm_delete_sql "$CM_MI2" prepare "$CM_INTI2"); select pg_sleep(3); commit;" >"$CM_DIR/i1" 2>"$CM_DIR/i1.err" &
CM_PA=$!; cm_wait c1i-prep-first sleep
PGAPPNAME=c1i-pay-after-prep $DB -t -A -c "set role service_role; select r->>'grant_state' from (select apply_checkout_session_v1('test','$CM_SI2'::jsonb,'race') r) t;" >"$CM_DIR/p1i" 2>"$CM_DIR/p1i.err" &
CM_PB=$!; cm_wait c1i-pay-after-prep lock
check "C1I C.2 (state B, durable preparation first): the payment waits on the memorial lock" "1" \
  "$(cm_q "select count(*) from pg_stat_activity where application_name='c1i-pay-after-prep' and wait_event_type='Lock';")"
wait "$CM_PA"; wait "$CM_PB"
check "C1I C.2 (state B): prepared (pending), payment refused_deleted, P1 refund signalled, no deadlock, no right, then finalized" "pending|refused_deleted|P1:open:true:refund_full_payment|0|avis|true|0|finalized" \
  "$(head -n 1 "$CM_DIR/i1")|$(head -n 1 "$CM_DIR/p1i")|$(cm_incident "$CM_OI2" deleted_memorial_payment)|$(cat "$CM_DIR/i1.err" "$CM_DIR/p1i.err" | grep -c 'ERROR' || true)|$(cm_q "select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='$CM_MI2';")|$(cm_q "select count(*) from memorial_access_events where memorial_id='$CM_MI2' and event='access.upgraded';")|$(cm_q "$(cm_finalize_sql "$CM_INTI2");")"

# C.1 en base : le paiement tient le verrou de l'hommage, la préparation attend (état A).
CM_MI1=$(cm_draft c1i-s1); CM_OI1=$(cm_open "$CM_MI1"); CM_INTI1=$(cm_intent "$CM_MI1")
CM_SI1=$(cm_session "$CM_OI1" complete paid)
PGAPPNAME=c1i-pay-first $DB -t -A -c "begin; set local role service_role; select r->>'grant_state' from (select apply_checkout_session_v1('test','$CM_SI1'::jsonb,'race') r) t; select pg_sleep(3); commit;" >"$CM_DIR/p2i" 2>"$CM_DIR/p2i.err" &
CM_PA=$!; cm_wait c1i-pay-first sleep
PGAPPNAME=c1i-prep-second $DB -t -A -c "set role service_role; $(cm_delete_sql "$CM_MI1" prepare "$CM_INTI1");" >"$CM_DIR/i2" 2>"$CM_DIR/i2.err" &
CM_PB=$!; cm_wait c1i-prep-second lock
check "C1I C.1 (state A, payment first): the durable preparation waits on the memorial lock" "1" \
  "$(cm_q "select count(*) from pg_stat_activity where application_name='c1i-prep-second' and wait_event_type='Lock';")"
wait "$CM_PA"; wait "$CM_PB"
check "C1I C.1 (state A): granted; the stale intent cannot prepare the closure (to renew), nothing closed, no deadlock" "granted|refused|0|complet|false|0" \
  "$(head -n 1 "$CM_DIR/p2i")|$(head -n 1 "$CM_DIR/i2")|$(cat "$CM_DIR/p2i.err" "$CM_DIR/i2.err" | grep -c 'ERROR' || true)|$(cm_q "select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='$CM_MI1';")|$(cm_q "select count(*) from memorial_deletion_operations where memorial_id='$CM_MI1';")"
CM_INTI1B=$(cm_intent "$CM_MI1")
check "C1I C.1 (state A): the renewed intent prepares then finalizes the closure; rights stay granted (history), no refund incident" "pending|finalized|granted|complet|true|-" \
  "$(svc "$(cm_delete_sql "$CM_MI1" prepare "$CM_INTI1B");")|$(cm_q "$(cm_finalize_sql "$CM_INTI1B");")|$(cm_state "$CM_OI1" | cut -d'|' -f2)|$(cm_q "select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='$CM_MI1';")|$(cm_incident "$CM_OI1" deleted_memorial_payment)"

# D — restauration d'une sauvegarde ANCIENNE (procédure opérateur réelle du Chef 11 :
# gel du registre, rejeu vérifié des reçus, libération). Bases jetables clonées.
CM_MI12=$(cm_draft c1i-restore); CM_OI12=$(cm_open "$CM_MI12"); CM_OTHER_BK=$(cm_draft c1i-frozen)
CM_BK=c1i_old_backup
$PSQL -d postgres -c "create database $CM_BK template $DB_NAME;" >/dev/null
CM_INTI12=$(cm_intent "$CM_MI12")
check "C1I D: on the live base the memorial is then closed through the register (prepare, receipt, finalization)" "closed|avis|true" \
  "$(svc "$(cm_delete_sql "$CM_MI12" close "$CM_INTI12");")|$(cm_q "select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='$CM_MI12';")"
CM_RCPT=$(cm_q "select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'memorialId',o.memorial_id,'slug',t.slug,'deletedAt',t.deleted_at,'rank',o.rank,'previousDigest',o.previous_digest,'envelope',o.envelope) order by o.rank),'[]')::text from memorial_deletion_operations o join memorial_deletion_tombstones t on t.memorial_id=o.memorial_id where o.finalized_at is not null;")
CM_REG=$(cm_q "select last_rank||' '||last_digest from memorial_deletion_register;")
CM_RANK=${CM_REG%% *}; CM_DIGEST=${CM_REG##* }
CM_INC=$(cm_q "select gen_random_uuid();")
CM_BKDB="$PSQL -d $CM_BK"
cm_bk() { $CM_BKDB -t -A -c "$*"; }
check "C1I D: the old backup predates the closure: memorial alive and its session still offerable — only the traffic lock protects it until replay" "false|true" \
  "$(cm_bk "select (permanently_deleted_at is not null)::text from memorials where id='$CM_MI12';")|$(cm_bk "set role service_role; select commerce_checkout_offerable_v1('test','$CM_OI12')->>'offerable';")"
check "C1I D: operator recovery on the old backup starts by freezing the register (traffic lock of the closures)" "ok|frozen" \
  "$(cm_bk "select freeze_memorial_deletion_register_v1('$CM_REG_EPOCH') is not null;" | sed 's/^t$/ok/')|$(cm_bk "select case when frozen then 'frozen' else 'open' end from memorial_deletion_register;")"
CM_OTHER_INT=$(cm_bk "set role service_role; select r->>'intent' from (select owner_memorial_deletion_v1(m.id,m.owner_id,o.auth_user_id,'open','draft') r from memorials m join owners o on o.id=m.owner_id where m.id='$CM_OTHER_BK') t;")
check "C1I D: while the register is frozen no new closure can be prepared (unavailable)" "unavailable" \
  "$(cm_bk "set role service_role; select prepare_memorial_deletion_v2(m.id,m.owner_id,o.auth_user_id,'draft','$CM_OTHER_INT',null,'$CM_REG_EPOCH',repeat('a',64))->>'outcome' from memorials m join owners o on o.id=m.owner_id where m.id='$CM_OTHER_BK';")"
$CM_BKDB -c "select restore_memorial_deletion_register_v1('$CM_INC','$CM_REG_EPOCH',$CM_RANK,'$CM_DIGEST','$CM_RCPT'::jsonb);" >/dev/null 2>"$CM_DIR/restore.err" || true
check "C1I D: the verified replay re-closes the memorial of the old backup (no reactivation of a definitively closed memorial)" "0|avis|true|t" \
  "$(grep -c ERROR "$CM_DIR/restore.err" || true)|$(cm_bk "select access_level||'|'||(permanently_deleted_at is not null) from memorials where id='$CM_MI12';")|$(cm_bk "select exists(select from memorial_deletion_tombstones where memorial_id='$CM_MI12');")"
check "C1I D: after replay no Checkout is re-authorized: the old session is no longer offerable, a new checkout is refused" "false|memorial_closed|memorial_closed" \
  "$(cm_bk "set role service_role; select (r->>'offerable')||'|'||(r->>'reason') from (select commerce_checkout_offerable_v1('test','$CM_OI12') r) t;")|$(cm_bk "set role service_role; select coalesce($(cm_begin_call "$CM_MI12")->>'reason',$(cm_begin_call "$CM_MI12")->>'outcome');")"
CM_SI12=$(DB="$CM_BKDB" cm_session "$CM_OI12" complete paid)
check "C1I D: a payment of the old session found after replay grants nothing and surfaces the financial obligation (refused_deleted, P1 refund), order kept" "refused_deleted|P1:open:true:refund_full_payment|1|avis" \
  "$(cm_bk "set role service_role; select r->>'grant_state' from (select apply_checkout_session_v1('test','$CM_SI12'::jsonb,'restore') r) t;")|$(DB="$CM_BKDB" cm_incident "$CM_OI12" deleted_memorial_payment)|$(cm_bk "select count(*) from commerce_orders where id='$CM_OI12';")|$(cm_bk "select access_level from memorials where id='$CM_MI12';")"
check "C1I D: the replay is idempotent for the same proof and the register is released only with that proof" "0|f|t|open" \
  "$($CM_BKDB -c "select restore_memorial_deletion_register_v1('$CM_INC','$CM_REG_EPOCH',$CM_RANK,'$CM_DIGEST','$CM_RCPT'::jsonb);" 2>&1 | grep -c ERROR || true)|$(cm_bk "select release_memorial_deletion_register_v1(gen_random_uuid(),'$CM_REG_EPOCH',$CM_RANK,'$CM_DIGEST');")|$(cm_bk "select release_memorial_deletion_register_v1('$CM_INC','$CM_REG_EPOCH',$CM_RANK,'$CM_DIGEST');")|$(cm_bk "select case when frozen then 'frozen' else 'open' end from memorial_deletion_register;")"
$PSQL -d postgres -c "drop database $CM_BK;" >/dev/null

echo "-- C1C : lectures familiales du parcours de paiement (10-C.1-C)"
CM_C1C_READS="read_commerce_status_for_owner_v1 read_commerce_return_for_owner_v1"
check "C1C: 2 family reads, SECURITY DEFINER, STABLE, search_path empty, service_role only" "2|2|2|0|2" \
  "$(cm_q "select count(*) || '|' || count(*) filter (where p.prosecdef and p.proconfig @> array['search_path=\"\"']) || '|' ||
      count(*) filter (where p.provolatile = 's') || '|' ||
      count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')) || '|' ||
      count(*) filter (where has_function_privilege('service_role', p.oid, 'execute'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ($(cm_in "$CM_C1C_READS"));")"
check "C1C: authenticated cannot call the family reads directly" "1" \
  "$($DB -c "set role authenticated; select read_commerce_status_for_owner_v1('test',gen_random_uuid(),gen_random_uuid());" 2>&1 | grep -c 'permission denied' || true)"
cm_st() { cm_jf "read_commerce_status_for_owner_v1('test','$1','$2')" outcome access_level closed deletion_pending status block; }
cm_lt() { svc "select coalesce(r->'latest'->>'payment_state','-')||'|'||coalesce(r->'latest'->>'grant_state','-')||'|'||coalesce(r->'latest'->>'session_open','-') from (select read_commerce_status_for_owner_v1('test','$1','$2') r) t;"; }
CM_C1C_FREE=$(cm_draft c1c-free)
check "C1C: a fresh draft reads free, open, no block, no order" "found|avis|false|false|draft|-|-|-|-" \
  "$(cm_st "$(cm_owner_of "$CM_C1C_FREE")" "$CM_C1C_FREE")|$(cm_lt "$(cm_owner_of "$CM_C1C_FREE")" "$CM_C1C_FREE")"
check "C1C: another family, or an unknown tribute, reads not_found — nothing leaks" "not_found|-|not_found|-" \
  "$(cm_jf "read_commerce_status_for_owner_v1('test','$(cm_owner c1c-stranger)','$CM_C1C_FREE')" outcome access_level)|$(cm_jf "read_commerce_status_for_owner_v1('test','$(cm_owner_of "$CM_C1C_FREE")',gen_random_uuid())" outcome access_level)"
CM_C1C_OPEN=$(cm_draft c1c-open); CM_C1C_OO=$(cm_open "$CM_C1C_OPEN")
check "C1C: an open session reads session_open, latest open, still avis" "found|avis|false|false|draft|session_open|open|pending|true" \
  "$(cm_st "$(cm_owner_of "$CM_C1C_OPEN")" "$CM_C1C_OPEN")|$(cm_lt "$(cm_owner_of "$CM_C1C_OPEN")" "$CM_C1C_OPEN")"
CM_C1C_SID=$(cm_q "select checkout_session_id from commerce_orders where id='$CM_C1C_OO';")
check "C1C: the return by session id resolves only for its owner, only in its environment, only for a well-formed id" "found|$CM_C1C_OPEN|not_found|not_found|not_found" \
  "$(cm_jf "read_commerce_return_for_owner_v1('test','$(cm_owner_of "$CM_C1C_OPEN")','$CM_C1C_SID')" outcome memorial_id)|$(cm_jf "read_commerce_return_for_owner_v1('test','$(cm_owner c1c-thief)','$CM_C1C_SID')" outcome)|$(cm_jf "read_commerce_return_for_owner_v1('test','$(cm_owner_of "$CM_C1C_OPEN")','cs_test_x'' or 1=1')" outcome)|$(cm_jf "read_commerce_return_for_owner_v1('test','$(cm_owner_of "$CM_C1C_OPEN")','cs_test_unknown0000')" outcome)"
cm_apply "$CM_C1C_OO" complete paid >/dev/null
check "C1C: once paid and granted the read shows the complete level, the tribute still a draft (no auto-publication)" "found|complet|false|false|draft|-|paid|granted|false" \
  "$(cm_st "$(cm_owner_of "$CM_C1C_OPEN")" "$CM_C1C_OPEN")|$(cm_lt "$(cm_owner_of "$CM_C1C_OPEN")" "$CM_C1C_OPEN")"
check "C1C: the reads write nothing (orders, incidents, events unchanged)" "0" \
  "$(a=$(cm_q "select (select count(*) from commerce_orders)||'/'||(select count(*) from commerce_incidents)||'/'||(select count(*) from commerce_order_transitions);"); cm_st "$(cm_owner_of "$CM_C1C_FREE")" "$CM_C1C_FREE" >/dev/null; cm_jf "read_commerce_return_for_owner_v1('test','$(cm_owner_of "$CM_C1C_OPEN")','$CM_C1C_SID')" outcome >/dev/null; b=$(cm_q "select (select count(*) from commerce_orders)||'/'||(select count(*) from commerce_incidents)||'/'||(select count(*) from commerce_order_transitions);"); [ "$a" = "$b" ] && echo 0 || echo 1)"

echo "-- C1K : contrats de lecture administrative du commerce (10-C.1-K)"
# Les faits de cette section sont DÉPLACÉS dans une période historique
# réservée (10 mars 2021, UTC), sous session_replication_role = replica
# (banc seulement) : les agrégats et les pages y sont exacts, sans dépendre
# des autres scénarios ni de la date du jour.
$DB >/dev/null <<'SQL'
create function c1a_bench.k_move_order(p_order uuid, p_at timestamptz) returns void language plpgsql as $$
declare d interval;
begin
  perform set_config('session_replication_role', 'replica', true);
  select p_at - created_at into d from public.commerce_orders where id = p_order;
  update public.commerce_orders set created_at = created_at + d, updated_at = updated_at + d,
         create_started_at = create_started_at + d, last_create_attempt_at = last_create_attempt_at + d,
         requested_expires_at = requested_expires_at + d, replay_deadline = replay_deadline + d,
         session_expires_at = session_expires_at + d, paid_at = paid_at + d, granted_at = granted_at + d,
         next_reconcile_at = next_reconcile_at + d
   where id = p_order;
  update public.commerce_financial_objects set created_at = created_at + d, observed_at = observed_at + d, updated_at = updated_at + d
   where payment_id in (select id from public.commerce_payments where order_id = p_order);
  update public.commerce_incidents set created_at = created_at + d, updated_at = updated_at + d, decided_at = decided_at + d
   where order_id = p_order or payment_id in (select id from public.commerce_payments where order_id = p_order);
  update public.commerce_payments set recorded_at = recorded_at + d, updated_at = updated_at + d,
         provider_paid_at = provider_paid_at + d, reconciled_at = reconciled_at + d
   where order_id = p_order;
end;
$$;
create function c1a_bench.k_move_payment(p_pi text, p_at timestamptz) returns void language plpgsql as $$
declare d interval; v uuid;
begin
  perform set_config('session_replication_role', 'replica', true);
  select p_at - recorded_at, id into d, v from public.commerce_payments where payment_intent_id = p_pi;
  update public.commerce_financial_objects set created_at = created_at + d, observed_at = observed_at + d where payment_id = v;
  update public.commerce_incidents set created_at = created_at + d, updated_at = updated_at + d where payment_id = v;
  update public.commerce_payments set recorded_at = recorded_at + d, provider_paid_at = provider_paid_at + d where id = v;
end;
$$;
SQL
CK_FROM="2021-03-10 00:00:00+00"; CK_TO="2021-03-11 00:00:00+00"
ck_paid() { local m o; m=$(cm_draft "$1"); o=$(cm_open "$m"); cm_apply "$o" complete paid >/dev/null; echo "$o"; }
CK_MA=$(cm_draft c1k-a); CK_OA=$(cm_open "$CK_MA")                                   # session ouverte, aucun paiement
CK_MI=$(cm_draft c1k-i); CK_OI=$(cm_open "$CK_MI"); cm_apply "$CK_OI" complete unpaid >/dev/null   # paiement différé
CK_OB=$(ck_paid c1k-b)                                                                # payé, accordé
CK_OC=$(ck_paid c1k-c)                                                                # remboursement partiel acquis + un en attente
cm_fin refund re_C1kPartOk "$(cm_pi "$CK_OC")" 4000 eur succeeded >/dev/null
cm_fin refund re_C1kPartWait "$(cm_pi "$CK_OC")" 2000 eur pending >/dev/null
CK_OD=$(ck_paid c1k-d); cm_fin refund re_C1kFull "$(cm_pi "$CK_OD")" 11900 eur succeeded >/dev/null   # remboursé en totalité
CK_OE=$(ck_paid c1k-e); cm_fin dispute du_C1kOpen "$(cm_pi "$CK_OE")" 11900 eur needs_response >/dev/null  # contesté
CK_OF=$(ck_paid c1k-f)                                                                # + encaissement excédentaire
cm_jf "apply_checkout_session_v1('test','$(cm_session "$CK_OF" complete paid '{"id":"cs_test_C1kExcess","payment_intent_id":"pi_C1kExcess"}')'::jsonb,'bench')" outcome >/dev/null
cm_jf "apply_checkout_session_v1('test','$(cm_session "$CK_OB" complete paid '{"id":"cs_test_C1kOrphan","client_reference_id":null,"payment_intent_id":"pi_C1kOrphan","currency":"usd","amount_subtotal":13000,"amount_total":13000}')'::jsonb,'bench')" outcome >/dev/null
CK_MH=$(cm_draft c1k-h); CK_OH=$(cm_open "$CK_MH"); CK_IH=$(cm_intent "$CK_MH")   # hommage supprimé, paiement tardif
svc "$(cm_delete_sql "$CK_MH" close "$CK_IH");" >/dev/null; cm_apply "$CK_OH" complete paid >/dev/null
# Placement : B et C partagent la même seconde (départage par identifiant).
i=0; for o in "$CK_OA" "$CK_OI" "$CK_OB" "$CK_OC" "$CK_OD" "$CK_OE" "$CK_OF" "$CK_OH"; do
  at="2021-03-10 10:$(printf %02d $i):00+00"; [ "$o" = "$CK_OC" ] && at="2021-03-10 10:02:00+00"
  cm_q "select c1a_bench.k_move_order('$o','$at');" >/dev/null; i=$((i + 1))
done
cm_q "select c1a_bench.k_move_payment('pi_C1kOrphan','2021-03-10 11:00:00+00');" >/dev/null
CK_SUM="read_commerce_admin_summary_v1('test','$CK_FROM','$CK_TO')"
CK_ALL="o.order_id in ('$CK_OA','$CK_OI','$CK_OB','$CK_OC','$CK_OD','$CK_OE','$CK_OF','$CK_OH')"

CK_FNS="read_commerce_admin_summary_v1 list_commerce_orders_admin_v1 list_commerce_payments_admin_v1 list_commerce_incidents_admin_v1 read_commerce_order_admin_v2 read_commerce_price_admin_v1"
check "C1K: 6 admin reads, SECURITY DEFINER, STABLE, search_path empty, service_role only (no PUBLIC, anon, authenticated)" "6|6|6|0|6" \
  "$(cm_q "select count(*) || '|' || count(*) filter (where p.prosecdef and p.proconfig @> array['search_path=\"\"']) || '|' ||
      count(*) filter (where p.provolatile = 's') || '|' ||
      count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
                          or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0)) || '|' ||
      count(*) filter (where has_function_privilege('service_role', p.oid, 'execute'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ($(cm_in "$CK_FNS"));")"
check "C1K: the 2 internal helpers are executable by no client role, not even service_role; no grant option anywhere" "2|0|0" \
  "$(cm_q "select count(*) || '|' || count(*) filter (where has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('service_role', p.oid, 'execute'))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname in ('commerce_admin_ref_v1','commerce_admin_check_page_v1');")|$(cm_q "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace, aclexplode(p.proacl) a where n.nspname='public' and p.proname in ($(cm_in "$CK_FNS")) and a.is_grantable;")"
check "C1K: authenticated and anon are refused on every admin read (permission denied)" "6|6" \
  "$(for f in "$CK_SUM" "list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO')" "list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO')" "list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO')" "read_commerce_order_admin_v2('test','$CK_OB')" "read_commerce_price_admin_v1('test')"; do $DB -c "set role authenticated; select $f;" 2>&1 | grep -c 'permission denied' || true; done | paste -sd+ | bc)|$(for f in "$CK_SUM" "list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO')" "list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO')" "list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO')" "read_commerce_order_admin_v2('test','$CK_OB')" "read_commerce_price_admin_v1('test')"; do $DB -c "set role anon; select $f;" 2>&1 | grep -c 'permission denied' || true; done | paste -sd+ | bc)"
check "C1K: the other environment is refused by every admin read (HC403), whatever the caller passes" "6" \
  "$(for f in "read_commerce_admin_summary_v1('live','$CK_FROM','$CK_TO')" "list_commerce_orders_admin_v1('live','$CK_FROM','$CK_TO')" "list_commerce_payments_admin_v1('live','$CK_FROM','$CK_TO')" "list_commerce_incidents_admin_v1('live','$CK_FROM','$CK_TO')" "read_commerce_order_admin_v2('live','$CK_OB')" "read_commerce_price_admin_v1('live')"; do cm_err "select $f;" | grep -c 'commerce environment mismatch' || true; done | paste -sd+ | bc)"

echo "-- C1K-A : agrégats d'une période bornée"
check "C1K A: orders of the period: 8 created, 1 awaiting, 1 processing, 6 paid, 5 granted, 1 refused (deleted memorial)" "8|1|1|6|0|0|5|0|1" \
  "$(svc "select concat_ws('|', r#>>'{orders,created}', r#>>'{orders,payment_open_or_pending}', r#>>'{orders,processing}', r#>>'{orders,paid}', r#>>'{orders,no_charge}', r#>>'{orders,not_completed}', r#>>'{orders,granted}', r#>>'{orders,held}', r#>>'{orders,refused}') from (select $CK_SUM r) t;")"
check "C1K A: money split by currency, never summed across currencies: eur then usd" "eur,usd" \
  "$(svc "select string_agg(e->>'currency', ',' order by ord) from (select $CK_SUM r) t, jsonb_array_elements(r->'money') with ordinality x(e, ord);")"
check "C1K A: eur collections = 7 confirmed payments (6 purchases + 1 excess), gross 83300, each counted once" "7|83300|6:71400|1:11900|0:0" \
  "$(svc "select concat_ws('|', e->>'payments_confirmed', e->>'collected_gross_cents', (e#>>'{by_role,primary,count}')||':'||(e#>>'{by_role,primary,amount_cents}'), (e#>>'{by_role,excess,count}')||':'||(e#>>'{by_role,excess,amount_cents}'), (e#>>'{by_role,orphan,count}')||':'||(e#>>'{by_role,orphan,amount_cents}')) from (select $CK_SUM r) t, jsonb_array_elements(r->'money') e where e->>'currency'='eur';")"
check "C1K A: eur refunds: 2 acquired (4000 partial + 11900 full = 15900), 1 pending (2000), none failed; one open dispute (11900), none lost" "2:15900|1:2000|0|1:11900|0:0|0" \
  "$(svc "select concat_ws('|', (e#>>'{refunds_succeeded,count}')||':'||(e#>>'{refunds_succeeded,amount_cents}'), (e#>>'{refunds_pending,count}')||':'||(e#>>'{refunds_pending,amount_cents}'), e#>>'{refunds_failed_or_canceled,count}', (e#>>'{disputes_open,count}')||':'||(e#>>'{disputes_open,amount_cents}'), (e#>>'{disputes_lost,count}')||':'||(e#>>'{disputes_lost,amount_cents}'), e#>>'{disputes_closed_without_loss,count}') from (select $CK_SUM r) t, jsonb_array_elements(r->'money') e where e->>'currency'='eur';")"
check "C1K A: the usd orphan payment is its own line, real amount (13000), never converted, no order" "1|13000|0:0|0:0|1:13000" \
  "$(svc "select concat_ws('|', e->>'payments_confirmed', e->>'collected_gross_cents', (e#>>'{by_role,primary,count}')||':'||(e#>>'{by_role,primary,amount_cents}'), (e#>>'{by_role,excess,count}')||':'||(e#>>'{by_role,excess,amount_cents}'), (e#>>'{by_role,orphan,count}')||':'||(e#>>'{by_role,orphan,amount_cents}')) from (select $CK_SUM r) t, jsonb_array_elements(r->'money') e where e->>'currency'='usd';")"
check "C1K A: no double counting — the ledger holds more rows than facts, the summary equals an independent count of objects" "t|t|t" \
  "$(cm_q "select (select count(*) from commerce_ledger_entries l join commerce_payments p on p.id=l.payment_id where p.recorded_at >= '$CK_FROM' and p.recorded_at < '$CK_TO') > (select count(*) from commerce_payments p where p.recorded_at >= '$CK_FROM' and p.recorded_at < '$CK_TO');")|$(svc "select (select sum((e->>'collected_gross_cents')::int) from jsonb_array_elements(r->'money') e) = 83300 + 13000 from (select $CK_SUM r) t;")|$(cm_q "select count(*) = 3 from commerce_financial_objects f where f.created_at >= '$CK_FROM' and f.created_at < '$CK_TO' and f.object_kind='refund';")"
check "C1K A: incidents of the period match an independent count (created, open, open P1, blocking, closed)" "t" \
  "$(cm_q "select (r#>>'{incidents,created}')::int = (select count(*) from public.commerce_incidents where environment='test' and created_at >= '$CK_FROM' and created_at < '$CK_TO')
            and (r#>>'{incidents,open}')::int = (select count(*) from public.commerce_incidents where environment='test' and created_at >= '$CK_FROM' and created_at < '$CK_TO' and state in ('open','awaiting_po'))
            and (r#>>'{incidents,open_by_priority,P1}')::int = (select count(*) from public.commerce_incidents where environment='test' and created_at >= '$CK_FROM' and created_at < '$CK_TO' and state in ('open','awaiting_po') and priority='P1')
            and (r#>>'{incidents,blocking_open}')::int = (select count(*) from public.commerce_incidents where environment='test' and created_at >= '$CK_FROM' and created_at < '$CK_TO' and state in ('open','awaiting_po') and blocks_new_checkout)
            and (r#>>'{incidents,created}')::int >= 3
            from (select $CK_SUM r) t;" | sed 's/^$/f/')"
check "C1K A: an empty period answers zeros and an empty money list, never an invented figure" "0|[]|0" \
  "$(svc "select concat_ws('|', r#>>'{orders,created}', r->>'money', r#>>'{incidents,created}') from (select read_commerce_admin_summary_v1('test','2020-01-01 00:00:00+00','2020-01-02 00:00:00+00') r) t;")"
check "C1K A: periods are validated: reversed, empty, missing, longer than 8784 h refused; exactly 8784 h accepted" "1|1|1|1|ok" \
  "$(cm_err "select read_commerce_admin_summary_v1('test','$CK_TO','$CK_FROM');" | grep -c 'invalid period')|$(cm_err "select read_commerce_admin_summary_v1('test','$CK_FROM','$CK_FROM');" | grep -c 'invalid period')|$(cm_err "select read_commerce_admin_summary_v1('test',null,'$CK_TO');" | grep -c 'invalid period')|$(cm_err "select read_commerce_admin_summary_v1('test','$CK_FROM','$CK_FROM'::timestamptz + interval '8785 hours');" | grep -c 'period too long')|$(svc "select read_commerce_admin_summary_v1('test','$CK_FROM','$CK_FROM'::timestamptz + interval '8784 hours')->>'outcome';")"

echo "-- C1K-B : inventaire paginé des commandes"
ck_ol() { svc "select string_agg(e->>'order_id', ',' order by ord) from (select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO'$1) r) t, jsonb_array_elements(r->'items') with ordinality x(e, ord);"; }
ck_onext() { svc "select coalesce((r#>>'{next_cursor,after_created_at}')||'#'||(r#>>'{next_cursor,after_id}'),'-') from (select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO'$1) r) t;"; }
CK_EXPECT=$(cm_q "select string_agg(id::text, ',' order by created_at desc, id desc) from commerce_orders o where $(echo "$CK_ALL" | sed 's/o.order_id/o.id/');")
check "C1K B: the period lists exactly the 8 orders, by (created_at, id) descending (ties broken by id)" "$CK_EXPECT" "$(ck_ol "")"
CK_P1=$(ck_ol ",p_limit=>3"); CK_C1=$(ck_onext ",p_limit=>3")
CK_P2=$(ck_ol ",p_limit=>3,p_after_created_at=>'${CK_C1%%#*}',p_after_id=>'${CK_C1##*#}'"); CK_C2=$(ck_onext ",p_limit=>3,p_after_created_at=>'${CK_C1%%#*}',p_after_id=>'${CK_C1##*#}'")
CK_P3=$(ck_ol ",p_limit=>3,p_after_created_at=>'${CK_C2%%#*}',p_after_id=>'${CK_C2##*#}'"); CK_C3=$(ck_onext ",p_limit=>3,p_after_created_at=>'${CK_C2%%#*}',p_after_id=>'${CK_C2##*#}'")
check "C1K B: keyset pagination by 3: pages 3+3+2, last page without cursor, concatenation = the full ordered list (no gap, no duplicate)" "3|3|2|-|t" \
  "$(echo "$CK_P1" | tr ',' '\n' | wc -l | tr -d ' ')|$(echo "$CK_P2" | tr ',' '\n' | wc -l | tr -d ' ')|$(echo "$CK_P3" | tr ',' '\n' | wc -l | tr -d ' ')|$CK_C3|$([ "$CK_P1,$CK_P2,$CK_P3" = "$CK_EXPECT" ] && echo t || echo f)"
check "C1K B: an item carries the historical TTC price snapshot and the three axes, never the owner, the idempotency key, the URL" "CMD-|complete|11900|11900|eur|inclusive|paid|granted|partially_refunded|1|bench-v1|f|f|f|f" \
  "$(svc "select concat_ws('|', left(e->>'admin_ref',4), e->>'offer', e->>'unit_amount_cents', e->>'amount_total_cents', e->>'currency', e->>'tax_behavior', e->>'payment_state', e->>'grant_state', e->>'financial_state', e->>'payments_count', e->>'price_version', e ? 'owner_id', e ? 'idempotency_key', e ? 'checkout_url', e ? 'create_params') from (select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_search=>'$CK_OC') r) t, jsonb_array_elements(r->'items') e;")"
check "C1K B: filters: paid 6, processing 1, refunded 1, open incident (excess, dispute, deleted-memorial payment...) > 0" "6|1|$CK_OD|t" \
  "$(svc "select jsonb_array_length(list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_payment_state=>'paid')->'items');")|$(svc "select jsonb_array_length(list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_payment_state=>'processing')->'items');")|$(ck_ol ",p_financial_state=>'refunded'")|$(svc "select jsonb_array_length(list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_has_open_incident=>true)->'items') > 0;")"
check "C1K B: search by exact id, CMD reference (any case), session id or payment id (excess included); deleted memorial visible as such (archived tombstone)" "$CK_OH|$CK_OH|$CK_OF|$CK_OF|true|archived" \
  "$(ck_ol ",p_search=>'$CK_OH'")|$(ck_ol ",p_search=>'$(svc "select lower(commerce_admin_ref_v1('order','$CK_OH'));" 2>/dev/null || cm_q "select lower(commerce_admin_ref_v1('order','$CK_OH'));")'")|$(ck_ol ",p_search=>'cs_test_C1kExcess'")|$(ck_ol ",p_search=>'pi_C1kExcess'")|$(svc "select (e->>'memorial_deleted')||'|'||(e->>'memorial_status') from (select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_search=>'$CK_OH') r) t, jsonb_array_elements(r->'items') e;")"
check "C1K B: invalid filters refused (state, limit 0/101, half cursor, free-text or injection search)" "1|1|1|1|1|1" \
  "$(cm_err "select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_payment_state=>'PAID');" | grep -c 'invalid payment_state')|$(cm_err "select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_limit=>0);" | grep -c 'invalid limit')|$(cm_err "select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_limit=>101);" | grep -c 'invalid limit')|$(cm_err "select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_after_id=>gen_random_uuid());" | grep -c 'invalid cursor')|$(cm_err "select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_search=>'dupont');" | grep -c 'invalid search')|$(cm_err "select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO',p_search=>'x'' or 1=1 --');" | grep -c 'invalid search')"

echo "-- C1K-C : encaissements paginés"
ck_pay() { svc "select concat_ws('|', $2) from (select list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO'$1) r) t, jsonb_array_elements(r->'items') e;"; }
check "C1K C: the period lists 8 payments (6 purchases, 1 excess, 1 orphan) — an order without payment has none" "8|6|1|1|0" \
  "$(svc "select jsonb_array_length(list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO')->'items');")|$(svc "select jsonb_array_length(list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_role=>'primary')->'items');")|$(svc "select jsonb_array_length(list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_role=>'excess')->'items');")|$(svc "select jsonb_array_length(list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_role=>'orphan')->'items');")|$(svc "select jsonb_array_length(list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_search=>'$CK_OA')->'items');")"
check "C1K C: the orphan stays identifiable: real usd amount, no order, unreconciled, open incident" "orphan|13000|usd|-|orphan_unreconciled|true|PAY-" \
  "$(ck_pay ",p_currency=>'usd'" "e->>'role', e->>'amount_cents', e->>'currency', coalesce(e->>'order_id','-'), e->>'reconciliation_state', e->>'has_open_incident', left(e->>'admin_ref',4)")"
check "C1K C: the excess payment is attached to its order, distinct from the purchase; the purchase's grant is untouched" "excess|attached|paid|granted|$(cm_q "select commerce_admin_ref_v1('order','$CK_OF');")" \
  "$(ck_pay ",p_role=>'excess'" "e->>'role', e->>'reconciliation_state', e->>'order_payment_state', e->>'order_grant_state', e->>'order_admin_ref'")"
check "C1K C: partial refund: 4000 acquired + 2000 pending, counts per status; full refund: refunded; dispute visible" "partially_refunded|4000|2000|1|1|0|refunded|11900|needs_response|disputed" \
  "$(ck_pay ",p_search=>'$(cm_pi "$CK_OC")'" "e->>'financial_state', e->>'amount_refunded_cents', e->>'amount_refund_pending_cents', e#>>'{refunds,succeeded}', e#>>'{refunds,pending}', e#>>'{refunds,failed_or_canceled}'")|$(ck_pay ",p_search=>'$(cm_pi "$CK_OD")'" "e->>'financial_state', e->>'amount_refunded_cents'")|$(ck_pay ",p_search=>'$(cm_pi "$CK_OE")'" "e->>'dispute_status', e->>'financial_state'")"
check "C1K C: the payment on a deleted memorial is listed, refused_deleted, memorial_deleted, with its open P1 incident" "refused_deleted|true|true" \
  "$(ck_pay ",p_search=>'$(svc "select commerce_admin_ref_v1('order','$CK_OH');" 2>/dev/null || cm_q "select commerce_admin_ref_v1('order','$CK_OH');")'" "e->>'order_grant_state', e->>'memorial_deleted', e->>'has_open_incident'")"
check "C1K C: payment filters validated (role, currency, reconciliation, search)" "1|1|1|1" \
  "$(cm_err "select list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_role=>'refund');" | grep -c 'invalid role')|$(cm_err "select list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_currency=>'EUR');" | grep -c 'invalid currency')|$(cm_err "select list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_reconciliation=>'x');" | grep -c 'invalid reconciliation')|$(cm_err "select list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO',p_search=>'cs_test_C1kExcess');" | grep -c 'invalid search')"

echo "-- C1K-D : incidents paginés"
check "C1K D: incidents of the period, filtered by type: the excess incident carries ITS payment's amount, never a key or a payload" "excess_payment|P2|open|11900|eur|payment|PAY-|f|f|f" \
  "$(svc "select concat_ws('|', e->>'incident_type', e->>'priority', e->>'state', e->>'amount_cents', e->>'currency', e->>'amount_source', left(e->>'payment_admin_ref',4), e ? 'subject_ref', e ? 'decided_by', e ? 'payload') from (select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_incident_type=>'excess_payment') r) t, jsonb_array_elements(r->'items') e;")"
check "C1K D: the orphan incident reads its real usd amount; the deleted-memorial incident is P1 'active'" "13000|usd|P1" \
  "$(svc "select concat_ws('|', e->>'amount_cents', e->>'currency') from (select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_incident_type=>'orphan_session') r) t, jsonb_array_elements(r->'items') e;")|$(svc "select string_agg(e->>'priority', ',') from (select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_incident_type=>'deleted_memorial_payment',p_state=>'active') r) t, jsonb_array_elements(r->'items') e;")"
CK_NI=$(svc "select jsonb_array_length(list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO')->'items');")
CK_NI1=$(svc "select jsonb_array_length(list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_limit=>1)->'items');")
check "C1K D: page of 1 then the rest by cursor covers every incident once, sorted (created_at, id) descending" "1|t" \
  "$CK_NI1|$(c=$(svc "select (r#>>'{next_cursor,after_created_at}')||'#'||(r#>>'{next_cursor,after_id}') from (select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_limit=>1) r) t;"); a=$(svc "select string_agg(e->>'incident_id', ',' order by ord) from (select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_limit=>1) r) t, jsonb_array_elements(r->'items') with ordinality x(e,ord);"); b=$(svc "select string_agg(e->>'incident_id', ',' order by ord) from (select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_after_created_at=>'${c%%#*}',p_after_id=>'${c##*#}') r) t, jsonb_array_elements(r->'items') with ordinality x(e,ord);"); w=$(cm_q "select string_agg(id::text, ',' order by created_at desc, id desc) from commerce_incidents where environment='test' and created_at >= '$CK_FROM' and created_at < '$CK_TO';"); [ "$a,$b" = "$w" ] && [ "$(echo "$w" | tr ',' '\n' | wc -l)" = "$CK_NI" ] && echo t || echo f)"
check "C1K D: incident filters validated (type, priority, state, search)" "1|1|1|1" \
  "$(cm_err "select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_incident_type=>'fraud');" | grep -c 'invalid incident_type')|$(cm_err "select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_priority=>'P0');" | grep -c 'invalid priority')|$(cm_err "select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_state=>'closed');" | grep -c 'invalid state')|$(cm_err "select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO',p_search=>'pi_C1kExcess');" | grep -c 'invalid search')"

echo "-- C1K-E : fiche commande minimale"
check "C1K E: the order sheet: price snapshot, one payment with its two refunds (acquired, pending), bounded history, incidents list" "found|11900|eur|inclusive|1|2|succeeded,pending|t|t|t" \
  "$(svc "select concat_ws('|', r->>'outcome', r#>>'{order,price,unit_amount_cents}', r#>>'{order,price,currency}', r#>>'{order,price,tax_behavior}', jsonb_array_length(r->'payments'), jsonb_array_length(r#>'{payments,0,financial_objects}'), (select string_agg(f->>'status', ',' order by ord) from jsonb_array_elements(r#>'{payments,0,financial_objects}') with ordinality x(f,ord)), (r#>>'{transitions,total}')::int = jsonb_array_length(r#>'{transitions,items}'), (r#>>'{ledger,total}')::int = jsonb_array_length(r#>'{ledger,items}'), jsonb_typeof(r->'incidents') = 'array') from (select read_commerce_order_admin_v2('test','$CK_OC') r) t;")"
check "C1K E: minimal projection — no idempotency key, create params, checkout URL, absence proof, owner or e-mail anywhere" "0" \
  "$(svc "select count(*) from (select read_commerce_order_admin_v2('test','$CK_OC') r union all select read_commerce_order_admin_v2('test','$CK_OH') union all select read_commerce_order_admin_v2('test','$CK_OF')) t
          where r::text ~ '\"(idempotency_key|create_params|checkout_url|absence_proof|owner_id|email|subject_ref|decided_by)\"' or r::text like '%heritage-checkout:%' or r::text like '%checkout.stripe.com%';")"
check "C1K E: after permanent deletion the financial sheet stays readable, without any memorial content (state and dates only)" "found|true|archived|refused_deleted|deleted,deleted_at,memorial_id,status,access_level|1" \
  "$(svc "select concat_ws('|', r->>'outcome', r#>>'{memorial,deleted}', r#>>'{memorial,status}', r#>>'{order,grant_state}', (select string_agg(k, ',' order by case k when 'deleted' then 1 when 'deleted_at' then 2 when 'memorial_id' then 3 when 'status' then 4 else 5 end) from jsonb_object_keys(r->'memorial') k), jsonb_array_length(r->'payments')) from (select read_commerce_order_admin_v2('test','$CK_OH') r) t;")"
check "C1K E: multiple payments on one order are both shown, purchase first, each with its role" "primary,excess" \
  "$(svc "select string_agg(p->>'role', ',' order by ord) from (select read_commerce_order_admin_v2('test','$CK_OF') r) t, jsonb_array_elements(r->'payments') with ordinality x(p,ord);")"
check "C1K E: unknown order -> not_found; null order refused; the engine's v1 read is untouched (still returns idempotency key internally)" "not_found|1|t" \
  "$(svc "select read_commerce_order_admin_v2('test',gen_random_uuid())->>'outcome';")|$(cm_err "select read_commerce_order_admin_v2('test',null);" | grep -c 'invalid order')|$(svc "select (read_commerce_order_admin_v1('test','$CK_OC')->'order') ? 'idempotency_key';")"

echo "-- C1K-F : prix"
check "C1K F: price snapshots observed on orders (no Stripe call, no parallel config): the bench price 11900 eur TTC is listed" "order_snapshots|11900|eur|inclusive|t" \
  "$(svc "select concat_ws('|', r->>'source', s->>'unit_amount_cents', s->>'currency', s->>'tax_behavior', (s->>'orders')::int >= 8) from (select read_commerce_price_admin_v1('test') r) t, jsonb_array_elements(r->'snapshots') s where s->>'price_version'='bench-v1';")"
check "C1K F: at most 10 snapshots, most recent first" "t" \
  "$(svc "select jsonb_array_length(r->'snapshots') <= 10 from (select read_commerce_price_admin_v1('test') r) t;")"

echo "-- C1K : sans écriture, isolation des environnements"
CK_FP="select (select count(*) from commerce_orders)||'/'||(select count(*) from commerce_payments)||'/'||(select count(*) from commerce_financial_objects)||'/'||(select count(*) from commerce_ledger_entries)||'/'||(select count(*) from commerce_incidents)||'/'||(select count(*) from commerce_order_transitions)||'/'||(select count(*) from admin_audit_events)||'/'||(select max(updated_at) from commerce_orders)||'/'||(select max(updated_at) from commerce_payments)||'/'||(select max(updated_at) from commerce_incidents);"
check "C1K: the reads write nothing (every commerce table, the audit trail and last update stamps unchanged)" "0" \
  "$(a=$(cm_q "$CK_FP"); svc "select $CK_SUM; select list_commerce_orders_admin_v1('test','$CK_FROM','$CK_TO'); select list_commerce_payments_admin_v1('test','$CK_FROM','$CK_TO'); select list_commerce_incidents_admin_v1('test','$CK_FROM','$CK_TO'); select read_commerce_order_admin_v2('test','$CK_OC'); select read_commerce_price_admin_v1('test');" >/dev/null; b=$(cm_q "$CK_FP"); [ "$a" = "$b" ] && echo 0 || echo 1)"
$PSQL -d postgres -c "drop database if exists c1k_live_bench;" >/dev/null
$PSQL -d postgres -c "create database c1k_live_bench template $DB_NAME;" >/dev/null
CK_LIVE="$PSQL -d c1k_live_bench -t -A"
$CK_LIVE -c "update commerce_settings set environment='live';" >/dev/null
check "C1K: on a live base the test facts are invisible (0 orders, no money, 0 incidents) and 'test' reads are refused" "0|[]|0|0|1" \
  "$($CK_LIVE -c "set role service_role; select concat_ws('|', r#>>'{orders,created}', r->>'money', r#>>'{incidents,created}') from (select read_commerce_admin_summary_v1('live','$CK_FROM','$CK_TO') r) t;")|$($CK_LIVE -c "set role service_role; select jsonb_array_length(list_commerce_payments_admin_v1('live','$CK_FROM','$CK_TO')->'items');")|$($CK_LIVE -c "set role service_role; select read_commerce_admin_summary_v1('test','$CK_FROM','$CK_TO');" 2>&1 | grep -c 'environment mismatch' || true)"
$PSQL -d postgres -c "drop database c1k_live_bench;" >/dev/null

# 10-C.4-B : demandes et réservations, sur cette base jetable uniquement.
source "$REPO_ROOT/scripts/db/commerce-c4b-contract.sh"

# 10-C.2 : registre tarifaire versionné, sur une copie jetable de la base.
source "$REPO_ROOT/scripts/db/commerce-c2-contract.sh"

echo "-- C1B-E2E : orchestration Stripe simulée de bout en bout sur le contrat SQL (10-C.1-B, CI-11-01)"
# Hommages brouillons, propriétaires à adresse vérifiée : un par scénario.
# 10-C.1-C : +7 brouillons pour le parcours familial (47).
CM_E2E_MEMS=$(for i in $(seq 1 47); do cm_draft "c1b-e2e$i"; done | tr '\n' ' ')
# 10-C.1-C : un hommage publié gratuit, et un hommage publié puis retiré par la famille.
CM_E2E_PUB=$(cm_published c1c-e2e-pub); CM_E2E_WD=$(cm_published c1c-e2e-wd); CM_E2E_WDO=$(cm_owner_of "$CM_E2E_WD")
svc "select set_memorial_withdrawal_v1('$CM_E2E_WD','$CM_E2E_WDO','$(cm_auth "$CM_E2E_WDO")',true,$(cm_q "select publication_visibility_revision from memorials where id='$CM_E2E_WD';"));" >/dev/null
CM_E2E_NODE="${COMMERCE_E2E_NODE:-node}"
COMMERCE_E2E_PSQL="$DB" COMMERCE_E2E_MEMORIALS="$CM_E2E_MEMS" COMMERCE_E2E_PUBLISHED="$CM_E2E_PUB $CM_E2E_WD" "$CM_E2E_NODE" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types \
  --import "$REPO_ROOT/scripts/db/commerce-e2e/loader.mjs" "$REPO_ROOT/scripts/db/commerce-e2e/run.ts" >"$CM_DIR/e2e.out" 2>"$CM_DIR/e2e.err" || true
CM_E2E_CHECKS=0
while IFS=$'\t' read -r cm_tag cm_desc cm_exp cm_act; do
  case "$cm_tag" in
    CHECK) check "$cm_desc" "$cm_exp" "$cm_act"; CM_E2E_CHECKS=$((CM_E2E_CHECKS + 1)) ;;
    INFO) echo "  [info] $cm_desc" ;;
  esac
done <"$CM_DIR/e2e.out"
# Le SDK Stripe s'annonce sur stderr quand il détecte Claude Code (CLAUDECODE) : ni erreur ni donnée, exclu.
grep -v -e '^$' -e '^<claude-code-hint ' "$CM_DIR/e2e.err" >"$CM_DIR/e2e.err.real" || true
[ -s "$CM_DIR/e2e.err.real" ] && sed 's/^/  [stderr] /' "$CM_DIR/e2e.err.real" | head -n 5
# 10-C.1-C : 64 historiques + 22 du parcours familial.
check "C1B E2E: the runner produced all its 86 checks (64 + 22 C1C), without error output" "86|0" "$CM_E2E_CHECKS|$(wc -l <"$CM_DIR/e2e.err.real" | tr -d ' ')"

echo "-- C2-E2E : changement de tarif de bout en bout, fournisseur simulé (10-C.2)"
# Six brouillons (A–F) ; le registre est déjà amorcé par la recette C1B (adoption).
CM_C2_MEMS=$(for i in $(seq 1 6); do cm_draft "c2-e2e$i"; done | tr '\n' ' ')
COMMERCE_E2E_PSQL="$DB" COMMERCE_C2_MEMORIALS="$CM_C2_MEMS" "$CM_E2E_NODE" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types \
  --import "$REPO_ROOT/scripts/db/commerce-e2e/loader.mjs" "$REPO_ROOT/scripts/db/commerce-e2e/run-c2.ts" >"$CM_DIR/c2.out" 2>"$CM_DIR/c2.err" || true
CM_C2_CHECKS=0
while IFS=$'\t' read -r cm_tag cm_desc cm_exp cm_act; do
  case "$cm_tag" in
    CHECK) check "$cm_desc" "$cm_exp" "$cm_act"; CM_C2_CHECKS=$((CM_C2_CHECKS + 1)) ;;
    INFO) echo "  [info] $cm_desc" ;;
  esac
done <"$CM_DIR/c2.out"
grep -v -e '^$' -e '^<claude-code-hint ' "$CM_DIR/c2.err" >"$CM_DIR/c2.err.real" || true
[ -s "$CM_DIR/c2.err.real" ] && sed 's/^/  [stderr] /' "$CM_DIR/c2.err.real" | head -n 5
check "C2 E2E: the runner produced all its 36 checks, without error output" "36|0" "$CM_C2_CHECKS|$(wc -l <"$CM_DIR/c2.err.real" | tr -d ' ')"

echo "-- C2-R1-E2E : réautorisation à chaque frontière d'effet, registre réel, fournisseur simulé (10-C.2-R1)"
# Un brouillon : achat fermé pendant une activation non prouvée, rouvert après retour arrière.
CM_C2R1_MEMS=$(cm_draft "c2-r1-e2e1")
COMMERCE_E2E_PSQL="$DB" COMMERCE_C2R1_MEMORIALS="$CM_C2R1_MEMS" "$CM_E2E_NODE" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types \
  --import "$REPO_ROOT/scripts/db/commerce-e2e/loader.mjs" "$REPO_ROOT/scripts/db/commerce-e2e/run-c2-r1.ts" >"$CM_DIR/c2r1.out" 2>"$CM_DIR/c2r1.err" || true
CM_C2R1_CHECKS=0
while IFS=$'\t' read -r cm_tag cm_desc cm_exp cm_act; do
  case "$cm_tag" in
    CHECK) check "$cm_desc" "$cm_exp" "$cm_act"; CM_C2R1_CHECKS=$((CM_C2R1_CHECKS + 1)) ;;
    INFO) echo "  [info] $cm_desc" ;;
  esac
done <"$CM_DIR/c2r1.out"
grep -v -e '^$' -e '^<claude-code-hint ' "$CM_DIR/c2r1.err" >"$CM_DIR/c2r1.err.real" || true
[ -s "$CM_DIR/c2r1.err.real" ] && sed 's/^/  [stderr] /' "$CM_DIR/c2r1.err.real" | head -n 5
check "C2-R1 E2E: the runner produced all its 14 checks, without error output" "14|0" "$CM_C2R1_CHECKS|$(wc -l <"$CM_DIR/c2r1.err.real" | tr -d ' ')"

echo "-- C2-R2-E2E : réautorisation avant chaque requête HTTP, registre réel, vrai adaptateur Stripe, transport simulé (10-C.2-R2)"
COMMERCE_E2E_PSQL="$DB" "$CM_E2E_NODE" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types \
  --import "$REPO_ROOT/scripts/db/commerce-e2e/loader.mjs" "$REPO_ROOT/scripts/db/commerce-e2e/run-c2-r2.ts" >"$CM_DIR/c2r2.out" 2>"$CM_DIR/c2r2.err" || true
CM_C2R2_CHECKS=0
while IFS=$'\t' read -r cm_tag cm_desc cm_exp cm_act; do
  case "$cm_tag" in
    CHECK) check "$cm_desc" "$cm_exp" "$cm_act"; CM_C2R2_CHECKS=$((CM_C2R2_CHECKS + 1)) ;;
    INFO) echo "  [info] $cm_desc" ;;
  esac
done <"$CM_DIR/c2r2.out"
grep -v -e '^$' -e '^<claude-code-hint ' "$CM_DIR/c2r2.err" >"$CM_DIR/c2r2.err.real" || true
[ -s "$CM_DIR/c2r2.err.real" ] && sed 's/^/  [stderr] /' "$CM_DIR/c2r2.err.real" | head -n 5
check "C2-R2 E2E: the runner produced all its 9 checks, without error output" "9|0" "$CM_C2R2_CHECKS|$(wc -l <"$CM_DIR/c2r2.err.real" | tr -d ' ')"

$DB -c "drop schema c1a_bench cascade;" >/dev/null
