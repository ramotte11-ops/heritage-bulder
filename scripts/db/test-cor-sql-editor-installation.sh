#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — COR-02/07-R (Chef 15) : essai local de l'installation
# groupée « SQL Editor » des deux migrations COR-02/07, sur une base qui a déjà
# la musique.
#
# PostgreSQL local jetable, sans réseau ni projet Supabase. Chaque fichier est
# envoyé en UNE requête, comme le fait l'éditeur. Le point de départ est l'état du
# dépôt juste avant COR-02 : 106 versions au 1er janvier 2027, 108 si INFLUENCE-01
# est intégrée avant. Prouve : fichiers à jour ; refus sans aucune écriture ;
# installation en un seul envoi ; schéma et droits identiques à psql -f ; hommages,
# brouillons, copies publiées, chanson et déclaration intacts ; nouvel import
# musical accepté ; retours arrière exacts, chansons gardées ; réinstallation.
#
# Usage : bash scripts/db/test-cor-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-corsqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-cor-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INST="$ROOT/supabase/installation/cor-sql-editor"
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
FIRST=20270102090000
LAST=20270102100000
before() { for f in "$MIG"/*.sql; do [[ "$(basename "$f")" < "$FIRST" ]] && echo "$f"; done; true; }
N0=$(before | wc -l); V0=$(basename "$(before | tail -1)" | cut -c1-14); N1=$((N0 + 2))

echo "== 0. Fichiers générés et base au niveau attendu ($N0 versions, dernière $V0)"
check "build-sql-editor-installation.py --check" "0" "$(python3 -I "$ROOT/scripts/db/build-sql-editor-installation.py" --lot cor --check >/dev/null 2>&1; echo $?)"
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
# Existant : une famille, un brouillon, une photographie, une chanson rangée et déclarée.
$P -d base >/dev/null <<'SQL'
do $$ declare o uuid; m uuid; h uuid := gen_random_uuid(); s uuid; a uuid := gen_random_uuid(); begin
  insert into owners (email, auth_user_id) values ('essai-cor@heritage.test', a) returning id into o;
  select memorial_id into m from create_free_memorial_v1(o, 'intemporel', 'light');
  insert into media (id, memorial_id, owner_id, storage_path, media_type, purpose, status, mime_type, size_bytes)
    values (h, m, o, m || '/' || h || '/original.webp', 'photo', 'hero', 'ready', 'image/webp', 100);
  s := (begin_memorial_music_v1(m, o, repeat('a', 64), 2879000, 179000, 'Essai') ->> 'id')::uuid;
  perform complete_memorial_music_v1(s, m, o, a, '2027-01', 'fr');
  update memorial_drafts set content = content || jsonb_build_object('music', jsonb_build_object('trackId', s), 'personWords', jsonb_build_object('text', repeat('é', 1500))) where memorial_id = m;
end $$;
SQL
DATA="select md5(string_agg(t::text, ',' order by t::text)) || '|' || count(*) from (select to_jsonb(x) t from owners x union all select to_jsonb(x) from memorials x
  union all select to_jsonb(x) from memorial_drafts x union all select to_jsonb(x) from memorial_published_snapshots x union all select to_jsonb(x) from media x
  union all select to_jsonb(x) from memorial_music x union all select to_jsonb(x) from memorial_music_declarations x union all select to_jsonb(x) from memorial_music_limits x) d;"
clone() { $P -d postgres -c "create database $1 template $2;"; }
run()   { $P -d "$1" -c "$(cat "$2")" 2>&1 || true; }
rows()  { $P -d "$1" -t -A -F'|' -c "$(cat "$2")" 2>&1 || true; }
# Une erreur SQL ne passe jamais pour un succès.
echec() { grep -cE 'ECHEC|ERROR' <<<"$(rows "$1" "$2")" || true; }
q()     { $P -d "$1" -t -A -v VERBOSITY=sqlstate -c "$2" 2>&1 || true; }
hist()  { q "$1" "select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;"; }
data()  { q "$1" "$DATA"; }
schema(){ "$PGB/pg_dump" -h "$SOCK" -U postgres -s --exclude-schema=supabase_migrations "$1" | grep -v -E '^\\(un)?restrict ' ; }
bucket(){ q "$1" "select file_size_limit || '|' || array_to_string(allowed_mime_types, ',') from storage.buckets where id = 'memorial-media';"; }
F() { ls "$INST"/$1; }
D0="$(data base)"; B0="$(bucket base)"
check "existant : rangement à 15 Mio, chanson acceptée, rangée et citée par le brouillon" "15728640|image/jpeg,image/png,image/webp,audio/mpeg|1" \
  "$B0|$(q base "select count(*) from memorial_drafts d join memorial_music t on t.id = memorial_content_music_v1(d.content) and t.status = 'ready'")"

echo "== 1. Refus, sans aucune écriture"
clone ed base; S0="$(schema ed)"
unchanged() { echo "$([ "$(schema ed)" = "$S0" ] && echo same || echo DIFF)|$(hist ed)|$(data ed)|$(bucket ed)"; }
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
q regle "update storage.buckets set file_size_limit = 1000000 where id = 'memorial-media';" >/dev/null
check "rangement réglé autrement que prévu : STOP au contrôle d'avant, rien d'installé" "1|$N0|$V0|1000000" \
  "$(run regle "$(F '01_*')" | grep -c "STOP \[$FIRST\] : contrôle d'avant" || true)|$(hist regle)|$(bucket regle | cut -d'|' -f1)"
check "rien n'a changé après les refus" "same|$N0|$V0|$D0|$B0" "$(unchanged)"

echo "== 2. Installation en un seul envoi, musique déjà en place"
check "installation groupée : 2 lignes OK" "2" "$(run ed "$(F '01_*')" | grep -c 'OK — étape ./2 installée' || true)"
check "relancée : STOP déjà installée" "1" "$(run ed "$(F '01_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "historique final" "$N1|$LAST" "$(hist ed)"
check "99_etat_apres et 02_lecture_recette : aucun ECHEC ; hommages, brouillon, photographie, chanson et déclaration intacts" "0|0|$D0" \
  "$(echec ed "$(F '99_*')")|$(echec ed "$(F '02_*')")|$(data ed)"
check "rangement : 5 Mio, MP3 toujours accepté" "5242880|image/jpeg,image/png,image/webp,audio/mpeg" "$(bucket ed)"
clone ref base
for v in $FIRST $LAST; do $P -d ref -f "$(ls "$MIG"/${v}_*.sql)" >/dev/null 2>&1; done
check "schéma et DROITS identiques à psql -f" "identique" "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"
clone usage ed
check "une nouvelle chanson s'importe, se déclare et se garde" "t|1" \
  "$(q usage "set role service_role; select complete_memorial_music_v1((begin_memorial_music_v1(m.id, m.owner_id, repeat('b', 64), 2879000, 179000, 'Suite') ->> 'id')::uuid, m.id, m.owner_id, gen_random_uuid(), '2027-01', 'fr') from memorials m;")|$(q usage "update memorial_drafts d set content = jsonb_set(content, '{music,trackId}', to_jsonb(t.id::text)) from memorial_music t where t.content_sha256 = repeat('b', 64); select count(*) from memorial_drafts d join memorial_music t on t.id = memorial_content_music_v1(d.content) where t.content_sha256 = repeat('b', 64);")"

echo "== 3. Retours arrière et réinstallation"
check "R1 avant R2 : STOP" "1" "$(run ed "$(F 'R1_*')" | grep -c 'migration plus récente' || true)"
for n in 2 1; do check "R$n : verdict OK, chansons gardées" "1|1" "$(run ed "$(F "R${n}_*")" | grep -c "OK — retour arrière $n/2" || true)|$(q ed "select count(*) from memorial_music where status = 'ready'")"; done
check "retour au niveau d'origine : schéma, droits, données et rangement identiques" "same|$N0|$V0|$D0|$B0" "$(unchanged)"
check "réinstallation : 2 OK, schéma identique, données intactes" "2|$N1|$LAST|identique|$D0" \
  "$(run ed "$(F '01_*')" | grep -c 'OK — étape' || true)|$(hist ed)|$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)|$(data ed)"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
