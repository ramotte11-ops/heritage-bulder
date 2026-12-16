#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — Chef 14, 14-T2 : essai local de l'installation « SQL
# Editor » de la conversion Premium commune (20261216090000).
#
# Rejoue, sur un PostgreSQL local jetable (aucun Docker, aucun réseau, aucun
# projet Supabase), exactement ce que fera la PO dans le SQL Editor : chaque
# fichier de supabase/installation/t2-sql-editor/ est envoyé en UNE seule
# requête (psql -c), comme le fait l'éditeur.
#
# Prouve :
#   1. que les fichiers générés sont à jour (build --check) ;
#   2. l'état « avant » et le préflight sur une base au niveau attendu de la
#      production (89 versions, dernière 13-L2), avec des hommages existants ;
#   3. les refus : ordre, double application, texte altéré, objet déjà présent ;
#   4. l'étape 1, puis le postflight et l'état « après » ;
#   5. que le schéma obtenu (tables, fonctions, contraintes, DROITS) est
#      IDENTIQUE à une application classique du fichier ;
#   6. que les hommages existants et leurs copies publiées sont intacts ;
#   7. le retour arrière (dont ses refus : clé consommée, hommage gardé privé F1), le
#      retour au schéma initial et la réinstallation.
#
# Usage : bash scripts/db/test-t2-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-t2sqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-t2-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INST="$ROOT/supabase/installation/t2-sql-editor"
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
FIRST=20261216090000

echo "== 0. Fichiers générés à jour"
check "build-sql-editor-installation.py --check (lots m8, vid et t2)" "0" "$(python3 -I "$ROOT/scripts/db/build-sql-editor-installation.py" --check >/dev/null 2>&1; echo $?)"

"$PGB/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"$PGB/pg_ctl" -D "$WORK/data" -o "-c listen_addresses='' -k $SOCK" -l "$WORK/log" -w start >/dev/null
P="psql -h $SOCK -U postgres -X -q -v ON_ERROR_STOP=1"
awk '/== Creating Supabase stand-ins/{f=1; next} f && /<<.SQL.$/{g=1; next} g && /^SQL$/{exit} g{print}' \
  "$ROOT/scripts/db/test-local.sh" > "$WORK/standins.sql"
$P -d postgres -c "create database base89;"
$P -d base89 -f "$WORK/standins.sql" >/dev/null
for f in "$MIG"/*.sql; do
  [[ "$(basename "$f")" < "$FIRST" ]] || continue
  $P -d base89 -f "$f" >/dev/null 2>&1
done
$P -d base89 -c "create schema supabase_migrations;
  create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text,
    created_by text, idempotency_key text unique, rollback text[]);"
for f in "$MIG"/*.sql; do
  b="$(basename "$f" .sql)"; [[ "$b" < "$FIRST" ]] || continue
  $P -d base89 -c "insert into supabase_migrations.schema_migrations (version, name) values ('${b:0:14}', '${b:15}');"
done
# Hommages existants : un hommage complet publié (copie publiée).
OWNER=$($P -d base89 -t -A -c "insert into owners (email, auth_user_id) values ('essai-t2@heritage.test', gen_random_uuid()) returning id;")
ENT=$($P -d base89 -t -A -c "insert into entitlements (access_level, source, offer_id) values ('complet','direct','intemporel') returning id;")
MEM=$($P -d base89 -t -A -c "insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, slug, status, first_published_at) values ('$OWNER','$ENT','person','announcement','intemporel','light','fr','essai-t2','published', now()) returning id;")
$P -d base89 -c "set session_replication_role = replica; insert into memorial_published_snapshots (memorial_id, content) values ('$MEM', '{\"hero\":{\"displayName\":\"Essai\"}}');" >/dev/null
DATA="select (select count(*) from memorials) || '|' || (select count(*) from memorial_published_snapshots) || '|' || (select md5(string_agg(content::text, ',' order by memorial_id)) from memorial_published_snapshots);"
D0=$($P -d base89 -t -A -c "$DATA")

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

echo "== 1. État avant installation et préflight"
clone ed base89
check "historique de départ : 89 versions, dernière 20261215090000" "89|20261215090000" "$(hist ed)"
check "00_etat_avant : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$(F '00_*')")"
check "00_etat_avant : aucun ECHEC" "0" "$(koc ed "$(F '00_*')")"
check "00b_test_transport : 1 migration OK" "1" "$(rows ed "$(F '00b_*')" | grep -c '|OK$' || true)"
check "préflight T2 : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$VER/chef14_t2_preflight.sql")"
check "préflight T2 : aucun ECHEC" "0" "$(koc ed "$VER/chef14_t2_preflight.sql")"
check "préflight T2 : 16 OK et 5 INFO" "16|5" "$(okc ed "$VER/chef14_t2_preflight.sql")|$(rows ed "$VER/chef14_t2_preflight.sql" | grep -c '|INFO$' || true)"
INFO0="$(rows ed "$VER/chef14_t2_preflight.sql" | grep '|INFO$' | cut -d'|' -f2,4)"

echo "== 1b. Production réelle : corps M1-A enregistré avec des fins de ligne CRLF"
# Constat du préflight sur le projet B : upgrade_memorial_access_v1 y porte le
# corps M1-A exact, enregistré avec CRLF (md5 brut 73b5377a…). Même texte,
# même comportement : le contrôle normalise les fins de ligne, et seulement elles.
M1A="public.upgrade_memorial_access_v1(uuid,uuid,text,text)"
clone crlf base89
$P -d crlf -c "do \$x\$ begin execute replace(pg_get_functiondef('$M1A'::regprocedure), E'\n', E'\r\n'); end \$x\$;" >/dev/null
# Le déclencheur C3 referme les droits de toute fonction redéfinie ; M1-A les
# rétablit lui-même (même ligne que 20261024180000).
$P -d crlf -c "grant execute on function $M1A to service_role;" >/dev/null
check "B simulé : md5 brut du corps = valeur constatée en production" "73b5377a147dfd4ef4cdc62b29c747f6" \
  "$($P -d crlf -t -A -c "select md5(prosrc) from pg_proc where oid = '$M1A'::regprocedure;")"
check "B simulé : droits d'exécution inchangés" \
  "$($P -d base89 -t -A -c "select proacl::text from pg_proc where oid = '$M1A'::regprocedure;")" \
  "$($P -d crlf -t -A -c "select proacl::text from pg_proc where oid = '$M1A'::regprocedure;")"
check "B simulé : préflight 16 OK, 5 INFO, aucun ECHEC" "16|5|0" \
  "$(okc crlf "$VER/chef14_t2_preflight.sql")|$(rows crlf "$VER/chef14_t2_preflight.sql" | grep -c '|INFO$' || true)|$(koc crlf "$VER/chef14_t2_preflight.sql")"
clone tamper crlf
$P -d tamper -c "do \$x\$ begin execute replace(pg_get_functiondef('$M1A'::regprocedure), 'already_complete', 'already_completE'); end \$x\$;" >/dev/null
check "corps réellement modifié (une lettre) : préflight ECHEC sur M1-A" "1" \
  "$(rows tamper "$VER/chef14_t2_preflight.sql" | grep -c 'upgrade_memorial_access_v1.*ECHEC$' || true)"
$P -d postgres -c "drop database tamper;"
check "B simulé : étape 1 OK, postflight 55 OK sans ECHEC, 99 sans ECHEC" "1|55|0|0" \
  "$(run crlf "$(F '01_*')" | grep -c 'OK — étape 1/1' || true)|$(okc crlf "$VER/chef14_t2_postflight.sql")|$(koc crlf "$VER/chef14_t2_postflight.sql")|$(koc crlf "$(F '99_*')")"
$P -d postgres -c "drop database crlf;"

echo "== 2. Refus avant la moindre écriture"
clone neg ed
S0="$(schema neg)"
alter_b64 "$(F '01_*')" "$WORK/altere.sql"
check "texte altéré au copier-coller : STOP" "1" "$(run neg "$WORK/altere.sql" | grep -m1 -c 'STOP \[20261216090000\] : texte' || true)"
$P -d neg -c "create table heritage_hh1.consumptions (x int);"
check "objet déjà présent sans historique : STOP" "1" "$(run neg "$(F '01_*')" | grep -c 'existe déjà' || true)"
$P -d neg -c "drop table heritage_hh1.consumptions;"
clone nol2 base89
$P -d nol2 -c "delete from supabase_migrations.schema_migrations where version = '20261215090000';"
check "13-L2 absent en production : préflight ECHEC et étape 1 STOP ordre" "1|1" \
  "$([ "$(koc nol2 "$VER/chef14_t2_preflight.sql")" -gt 0 ] && echo 1 || echo 0)|$(run nol2 "$(F '01_*')" | grep -m1 -c 'STOP \[20261216090000\] : ordre' || true)"
$P -d postgres -c "drop database nol2;"
check "rien n'a changé après les refus (schéma et historique)" "same|89|20261215090000" "$([ "$(schema neg)" = "$S0" ] && echo same || echo DIFF)|$(hist neg)"
$P -d postgres -c "drop database neg;"

echo "== 3. Installation"
check "étape 1 (14-T2) : verdict OK" "1" "$(run ed "$(F '01_*')" | grep -c 'OK — étape 1/1' || true)"
check "étape 1 relancée : STOP déjà installée" "1" "$(run ed "$(F '01_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "historique final : 90 versions, dernière 20261216090000" "90|20261216090000" "$(hist ed)"
check "postflight T2 : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$VER/chef14_t2_postflight.sql")"
check "postflight T2 : aucun ECHEC" "0" "$(koc ed "$VER/chef14_t2_postflight.sql")"
check "postflight T2 : 55 OK et 5 INFO" "55|5" "$(okc ed "$VER/chef14_t2_postflight.sql")|$(rows ed "$VER/chef14_t2_postflight.sql" | grep -c '|INFO$' || true)"
check "postflight T2 : INFO identiques au préflight (aucune donnée réécrite)" "$INFO0" "$(rows ed "$VER/chef14_t2_postflight.sql" | grep '|INFO$' | cut -d'|' -f2,4)"
check "99_etat_apres : s'exécute sans erreur SQL" "0" "$(sqlerr ed "$(F '99_*')")"
check "99_etat_apres : aucun ECHEC" "0" "$(koc ed "$(F '99_*')")"
check "hommages et copies publiées intacts (nombre et contenu)" "$D0" "$($P -d ed -t -A -c "$DATA")"

echo "== 4. Équivalence avec une application classique du fichier"
clone ref base89
$P -d ref -f "$(ls "$MIG"/${FIRST}_*.sql)" >/dev/null 2>&1
check "schéma, contraintes, fonctions et DROITS identiques à psql -f" "identique" \
  "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"

echo "== 5. Retour arrière"
clone rb ed
$P -d rb -c "set session_replication_role = replica;
  insert into heritage_hh1.consumptions (entitlement_id, memorial_id, owner_id, attempt_id, key_hash, managed, origin, key_expires_at, consumed_at)
  values ('$ENT', '$MEM', '$OWNER', gen_random_uuid(), repeat('a', 64), false, 'historical_unknown', null, now());" >/dev/null
check "R1 avec une clé consommée : refus, rien de modifié" "1|90" \
  "$(run rb "$(F 'R1_*')" | grep -m1 -c '14-T2 rollback refused' || true)|$($P -d rb -t -A -c "select count(*) from supabase_migrations.schema_migrations;")"
$P -d postgres -c "drop database rb;"
clone rb ed
$P -d rb -c "update memorials set conversion_kept_private_at = now() where id = '$MEM';" >/dev/null
check "R1 avec un hommage gardé privé (F1) : refus, rien de modifié" "1|90|1" \
  "$(run rb "$(F 'R1_*')" | grep -m1 -c 'kept private by its Premium conversion' || true)|$($P -d rb -t -A -c "select count(*) from supabase_migrations.schema_migrations;")|$($P -d rb -t -A -c "select count(*) from memorials where conversion_kept_private_at is not null;")"
$P -d postgres -c "drop database rb;"
clone rb ed
check "R1 sans consommation : verdict OK" "1" "$(run rb "$(F 'R1_*')" | grep -c 'OK — retour arrière 1/1' || true)"
check "après R1 : schéma identique à l'état initial" "identique" \
  "$(diff <(schema base89) <(schema rb) >/dev/null && echo identique || echo DIFFERENT)"
check "après R1 : historique revenu à 89, état « avant » et préflight sans ECHEC, données intactes" "89|20261215090000|0|0|$D0" \
  "$(hist rb)|$(koc rb "$(F '00_*')")|$(koc rb "$VER/chef14_t2_preflight.sql")|$($P -d rb -t -A -c "$DATA")"
check "réinstallation après retour arrière : verdict OK" "1" "$(run rb "$(F '01_*')" | grep -c 'OK — étape 1/1' || true)"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
