#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — Finalisation S2 (Chef 10) : essai local de l'installation
# « SQL Editor » de 20261226090000 et de la SÉQUENCE COMPLÈTE de mise en service.
#
# PostgreSQL local jetable, sans réseau ni projet Supabase. Chaque fichier est
# envoyé en UNE requête, comme le fait l'éditeur. Prouve : fichiers à jour ;
# refus (ordre, double application, texte altéré) ; installation 92 -> 96 (lot
# v1) puis 97 ; schéma et droits identiques à psql -f ; données existantes
# intactes ; clés utilisables après ; retour arrière complet, réinstallation.
#
# Usage : bash scripts/db/test-s2f-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-s2fsqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-s2f-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
V1="$ROOT/supabase/installation/v1-sql-editor"
INST="$ROOT/supabase/installation/s2-final-sql-editor"
MIG="$ROOT/supabase/migrations"
VER="$ROOT/supabase/verifications"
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
FIRST=20261225090000
STEPS="20261225090000 20261225100000 20261225110000 20261225120000 20261226090000"

echo "== 0. Fichiers générés et base au niveau attendu (92 versions)"
check "build-sql-editor-installation.py --check" "0" "$(python3 -I "$ROOT/scripts/db/build-sql-editor-installation.py" --check >/dev/null 2>&1; echo $?)"
"$PGB/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"$PGB/pg_ctl" -D "$WORK/data" -o "-c listen_addresses='' -k $SOCK" -l "$WORK/log" -w start >/dev/null
P="psql -h $SOCK -U postgres -X -q -v ON_ERROR_STOP=1"
awk '/== Creating Supabase stand-ins/{f=1; next} f && /<<.SQL.$/{g=1; next} g && /^SQL$/{exit} g{print}' \
  "$ROOT/scripts/db/test-local.sh" > "$WORK/standins.sql"
$P -d postgres -c "create database base92;"
$P -d base92 -f "$WORK/standins.sql" >/dev/null
for f in "$MIG"/*.sql; do
  [[ "$(basename "$f")" < "$FIRST" ]] || continue
  $P -d base92 -f "$f" >/dev/null 2>&1
done
$P -d base92 -c "create schema supabase_migrations;
  create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text,
    created_by text, idempotency_key text unique, rollback text[]);"
for f in "$MIG"/*.sql; do
  b="$(basename "$f" .sql)"; [[ "$b" < "$FIRST" ]] || continue
  $P -d base92 -c "insert into supabase_migrations.schema_migrations (version, name) values ('${b:0:14}', '${b:15}');"
done
# Existant : une clé disponible, un droit sans clé, une clé utilisée par le journal (hommage créé).
$P -d base92 >/dev/null <<'SQL'
do $$ declare o uuid; k uuid; begin
  insert into owners (email, auth_user_id) values ('essai-v1@heritage.test', gen_random_uuid()) returning id into o;
  insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct', 'intemporel', repeat('b', 64));
  insert into entitlements (access_level, source, offer_id) values ('complet', 'direct', 'intemporel');
  insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct', 'intemporel', repeat('c', 64)) returning id into k;
  perform consume_activation_key_v2(gen_random_uuid(), k, repeat('c', 64), o, 'activate', gen_random_uuid(), 'person', 'intemporel', 'light', null, null);
end $$;
SQL
DATA="select md5(string_agg(t::text, ',' order by t::text)) || '|' || count(*) from (select to_jsonb(x) t from entitlements x union all select to_jsonb(x) from memorials x
  union all select to_jsonb(x) from memorial_drafts x union all select to_jsonb(x) from memorial_access_events x union all select to_jsonb(x) from heritage_hh1.consumptions x
  union all select to_jsonb(x) from heritage_hh1.rights x union all select to_jsonb(x) from heritage_hh1.gate x) d;"

clone() { $P -d postgres -c "create database $1 template $2;"; }
run()   { $P -d "$1" -c "$(cat "$2")" 2>&1 || true; }
rows()  { $P -d "$1" -t -A -F'|' -c "$(cat "$2")" 2>&1 || true; }
# « OK sinon ECHEC ou erreur SQL » : une erreur ne passe jamais pour un succès.
state() { local o; o="$(rows "$1" "$2")"; echo "$(grep -c '|OK$' <<<"$o" || true)|$(grep -cE 'ECHEC|ERROR' <<<"$o" || true)"; }
hist()  { $P -d "$1" -t -A -c "select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;"; }
data()  { $P -d "$1" -t -A -c "$DATA"; }
schema(){ "$PGB/pg_dump" -h "$SOCK" -U postgres -s --exclude-schema=supabase_migrations "$1" | grep -v -E '^\\(un)?restrict ' ; }
F() { ls "$INST"/$1; }
W() { ls "$V1"/$1; }
D0="$(data base92)"
check "l'existant comprend une clé utilisée par le journal et son hommage" "1" "$($P -d base92 -t -A -c "select count(*) from entitlements e join memorials m on m.entitlement_id = e.id where e.status = 'redeemed' and e.consumption_operation_id is not null")"

echo "== 1. Lot V1 d'abord : la garde refuse de passer avant"
clone ed base92; S0="$(schema ed)"
check "garde avant le lot V1 : STOP ordre" "1" "$(run ed "$(F '01_*')" | grep -c 'ordre non respecté' || true)"
for n in 1 2 3 4; do check "V1 étape $n : verdict OK" "1" "$(run ed "$(W "0${n}_*")" | grep -c "OK — étape $n/4" || true)"; done
check "V1 : contrôles d'après sans ECHEC" "0|9|0" "$(state ed "$(W '99_*')" | cut -d'|' -f2)|$(state ed "$VER/chef12_gifts_postflight.sql")"
S96="$(schema ed)"

echo "== 2. Garde de restauration"
check "00_etat_avant : aucun ECHEC" "0" "$(state ed "$(F '00_*')" | cut -d'|' -f2)"
check "préflight S2 final : 4 OK" "4|0" "$(state ed "$VER/chef10_s2_final_preflight.sql")"
python3 -I - "$(F '01_*')" "$WORK/altere.sql" <<'PY'
import re, sys
lines = open(sys.argv[1], encoding="utf-8").read().split("\n")
i = [n for n, l in enumerate(lines) if re.fullmatch(r"[A-Za-z0-9+/=]{76}", l)][3]
lines[i] = lines[i][:10] + ("A" if lines[i][10] != "A" else "B") + lines[i][11:]
open(sys.argv[2], "w", encoding="utf-8", newline="").write("\n".join(lines))
PY
check "texte altéré : STOP" "1" "$(run ed "$WORK/altere.sql" | grep -c 'STOP \[20261226090000\] : texte' || true)"
check "rien n'a changé après les refus" "same|96|20261225120000" "$([ "$(schema ed)" = "$S96" ] && echo same || echo DIFF)|$(hist ed)"
check "installation : verdict OK" "1" "$(run ed "$(F '01_*')" | grep -c "OK — étape 1/1" || true)"
check "relancée : STOP déjà installée" "1" "$(run ed "$(F '01_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "historique final" "97|20261226090000" "$(hist ed)"
check "99_etat_apres : aucun ECHEC" "0" "$(state ed "$(F '99_*')" | cut -d'|' -f2)"
check "postflight S2 final : 6 OK" "6|0" "$(state ed "$VER/chef10_s2_final_postflight.sql")"
check "postflight cadeaux toujours : 9 OK" "9|0" "$(state ed "$VER/chef12_gifts_postflight.sql")"
check "qualification S2 : 5 OK ; croisée R-2 : 10 OK" "5|0|10|0" "$(state ed "$VER/chef14_s2_qualification.sql")|$(state ed "$VER/chef10_r2_qualification_croisee.sql")"
check "données existantes intactes" "$D0" "$(data ed)"
clone ref base92
for v in $STEPS; do $P -d ref -f "$(ls "$MIG"/${v}_*.sql)" >/dev/null 2>&1; done
check "schéma et DROITS identiques à psql -f" "identique" "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"
clone usage ed
check "le serveur utilise une clé, et un incident non prouvé est refusé" "consumed|HH423" "$($P -d usage -t -A -v VERBOSITY=sqlstate -c "
  create temp view v as select (select id from owners limit 1) o, (select id from entitlements where activation_key_hash = repeat('b', 64)) k; grant select on v to service_role; set role service_role;
  select consume_activation_key_v2(gen_random_uuid(), k, repeat('b', 64), o, 'activate', gen_random_uuid(), 'person', 'intemporel', 'light', null, null)->>'kind' from v;")|$($P -d usage -t -A -v VERBOSITY=sqlstate -c "set role service_role; select replay_premium_grant_v1(gen_random_uuid(), gen_random_uuid(), 'admin', 'x', now(), gen_random_uuid());" 2>&1 | grep -o HH423)"
echo "  Anciens postflights, lignes en ECHEC attendues (docs/administration-v1.md §3.1) :"
rows ed "$VER/chef14_s2_postflight.sql" | grep '|ECHEC$' | cut -d'|' -f1,2 | cut -c1-110 | sed 's/^/    /'

echo "== 3. Retour arrière et réinstallation"
check "R4 du lot V1 avant R1 : STOP" "1" "$(run ed "$(W 'R4_*')" | grep -c 'migration plus récente' || true)"
check "R1 : verdict OK" "1" "$(run ed "$(F 'R1_*')" | grep -c "OK — retour arrière 1/1" || true)"
check "retour exact à 96 versions" "same|96|20261225120000|$D0" "$([ "$(schema ed)" = "$S96" ] && echo same || echo DIFF)|$(hist ed)|$(data ed)"
for n in 4 3 2 1; do run ed "$(W "R${n}_*")" >/dev/null; done
check "retour exact à 92 versions" "same|92|20261221120000|$D0" "$([ "$(schema ed)" = "$S0" ] && echo same || echo DIFF)|$(hist ed)|$(data ed)"
for n in 1 2 3 4; do run ed "$(W "0${n}_*")" >/dev/null; done; run ed "$(F '01_*')" >/dev/null
check "réinstallation" "97|20261226090000|identique" "$(hist ed)|$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
