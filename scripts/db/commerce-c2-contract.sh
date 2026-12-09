# shellcheck shell=bash
# Chef 10 — 10-C.2 : registre tarifaire versionné, contrat SQL.
#
# Sourcé par scripts/db/commerce-contract.sh AVANT la recette C1B-E2E.
# Toutes les vérifications tournent sur une COPIE jetable de la base
# (`c2_price_bench`, gabarit $DB_NAME), supprimée à la fin : le registre de la
# base principale reste vierge pour la recette de bout en bout, qui l'amorce
# elle-même par le parcours réel (adoption). Aucun appel Stripe : les
# observations sont construites ici sous la forme que l'application produit
# après relecture chez Stripe. Références et montants FICTIFS.

$PSQL -d postgres -c "drop database if exists c2_price_bench;" >/dev/null
$PSQL -d postgres -c "create database c2_price_bench template $DB_NAME;" >/dev/null
C2="$PSQL -d c2_price_bench -t -A"
c2q() { $C2 -c "$*"; }
c2svc() { $C2 -c "set role service_role; $*"; }
c2err() { $C2 -c "set role service_role; $*" 2>&1 | grep -o 'ERROR:  [^:]*' | head -1 || true; }
c2_draft() {
  local own
  own=$(c2q "insert into owners(auth_user_id,email) values(gen_random_uuid(),'c2-$1-'||substr(md5(random()::text),1,8)||'@example.test') returning id;" | head -1)
  c2q "select record_owner_email_verification_v1(auth_user_id,email,'email_otp') from owners where id='$own';" >/dev/null
  c2svc "select memorial_id from create_free_memorial_v1('$own','intemporel','light');" | tail -1
}
c2_owner_of() { c2q "select owner_id from memorials where id='$1';"; }
C2_ACTOR=$(c2q "select gen_random_uuid();")
C2_PRODUCT="prod_BenchHeritage"
# Observation conforme d'un prix (forme normalisée après relecture chez Stripe).
c2_obs() {
  # $1 price id, $2 amount, $3 optional jsonb overrides
  echo "jsonb_build_object('price_id','$1','product_id','$C2_PRODUCT','product_active',true,'active',true,'type','one_time','billing_scheme','per_unit','currency','eur','unit_amount',$2,'tax_behavior','inclusive','livemode',false,'metadata_version',null) || '${3:-{\}}'::jsonb"
}
c2_field() { c2svc "select $1->>'$2';"; }
# Préparer (adopt|reuse), observer, confirmer, activer : renvoie l'id de version.
c2_activate() {
  # $1 source, $2 amount, $3 price ref (adopt) or reuse version id (reuse)
  local r v conf ref
  if [ "$1" = adopt ]; then
    r=$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'adopt',$2,'eur','$C2_PRODUCT','$3',null)::text;")
  else
    r=$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'reuse',$2,'eur','$C2_PRODUCT',null,'$3')::text;")
  fi
  v=$(c2q "select ('$r'::jsonb)#>>'{change,version_id}';")
  ref=$(c2q "select stripe_price_ref from commerce_price_versions where id='$v';")
  c2svc "select record_commerce_price_observation_v1('test','$v','$C2_ACTOR',$(c2_obs "$ref" "$2"));" >/dev/null
  conf=$(c2svc "select read_commerce_price_change_v1('test','$v')#>>'{change,confirmation}';")
  c2svc "select begin_commerce_price_activation_v1('test','$v','$C2_ACTOR','$conf');" >/dev/null
  c2svc "select complete_commerce_price_activation_v1('test','$v','$C2_ACTOR','$ref');" >/dev/null
  echo "$v"
}

echo "-- C2-SQL : registre tarifaire versionné (10-C.2)"

# --- Surface : service_role seul, aucune lecture directe des tables --------
check "C2: anon and authenticated can execute none of the price registry functions (nor checkout v2)" "0|0" \
  "$(c2q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname like '%commerce_price%' or p.proname in ('begin_checkout_order_v2','read_commerce_family_quote_v1','read_commerce_active_price_v1')) and has_function_privilege('anon', p.oid, 'execute');")|$(c2q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname like '%commerce_price%' or p.proname in ('begin_checkout_order_v2','read_commerce_family_quote_v1','read_commerce_active_price_v1')) and has_function_privilege('authenticated', p.oid, 'execute');")"
check "C2: service_role executes exactly the 14 public contracts, never the internal helpers" "14|0" \
  "$(c2q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and (p.proname like '%commerce_price%' or p.proname in ('begin_checkout_order_v2','read_commerce_family_quote_v1','read_commerce_active_price_v1')) and has_function_privilege('service_role', p.oid, 'execute');")|$(c2q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('commerce_price_confirmation_v1','commerce_price_version_json_v1','commerce_price_log_v1','commerce_price_move_v1','commerce_price_require_actor_v1') and has_function_privilege('service_role', p.oid, 'execute');")"
check "C2: the 2 registry tables (outside the C1A inventory): RLS enabled, no privilege for anon, authenticated or service_role" "2|2|0" \
  "$(c2q "select count(*) || '|' || count(*) filter (where c.relrowsecurity) || '|' || count(*) filter (where exists (
      select 1 from unnest(array['anon','authenticated','service_role']) r, unnest(array['select','insert','update','delete','truncate','references','trigger']) p
       where has_table_privilege(r, c.oid, p)))
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'commerce\\_price\\_%';")"

# --- Amorçage, lecture, refus d'entrée -----------------------------------------
check "C2: no active price at first: read says none; a family quote has nothing applicable" "none|null" \
  "$(c2svc "select read_commerce_active_price_v1('test')->>'outcome';")|$(C2_M0=$(c2_draft q0); c2svc "select coalesce(read_commerce_family_quote_v1('test','$(c2_owner_of "$C2_M0")','$C2_M0')->>'applicable','null');")"
C2_V1=$(c2_activate adopt 11900 price_BenchV1)
check "C2: adopting the designated price and activating it makes it the single active version" "active|11900|price_BenchV1|pv:$C2_V1" \
  "$(c2svc "select concat_ws('|', r->>'outcome', r->>'amount_cents', r->>'stripe_price_ref', r->>'version_key') from (select read_commerce_active_price_v1('test') r) t;")"
check "C2: invalid requests are refused before any write (fractional/zero/huge amount, non-EUR, bad product, bad source, missing actor)" "ERROR|ERROR|ERROR|ERROR|ERROR|ERROR|ERROR|1" \
  "$(c2err "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',119.5,'eur','$C2_PRODUCT');" | cut -c1-5)|$(c2err "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',0,'eur','$C2_PRODUCT');" | cut -c1-5)|$(c2err "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',1000001,'eur','$C2_PRODUCT');" | cut -c1-5)|$(c2err "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',12900,'usd','$C2_PRODUCT');" | cut -c1-5)|$(c2err "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',12900,'eur','nope');" | cut -c1-5)|$(c2err "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'promo',12900,'eur','$C2_PRODUCT');" | cut -c1-5)|$(c2err "select prepare_commerce_price_change_v1('test',null,gen_random_uuid(),'create',12900,'eur','$C2_PRODUCT');" | cut -c1-5)|$(c2q "select count(*) from commerce_price_versions;")"
check "C2: the other environment is refused (strict test/live separation)" "1" \
  "$(c2svc "select read_commerce_active_price_v1('live');" 2>&1 | grep -c 'environment mismatch' || true)"
check "C2: a change to the current amount is refused (same_as_active)" "same_as_active" \
  "$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',11900,'eur','$C2_PRODUCT')->>'reason';")"

# --- Un seul changement en vol, même sous concurrence ---------------------------
C2_REQ=$(c2q "select gen_random_uuid();")
C2_P=$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR','$C2_REQ','create',12900,'eur','$C2_PRODUCT')#>>'{change,version_id}';")
check "C2: replaying the same request returns the same change; another change is refused while one is in flight" "existing|$C2_P|change_in_progress" \
  "$(c2svc "select concat_ws('|', r->>'outcome', r#>>'{change,version_id}') from (select prepare_commerce_price_change_v1('test','$C2_ACTOR','$C2_REQ','create',12900,'eur','$C2_PRODUCT') r) t;")|$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',13900,'eur','$C2_PRODUCT')->>'reason';")"
check "C2: the same request id with other parameters is an error, never a silent second change" "ERROR" \
  "$(c2err "select prepare_commerce_price_change_v1('test','$C2_ACTOR','$C2_REQ','create',14900,'eur','$C2_PRODUCT');" | cut -c1-5)"
c2svc "select abandon_commerce_price_change_v1('test','$C2_P','$C2_ACTOR','bench');" >/dev/null
# Deux préparations réellement concurrentes (deux sessions).
C2_RACE=$(mktemp -d)
for amount in 15900 16900; do
  ( c2svc "select pg_sleep(0.2); select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',$amount,'eur','$C2_PRODUCT')->>'outcome';" | tail -1 >"$C2_RACE/$amount" ) &
done
wait
check "C2: two concurrent preparations: exactly one prepared, the other refused" "prepared,refused" \
  "$(cat "$C2_RACE"/* | sort | paste -sd, -)"
for c2_id in $(c2q "select id from commerce_price_versions where state='prepared';"); do
  c2svc "select abandon_commerce_price_change_v1('test','$c2_id','$C2_ACTOR','bench');" >/dev/null
done

# --- Vérification, confirmation, activation ---------------------------------------
C2_V2=$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',12900,'eur','$C2_PRODUCT')#>>'{change,version_id}';")
C2_KEY=$(c2svc "select begin_commerce_price_provider_request_v1('test','$C2_V2','$C2_ACTOR')->>'idempotency_key';")
check "C2: the provider request is durably recorded before the call, with the version's own idempotency key" "provider_pending|heritage-price:$C2_V2" \
  "$(c2q "select state from commerce_price_versions where id='$C2_V2';")|$C2_KEY"
check "C2: an observation that does not match (amount, currency, livemode) fails the change with stable codes; nothing activates" "failed|amount,currency,livemode|11900" \
  "$(c2svc "select concat_ws('|', r#>>'{change,state}', (select string_agg(x, ',' order by x) from jsonb_array_elements_text(r->'issues') x)) from (select record_commerce_price_observation_v1('test','$C2_V2','$C2_ACTOR',$(c2_obs price_BenchV2 13900 "{\"currency\":\"usd\",\"livemode\":true,\"metadata_version\":\"pv:$C2_V2\"}")) r) t;")|$(c2svc "select read_commerce_active_price_v1('test')->>'amount_cents';")"
C2_V3=$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',12900,'eur','$C2_PRODUCT')#>>'{change,version_id}';")
c2svc "select begin_commerce_price_provider_request_v1('test','$C2_V3','$C2_ACTOR');" >/dev/null
check "C2: a conform observation verifies the change and yields a confirmation fingerprint" "verified|64" \
  "$(c2svc "select record_commerce_price_observation_v1('test','$C2_V3','$C2_ACTOR',$(c2_obs price_BenchV3 12900 "{\"metadata_version\":\"pv:$C2_V3\"}"))#>>'{change,state}';")|$(c2svc "select length(read_commerce_price_change_v1('test','$C2_V3')#>>'{change,confirmation}');")"
C2_CONF=$(c2svc "select read_commerce_price_change_v1('test','$C2_V3')#>>'{change,confirmation}';")
check "C2: activation refuses a wrong confirmation; the active price is unchanged" "confirmation_mismatch|11900" \
  "$(c2svc "select begin_commerce_price_activation_v1('test','$C2_V3','$C2_ACTOR','$(printf '0%.0s' $(seq 64))')->>'reason';")|$(c2svc "select read_commerce_active_price_v1('test')->>'amount_cents';")"
c2q "set session_replication_role = replica; update commerce_price_versions set verified_at = now() - interval '16 minutes' where id='$C2_V3';" >/dev/null
check "C2: a verification older than 15 minutes must be renewed before confirming" "verification_stale" \
  "$(c2svc "select begin_commerce_price_activation_v1('test','$C2_V3','$C2_ACTOR','$C2_CONF')->>'reason';")"
c2svc "select record_commerce_price_observation_v1('test','$C2_V3','$C2_ACTOR',$(c2_obs price_BenchV3 12900 "{\"metadata_version\":\"pv:$C2_V3\"}"));" >/dev/null
check "C2: activating starts only with the exact confirmation; the old price stays active until the pointer is confirmed" "activating|11900" \
  "$(c2svc "select begin_commerce_price_activation_v1('test','$C2_V3','$C2_ACTOR','$C2_CONF')->>'outcome';")|$(c2svc "select read_commerce_active_price_v1('test')->>'amount_cents';")"
check "C2: completion refuses a pointer that does not designate the new price" "pointer_mismatch|activating" \
  "$(c2svc "select complete_commerce_price_activation_v1('test','$C2_V3','$C2_ACTOR','price_BenchV1')->>'reason';")|$(c2q "select state from commerce_price_versions where id='$C2_V3';")"
check "C2: completion with the pointer re-read retires the old version and activates the new one atomically" "activated|retired|active|1" \
  "$(c2svc "select complete_commerce_price_activation_v1('test','$C2_V3','$C2_ACTOR','price_BenchV3')->>'outcome';")|$(c2q "select state from commerce_price_versions where id='$C2_V1';")|$(c2q "select state from commerce_price_versions where id='$C2_V3';")|$(c2q "select count(*) from commerce_price_versions where environment='test' and state='active';")"
check "C2: two active versions can never coexist (unique index), even by a direct write" "duplicate key value violates unique constraint" \
  "$(c2q "set session_replication_role = replica; update commerce_price_versions set state='active', retired_at=null, superseded_by=null where id='$C2_V1';" 2>&1 | grep -o 'duplicate key value violates unique constraint' | head -1)"

# --- Immutabilité et historique ---------------------------------------------------
check "C2: a version's amount, Stripe reference and author can never be rewritten" "ERROR|ERROR|ERROR" \
  "$(c2q "update commerce_price_versions set amount_cents=9900 where id='$C2_V1';" 2>&1 | grep -o 'ERROR' | head -1)|$(c2q "update commerce_price_versions set stripe_price_ref='price_Other' where id='$C2_V1';" 2>&1 | grep -o 'ERROR' | head -1)|$(c2q "update commerce_price_versions set created_by=gen_random_uuid() where id='$C2_V1';" 2>&1 | grep -o 'ERROR' | head -1)"
check "C2: a retired version cannot come back by a state write; a state cannot skip steps" "ERROR|ERROR" \
  "$(c2q "update commerce_price_versions set state='active' where id='$C2_V1';" 2>&1 | grep -o 'ERROR' | head -1)|$(c2q "update commerce_price_versions set state='active' where id=(select id from commerce_price_versions where state='failed' limit 1);" 2>&1 | grep -o 'ERROR' | head -1)"
check "C2: versions and transitions are never deleted; transitions are never rewritten" "ERROR|ERROR|ERROR" \
  "$(c2q "delete from commerce_price_versions where id='$C2_V1';" 2>&1 | grep -o 'ERROR' | head -1)|$(c2q "delete from commerce_price_transitions where version_id='$C2_V1';" 2>&1 | grep -o 'ERROR' | head -1)|$(c2q "update commerce_price_transitions set reason='x' where version_id='$C2_V1';" 2>&1 | grep -o 'ERROR' | head -1)"
check "C2: every transition is recorded with its actor, and each decision is in the admin audit" "t|t" \
  "$(c2q "select count(*) >= 4 and bool_and(actor_id = '$C2_ACTOR') from commerce_price_transitions where version_id='$C2_V3';")|$(c2q "select count(*) >= 3 from admin_audit_events where target_id='$C2_V3' and action like 'commerce.price.%';")"
C2_N=$(c2q "select count(*) from commerce_price_versions where environment='test';")
check "C2: the history lists every version, newest first, old ones still readable" "$C2_N|$C2_V3|retired|11900" \
  "$(c2svc "select jsonb_array_length(r->'items')||'|'||(r#>>'{items,0,version_id}') from (select list_commerce_price_versions_v1('test',50,null,null) r) t;")|$(c2svc "select read_commerce_price_change_v1('test','$C2_V1')#>>'{change,state}';")|$(c2svc "select read_commerce_price_change_v1('test','$C2_V1')#>>'{change,amount_cents}';")"

# --- Commandes : instantané, garde, devis présenté --------------------------------
C2_PRICE_V3="{\"price_id\":\"price_BenchV3\",\"product_id\":\"$C2_PRODUCT\",\"unit_amount\":12900,\"currency\":\"eur\",\"tax_behavior\":\"inclusive\",\"version\":\"pv:$C2_V3\"}"
C2_PRICE_V1="{\"price_id\":\"price_BenchV1\",\"product_id\":\"$C2_PRODUCT\",\"unit_amount\":11900,\"currency\":\"eur\",\"tax_behavior\":\"inclusive\",\"version\":\"pv:$C2_V1\"}"
C2_M1=$(c2_draft m1); C2_O1=$(c2_owner_of "$C2_M1")
c2_v2() {
  # $1 memorial, $2 presented json|null, $3 price json|null
  local pres="${2:-null}" price="${3:-null}"
  [ "$pres" != null ] && pres="'$pres'::jsonb"
  [ "$price" != null ] && price="'$price'::jsonb"
  c2svc "select begin_checkout_order_v2('test','$(c2_owner_of "$1")','$1',$pres,$price,'https://heritage.test/ok','https://heritage.test/cancel')::text;"
}
check "C2: the family quote is the active version (no Stripe identifier needed by the browser)" "registry|pv:$C2_V3|12900" \
  "$(c2svc "select concat_ws('|', r#>>'{applicable,source}', r#>>'{applicable,version}', r#>>'{applicable,amount_cents}') from (select read_commerce_family_quote_v1('test','$C2_O1','$C2_M1') r) t;")"
check "C2: a stale or missing presented price engages nothing: price_changed with the current quote" "price_changed|12900|price_changed|0" \
  "$(c2q "select concat_ws('|', r->>'outcome', r#>>'{quote,amount_cents}') from (select '$(c2_v2 "$C2_M1" "{\"version\":\"pv:$C2_V1\",\"amount_cents\":11900}" "$C2_PRICE_V3")'::jsonb r) t;")|$(c2q "select ('$(c2_v2 "$C2_M1" null "$C2_PRICE_V3")'::jsonb)->>'outcome';")|$(c2q "select count(*) from commerce_orders where memorial_id='$C2_M1';")"
check "C2: a malformed presented price is an error; a foreign memorial is refused" "ERROR|not_owner" \
  "$(c2err "select begin_checkout_order_v2('test','$C2_O1','$C2_M1','{\"version\":\"pv:x\",\"amount_cents\":1,\"extra\":1}'::jsonb,null,'https://heritage.test/ok','https://heritage.test/cancel');" | cut -c1-5)|$(c2svc "select begin_checkout_order_v2('test',gen_random_uuid(),'$C2_M1','{\"version\":\"pv:$C2_V3\",\"amount_cents\":12900}'::jsonb,'$C2_PRICE_V3'::jsonb,'https://heritage.test/ok','https://heritage.test/cancel')->>'reason';")"
check "C2: the right presented price but an unverified snapshot never creates an order" "in_progress|price_unverified|0" \
  "$(c2q "select concat_ws('|', r->>'outcome', r->>'reason') from (select '$(c2_v2 "$C2_M1" "{\"version\":\"pv:$C2_V3\",\"amount_cents\":12900}" "$C2_PRICE_V1")'::jsonb r) t;")|$(c2q "select count(*) from commerce_orders where memorial_id='$C2_M1';")"
check "C2: the right presented price and the verified snapshot create the order at the active version" "create|12900|pv:$C2_V3" \
  "$(c2q "select ('$(c2_v2 "$C2_M1" "{\"version\":\"pv:$C2_V3\",\"amount_cents\":12900}" "$C2_PRICE_V3")'::jsonb)->>'outcome';")|$(c2q "select unit_amount_cents||'|'||price_version from commerce_orders where memorial_id='$C2_M1';")"
C2_M2=$(c2_draft m2)
check "C2: the database guard refuses a new order at a non-active version, even through v1 directly" "ERROR|0" \
  "$(c2err "select begin_checkout_order_v1('test','$(c2_owner_of "$C2_M2")','$C2_M2','$C2_PRICE_V1'::jsonb,'https://heritage.test/ok','https://heritage.test/cancel');" | cut -c1-5)|$(c2q "select count(*) from commerce_orders where memorial_id='$C2_M2';")"

# Une session ouverte garde son instantané quand le tarif change.
C2_O1ID=$(c2q "select id from commerce_orders where memorial_id='$C2_M1';")
c2svc "select record_checkout_session_v1('test','$C2_O1ID','cs_test_C2Bench1','https://checkout.stripe.com/c/pay/cs_test_C2Bench1','$(c2q "select requested_expires_at from commerce_orders where id='$C2_O1ID';")');" >/dev/null
C2_V4=$(c2_activate reuse 11900 "$C2_V1")
check "C2: a return to 119 is a NEW version reusing the old Stripe price; the old version stays retired, untouched" "reuse|$C2_V1|price_BenchV1|active|retired" \
  "$(c2q "select source||'|'||reuses_version_id||'|'||stripe_price_ref||'|'||state from commerce_price_versions where id='$C2_V4';")|$(c2q "select state from commerce_price_versions where id='$C2_V1';")"
check "C2: an engaged open session keeps its own snapshot in the quote and in the order (never rewritten)" "order|pv:$C2_V3|12900|12900|pv:$C2_V3" \
  "$(c2svc "select concat_ws('|', r#>>'{applicable,source}', r#>>'{applicable,version}', r#>>'{applicable,amount_cents}') from (select read_commerce_family_quote_v1('test','$C2_O1','$C2_M1') r) t;")|$(c2q "select unit_amount_cents||'|'||price_version from commerce_orders where id='$C2_O1ID';")"
check "C2: presenting the engaged snapshot reuses that session (no new order at another price)" "reuse|1" \
  "$(c2q "select ('$(c2_v2 "$C2_M1" "{\"version\":\"pv:$C2_V3\",\"amount_cents\":12900}" null)'::jsonb)->>'outcome';")|$(c2q "select count(*) from commerce_orders where memorial_id='$C2_M1';")"
check "C2: a reuse of a version never active, or of a mismatched amount, is refused" "reuse_not_eligible|reuse_mismatch" \
  "$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'reuse',12900,'eur','$C2_PRODUCT',null,'$C2_V2')->>'reason';")|$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'reuse',13900,'eur','$C2_PRODUCT',null,'$C2_V3')->>'reason';")"

# --- Reprise : rejeu, fenêtre close, activation interrompue -----------------------
C2_V5=$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',13900,'eur','$C2_PRODUCT')#>>'{change,version_id}';")
c2svc "select begin_commerce_price_provider_request_v1('test','$C2_V5','$C2_ACTOR');" >/dev/null
check "C2: an unknown provider outcome is never a failure: provider_unknown, then a replay with the SAME key" "provider_unknown|replay|heritage-price:$C2_V5" \
  "$(c2svc "select record_commerce_price_provider_failure_v1('test','$C2_V5','$C2_ACTOR','unknown','api_connection_error')#>>'{change,state}';")|$(c2svc "select concat_ws('|', r->>'outcome', r->>'idempotency_key') from (select begin_commerce_price_provider_request_v1('test','$C2_V5','$C2_ACTOR') r) t;")"
c2svc "select record_commerce_price_provider_failure_v1('test','$C2_V5','$C2_ACTOR','unknown','timeout');" >/dev/null
c2q "set session_replication_role = replica; update commerce_price_versions set provider_replay_deadline = now() - interval '1 second' where id='$C2_V5';" >/dev/null
check "C2: once the idempotency window is closed, no replay: recovery must go through the version's lookup key" "replay_closed|heritage_pv_$(echo "$C2_V5" | tr -d -)" \
  "$(c2svc "select begin_commerce_price_provider_request_v1('test','$C2_V5','$C2_ACTOR')->>'outcome';")|$(c2q "select stripe_lookup_key from commerce_price_versions where id='$C2_V5';")"
check "C2: a proven absence fails the change; the active price is unchanged" "failed|11900" \
  "$(c2svc "select record_commerce_price_provider_failure_v1('test','$C2_V5','$C2_ACTOR','absent','lookup_empty')#>>'{change,state}';")|$(c2svc "select read_commerce_active_price_v1('test')->>'amount_cents';")"
C2_V6=$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'reuse',12900,'eur','$C2_PRODUCT',null,'$C2_V3')#>>'{change,version_id}';")
c2svc "select record_commerce_price_observation_v1('test','$C2_V6','$C2_ACTOR',$(c2_obs price_BenchV3 12900));" >/dev/null
c2svc "select begin_commerce_price_activation_v1('test','$C2_V6','$C2_ACTOR','$(c2svc "select read_commerce_price_change_v1('test','$C2_V6')#>>'{change,confirmation}';")');" >/dev/null
check "C2: an interrupted activation is visible (activating, next step: resume) and blocks any other change" "activating|resume_activation|change_in_progress" \
  "$(c2q "select state from commerce_price_versions where id='$C2_V6';")|$(c2svc "select read_commerce_price_change_v1('test','$C2_V6')->>'next_step';")|$(c2svc "select prepare_commerce_price_change_v1('test','$C2_ACTOR',gen_random_uuid(),'create',17900,'eur','$C2_PRODUCT')->>'reason';")"
check "C2: cancel is refused while the pointer still designates the new price; accepted once it is restored" "pointer_not_restored|cancelled|verified|11900" \
  "$(c2svc "select cancel_commerce_price_activation_v1('test','$C2_V6','$C2_ACTOR','price_BenchV3','bench')->>'reason';")|$(c2svc "select cancel_commerce_price_activation_v1('test','$C2_V6','$C2_ACTOR','price_BenchV1','bench')->>'outcome';")|$(c2q "select state from commerce_price_versions where id='$C2_V6';")|$(c2svc "select read_commerce_active_price_v1('test')->>'amount_cents';")"
check "C2: an activating change cannot be abandoned; a verified one can, and stays in the history" "activation_in_progress|abandoned" \
  "$(c2svc "select begin_commerce_price_activation_v1('test','$C2_V6','$C2_ACTOR','$(c2svc "select read_commerce_price_change_v1('test','$C2_V6')#>>'{change,confirmation}';")');" >/dev/null; c2svc "select abandon_commerce_price_change_v1('test','$C2_V6','$C2_ACTOR','bench')->>'reason';")|$(c2svc "select cancel_commerce_price_activation_v1('test','$C2_V6','$C2_ACTOR','price_BenchV1','bench');" >/dev/null; c2svc "select abandon_commerce_price_change_v1('test','$C2_V6','$C2_ACTOR','bench')#>>'{change,state}';")"
check "C2: no family right was touched by any price change" "avis|avis" \
  "$(c2q "select access_level from memorials where id='$C2_M1';")|$(c2q "select access_level from memorials where id='$C2_M2';")"

rm -f "$C2_RACE"/* && rmdir "$C2_RACE"
$PSQL -d postgres -c "drop database c2_price_bench;" >/dev/null
