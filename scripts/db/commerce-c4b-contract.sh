#!/usr/bin/env bash
# 10-C.4-B — recette SQL sur la base jetable préparée par commerce-contract.sh.
# Données exclusivement fictives ; aucun fournisseur, aucun droit modifié.

echo "-- C4B : noyau financier des remboursements"

C4B_PAY=$(cm_q "select id from commerce_payments where environment='test' and payment_intent_id='pi_C1kExcess';")
C4B_MEM=$(cm_q "select o.memorial_id from commerce_payments p join commerce_orders o on o.id=p.order_id where p.id='$C4B_PAY';")
C4B_ACCESS=$(cm_q "select access_level from memorials where id='$C4B_MEM';")
C4B_R1="c4b00001-0000-4000-8000-000000000001"
C4B_R2="c4b00002-0000-4000-8000-000000000002"
C4B_R3="c4b00003-0000-4000-8000-000000000003"
C4B_ACTOR="c4ba0001-0000-4000-8000-000000000001"
C4B_REV=$(svc "select preview_commerce_refund_v1('test','$C4B_PAY')->>'revision';")

check "C4B: preview uses the real excess payment, exact minor units, no dispute" "11900|eur|11900|false|excess" \
  "$(svc "select concat_ws('|',r->>'amount_cents',r->>'currency',r->>'available_cents',r->>'dispute_blocking',r->>'role') from (select preview_commerce_refund_v1('test','$C4B_PAY') r)t;")"

check "C4B: one durable request reserves 1000 and an exact replay is a duplicate" "prepared|duplicate|1000" \
  "$(svc "select prepare_commerce_refund_v1('test','$C4B_R1','$C4B_PAY',1000,'support_approved','requested_by_customer','$C4B_REV','$C4B_ACTOR')->>'outcome';")|$(svc "select prepare_commerce_refund_v1('test','$C4B_R1','$C4B_PAY',1000,'support_approved','requested_by_customer','$C4B_REV','$C4B_ACTOR')->>'outcome';")|$(svc "select preview_commerce_refund_v1('test','$C4B_PAY')->>'reserved_cents';")"

check "C4B: provider submission is closed by default" "guard_closed" \
  "$(svc "select begin_commerce_refund_submission_v1('test','$C4B_R1','$C4B_ACTOR')->>'outcome';")"

cm_q "update commerce_settings set refunds_enabled=true;" >/dev/null
check "C4B: opening the disposable test guard allows the prepared request only" "ready|submitting|1" \
  "$(svc "select begin_commerce_refund_submission_v1('test','$C4B_R1','$C4B_ACTOR')->>'outcome';")|$(cm_q "select state||'|'||attempts from commerce_refund_requests where id='$C4B_R1';")"

check "C4B: a second claim cannot send an in-flight refund again" "not_submittable|not_submittable" \
  "$(svc "select begin_commerce_refund_submission_v1('test','$C4B_R1','$C4B_ACTOR',0)->>'outcome';")|$(svc "select begin_commerce_refund_submission_v1('test','$C4B_R1','$C4B_ACTOR',1)->>'outcome';")"

cm_q "update commerce_refund_requests set next_reconcile_at=clock_timestamp()-interval '1 second' where id='$C4B_R1';" >/dev/null
C4B_CLAIM="set role service_role; select begin_commerce_refund_submission_v1('test','$C4B_R1','$C4B_ACTOR',1)->>'outcome';"
$DB -t -A -c "$C4B_CLAIM" >"$CM_DIR/c4b-replay-a.out" 2>&1 &
C4B_PIDA=$!
$DB -t -A -c "$C4B_CLAIM" >"$CM_DIR/c4b-replay-b.out" 2>&1 &
C4B_PIDB=$!
wait "$C4B_PIDA"; wait "$C4B_PIDB"
C4B_REPLAY=$(grep -hE '^(ready|not_submittable)$' "$CM_DIR/c4b-replay-a.out" "$CM_DIR/c4b-replay-b.out" | sort | paste -sd, -)
check "C4B: only one process takes over the expired attempt with the same idempotency key" "not_submittable,ready|2|heritage-refund:$C4B_R1" \
  "$C4B_REPLAY|$(cm_q "select attempts||'|'||idempotency_key from commerce_refund_requests where id='$C4B_R1';")"

check "C4B: old errors and provider responses cannot modify the new attempt or release its reservation" "superseded|superseded|submitting|2|1000" \
  "$(svc "select record_commerce_refund_attempt_v1('test','$C4B_R1','failed','permission',1,'submitting')->>'outcome';")|$(svc "select record_commerce_refund_provider_v1('test','$C4B_R1','re_C4BOld','ch_C4B001',1)->>'outcome';")|$(cm_q "select state||'|'||attempts from commerce_refund_requests where id='$C4B_R1';")|$(svc "select preview_commerce_refund_v1('test','$C4B_PAY')->>'reserved_cents';")"

svc "select record_commerce_refund_provider_v1('test','$C4B_R1','re_C4B001','ch_C4B001',2);" >/dev/null
check "C4B: a refusal after binding a provider reference cannot release the reservation" "superseded|1000" \
  "$(svc "select record_commerce_refund_attempt_v1('test','$C4B_R1','failed','permission',2,'provider_pending')->>'outcome';")|$(svc "select preview_commerce_refund_v1('test','$C4B_PAY')->>'reserved_cents';")"
check "C4B: a provider reference alone cannot complete a refund" "1" \
  "$(cm_err "select complete_commerce_refund_observation_v1('test','$C4B_R1');" | grep -c 'refund financial observation absent')"

svc "select record_commerce_refund_v1('test','{\"object_id\":\"re_C4B001\",\"payment_intent_id\":\"pi_C1kExcess\",\"amount\":1000,\"currency\":\"eur\",\"status\":\"succeeded\"}'::jsonb,clock_timestamp());" >/dev/null
svc "select record_commerce_refund_v1('test','{\"object_id\":\"re_C4B001\",\"payment_intent_id\":\"pi_C1kExcess\",\"amount\":1000,\"currency\":\"eur\",\"status\":\"failed\"}'::jsonb,clock_timestamp()-interval '1 minute');" >/dev/null
check "C4B: completion requires the existing financial object and releases, never doubles, the reservation" "succeeded|1000|0|10900" \
  "$(svc "select complete_commerce_refund_observation_v1('test','$C4B_R1')#>>'{request,state}';")|$(svc "select concat_ws('|',r->>'refunded_cents',r->>'reserved_cents',r->>'available_cents') from (select preview_commerce_refund_v1('test','$C4B_PAY') r)t;")"

check "C4B: a repeated observation keeps the terminal state" "succeeded|unchanged" \
  "$(svc "select record_commerce_refund_provider_v1('test','$C4B_R1','re_C4B001','ch_C4B001',2)#>>'{request,state}';")|$(svc "select complete_commerce_refund_observation_v1('test','$C4B_R1')->>'outcome';")"
check "C4B: a late error after success is terminal and does not change it" "terminal|succeeded" \
  "$(svc "select record_commerce_refund_attempt_v1('test','$C4B_R1','failed','permission',1,'submitting')->>'outcome';")|$(svc "select read_commerce_refund_request_v1('test','$C4B_R1')#>>'{request,state}';")"

C4B_REV2=$(svc "select preview_commerce_refund_v1('test','$C4B_PAY')->>'revision';")
$DB -t -A -c "set role service_role; select prepare_commerce_refund_v1('test','$C4B_R2','$C4B_PAY',8000,'support_approved',null,'$C4B_REV2','$C4B_ACTOR')->>'outcome';" >"$CM_DIR/c4b-concurrent-a.out" 2>&1 &
C4B_PIDA=$!
$DB -t -A -c "set role service_role; select prepare_commerce_refund_v1('test','$C4B_R3','$C4B_PAY',8000,'support_approved',null,'$C4B_REV2','$C4B_ACTOR')->>'outcome';" >"$CM_DIR/c4b-concurrent-b.out" 2>&1 &
C4B_PIDB=$!
wait "$C4B_PIDA"; wait "$C4B_PIDB"
C4B_CONCURRENT=$(cat "$CM_DIR/c4b-concurrent-a.out" "$CM_DIR/c4b-concurrent-b.out" | grep -E '^(prepared|stale|insufficient)$' | sort | paste -sd, -)
check "C4B: concurrent distinct requests serialize on the payment and cannot over-reserve" "prepared,stale|8000|2900" \
  "$C4B_CONCURRENT|$(svc "select concat_ws('|',r->>'reserved_cents',r->>'available_cents') from (select preview_commerce_refund_v1('test','$C4B_PAY') r)t;")"

check "C4B: no financial simulation changes the memorial access level" "$C4B_ACCESS" \
  "$(cm_q "select access_level from memorials where id='$C4B_MEM';")"

check "C4B: journal is append-only; tables are unreadable directly by service_role" "1|1|1" \
  "$($DB -c "update commerce_refund_request_events set cause='tampered' where request_id='$C4B_R1';" 2>&1 | grep -c 'append-only' || true)|$(svc "select count(*) from commerce_refund_requests;" 2>&1 | grep -c 'permission denied')|$(svc "select count(*) from commerce_refund_request_events;" 2>&1 | grep -c 'permission denied')"

check "C4B: RPC privileges preserve the server-only boundary" "t|f|t|f" \
  "$(cm_q "select has_function_privilege('service_role','preview_commerce_refund_v1(text,uuid)','EXECUTE');")|$(cm_q "select has_function_privilege('anon','preview_commerce_refund_v1(text,uuid)','EXECUTE');")|$(cm_q "select has_function_privilege('service_role','prepare_commerce_refund_v1(text,uuid,uuid,integer,text,text,text,uuid)','EXECUTE');")|$(cm_q "select has_function_privilege('authenticated','prepare_commerce_refund_v1(text,uuid,uuid,integer,text,text,text,uuid)','EXECUTE');")"

cm_q "update commerce_settings set refunds_enabled=false;" >/dev/null
