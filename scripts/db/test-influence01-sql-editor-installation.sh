#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — INFLUENCE-01-R (Chef 10) : essai local de l'installation groupée
# « SQL Editor » des deux migrations du programme de partenariats.
#
# PostgreSQL local jetable, sans réseau ni projet Supabase. Chaque fichier est envoyé
# en UNE requête, comme le fait l'éditeur. Point de départ : l'état du dépôt juste
# avant INFLUENCE-01 (108 versions au 2 janvier 2027). Prouve : fichiers à jour ;
# refus sans aucune écriture ; installation en un seul envoi ; schéma et droits
# identiques à psql -f ; hommages, chanson, paiement et droit Premium existants
# intacts ; programme installé FERMÉ ; retours arrière exacts, refusés dès qu'une
# vente existe ; réinstallation.
#
# Usage : bash scripts/db/test-influence01-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-infsqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-influence01-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INST="$ROOT/supabase/installation/influence01-sql-editor"
MIG="$ROOT/supabase/migrations"
PGB="$(dirname "$(command -v initdb 2>/dev/null || true)")"
if [ -z "$PGB" ] || [ "$PGB" = "." ]; then PGB="$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)"; fi
WORK="$(mktemp -d)"; SOCK="$WORK/sock"; mkdir -p "$SOCK"
PASS=0; FAIL=0
cleanup() { "$PGB/pg_ctl" -D "$WORK/data" -m fast stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
check() {
  if [ "$2" = "$3" ]; then PASS=$((PASS + 1)); echo "  [PASS] $1"
  else FAIL=$((FAIL + 1)); echo "  [FAIL] $1"; echo "         attendu : $2"; echo "         constaté : $3"; fi
}
FIRST=20270103090000
LAST=20270103100000
before() { for f in "$MIG"/*.sql; do [[ "$(basename "$f")" < "$FIRST" ]] && echo "$f"; done; true; }
N0=$(before | wc -l); V0=$(basename "$(before | tail -1)" | cut -c1-14); N1=$((N0 + 2))

echo "== 0. Fichiers générés et base au niveau attendu ($N0 versions, dernière $V0)"
check "build-sql-editor-installation.py --check" "0" "$(python3 -I "$ROOT/scripts/db/build-sql-editor-installation.py" --lot inf --check >/dev/null 2>&1; echo $?)"
"$PGB/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"$PGB/pg_ctl" -D "$WORK/data" -o "-c listen_addresses='' -k $SOCK" -l "$WORK/log" -w start >/dev/null
P="psql -h $SOCK -U postgres -X -q -v ON_ERROR_STOP=1"
awk '/== Creating Supabase stand-ins/{f=1; next} f && /<<.SQL.$/{g=1; next} g && /^SQL$/{exit} g{print}' \
  "$ROOT/scripts/db/test-local.sh" > "$WORK/standins.sql"
$P -d postgres -c "create database base;"
$P -d base -f "$WORK/standins.sql" >/dev/null
$P -d base -c "create table if not exists auth.users (id uuid primary key);"
while read -r f; do $P -d base -f "$f" >/dev/null 2>&1; done < <(before)
$P -d base -c "create schema supabase_migrations;
  create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text,
    created_by text, idempotency_key text unique, rollback text[]);"
while read -r f; do
  b="$(basename "$f" .sql)"
  $P -d base -c "insert into supabase_migrations.schema_migrations (version, name) values ('${b:0:14}', '${b:15}');"
done < <(before)
# Existant : une famille, un brouillon avec chanson, et un hommage payé 119 € AVANT le programme.
$P -d base >/dev/null <<'SQL'
insert into commerce_settings (environment) values ('test') on conflict do nothing;
begin;
set local session_replication_role = replica;
insert into commerce_price_versions (environment, amount_cents, source, stripe_product_ref, stripe_price_ref, state, request_id, created_by, verification, verified_at, activated_by, activated_at)
  values ('test', 11900, 'adopt', 'prod_Essai', 'price_Essai', 'active', gen_random_uuid(), gen_random_uuid(), '{}', now(), gen_random_uuid(), now());
commit;
do $$ declare o uuid; m uuid; s uuid; a uuid := gen_random_uuid(); paid uuid; v record; r jsonb; ord commerce_orders%rowtype; begin
  insert into owners (email, auth_user_id) values ('essai-inf@heritage.test', a) returning id into o;
  perform record_owner_email_verification_v1(a, 'essai-inf@heritage.test', 'email_otp');
  select memorial_id into m from create_free_memorial_v1(o, 'intemporel', 'light');
  s := (begin_memorial_music_v1(m, o, repeat('a', 64), 2879000, 179000, 'Essai') ->> 'id')::uuid;
  perform complete_memorial_music_v1(s, m, o, a, '2027-01', 'fr');
  update memorial_drafts set content = content || jsonb_build_object('music', jsonb_build_object('trackId', s)) where memorial_id = m;
  insert into owners (email, auth_user_id) values ('essai-inf-paye@heritage.test', gen_random_uuid()) returning id into o;
  perform record_owner_email_verification_v1(auth_user_id, email, 'email_otp') from owners where id = o;
  select memorial_id into paid from create_free_memorial_v1(o, 'intemporel', 'light');
  select * into v from commerce_price_versions where environment = 'test' and state = 'active';
  r := begin_checkout_order_v2('test', o, paid, jsonb_build_object('version', v.version_key, 'amount_cents', 11900),
    jsonb_build_object('price_id', v.stripe_price_ref, 'product_id', v.stripe_product_ref, 'unit_amount', v.amount_cents, 'currency', 'eur', 'tax_behavior', 'inclusive', 'version', v.version_key),
    'https://heritage.test/ok', 'https://heritage.test/cancel', null, null);
  perform record_checkout_session_v1('test', x.id, 'cs_test_essai', 'https://checkout.stripe.com/c/pay/x', x.requested_expires_at) from commerce_orders x where x.id = (r->>'order_id')::uuid;
  select * into ord from commerce_orders where id = (r->>'order_id')::uuid;
  perform apply_checkout_session_v1('test', jsonb_build_object('id', 'cs_test_essai', 'livemode', false, 'mode', 'payment', 'status', 'complete',
    'payment_status', 'paid', 'client_reference_id', ord.id::text, 'metadata_order_id', ord.id::text, 'metadata_memorial_id', paid::text,
    'metadata_environment', 'test', 'currency', 'eur', 'line_count', 1, 'price_id', ord.price_ref, 'product_id', ord.product_ref, 'quantity', 1,
    'amount_subtotal', 11900, 'amount_discount', 0, 'amount_tax', 0, 'amount_total', 11900, 'payment_intent_id', 'pi_essai', 'discount_count', 0,
    'promotion_code_id', null, 'promotion_code_text', null, 'coupon_id', null, 'async_payment_failed', false), 'essai');
end $$;
SQL
DATA="select md5(string_agg(t::text, ',' order by t::text)) || '|' || count(*) from (select to_jsonb(x) t from owners x union all select to_jsonb(x) from memorials x
  union all select to_jsonb(x) from memorial_drafts x union all select to_jsonb(x) from entitlements x union all select to_jsonb(x) from memorial_access_events x
  union all select to_jsonb(x) from commerce_orders x union all select to_jsonb(x) from commerce_payments x union all select to_jsonb(x) from commerce_ledger_entries x
  union all select to_jsonb(x) from memorial_music x union all select to_jsonb(x) from memorial_music_declarations x) d;"
clone() { $P -d postgres -c "create database $1 template $2;"; }
# Par l'entrée standard (un argument de commande est limité à 128 Ko) et toujours en UNE requête :
# « \; » dit à psql de ne pas couper après l'instruction DO.
one()   { sed -E 's/^(\$heritage_(install|rollback)\$);$/\1\\;/' "$1"; }
run()   { one "$2" | $P -d "$1" 2>&1 || true; }
rows()  { one "$2" | $P -d "$1" -t -A -F'|' 2>&1 || true; }
# Une erreur SQL ne passe jamais pour un succès.
echec() { grep -cE 'ECHEC|ERROR' <<<"$(rows "$1" "$2")" || true; }
q()     { $P -d "$1" -t -A -v VERBOSITY=sqlstate -c "$2" 2>&1 || true; }
hist()  { q "$1" "select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;"; }
data()  { q "$1" "$DATA"; }
schema(){ "$PGB/pg_dump" -h "$SOCK" -U postgres -s --exclude-schema=supabase_migrations "$1" | grep -v -E '^\\(un)?restrict ' ; }
F() { ls "$INST"/$1; }
D0="$(data base)"
check "existant : une chanson rangée, un hommage payé 119 € et Premium" "1|1|11900|granted|complet" \
  "$(q base "select (select count(*) from memorial_music where status = 'ready') || '|' || count(*) || '|' || max(o.amount_collected) || '|' || max(o.grant_state) || '|' || max(m.access_level) from commerce_orders o join memorials m on m.id = o.memorial_id")"

echo "== 1. Refus, sans aucune écriture"
clone ed base; S0="$(schema ed)"
unchanged() { echo "$([ "$(schema ed)" = "$S0" ] && echo same || echo DIFF)|$(hist ed)|$(data ed)"; }
check "00_etat_avant : aucun ECHEC" "0" "$(echec ed "$(F '00_*')")"
python3 -I - "$(F '01_*')" "$WORK/altere.sql" <<'PY'
import re, sys
lines = open(sys.argv[1], encoding="utf-8").read().split("\n")
i = [n for n, l in enumerate(lines) if re.fullmatch(r"[A-Za-z0-9+/=]{76}", l)][-3]
lines[i] = lines[i][:10] + ("A" if lines[i][10] != "A" else "B") + lines[i][11:]
open(sys.argv[2], "w", encoding="utf-8", newline="").write("\n".join(lines))
PY
check "texte altéré au copier-coller : STOP" "1" "$(run ed "$WORK/altere.sql" | grep -c 'STOP \[texte 6\] : altéré' || true)"
q ed "delete from supabase_migrations.schema_migrations where version = '$V0';" >/dev/null
check "base au mauvais niveau : STOP" "1" "$(run ed "$(F '01_*')" | grep -c 'ordre non respecté' || true)"
q ed "insert into supabase_migrations.schema_migrations (version, name) values ('$V0', '$(basename "$(before | tail -1)" .sql | cut -c16-)');" >/dev/null
clone regle base
q regle "create table partners (id int);" >/dev/null
check "objet partenaire déjà présent : STOP au contrôle d'avant, rien d'installé" "1|$N0|$V0|0" \
  "$(run regle "$(F '01_*')" | grep -c "STOP \[$FIRST\] : contrôle d'avant" || true)|$(hist regle)|$(q regle "select count(*) from pg_proc where proname = 'begin_checkout_order_v3'")"
check "rien n'a changé après les refus" "same|$N0|$V0|$D0" "$(unchanged)"

check "00b_test_transport : les deux textes arrivent intacts, sans rien écrire" "2|same|$N0|$V0|$D0" "$(rows ed "$(F '00b_*')" | grep -c '|OK$' || true)|$(unchanged)"

echo "== 2. Installation en un seul envoi, musique et COR-02/07 déjà en place"
check "installation groupée : 2 lignes OK" "2" "$(run ed "$(F '01_*')" | grep -c 'OK — étape ./2 installée' || true)"
check "relancée : STOP déjà installée" "1" "$(run ed "$(F '01_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "historique final" "$N1|$LAST" "$(hist ed)"
check "99_etat_apres et 02_lecture_recette : aucun ECHEC ; hommages, chanson, paiement et droit intacts" "0|0|$D0" \
  "$(echec ed "$(F '99_*')")|$(echec ed "$(F '02_*')")|$(data ed)"
check "programme installé fermé : aucun partenaire, aucune confirmation fiscale, versements fermés, aucune vente reprise" "0|0|0|0" \
  "$(q ed "select (select count(*) from partners) || '|' || (select count(*) from partner_vat_regimes) || '|' || (select count(*) from partner_payout_clearances) || '|' || (select count(*) from partner_sales)")"
clone ref base
for v in $FIRST $LAST; do $P -d ref -f "$(ls "$MIG"/${v}_*.sql)" >/dev/null 2>&1; done
check "schéma et DROITS identiques à psql -f" "identique" "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"
clone usage ed
check "un départ de paiement sans code reste accepté après installation" "create|0" \
  "$(q usage "select (begin_checkout_order_v2('test', m.owner_id, m.id, jsonb_build_object('version', v.version_key, 'amount_cents', 11900), jsonb_build_object('price_id', v.stripe_price_ref, 'product_id', v.stripe_product_ref, 'unit_amount', v.amount_cents, 'currency', 'eur', 'tax_behavior', 'inclusive', 'version', v.version_key), 'https://heritage.test/ok', 'https://heritage.test/cancel', null, null)->>'outcome') from memorials m, commerce_price_versions v where m.access_level = 'avis' and v.environment = 'test' and v.state = 'active'")|$(q usage "select count(*) from partner_sales")"

echo "== 3. Retours arrière et réinstallation"
check "R1 avant R2 : STOP" "1" "$(run ed "$(F 'R1_*')" | grep -c 'migration plus récente' || true)"
for n in 2 1; do check "R$n : verdict OK, paiement gardé" "1|1" "$(run ed "$(F "R${n}_*")" | grep -c "OK — retour arrière $n/2" || true)|$(q ed "select count(*) from commerce_orders where grant_state = 'granted'")"; done
check "retour au niveau d'origine : schéma, droits, données identiques" "same|$N0|$V0|$D0" "$(unchanged)"
check "réinstallation : 2 OK, schéma identique, données intactes" "2|$N1|$LAST|identique|$D0" \
  "$(run ed "$(F '01_*')" | grep -c 'OK — étape' || true)|$(hist ed)|$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)|$(data ed)"

q ed "set session_replication_role = replica; insert into partners (display_name, contact_email, planned_code, planned_discount_basis_points, planned_commission_basis_points, created_by) values ('Essai', 'p@heritage.test', 'ESSAI', 1000, 2000, gen_random_uuid()); insert into partner_payouts (id, environment, partner_id, amount_cents, paid_on, reference, recorded_by) select gen_random_uuid(), 'test', id, 100, current_date, 'ESSAI', gen_random_uuid() from partners;" >/dev/null
check "raccordement retiré (R2), historique comptable jamais supprimé (R1 refusé)" "1|1|1" \
  "$(run ed "$(F 'R2_*')" | grep -c 'OK — retour arrière 2/2' || true)|$(run ed "$(F 'R1_*')" | grep -c 'ERROR:.*accounting history exists' || true)|$(q ed "select count(*) from partner_payouts")"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
