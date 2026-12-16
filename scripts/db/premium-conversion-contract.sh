# Sourced by test-local.sh (14-T2, Chef 14). Uses its disposable cluster and
# helpers (check, svc, q8_*, $DB, $PGDATA_DIR). Nothing here is a migration;
# nothing reaches a real Supabase project. The T1 authority is NOT involved:
# managed rights are issued AND consumed directly through
# heritage_hh1.reserve/project with the disposable test gate and a fixture
# attestation digest — a test-only substitute, never a runtime path. The
# full protocol (independent confirmation, retries, replay after restore) is
# proven against the T1 test authority in lib/entitlement/hh1-redeem.test.ts.
#
#   T2-0  posture: privileges, RLS, append-only journal
#   T2-1  one engine: historical key, HH1 gift/paid/professional keys, Stripe
#   T2-2  preservation: draft, public, F1 expired-but-recoverable, withdrawn,
#         editing, snapshot, media, dates
#   T2-3  refusals that never consume the key
#   T2-4  replays and lost responses
#   T2-5  races: two families/one key, two keys/one tribute, Stripe vs key
#         (both orders), deletion, revocation, same attempt twice, lock order

T2_DIR="$PGDATA_DIR/t2"
mkdir -p "$T2_DIR"
chmod 777 "$T2_DIR" 2>/dev/null || true
T2_PRICE='{"price_id":"price_BenchComplete","product_id":"prod_BenchHeritage","unit_amount":11900,"currency":"eur","tax_behavior":"inclusive","version":"bench-v1"}'

$DB >/dev/null <<'SQL'
create schema t2_bench;
-- T1 issuance through the real reserve/project boundary, gate opened only
-- for the statement. The attestation digest is a fixture value.
create function t2_bench.issue(p_origin text, p_hash text, p_decided timestamptz) returns uuid
language plpgsql as $$
declare
  r uuid := gen_random_uuid(); op uuid := gen_random_uuid(); sc uuid := gen_random_uuid();
  req jsonb; v_months integer;
begin
  update heritage_hh1.gate set enabled = true;
  req := jsonb_build_object('operationId', op, 'rightId', r, 'authorizationId', sc, 'actorId', gen_random_uuid(),
           'kind', 'issue', 'origin', p_origin, 'offerId', 'intemporel', 'policyVersion', 1)
         || case when p_origin in ('paid_gift', 'professional') then jsonb_build_object('provenanceRef', gen_random_uuid()) else '{}' end;
  perform heritage_hh1.reserve(op, sc, r, 'issue', req, p_hash);
  select p.months into v_months from heritage_hh1.policies p where p.origin = p_origin and p.version = 1;
  perform heritage_hh1.project(op, 1, encode(sha256(convert_to(op::text, 'UTF8')), 'hex'), true, p_decided,
    ((p_decided at time zone 'UTC') + make_interval(months => v_months)) at time zone 'UTC');
  update heritage_hh1.gate set enabled = false;
  return r;
end $$;
create function t2_bench.reserve_revoke(p_right uuid, p_op uuid) returns void language plpgsql as $$
declare sc uuid := gen_random_uuid();
begin
  update heritage_hh1.gate set enabled = true;
  perform heritage_hh1.reserve(p_op, sc, p_right, 'revoke',
    jsonb_build_object('operationId', p_op, 'rightId', p_right, 'authorizationId', sc, 'actorId', gen_random_uuid(), 'kind', 'revoke'), null);
  update heritage_hh1.gate set enabled = false;
end $$;
create function t2_bench.apply_revoke(p_op uuid) returns text language plpgsql as $$
declare v text; v_exp timestamptz;
begin
  update heritage_hh1.gate set enabled = true;
  select prior_expiry into v_exp from heritage_hh1.operations where id = p_op;
  v := heritage_hh1.project(p_op, 1, encode(sha256(convert_to(p_op::text || 'x', 'UTF8')), 'hex'), true, clock_timestamp(), v_exp);
  update heritage_hh1.gate set enabled = false;
  return v;
end $$;
-- Consumption of a managed right: T1 reservation (all conversion rules,
-- under the locks), then projection of an accepted decision.
create function t2_bench.redeem(p_right uuid, p_memorial uuid) returns text language plpgsql as $$
declare
  op uuid := gen_random_uuid(); sc uuid := gen_random_uuid(); req jsonb; v_exp timestamptz; v text;
begin
  update heritage_hh1.gate set enabled = true;
  req := jsonb_build_object('operationId', op, 'rightId', p_right, 'authorizationId', sc,
           'actorId', (select owner_id from public.memorials where id = p_memorial), 'kind', 'redeem',
           'origin', null, 'provenanceRef', null, 'offerId', null, 'policyVersion', null, 'extendUntil', null,
           'memorialId', p_memorial);
  perform heritage_hh1.reserve(op, sc, p_right, 'redeem', req, null);
  select prior_expiry into v_exp from heritage_hh1.operations where id = op;
  v := heritage_hh1.project(op, 1, encode(sha256(convert_to(op::text || 'redeem', 'UTF8')), 'hex'), true, clock_timestamp(), v_exp);
  update heritage_hh1.gate set enabled = false;
  return v;
end $$;
-- The same, in two steps: reservation now, accepted decision later.
create function t2_bench.reserve_redeem(p_right uuid, p_memorial uuid, p_op uuid) returns void language plpgsql as $$
declare sc uuid := gen_random_uuid();
begin
  update heritage_hh1.gate set enabled = true;
  perform heritage_hh1.reserve(p_op, sc, p_right, 'redeem', jsonb_build_object('operationId', p_op, 'rightId', p_right,
    'authorizationId', sc, 'actorId', (select owner_id from public.memorials where id = p_memorial), 'kind', 'redeem',
    'origin', null, 'provenanceRef', null, 'offerId', null, 'policyVersion', null, 'extendUntil', null,
    'memorialId', p_memorial), null);
  update heritage_hh1.gate set enabled = false;
end $$;
create function t2_bench.project_redeem(p_op uuid) returns text language plpgsql as $$
declare v text; v_exp timestamptz;
begin
  update heritage_hh1.gate set enabled = true;
  select prior_expiry into v_exp from heritage_hh1.operations where id = p_op;
  v := heritage_hh1.project(p_op, 1, encode(sha256(convert_to(p_op::text || 'redeem', 'UTF8')), 'hex'), true, clock_timestamp(), v_exp);
  update heritage_hh1.gate set enabled = false;
  return v;
end $$;
create function t2_bench.sid(o uuid) returns text language sql immutable
  as $$ select 'cs_test_' || replace(o::text, '-', '') $$;
create function t2_bench.session(p_order uuid, p_status text, p_pay text) returns jsonb
  language sql stable security definer set search_path = ''
  as $$
    select jsonb_build_object(
      'id', coalesce(o.checkout_session_id, t2_bench.sid(o.id)), 'livemode', false,
      'mode', 'payment', 'status', p_status, 'payment_status', p_pay,
      'client_reference_id', o.id::text, 'metadata_order_id', o.id::text,
      'metadata_memorial_id', o.memorial_id::text, 'metadata_environment', o.environment,
      'currency', 'eur', 'line_count', 1, 'price_id', o.price_ref, 'product_id', o.product_ref, 'quantity', 1,
      'amount_subtotal', o.unit_amount_cents, 'amount_discount', 0, 'amount_tax', 0, 'amount_total', o.unit_amount_cents,
      'payment_intent_id', case when p_pay = 'paid' then 'pi_' || substr(md5(o.id::text), 1, 24) end,
      'discount_count', 0, 'async_payment_failed', false)
    from public.commerce_orders o where o.id = p_order
  $$;
grant usage on schema t2_bench to service_role;
grant execute on function t2_bench.sid(uuid), t2_bench.session(uuid, text, text) to service_role;
SQL
$DB -c "insert into commerce_settings(environment) values ('test') on conflict do nothing;" >/dev/null 2>&1 || true

t2_q() { $DB -t -A -c "$*"; }
t2_owner() {
  local own; own=$(t2_q "insert into owners(auth_user_id,email) values(gen_random_uuid(),'$1-'||substr(md5(random()::text),1,8)||'@example.test') returning id;")
  t2_q "select record_owner_email_verification_v1(auth_user_id,email,'email_otp') from owners where id='$own';" >/dev/null
  echo "$own"
}
t2_auth() { t2_q "select auth_user_id from owners where id='$1';"; }
t2_owner_of() { t2_q "select owner_id from memorials where id='$1';"; }
t2_draft() { q8_draft "$(t2_owner "$1")"; }
t2_hash() { random_hash; }
t2_hist_key() { # $1 hash -> entitlement id (historical, unmanaged)
  t2_q "insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet','direct','intemporel','$1') returning id;"
}
t2_hh1_key() { # $1 origin, $2 hash, $3 decided expression -> right id
  t2_q "select t2_bench.issue('$1','$2',$3);"
}
t2_published() { # $1 label -> memorial (free, published, publicly visible, valid Hero)
  local row; row=$(l1_published_tribute "$1" "$(t2_q "select substr(md5(random()::text),1,12);")" intemporel light free)
  echo "$row" | cut -d'|' -f3
}
t2_expire() { # published free, public period over, still privately recoverable
  t2_q "set session_replication_role=replica; update memorials set first_published_at=now()-interval '50 days', free_corrections_until=now()-interval '49 days', free_public_until=now()-interval '1 day', free_private_until=now()+interval '20 days' where id='$1'; update memorial_published_snapshots set published_at=now()-interval '50 days' where memorial_id='$1';" >/dev/null
}
t2_conv_sql() { # $1 memorial, $2 hash, $3 attempt
  local own; own=$(t2_owner_of "$1")
  echo "select convert_memorial_with_activation_key_v1('$own','$(t2_auth "$own")','$1','$2','$3')->>'outcome'"
}
t2_redeem() { t2_q "select t2_bench.redeem('$1','$2');"; }  # $1 right, $2 memorial
t2_conv() { svc "$(t2_conv_sql "$1" "$2" "${3:-$(t2_q "select gen_random_uuid();")}");"; }
t2_prev() {
  local own; own=$(t2_owner_of "$1")
  svc "select preview_memorial_key_conversion_v1('$own','$(t2_auth "$own")','$1','$2')->>'outcome';"
}
t2_level() { t2_q "select access_level from memorials where id='$1';"; }
t2_ent() { t2_q "select status||'|'||coalesce(owner_id::text,'-') from entitlements where activation_key_hash='$1';"; }
t2_visible() { t2_q "select memorial_publicly_visible_v1('$1', clock_timestamp());"; }
t2_wait() { # $1 application_name, $2 'sleep' or 'lock'
  local i cond
  if [ "$2" = sleep ]; then cond="wait_event='PgSleep'"; else cond="wait_event_type in ('Lock')"; fi
  for i in {1..300}; do
    [[ $(t2_q "select count(*) from pg_stat_activity where application_name='$1' and $cond;") -ge 1 ]] && return 0
    sleep 0.03
  done
  return 0
}
t2_bg() { # $1 name, $2 SQL run as service_role in a transaction held $3 seconds
  PGAPPNAME="$1" $DB -t -A -c "begin; set local role service_role; $2; select pg_sleep(${3:-1.5}); commit;" >"$T2_DIR/$1" 2>"$T2_DIR/$1.err" &
}
t2_fg() { # $1 name, $2 SQL -> runs as service_role, output in file
  PGAPPNAME="$1" $DB -t -A -c "set role service_role; $2;" >"$T2_DIR/$1" 2>"$T2_DIR/$1.err"
}
t2_price() { # the active 10-C.2 registry version when one exists, else the bench price
  local active
  active=$(t2_q "select jsonb_build_object('price_id',stripe_price_ref,'product_id',stripe_product_ref,'unit_amount',amount_cents,'currency',currency,'tax_behavior',tax_behavior,'version',version_key) from commerce_price_versions where environment='test' and offer_code='complete' and currency='eur' and state='active' limit 1;")
  echo "${active:-$T2_PRICE}"
}
t2_open() { # $1 memorial -> open Stripe test order id
  local own o; own=$(t2_owner_of "$1")
  o=$(svc "select r->>'order_id' from (select begin_checkout_order_v1('test','$own','$1','$(t2_price)'::jsonb,'https://heritage.test/ok','https://heritage.test/cancel') r) t;")
  svc "select record_checkout_session_v1('test','$o',t2_bench.sid('$o'),'https://checkout.stripe.com/c/pay/'||t2_bench.sid('$o'),(select requested_expires_at from commerce_orders where id='$o'));" >/dev/null 2>&1 \
    || t2_q "select record_checkout_session_v1('test','$o',t2_bench.sid('$o'),'https://checkout.stripe.com/c/pay/'||t2_bench.sid('$o'),(select requested_expires_at from commerce_orders where id='$o'));" >/dev/null
  echo "$o"
}
t2_pay_sql() { echo "select (r->>'payment_state')||'|'||(r->>'grant_state') from (select apply_checkout_session_v1('test',t2_bench.session('$1','complete','paid'),'bench') r) t"; }

# ---------------------------------------------------------------------
echo "-- T2-0 : posture"
check "T2: only service_role executes preview and conversion; anon/authenticated never" "t|t|f|f|f|f" \
  "$(t2_q "select has_function_privilege('service_role','public.preview_memorial_key_conversion_v1(uuid,uuid,uuid,text)','EXECUTE')||'|'||has_function_privilege('service_role','public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)','EXECUTE')||'|'||has_function_privilege('anon','public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)','EXECUTE')||'|'||has_function_privilege('authenticated','public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)','EXECUTE')||'|'||has_function_privilege('anon','public.preview_memorial_key_conversion_v1(uuid,uuid,uuid,text)','EXECUTE')||'|'||has_function_privilege('authenticated','public.preview_memorial_key_conversion_v1(uuid,uuid,uuid,text)','EXECUTE');" | sed 's/true/t/g;s/false/f/g')"
check "T2: the common engine, its check and its trigger are private to the database owner" "f|f|f|f|f" \
  "$(t2_q "select has_function_privilege('service_role','public.premium_conversion_core_v1(uuid,uuid,text,text,timestamptz)','EXECUTE')||'|'||has_function_privilege('service_role','public.premium_key_conversion_check_v1(uuid,uuid,text,timestamptz)','EXECUTE')||'|'||has_function_privilege('service_role','public.memorials_conversion_continuity_v1()','EXECUTE')||'|'||has_function_privilege('service_role','public.premium_conversion_state_v1(uuid)','EXECUTE')||'|'||has_function_privilege('service_role','public.memorial_conversion_recoverable_v1(public.memorials,timestamptz)','EXECUTE');" | sed 's/true/t/g;s/false/f/g')"
check "T2: the consumption journal has RLS and no privilege for any client role" "t|0" \
  "$(t2_q "select c.relrowsecurity::text||'|'||(select count(*) from unnest(array['anon','authenticated','service_role']) r, unnest(array['select','insert','update','delete']) p where has_table_privilege(r,'heritage_hh1.consumptions',p)) from pg_class c where c.oid='heritage_hh1.consumptions'::regclass;" | sed 's/true/t/')"
svc_expect_error "T2: the published upgrade RPC still refuses the key source (only the consumption path may use it)" \
  "select * from upgrade_memorial_access_v1(gen_random_uuid(),gen_random_uuid(),'activation_key','key:x');" "invalid memorial upgrade request"

# ---------------------------------------------------------------------
echo "-- T2-1/2 : historical key on a free draft (a draft stays a draft)"
T2_H1=$(t2_hash); T2_E1=$(t2_hist_key "$T2_H1")
T2_M1=$(t2_draft t2-draft); T2_O1=$(t2_owner_of "$T2_M1")
t2_q "insert into media (memorial_id, owner_id, storage_path, media_type, mime_type, purpose, status, size_bytes) values ('$T2_M1','$T2_O1','$T2_M1/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/original.jpg','photo','image/jpeg','gallery','ready',2048);" >/dev/null
T2_M1_MEDIA=$(t2_q "select md5(string_agg(to_jsonb(m)::text, ',' order by id)) from media m where memorial_id='$T2_M1';")
T2_M1_DRAFT=$(t2_q "select md5(to_jsonb(d)::text) from memorial_drafts d where memorial_id='$T2_M1';")
check "T2: preview of a valid historical key on a free draft -> eligible, nothing written" "eligible|avis|available|-" \
  "$(t2_prev "$T2_M1" "$T2_H1")|$(t2_level "$T2_M1")|$(t2_ent "$T2_H1")"
T2_A1=$(t2_q "select gen_random_uuid();")
check "T2: the key converts the draft; it stays a draft, its ten years wait for the first publication" "converted|complet|draft|t|t" \
  "$(t2_conv "$T2_M1" "$T2_H1" "$T2_A1")|$(t2_q "select access_level||'|'||status||'|'||complete_pending_publication||'|'||(complete_started_at is null) from memorials where id='$T2_M1';" | sed 's/true/t/g')"
check "T2: the key is consumed once, for this family, and the journal ties key, tribute and attempt" "redeemed|$T2_O1|1|historical_unknown|f" \
  "$(t2_ent "$T2_H1")|$(t2_q "select count(*)||'|'||max(origin)||'|'||bool_and(managed) from heritage_hh1.consumptions where entitlement_id='$T2_E1' and memorial_id='$T2_M1' and attempt_id='$T2_A1';" | sed 's/false/f/')"
check "T2: one access event, source activation_key, reference key:<right>, same instant as the conversion" "1|activation_key|t" \
  "$(t2_q "select count(*)||'|'||max(ev.source)||'|'||bool_and(ev.created_at=m.access_level_changed_at and c.consumed_at=m.access_level_changed_at) from memorial_access_events ev join memorials m on m.id=ev.memorial_id join heritage_hh1.consumptions c on c.memorial_id=m.id where ev.memorial_id='$T2_M1' and ev.event='access.upgraded' and ev.external_reference='key:$T2_E1';" | sed 's/true/t/')"
check "T2: media and draft are untouched, nothing duplicated, no video reserved" "$T2_M1_MEDIA|$T2_M1_DRAFT|0" \
  "$(t2_q "select md5(string_agg(to_jsonb(m)::text, ',' order by id)) from media m where memorial_id='$T2_M1';")|$(t2_q "select md5(to_jsonb(d)::text) from memorial_drafts d where memorial_id='$T2_M1';")|$(t2_q "select count(*) from memorial_videos where memorial_id='$T2_M1';")"
T2_M1_AT=$(t2_q "select access_level_changed_at from memorials where id='$T2_M1';")
check "T2: lost response — the same attempt replays the result, dates identical" "converted|$T2_M1_AT|1" \
  "$(t2_conv "$T2_M1" "$T2_H1" "$T2_A1")|$(t2_q "select access_level_changed_at from memorials where id='$T2_M1';")|$(t2_q "select count(*) from memorial_access_events where memorial_id='$T2_M1' and event='access.upgraded';")"
check "T2: a new attempt by the same family on the same tribute is the same result, dates identical" "converted|$T2_M1_AT|converted" \
  "$(t2_conv "$T2_M1" "$T2_H1")|$(t2_q "select consumed_at from heritage_hh1.consumptions where entitlement_id='$T2_E1';")|$(t2_prev "$T2_M1" "$T2_H1")"
T2_M1B=$(t2_draft t2-other)
check "T2: the consumed key opens nothing else (another tribute stays free)" "key_invalid|avis" \
  "$(t2_conv "$T2_M1B" "$T2_H1")|$(t2_level "$T2_M1B")"
check "T2: the same attempt id replayed for another tribute is refused" "refused" \
  "$(svc "select convert_memorial_with_activation_key_v1('$(t2_owner_of "$T2_M1B")','$(t2_auth "$(t2_owner_of "$T2_M1B")")','$T2_M1B','$T2_H1','$T2_A1')->>'outcome';")"
check "T2: /activate with the consumed key leads the same family to its converted tribute" "$T2_M1|already_redeemed" \
  "$(svc "select memorial_id||'|'||outcome from redeem_entitlement_with_activation_key('$T2_E1','$T2_H1','$T2_O1','person','intemporel','light');")"
svc_expect_error "T2: /activate with the consumed key by another family is refused (HH403)" \
  "select * from redeem_entitlement_with_activation_key('$T2_E1','$T2_H1','$(t2_owner_of "$T2_M1B")','person','intemporel','light');" "entitlement_owned_by_another_owner"
expect_refused "T2: the consumption journal is append-only (update)" \
  "update heritage_hh1.consumptions set consumed_at=now() where entitlement_id='$T2_E1';" "append-only"
expect_refused "T2: the consumption journal is append-only (delete)" \
  "delete from heritage_hh1.consumptions where entitlement_id='$T2_E1';" "append-only"

# ---------------------------------------------------------------------
echo "-- T2-2 : HH1 gift key on a public free tribute (stays public, ten years from conversion)"
T2_M2=$(t2_published t2-public); T2_H2=$(t2_hash); T2_R2=$(t2_hh1_key heritage_gift "$T2_H2" "now()")
T2_M2_SNAP=$(t2_q "select md5(to_jsonb(s)::text) from memorial_published_snapshots s where memorial_id='$T2_M2';")
T2_M2_FIRST=$(t2_q "select first_published_at from memorials where id='$T2_M2';")
check "T2: HH1 heritage_gift key valid 12 calendar months; on a public free tribute the preview asks for the T1 authority" "t|authority_required|t" \
  "$(t2_q "set time zone 'UTC'; select (expires_at = issued_at + interval '12 months')::text from heritage_hh1.rights where id='$T2_R2';" | sed 's/true/t/')|$(t2_prev "$T2_M2" "$T2_H2")|$(t2_visible "$T2_M2" | sed 's/true/t/')"
check "T2: a managed HH1 key is never consumed by the direct path (T1 authority required), key intact" "authority_required|authority_required|available|avis" \
  "$(t2_prev "$T2_M2" "$T2_H2")|$(t2_conv "$T2_M2" "$T2_H2")|$(t2_q "select state from heritage_hh1.rights where id='$T2_R2';")|$(t2_level "$T2_M2")"
check "T2: converted through the T1 projection, still public, first publication and snapshot preserved" "applied|t|$T2_M2_FIRST|$T2_M2_SNAP|f" \
  "$(t2_redeem "$T2_R2" "$T2_M2")|$(t2_visible "$T2_M2" | sed 's/true/t/')|$(t2_q "select first_published_at from memorials where id='$T2_M2';")|$(t2_q "select md5(to_jsonb(s)::text) from memorial_published_snapshots s where memorial_id='$T2_M2';")|$(t2_q "select (voluntarily_withdrawn_at is not null or conversion_kept_private_at is not null) from memorials where id='$T2_M2';" | sed 's/false/f/')"
check "T2: already published -> ten UTC calendar years from the conversion instant" "t|t" \
  "$(t2_q "set time zone 'UTC'; select (complete_started_at=access_level_changed_at)::text||'|'||(complete_until=complete_started_at+interval '10 years')::text from memorials where id='$T2_M2';" | sed 's/true/t/g')"
check "T2: the managed consumption is tied to its T1 operation and dated at the conversion" "t|t" \
  "$(t2_q "select (c.operation_id = o.id)::text||'|'||(c.consumed_at = m.access_level_changed_at and o.decided_at = c.consumed_at)::text from heritage_hh1.consumptions c join heritage_hh1.operations o on o.right_id = c.entitlement_id and o.kind = 'redeem' join memorials m on m.id = c.memorial_id where c.entitlement_id = '$T2_R2';" | sed 's/true/t/g')"
check "T2: the managed right is redeemed in both projections; T1 can no longer revoke it" "redeemed|redeemed|1" \
  "$(t2_q "select state from heritage_hh1.rights where id='$T2_R2';")|$(t2_q "select status from entitlements where id='$T2_R2';")|$($DB -c "select t2_bench.reserve_revoke('$T2_R2', gen_random_uuid());" 2>&1 | grep -c 'HH1 right unavailable' || true)"

# ---------------------------------------------------------------------
echo "-- T2-2 / F1 : expired but recoverable free tribute stays private after conversion"
T2_M3=$(t2_published t2-f1); t2_expire "$T2_M3"
T2_M3_SNAP=$(t2_q "select md5(to_jsonb(s)::text) from memorial_published_snapshots s where memorial_id='$T2_M3';")
T2_M3_SLUG=$(t2_q "select slug from memorials where id='$T2_M3';")
T2_H3=$(t2_hash); T2_R3=$(t2_hh1_key paid_gift "$T2_H3" "now()")
check "F1-T2: before conversion the expired free tribute is private" "f|0" \
  "$(t2_visible "$T2_M3" | sed 's/false/f/')|$(svc "select count(*) from read_public_memorial_v1('$T2_M3_SLUG');")"
check "F1-T2: conversion keeps it PRIVATE (no automatic return online), snapshot unchanged" "applied|f|0|$T2_M3_SNAP" \
  "$(t2_redeem "$T2_R3" "$T2_M3")|$(t2_visible "$T2_M3" | sed 's/false/f/')|$(svc "select count(*) from read_public_memorial_v1('$T2_M3_SLUG');")|$(t2_q "select md5(to_jsonb(s)::text) from memorial_published_snapshots s where memorial_id='$T2_M3';")"
check "F1-T2: kept private at conversion, NOT a voluntary withdrawal (no withdrawal recorded); ten years run from conversion" "t|t|t|published" \
  "$(t2_q "select (conversion_kept_private_at=access_level_changed_at)::text||'|'||(voluntarily_withdrawn_at is null)::text||'|'||(complete_started_at=access_level_changed_at)::text||'|'||status from memorials where id='$T2_M3';" | sed 's/true/t/g')"
check "F1-T2: the family reads a distinct state: private after conversion, not withdrawn" "t|f" \
  "$(t2_q "select (premium_conversion_state_v1('$T2_M3')->>'keptPrivate')||'|'||(premium_conversion_state_v1('$T2_M3')->>'withdrawn');" | sed 's/true/t/g;s/false/f/g')"
T2_M3_OWN=$(t2_owner_of "$T2_M3"); T2_M3_REV=$(t2_q "select publication_visibility_revision from memorials where id='$T2_M3';")
check "F1-T2: asking to withdraw it again records nothing (already private, no withdrawal fabricated)" "confirmed|t|$T2_M3_REV" \
  "$(svc "select set_memorial_withdrawal_v1('$T2_M3','$T2_M3_OWN','$(t2_auth "$T2_M3_OWN")',true,$T2_M3_REV);")|$(t2_q "select (voluntarily_withdrawn_at is null)::text from memorials where id='$T2_M3';" | sed 's/true/t/')|$(t2_q "select publication_visibility_revision from memorials where id='$T2_M3';")"
check "F1-T2: the family alone puts it back online with the existing 11-B command; then it is public" "confirmed|t|1|t" \
  "$(svc "select set_memorial_withdrawal_v1('$T2_M3','$T2_M3_OWN','$(t2_auth "$T2_M3_OWN")',false,$T2_M3_REV);")|$(t2_visible "$T2_M3" | sed 's/true/t/')|$(svc "select count(*) from read_public_memorial_v1('$T2_M3_SLUG');")|$(t2_q "select (conversion_kept_private_at is null and voluntarily_withdrawn_at is null)::text from memorials where id='$T2_M3';" | sed 's/true/t/')"
check "F1-T2: after that, withdrawal and restoration work as before (11-B)" "confirmed|f|confirmed|t" \
  "$(svc "select set_memorial_withdrawal_v1('$T2_M3','$T2_M3_OWN','$(t2_auth "$T2_M3_OWN")',true,$((T2_M3_REV + 1)));")|$(t2_visible "$T2_M3" | sed 's/false/f/')|$(svc "select set_memorial_withdrawal_v1('$T2_M3','$T2_M3_OWN','$(t2_auth "$T2_M3_OWN")',false,$((T2_M3_REV + 2)));")|$(t2_visible "$T2_M3" | sed 's/true/t/')"
T2_M3S=$(t2_published t2-f1-stripe); t2_expire "$T2_M3S"
check "F1-T2: the same engine rule applies to Stripe (direct_payment) and administration" "upgraded|f|t" \
  "$(svc "select outcome from upgrade_memorial_access_v1('$T2_M3S','$(t2_owner_of "$T2_M3S")','direct_payment','stripe:cs_test_t2f1');")|$(t2_visible "$T2_M3S" | sed 's/false/f/')|$(t2_q "select conversion_kept_private_at is not null and voluntarily_withdrawn_at is null from memorials where id='$T2_M3S';" | sed 's/true/t/')"

echo "-- T2-2 : withdrawn stays withdrawn, editing starts its term at conversion"
T2_M4=$(t2_published t2-withdrawn); T2_M4_OWN=$(t2_owner_of "$T2_M4")
svc "select set_memorial_withdrawal_v1('$T2_M4','$T2_M4_OWN','$(t2_auth "$T2_M4_OWN")',true,0);" >/dev/null
T2_M4_W=$(t2_q "select voluntarily_withdrawn_at||'|'||publication_visibility_revision from memorials where id='$T2_M4';")
T2_H4=$(t2_hash); T2_R4=$(t2_hh1_key professional "$T2_H4" "now()")
check "T2: a withdrawn tribute stays withdrawn (the family's choice), same instant and revision; nothing else recorded" "applied|$T2_M4_W|f|t" \
  "$(t2_redeem "$T2_R4" "$T2_M4")|$(t2_q "select voluntarily_withdrawn_at||'|'||publication_visibility_revision from memorials where id='$T2_M4';")|$(t2_visible "$T2_M4" | sed 's/false/f/')|$(t2_q "select (conversion_kept_private_at is null)::text from memorials where id='$T2_M4';" | sed 's/true/t/')"
T2_M5=$(t2_published t2-editing)
t2_q "set session_replication_role=replica; update memorials set status='editing' where id='$T2_M5';" >/dev/null
T2_H5=$(t2_hash); t2_hist_key "$T2_H5" >/dev/null
check "T2: a published tribute offline for editing starts its ten years at conversion (A3 §7), not at republication" "converted|f|t|editing" \
  "$(t2_conv "$T2_M5" "$T2_H5")|$(t2_q "select complete_pending_publication::text||'|'||(complete_started_at=access_level_changed_at)::text||'|'||status from memorials where id='$T2_M5';" | sed 's/true/t/g;s/false/f/g')"

# ---------------------------------------------------------------------
echo "-- T2-3 : refusals never consume the key"
T2_HR=$(t2_hash); T2_ER=$(t2_hist_key "$T2_HR")
T2_MP=$(t2_draft t2-premium); svc "select outcome from upgrade_memorial_access_v1('$T2_MP','$(t2_owner_of "$T2_MP")','admin','t2-premium');" >/dev/null
check "T2: Premium already active -> refused, key intact" "already_premium|already_premium|available|-" \
  "$(t2_prev "$T2_MP" "$T2_HR")|$(t2_conv "$T2_MP" "$T2_HR")|$(t2_ent "$T2_HR")"
T2_HX=$(t2_hash); t2_hh1_key heritage_gift "$T2_HX" "now() - interval '13 months'" >/dev/null
T2_MX=$(t2_draft t2-expired-key)
check "T2: an expired HH1 key (12 months) -> refused, not consumed, tribute free" "key_expired|available|avis" \
  "$(t2_conv "$T2_MX" "$T2_HX")|$(t2_q "select status from entitlements where activation_key_hash='$T2_HX';")|$(t2_level "$T2_MX")"
expect_refused "T2: the journal itself refuses a consumption at or after the key expiry" \
  "insert into heritage_hh1.consumptions values ('$T2_ER','$T2_MX',(select owner_id from memorials where id='$T2_MX'),gen_random_uuid(),'$T2_HR',false,'historical_unknown',now(),now());" "consumptions_check"
check "T2: an unknown or malformed key -> refused" "key_invalid|refused" \
  "$(t2_conv "$T2_MX" "$(t2_hash)")|$(t2_conv "$T2_MX" "not-a-hash")"
T2_HV=$(t2_hash); T2_RV=$(t2_hh1_key professional "$T2_HV" "now()"); T2_OPV=$(t2_q "select gen_random_uuid();")
t2_q "select t2_bench.reserve_revoke('$T2_RV','$T2_OPV');" >/dev/null
check "T2: a pending T1 decision on the key -> refused (retry later), nothing consumed" "key_pending|available|avis" \
  "$(t2_conv "$T2_MX" "$T2_HV")|$(t2_q "select status from entitlements where id='$T2_RV';")|$(t2_level "$T2_MX")"
t2_q "select t2_bench.apply_revoke('$T2_OPV');" >/dev/null
check "T2: a revoked key -> refused" "key_invalid|revoked|avis" \
  "$(t2_conv "$T2_MX" "$T2_HV")|$(t2_q "select status from entitlements where id='$T2_RV';")|$(t2_level "$T2_MX")"
T2_MF=$(t2_draft t2-foreign)
check "T2: another family's tribute -> refused, key intact" "refused|refused|available|-" \
  "$(svc "select convert_memorial_with_activation_key_v1('$(t2_owner_of "$T2_MF")','$(t2_auth "$(t2_owner_of "$T2_MF")")','$T2_MX','$T2_HR',gen_random_uuid())->>'outcome';")|$(svc "select preview_memorial_key_conversion_v1('$(t2_owner_of "$T2_MF")','$(t2_auth "$(t2_owner_of "$T2_MF")")','$T2_MX','$T2_HR')->>'outcome';")|$(t2_ent "$T2_HR")"
check "T2: a session that is not the owner's own identity -> refused" "refused" \
  "$(svc "select convert_memorial_with_activation_key_v1('$(t2_owner_of "$T2_MX")',gen_random_uuid(),'$T2_MX','$T2_HR',gen_random_uuid())->>'outcome';")"
T2_MU_OWN=$(q8_owner t2-unverified); T2_MU=$(q8_draft "$T2_MU_OWN")
# The bench auto-verifies every linked owner (QG 004-B fixture): remove this
# owner's proof explicitly, as the QG 004-B section does.
t2_q "delete from owner_email_verifications where owner_id='$T2_MU_OWN';" >/dev/null
check "T2: unverified owner email -> refused before any write" "email_unverified|available|avis" \
  "$(t2_conv "$T2_MU" "$T2_HR")|$(t2_q "select status from entitlements where id='$T2_ER';")|$(t2_level "$T2_MU")"
T2_MD=$(t2_published t2-dead)
t2_q "set session_replication_role=replica; update memorials set first_published_at=now()-interval '90 days', free_corrections_until=now()-interval '89 days', free_public_until=now()-interval '60 days', free_private_until=now()-interval '1 day' where id='$T2_MD'; update memorial_published_snapshots set published_at=now()-interval '90 days' where memorial_id='$T2_MD';" >/dev/null
check "T2: past the private recovery period -> not recoverable, for the key AND for Stripe; key intact" "not_recoverable|refused|available|avis" \
  "$(t2_conv "$T2_MD" "$T2_HR")|$(svc "select outcome from upgrade_memorial_access_v1('$T2_MD','$(t2_owner_of "$T2_MD")','direct_payment','stripe:cs_test_t2dead');")|$(t2_q "select status from entitlements where id='$T2_ER';")|$(t2_level "$T2_MD")"
T2_MDD=$(t2_draft t2-draft-dead); q8_anchor "$T2_MDD" "$(t2_owner_of "$T2_MDD")" >/dev/null
t2_q "set session_replication_role=replica; update memorials set free_anchor_at=now()-interval '60 days', free_publish_until=now()-interval '55 days', free_draft_until=now()-interval '10 days', free_draft_recovery_until=now()-interval '1 day' where id='$T2_MDD';" >/dev/null
check "T2: an expired draft past its recovery -> not recoverable" "not_recoverable|avis" "$(t2_conv "$T2_MDD" "$T2_HR")|$(t2_level "$T2_MDD")"
T2_MZ=$(t2_draft t2-deleted)
t2_q "set session_replication_role=replica; update memorials set permanently_deleted_at=now(), status='archived' where id='$T2_MZ';" >/dev/null
check "T2: permanently deleted -> closed, never resurrected" "memorial_closed|avis|available" \
  "$(t2_conv "$T2_MZ" "$T2_HR")|$(t2_level "$T2_MZ")|$(t2_q "select status from entitlements where id='$T2_ER';")"
T2_MI=$(t2_draft t2-intent)
svc "select owner_memorial_deletion_v1('$T2_MI','$(t2_owner_of "$T2_MI")','$(t2_auth "$(t2_owner_of "$T2_MI")")','open','draft');" >/dev/null
check "T2: a deletion in progress -> refused" "deletion_pending|avis" "$(t2_conv "$T2_MI" "$T2_HR")|$(t2_level "$T2_MI")"
T2_MS=$(t2_draft t2-stripe-paid); T2_OS=$(t2_open "$T2_MS")
t2_q "update commerce_orders set payment_state='processing' where id='$T2_OS';" >/dev/null 2>&1 \
  || t2_q "set session_replication_role=replica; update commerce_orders set payment_state='processing' where id='$T2_OS';" >/dev/null
check "T2: a Stripe payment being processed for the tribute -> refused, key intact" "payment_in_progress|available|avis" \
  "$(t2_conv "$T2_MS" "$T2_HR")|$(t2_q "select status from entitlements where id='$T2_ER';")|$(t2_level "$T2_MS")"

# ---------------------------------------------------------------------
echo "-- T2-5 : races"
# Two families on one key.
T2_HK=$(t2_hash); T2_EK=$(t2_hist_key "$T2_HK"); T2_MKA=$(t2_draft t2-race-a); T2_MKB=$(t2_draft t2-race-b)
t2_bg t2-key-a "$(t2_conv_sql "$T2_MKA" "$T2_HK" "$(t2_q "select gen_random_uuid();")")"; t2_wait t2-key-a sleep
t2_fg t2-key-b "$(t2_conv_sql "$T2_MKB" "$T2_HK" "$(t2_q "select gen_random_uuid();")")"; wait
check "T2 race: two families, one key -> one conversion, the other refused, one consumption" "converted|key_invalid|complet|avis|1|0" \
  "$(head -n 1 "$T2_DIR/t2-key-a")|$(head -n 1 "$T2_DIR/t2-key-b")|$(t2_level "$T2_MKA")|$(t2_level "$T2_MKB")|$(t2_q "select count(*) from heritage_hh1.consumptions where entitlement_id='$T2_EK';")|$(cat "$T2_DIR"/t2-key-?.err | grep -c ERROR || true)"
# Two keys on one tribute.
T2_HKA=$(t2_hash); t2_hist_key "$T2_HKA" >/dev/null; T2_HKB=$(t2_hash); t2_hh1_key paid_gift "$T2_HKB" "now()" >/dev/null
T2_MK2=$(t2_draft t2-two-keys)
t2_bg t2-two-a "$(t2_conv_sql "$T2_MK2" "$T2_HKA" "$(t2_q "select gen_random_uuid();")")"; t2_wait t2-two-a sleep
t2_fg t2-two-b "$(t2_conv_sql "$T2_MK2" "$T2_HKB" "$(t2_q "select gen_random_uuid();")")"; wait
check "T2 race: two keys, one tribute -> one consumed, the other untouched (already Premium)" "converted|already_premium|redeemed|available|1" \
  "$(head -n 1 "$T2_DIR/t2-two-a")|$(head -n 1 "$T2_DIR/t2-two-b")|$(t2_q "select status from entitlements where activation_key_hash='$T2_HKA';")|$(t2_q "select status from entitlements where activation_key_hash='$T2_HKB';")|$(t2_q "select count(*) from memorial_access_events where memorial_id='$T2_MK2' and event='access.upgraded';")"
# Stripe first, key second.
T2_MSK=$(t2_draft t2-stripe-first); T2_OSK=$(t2_open "$T2_MSK"); T2_HSK=$(t2_hash); t2_hist_key "$T2_HSK" >/dev/null
t2_bg t2-sk-pay "$(t2_pay_sql "$T2_OSK")"; t2_wait t2-sk-pay sleep
t2_fg t2-sk-key "$(t2_conv_sql "$T2_MSK" "$T2_HSK" "$(t2_q "select gen_random_uuid();")")"; wait
check "T2 race: Stripe paid first -> granted; the key is refused and NOT consumed" "paid|granted|already_premium|available|1" \
  "$(head -n 1 "$T2_DIR/t2-sk-pay")|$(head -n 1 "$T2_DIR/t2-sk-key")|$(t2_q "select status from entitlements where activation_key_hash='$T2_HSK';")|$(t2_q "select count(*) from memorial_access_events where memorial_id='$T2_MSK' and event='access.upgraded';")"
# Key first, Stripe second: the excess payment is traced, never a second grant.
T2_MKS=$(t2_draft t2-key-first); T2_OKS=$(t2_open "$T2_MKS"); T2_HKS=$(t2_hash); t2_hist_key "$T2_HKS" >/dev/null
t2_bg t2-ks-key "$(t2_conv_sql "$T2_MKS" "$T2_HKS" "$(t2_q "select gen_random_uuid();")")"; t2_wait t2-ks-key sleep
t2_fg t2-ks-pay "$(t2_pay_sql "$T2_OKS")"; wait
check "T2 race: key first -> converted; the late Stripe payment is recorded, refused as duplicate, with an incident" "converted|paid|refused_duplicate|1|1|1" \
  "$(head -n 1 "$T2_DIR/t2-ks-key")|$(head -n 1 "$T2_DIR/t2-ks-pay")|$(t2_q "select count(*) from commerce_incidents where order_id='$T2_OKS' and incident_type='duplicate_payment';")|$(t2_q "select count(*) from commerce_payments where order_id='$T2_OKS';")|$(t2_q "select count(*) from memorial_access_events where memorial_id='$T2_MKS' and event='access.upgraded';")"
check "T2: an open Stripe session on a tribute converted by key is flagged for expiry by reconciliation" "t" \
  "$(T2_MKO=$(t2_draft t2-open-session); T2_OKO=$(t2_open "$T2_MKO"); T2_HKO=$(t2_hash); t2_hist_key "$T2_HKO" >/dev/null; t2_conv "$T2_MKO" "$T2_HKO" >/dev/null; t2_q "set session_replication_role=replica; update commerce_orders set next_reconcile_at=now()-interval '1 minute' where id='$T2_OKO';" >/dev/null; svc "select must_expire from claim_checkout_orders_for_reconcile_v1('test',100) where order_id='$T2_OKO';" | sed 's/true/t/')"
# Conversion vs permanent deletion (deletion holds the tribute first).
T2_MDL=$(t2_draft t2-delete-race); T2_HDL=$(t2_hash); t2_hist_key "$T2_HDL" >/dev/null
T2_DL_OWN=$(t2_owner_of "$T2_MDL"); T2_DL_AUTH=$(t2_auth "$T2_DL_OWN")
T2_DL_INT=$(svc "select owner_memorial_deletion_v1('$T2_MDL','$T2_DL_OWN','$T2_DL_AUTH','open','draft')->>'intent';")
PGAPPNAME=t2-del $DB -t -A -c "begin; set local role service_role; select confirm_memorial_deletion_fixture('$T2_MDL','$T2_DL_OWN','$T2_DL_AUTH','draft','$T2_DL_INT')->>'outcome'; select pg_sleep(1.5); commit;" >"$T2_DIR/t2-del" 2>"$T2_DIR/t2-del.err" &
t2_wait t2-del sleep
t2_fg t2-del-key "$(t2_conv_sql "$T2_MDL" "$T2_HDL" "$(t2_q "select gen_random_uuid();")")"; wait
check "T2 race: permanent deletion first -> the conversion is refused, the key stays intact" "memorial_closed|avis|available" \
  "$(head -n 1 "$T2_DIR/t2-del-key")|$(t2_level "$T2_MDL")|$(t2_q "select status from entitlements where activation_key_hash='$T2_HDL';")"
# Revocation vs conversion, both orders.
T2_HRV=$(t2_hash); T2_RRV=$(t2_hh1_key professional "$T2_HRV" "now()"); T2_MRV=$(t2_draft t2-revoke-race)
PGAPPNAME=t2-rev $DB -t -A -c "begin; select t2_bench.reserve_revoke('$T2_RRV', gen_random_uuid()); select pg_sleep(1.5); commit;" >"$T2_DIR/t2-rev" 2>"$T2_DIR/t2-rev.err" &
t2_wait t2-rev sleep
t2_fg t2-rev-key "$(t2_conv_sql "$T2_MRV" "$T2_HRV" "$(t2_q "select gen_random_uuid();")")"; wait
check "T2 race: a revocation reserved first -> the key waits for the decision, nothing consumed" "key_pending|available|avis" \
  "$(head -n 1 "$T2_DIR/t2-rev-key")|$(t2_q "select status from entitlements where id='$T2_RRV';")|$(t2_level "$T2_MRV")"
T2_HRW=$(t2_hash); T2_RRW=$(t2_hh1_key heritage_gift "$T2_HRW" "now()"); T2_MRW=$(t2_draft t2-revoke-late)
PGAPPNAME=t2-rw-key $DB -t -A -c "begin; select t2_bench.redeem('$T2_RRW','$T2_MRW'); select pg_sleep(1.5); commit;" >"$T2_DIR/t2-rw-key" 2>"$T2_DIR/t2-rw-key.err" &
t2_wait t2-rw-key sleep
PGAPPNAME=t2-rw-rev $DB -t -A -c "select t2_bench.reserve_revoke('$T2_RRW', gen_random_uuid());" >"$T2_DIR/t2-rw-rev" 2>"$T2_DIR/t2-rw-rev.err" || true; wait
check "T2 race: conversion first -> the later revocation is refused by T1 (right unavailable)" "applied|1|redeemed" \
  "$(head -n 1 "$T2_DIR/t2-rw-key")|$(grep -c 'HH1 right unavailable' "$T2_DIR/t2-rw-rev.err" || true)|$(t2_q "select state from heritage_hh1.rights where id='$T2_RRW';")"
# A key consumption awaiting its T1 decision holds the tribute: a Stripe
# payment arriving meanwhile is recorded, suspended and traced, never granted.
T2_HPS=$(t2_hash); T2_RPS=$(t2_hh1_key paid_gift "$T2_HPS" "now()"); T2_MPS=$(t2_draft t2-pending-stripe)
T2_OPS=$(t2_open "$T2_MPS"); T2_OPP=$(t2_q "select gen_random_uuid();")
t2_q "select t2_bench.reserve_redeem('$T2_RPS','$T2_MPS','$T2_OPP');" >/dev/null
check "T2: Stripe paid while a key awaits its decision -> payment recorded, grant held with an incident, tribute untouched" "paid|held|1|avis" \
  "$(svc "$(t2_pay_sql "$T2_OPS");")|$(t2_q "select count(*) from commerce_incidents where order_id='$T2_OPS' and incident_type='upgrade_refused';")|$(t2_level "$T2_MPS")"
T2_HPH=$(t2_hash); t2_hist_key "$T2_HPH" >/dev/null
check "T2: a historical key on the same tribute meanwhile -> conversion_pending, not consumed" "conversion_pending|available" \
  "$(t2_conv "$T2_MPS" "$T2_HPH")|$(t2_q "select status from entitlements where activation_key_hash='$T2_HPH';")"
check "T2: the decision then converts once; the held payment stays traced for an explicit decision" "applied|complet|1|held" \
  "$(t2_q "select t2_bench.project_redeem('$T2_OPP');")|$(t2_level "$T2_MPS")|$(t2_q "select count(*) from memorial_access_events where memorial_id='$T2_MPS' and event='access.upgraded';")|$(t2_q "select grant_state from commerce_orders where id='$T2_OPS';")"
# The same attempt sent twice at once (double submit).
T2_HDS=$(t2_hash); t2_hist_key "$T2_HDS" >/dev/null; T2_MDS=$(t2_draft t2-double); T2_ADS=$(t2_q "select gen_random_uuid();")
t2_bg t2-ds-a "$(t2_conv_sql "$T2_MDS" "$T2_HDS" "$T2_ADS")"; t2_wait t2-ds-a sleep
t2_fg t2-ds-b "$(t2_conv_sql "$T2_MDS" "$T2_HDS" "$T2_ADS")"; wait
check "T2 race: one attempt submitted twice -> both answer converted, one consumption, one event" "converted|converted|1|1|0" \
  "$(head -n 1 "$T2_DIR/t2-ds-a")|$(head -n 1 "$T2_DIR/t2-ds-b")|$(t2_q "select count(*) from heritage_hh1.consumptions where attempt_id='$T2_ADS';")|$(t2_q "select count(*) from memorial_access_events where memorial_id='$T2_MDS' and event='access.upgraded';")|$(cat "$T2_DIR"/t2-ds-?.err | grep -c ERROR || true)"
# Lock order: crossing key conversions and Stripe grants on two tributes, repeated.
T2_DEADLOCKS=0
for i in 1 2 3 4; do
  T2_LA=$(t2_draft "t2-lock-a$i"); T2_LB=$(t2_draft "t2-lock-b$i")
  T2_LOA=$(t2_open "$T2_LA"); T2_LOB=$(t2_open "$T2_LB")
  T2_LHA=$(t2_hash); t2_hist_key "$T2_LHA" >/dev/null; T2_LHB=$(t2_hash); t2_hist_key "$T2_LHB" >/dev/null
  PGAPPNAME=t2-l1 $DB -t -A -c "begin; set local role service_role; $(t2_conv_sql "$T2_LA" "$T2_LHA" "$(t2_q "select gen_random_uuid();")"); select pg_sleep(0.2); $(t2_pay_sql "$T2_LOB"); commit;" >"$T2_DIR/l1" 2>"$T2_DIR/l1.err" &
  PGAPPNAME=t2-l2 $DB -t -A -c "begin; set local role service_role; $(t2_pay_sql "$T2_LOA"); select pg_sleep(0.2); $(t2_conv_sql "$T2_LB" "$T2_LHB" "$(t2_q "select gen_random_uuid();")"); commit;" >"$T2_DIR/l2" 2>"$T2_DIR/l2.err" &
  wait
  T2_DEADLOCKS=$((T2_DEADLOCKS + $(cat "$T2_DIR/l1.err" "$T2_DIR/l2.err" | grep -c 'deadlock' || true)))
  [ "$(t2_level "$T2_LA")|$(t2_level "$T2_LB")" = "complet|complet" ] || T2_DEADLOCKS=$((T2_DEADLOCKS + 100))
done
check "T2 race: crossing key conversions and Stripe grants never deadlock; every tribute converted once" "0" "$T2_DEADLOCKS"
check "T2: across the whole bench, a key is never consumed twice and a tribute never converted twice by key" "0|0" \
  "$(t2_q "select count(*) from (select entitlement_id from heritage_hh1.consumptions group by 1 having count(*)>1) x;")|$(t2_q "select count(*) from (select memorial_id from memorial_access_events where event='access.upgraded' group by 1 having count(*)>1) x;")"
check "T2: every consumed key is 'redeemed' and every consumption has its access event" "0|0" \
  "$(t2_q "select count(*) from heritage_hh1.consumptions c join entitlements e on e.id=c.entitlement_id where e.status<>'redeemed';")|$(t2_q "select count(*) from heritage_hh1.consumptions c where c.outcome='converted' and not exists (select 1 from memorial_access_events ev where ev.memorial_id=c.memorial_id and ev.source='activation_key' and ev.external_reference='key:'||c.entitlement_id);")"

$DB -c "drop schema t2_bench cascade;" >/dev/null
