#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — S2 (intégration) : essai local de l'installation « SQL
# Editor » du journal Premium : S2-B (20261221090000, Chef 10) puis S2-R1
# (20261221120000, Chef 14).
#
# Rejoue, sur un PostgreSQL local jetable (aucun Docker, aucun réseau, aucun
# projet Supabase), exactement ce que fera la PO dans le SQL Editor : chaque
# fichier de supabase/installation/s2-sql-editor/ est envoyé en UNE seule
# requête (psql -c), comme le fait l'éditeur.
#
# Prouve :
#   1. que les fichiers générés sont à jour (build --check) ;
#   2. l'état « avant » et le préflight sur une base au niveau attendu de la
#      production (90 versions, dernière 14-T2), avec des données existantes
#      (hommage complet publié, clé consommée, attribution, consommation HH1) ;
#   3. les refus : ordre, double application, texte altéré, objet déjà présent,
#      corps de production divergent ;
#   4. les étapes 1 et 2, puis le postflight et l'état « après » ;
#   5. que le schéma obtenu (tables, fonctions, contraintes, DROITS) est
#      IDENTIQUE à une application classique des deux fichiers ;
#   6. que les données existantes sont intactes.
# Pas de bloc de retour arrière : le retour arrière S2 garde le schéma
# (docs/s2-journal-premium.md §6).
#
# Usage : bash scripts/db/test-s2-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-s2sqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-s2-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INST="$ROOT/supabase/installation/s2-sql-editor"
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
FIRST=20261221090000

echo "== 0. Fichiers générés à jour"
check "build-sql-editor-installation.py --check (lots m8, vid, t2 et s2)" "0" "$(python3 -I "$ROOT/scripts/db/build-sql-editor-installation.py" --check >/dev/null 2>&1; echo $?)"

"$PGB/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"$PGB/pg_ctl" -D "$WORK/data" -o "-c listen_addresses='' -k $SOCK" -l "$WORK/log" -w start >/dev/null
P="psql -h $SOCK -U postgres -X -q -v ON_ERROR_STOP=1"
awk '/== Creating Supabase stand-ins/{f=1; next} f && /<<.SQL.$/{g=1; next} g && /^SQL$/{exit} g{print}' \
  "$ROOT/scripts/db/test-local.sh" > "$WORK/standins.sql"
$P -d postgres -c "create database base90;"
$P -d base90 -f "$WORK/standins.sql" >/dev/null
for f in "$MIG"/*.sql; do
  [[ "$(basename "$f")" < "$FIRST" ]] || continue
  $P -d base90 -f "$f" >/dev/null 2>&1
done
$P -d base90 -c "create schema supabase_migrations;
  create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text,
    created_by text, idempotency_key text unique, rollback text[]);"
for f in "$MIG"/*.sql; do
  b="$(basename "$f" .sql)"; [[ "$b" < "$FIRST" ]] || continue
  $P -d base90 -c "insert into supabase_migrations.schema_migrations (version, name) values ('${b:0:14}', '${b:15}');"
done
# Hommages existants : un hommage complet publié (copie publiée).
OWNER=$($P -d base90 -t -A -c "insert into owners (email, auth_user_id) values ('essai-s2@heritage.test', gen_random_uuid()) returning id;")
ENT=$($P -d base90 -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet','direct','intemporel') returning id;")
MEM=$($P -d base90 -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$OWNER','$ENT','person','announcement','intemporel','light','fr','essai-s2','published', now()) returning id;")
$P -d base90 -c "set session_replication_role = replica; insert into memorial_published_snapshots (memorial_id, content) values ('$MEM', '{\"hero\":{\"displayName\":\"Essai\"}}');" >/dev/null
# Clé historique consommée, attribution Premium et consommation HH1 existantes.
KEY=$($P -d base90 -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet','direct','intemporel') returning id;")
$P -d base90 -c "set session_replication_role = replica;
  update entitlements set status = 'redeemed', redeemed_at = now(), owner_id = '$OWNER' where id = '$KEY';
  insert into heritage_hh1.consumptions (entitlement_id, memorial_id, owner_id, attempt_id, key_hash, managed, origin, key_expires_at, consumed_at)
  values ('$KEY', '$MEM', '$OWNER', gen_random_uuid(), repeat('a', 64), false, 'historical_unknown', null, now());" >/dev/null
DATA="select (select count(*) from memorials) || '|' || (select count(*) from memorial_published_snapshots) || '|' || (select md5(string_agg(content::text, ',' order by memorial_id)) from memorial_published_snapshots)
  || '|' || (select md5(string_agg(row(id, status, redeemed_at, owner_id)::text, ',' order by id)) from entitlements)
  || '|' || (select md5(string_agg(row(entitlement_id, memorial_id, consumed_at, managed)::text, ',' order by entitlement_id)) from heritage_hh1.consumptions)
  || '|' || (select md5(coalesce(string_agg(row(id, event, created_at)::text, ',' order by id), '')) from memorial_access_events)
  || '|' || (select md5(string_agg(row(id, access_level, first_published_at, complete_started_at, complete_until)::text, ',' order by id)) from memorials);"
D0=$($P -d base90 -t -A -c "$DATA")

clone() { $P -d postgres -c "create database $1 template $2;"; }
run()   { $P -d "$1" -c "$(cat "$2")" 2>&1 || true; }
rows()  { $P -d "$1" -t -A -F'|' -c "$(cat "$2")" 2>&1; }
okc()   { rows "$1" "$2" | grep -c '|OK$' || true; }
koc()   { rows "$1" "$2" | grep -c -E 'ECHEC|\|STOP' || true; }
# VID-10 (correctif) : une erreur SQL (ex. apostrophe non échappée) ne produit
# aucune ligne ECHEC ; elle doit faire échouer le banc à elle seule.
sqlerr(){ rows "$1" "$2" | grep -c -E '^(psql:|ERROR|ERREUR)|syntax error' || true; }
hist()  { $P -d "$1" -t -A -c "select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;"; }
schema(){ "$PGB/pg_dump" -h "$SOCK" -U postgres -s --exclude-schema=supabase_migrations "$1" | grep -v -E '^\\(un)?restrict ' ; }
F() { ls "$INST"/$1; }
alter_b64() {
  python3 -I - "$1" "$2" <<'PY'
import re, sys
src, dst = sys.argv[1:]
lines = open(src, encoding="utf-8").read().split("\n")
pay = [i for i, l in enumerate(lines) if re.fullmatch(r"[A-Za-z0-9+/=]{76}", l)]
i = pay[3]; l = lines[i]; lines[i] = l[:10] + ("A" if l[10] != "A" else "B") + l[11:]
open(dst, "w", encoding="utf-8", newline="").write("\n".join(lines))
PY
}

PRE="$VER/chef14_s2_preflight.sql"; POST="$VER/chef14_s2_postflight.sql"
echo "== 1. État avant installation et préflight"
clone ed base90
check "historique de départ : 90 versions, dernière 20261216090000" "90|20261216090000" "$(hist ed)"
check "00_etat_avant : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$(F '00_*')")"
check "00_etat_avant : aucun ECHEC" "0" "$(koc ed "$(F '00_*')")"
check "00b_test_transport : 2 migrations OK" "2" "$(rows ed "$(F '00b_*')" | grep -c '|OK$' || true)"
check "préflight S2 : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$PRE")"
check "préflight S2 : aucun ECHEC" "0" "$(koc ed "$PRE")"
check "préflight S2 : 12 OK et 4 INFO" "12|4" "$(okc ed "$PRE")|$(rows ed "$PRE" | grep -c '|INFO$' || true)"
INFO0="$(rows ed "$PRE" | grep '|INFO$' | cut -d'|' -f2,4)"

echo "== 1b. Corps de production enregistré en CRLF : accepté ; corps réellement divergent : ECHEC"
TERM="public.set_memorial_complete_term_v1()"
clone crlf base90
$P -d crlf -c "do \$x\$ begin execute replace(pg_get_functiondef('$TERM'::regprocedure), E'\n', E'\r\n'); end \$x\$;" >/dev/null
check "B simulé CRLF : préflight 12 OK, aucun ECHEC" "12|0" "$(okc crlf "$PRE")|$(koc crlf "$PRE")"
$P -d crlf -c "do \$x\$ begin execute replace(pg_get_functiondef('$TERM'::regprocedure), 'complete_until', 'complete_until ' ); end \$x\$;" >/dev/null
check "corps modifié : préflight ECHEC sur set_memorial_complete_term_v1" "1" \
  "$(rows crlf "$PRE" | grep -c 'set_memorial_complete_term_v1.*ECHEC$' || true)"
$P -d postgres -c "drop database crlf;"

echo "== 2. Refus avant la moindre écriture"
clone neg ed
S0="$(schema neg)"
alter_b64 "$(F '01_*')" "$WORK/altere.sql"
check "texte altéré au copier-coller : STOP" "1" "$(run neg "$WORK/altere.sql" | grep -m1 -c 'STOP \[20261221090000\] : texte' || true)"
check "étape 2 avant l'étape 1 : STOP ordre" "1" "$(run neg "$(F '02_*')" | grep -m1 -c 'STOP \[20261221120000\] : ordre' || true)"
$P -d neg -c "create function public.open_premium_journal_anomaly_v1(text, text, uuid) returns uuid language sql as 'select null::uuid';"
check "objet déjà présent sans historique : STOP" "1" "$(run neg "$(F '01_*')" | grep -c 'existe déjà' || true)"
$P -d neg -c "drop function public.open_premium_journal_anomaly_v1(text, text, uuid);"
clone not2 base90
$P -d not2 -c "delete from supabase_migrations.schema_migrations where version = '20261216090000';"
check "14-T2 absent en production : préflight ECHEC et étape 1 STOP ordre" "1|1" \
  "$([ "$(koc not2 "$PRE")" -gt 0 ] && echo 1 || echo 0)|$(run not2 "$(F '01_*')" | grep -m1 -c 'STOP \[20261221090000\] : ordre' || true)"
$P -d postgres -c "drop database not2;"
check "rien n'a changé après les refus (schéma et historique)" "same|90|20261216090000" "$([ "$(schema neg)" = "$S0" ] && echo same || echo DIFF)|$(hist neg)"
$P -d postgres -c "drop database neg;"

echo "== 3. Installation"
check "étape 1 (S2-B) : verdict OK" "1" "$(run ed "$(F '01_*')" | grep -c 'OK — étape 1/2' || true)"
check "étape 1 relancée : STOP déjà installée" "1" "$(run ed "$(F '01_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "étape 2 (S2-R1) : verdict OK" "1" "$(run ed "$(F '02_*')" | grep -c 'OK — étape 2/2' || true)"
check "historique final : 92 versions, dernière 20261221120000" "92|20261221120000" "$(hist ed)"
check "postflight S2 : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$POST")"
check "postflight S2 : aucun ECHEC" "0" "$(koc ed "$POST")"
check "postflight S2 : 36 OK et 4 INFO" "36|4" "$(okc ed "$POST")|$(rows ed "$POST" | grep -c '|INFO$' || true)"
check "postflight S2 : INFO identiques au préflight (aucune donnée réécrite)" "$INFO0" "$(rows ed "$POST" | grep '|INFO$' | cut -d'|' -f2,4)"
check "99_etat_apres : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$(F '99_*')")"
check "99_etat_apres : aucun ECHEC" "0" "$(koc ed "$(F '99_*')")"
check "données existantes intactes (hommages, copies, clés, consommations, événements, échéances)" "$D0" "$($P -d ed -t -A -c "$DATA")"

QUAL="$VER/chef14_s2_qualification.sql"
check "qualification S2 (lecture) : sans erreur SQL, 5 OK, aucun ECHEC, relevés présents" "0|5|0|1" \
  "$(sqlerr ed "$QUAL")|$(okc ed "$QUAL")|$(koc ed "$QUAL")|$([ "$(rows ed "$QUAL" | grep -c '|INFO$' || true)" -gt 0 ] && echo 1 || echo 0)"

echo "== 4. Équivalence avec une application classique des fichiers"
clone ref base90
for v in 20261221090000 20261221120000; do $P -d ref -f "$(ls "$MIG"/${v}_*.sql)" >/dev/null 2>&1; done
check "schéma, contraintes, fonctions et DROITS identiques à psql -f" "identique" \
  "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"
check "postflight S2 sur l'application classique (sans historique) : 35 OK, seul ECHEC l'historique" "35|1|1" \
  "$(okc ref "$POST")|$(koc ref "$POST")|$(rows ref "$POST" | grep -c '^A. historique.*ECHEC$' || true)"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
