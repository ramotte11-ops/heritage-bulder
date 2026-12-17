# Chef 15, B3 — the SQL Editor block that the deployed runtime generates
# (lib/owner/deletion-register-requalification.ts), run against the real
# migrations. Sourced by test-local.sh. The copy `heritage_register_requalify`
# was taken right after deletion-register-fixture.sql: epoch 9b1df332…,
# qualified with repeat('a',64), rank 0, no operation.

echo "== Chef 15 B3: native requalification block (guards, official qualify, idempotence) =="
RQ_DB="$PSQL -d heritage_register_requalify"
RQ_EPOCH="9b1df332-5e14-4bf1-8c30-2a9619af9905"
RQ_NODE="${COMMERCE_E2E_NODE:-node}"
RQ_A="$(printf 'a%.0s' $(seq 64))"
RQ_B="$(printf 'b%.0s' $(seq 64))"
RQ_C="$(printf 'c%.0s' $(seq 64))"
RQ_ZERO="$(printf '0%.0s' $(seq 64))"

rq_block() { # historical native rank head
  "$RQ_NODE" --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types --input-type=module -e "
    const { requalificationBlock } = await import('$REPO_ROOT/lib/owner/deletion-register-requalification.ts');
    process.stdout.write(requalificationBlock({ epoch: '$RQ_EPOCH', historical: '$1', native: '$2', rank: $3, head: '$4' }));"
}
rq_check() {
  if [ "$2" = "$3" ]; then echo "  [PASS] $1"; PASS=$((PASS + 1)); else echo "  [FAIL] $1 (expected $2, got $3)"; FAIL=$((FAIL + 1)); fi
}
rq_digest() { $RQ_DB -t -A -c "select configuration_digest from public.memorial_deletion_register where singleton"; }
rq_refused() { # description historical native rank head
  if rq_block "$2" "$3" "$4" "$5" | $RQ_DB -t -A >/dev/null 2>"$PGDATA_DIR/rq_error"; then
    rq_check "$1: refused" "refused" "accepted"
  else
    rq_check "$1: refused with a STOP" "1" "$(grep -c 'STOP —' "$PGDATA_DIR/rq_error")"
  fi
  rq_check "$1: digest unchanged" "$RQ_A" "$(rq_digest)"
}

rq_check "starting point: historical digest qualified" "$RQ_A" "$(rq_digest)"
rq_refused "historical digest not reproduced" "$RQ_C" "$RQ_B" 0 "$RQ_ZERO"
rq_refused "register moved since the reading" "$RQ_A" "$RQ_B" 1 "$RQ_ZERO"
$RQ_DB -c "update public.memorial_deletion_register set frozen=true where singleton" >/dev/null
rq_refused "frozen register" "$RQ_A" "$RQ_B" 0 "$RQ_ZERO"
$RQ_DB -c "update public.memorial_deletion_register set frozen=false where singleton" >/dev/null

rq_check "nominal: official qualification under guards" \
  "OK — B3 : registre requalifié en accès natif (rang 0)" "$(rq_block "$RQ_A" "$RQ_B" 0 "$RQ_ZERO" | $RQ_DB -t -A 2>/dev/null)"
rq_check "nominal: native digest recorded" "$RQ_B" "$(rq_digest)"
rq_check "nominal: the runtime's native digest is now qualified" "true" \
  "$($RQ_DB -t -A -c "select public.read_memorial_deletion_register_status_v1('$RQ_EPOCH','$RQ_B')->>'qualified'")"
rq_check "nominal: the historical digest no longer is" "false" \
  "$($RQ_DB -t -A -c "select public.read_memorial_deletion_register_status_v1('$RQ_EPOCH','$RQ_A')->>'qualified'")"
rq_check "replayed block: idempotent, no second write" \
  "OK — B3 : registre requalifié en accès natif (rang 0)" "$(rq_block "$RQ_A" "$RQ_B" 0 "$RQ_ZERO" | $RQ_DB -t -A 2>/dev/null)"

# A pending closure: back to the historical digest, prepare one family closure.
$RQ_DB -t -A -c "select public.qualify_memorial_deletion_register_v1('$RQ_EPOCH','$RQ_A')" >/dev/null
$RQ_DB >/dev/null <<SQL
do \$test\$
declare
  subject uuid := gen_random_uuid();
  owner_id uuid;
  memorial uuid;
  intent uuid;
begin
  insert into public.owners(auth_user_id,email) values(subject,'chef15-b3-requalify@example.test') returning id into owner_id;
  select memorial_id into memorial from public.begin_guest_draft_transfer_v1(owner_id,gen_random_uuid()::text,0,'light','fr');
  intent := (public.owner_memorial_deletion_v1(memorial,owner_id,subject,'open','draft')->>'intent')::uuid;
  assert public.prepare_memorial_deletion_v2(memorial,owner_id,subject,'draft',intent,null,
    '$RQ_EPOCH',repeat('a',64))->>'outcome'='pending';
end;
\$test\$;
SQL
rq_refused "pending closure" "$RQ_A" "$RQ_B" 0 "$RQ_ZERO"

$PSQL -d postgres -c "drop database heritage_register_requalify;" >/dev/null
