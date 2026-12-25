#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — Administration V1 (Chef 12) : essai local de l'installation
# « SQL Editor » des migrations 20261225090000 à 20261225120000.
#
# PostgreSQL local jetable, sans réseau ni projet Supabase. Chaque fichier est
# envoyé en UNE requête, comme le fait l'éditeur. Prouve : fichiers à jour ;
# refus (ordre, double application, texte altéré) ; installation 92 -> 96 ;
# schéma et droits identiques à psql -f ; données existantes intactes ; retour
# arrière R4 à R1 vers le schéma d'origine, puis réinstallation.
#
# Usage : bash scripts/db/test-v1-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-v1sqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-v1-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INST="$ROOT/supabase/installation/v1-sql-editor"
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
STEPS="20261225090000 20261225100000 20261225110000 20261225120000"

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
D0="$(data base92)"
check "l'existant comprend une clé utilisée par le journal et son hommage" "1" "$($P -d base92 -t -A -c "select count(*) from entitlements e join memorials m on m.entitlement_id = e.id where e.status = 'redeemed' and e.consumption_operation_id is not null")"

echo "== 1. Avant, et refus"
clone ed base92; S0="$(schema ed)"
check "historique de départ" "92|20261221120000" "$(hist ed)"
check "00_etat_avant : aucun ECHEC" "0" "$(state ed "$(F '00_*')" | cut -d'|' -f2)"
check "00b_test_transport : 4 OK" "4" "$(rows ed "$(F '00b_*')" | grep -c '|OK$' || true)"
check "préflight cadeaux : 6 OK" "6|0" "$(state ed "$VER/chef12_gifts_preflight.sql")"
python3 -I - "$(F '01_*')" "$WORK/altere.sql" <<'PY'
import re, sys
lines = open(sys.argv[1], encoding="utf-8").read().split("\n")
i = [n for n, l in enumerate(lines) if re.fullmatch(r"[A-Za-z0-9+/=]{76}", l)][3]
lines[i] = lines[i][:10] + ("A" if lines[i][10] != "A" else "B") + lines[i][11:]
open(sys.argv[2], "w", encoding="utf-8", newline="").write("\n".join(lines))
PY
check "texte altéré : STOP" "1" "$(run ed "$WORK/altere.sql" | grep -c 'STOP \[20261225090000\] : texte' || true)"
for n in 2 3 4; do check "étape $n en premier : STOP ordre" "1" "$(run ed "$(F "0${n}_*")" | grep -c 'ordre non respecté' || true)"; done
check "rien n'a changé après les refus" "same|92|20261221120000" "$([ "$(schema ed)" = "$S0" ] && echo same || echo DIFF)|$(hist ed)"

echo "== 2. Installation"
for n in 1 2 3 4; do check "étape $n : verdict OK" "1" "$(run ed "$(F "0${n}_*")" | grep -c "OK — étape $n/4" || true)"; done
check "étape 4 relancée : STOP déjà installée" "1" "$(run ed "$(F '04_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "historique final" "96|20261225120000" "$(hist ed)"
check "99_etat_apres : aucun ECHEC" "0" "$(state ed "$(F '99_*')" | cut -d'|' -f2)"
check "postflight cadeaux : 9 OK" "9|0" "$(state ed "$VER/chef12_gifts_postflight.sql")"
check "qualification S2 : 5 OK" "5|0" "$(state ed "$VER/chef14_s2_qualification.sql")"
check "qualification croisée R-2 : 10 OK" "10|0" "$(state ed "$VER/chef10_r2_qualification_croisee.sql")"
check "données existantes intactes" "$D0" "$(data ed)"
clone ref base92
for v in $STEPS; do $P -d ref -f "$(ls "$MIG"/${v}_*.sql)" >/dev/null 2>&1; done
check "schéma et DROITS identiques à psql -f" "identique" "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"

echo "== 3. Retour arrière et réinstallation"
check "R1 avant R4 : STOP" "1" "$(run ed "$(F 'R1_*')" | grep -c 'migration plus récente' || true)"
for n in 4 3 2 1; do check "R$n : verdict OK" "1" "$(run ed "$(F "R${n}_*")" | grep -c "OK — retour arrière $n/4" || true)"; done
check "retour exact : schéma, historique, données" "same|92|20261221120000|$D0" "$([ "$(schema ed)" = "$S0" ] && echo same || echo DIFF)|$(hist ed)|$(data ed)"
for n in 1 2 3 4; do run ed "$(F "0${n}_*")" >/dev/null; done
check "réinstallation" "96|20261225120000|identique" "$(hist ed)|$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
