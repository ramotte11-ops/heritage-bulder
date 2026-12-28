#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — QG-QUAL-01 (Chef 14) : essai local de l'installation
# groupée « SQL Editor » des quatre migrations du Chef 13 (univers artistiques)
# et de celle du code de conflit (Chef 14).
#
# PostgreSQL local jetable, sans réseau ni projet Supabase. Chaque fichier est
# envoyé en UNE requête, comme le fait l'éditeur. Prouve : fichiers à jour ;
# refus sans aucune écriture (ordre, texte altéré, contrôle en échec au milieu,
# enregistrement en cours) ; installation 97 -> 102 en un seul envoi ; schéma et
# droits identiques à psql -f ; hommages, brouillons, copies publiées, droits,
# gestes existants intacts ; usage après installation ; retours arrière et leurs
# refus ; réinstallation.
#
# Usage : bash scripts/db/test-c13-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-c13sqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-c13-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INST="$ROOT/supabase/installation/c13-sql-editor"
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
FIRST=20261226120000
STEPS="20261226120000 20261226130000 20261226140000 20261227090000 20261228090000"

echo "== 0. Fichiers générés, empreintes et base au niveau attendu (97 versions)"
check "build-sql-editor-installation.py --check" "0" "$(python3 -I "$ROOT/scripts/db/build-sql-editor-installation.py" --check >/dev/null 2>&1; echo $?)"
# Empreintes reçues par la PO avec les missions 13-B, UX-H et QG-QUAL-01.
check "empreintes SHA-256 des cinq migrations" "b2c5fdd5249675817274a950807a2485b6d50d882a1a14ab9a50604ff6b588b4 5854a97c140ef6cf5ab8d8f201b31a7ea16bb6ccf69a581583c442ec385cf92e 9cdee91bd04cdc549aa884f55530d48b2c6822e2e7961ef05a4805c941684a2d 92edad7a60b38b18c4b9d616165b56b778d20674b6b068f080b53e192c18a97f aefb14853314705db28fd93e3a34e555f9f714ed4177252e428ae0e0ed0a7670" \
  "$(for v in $STEPS; do sha256sum "$MIG"/${v}_*.sql | cut -d' ' -f1; done | xargs)"
"$PGB/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"$PGB/pg_ctl" -D "$WORK/data" -o "-c listen_addresses='' -k $SOCK" -l "$WORK/log" -w start >/dev/null
P="psql -h $SOCK -U postgres -X -q -v ON_ERROR_STOP=1"
awk '/== Creating Supabase stand-ins/{f=1; next} f && /<<.SQL.$/{g=1; next} g && /^SQL$/{exit} g{print}' \
  "$ROOT/scripts/db/test-local.sh" > "$WORK/standins.sql"
$P -d postgres -c "create database base97;"
$P -d base97 -f "$WORK/standins.sql" >/dev/null
$P -d base97 -c "create table if not exists auth.users (id uuid primary key);"
for f in "$MIG"/*.sql; do
  [[ "$(basename "$f")" < "$FIRST" ]] || continue
  $P -d base97 -f "$f" >/dev/null 2>&1
done
$P -d base97 -c "create schema supabase_migrations;
  create table supabase_migrations.schema_migrations (version text primary key, statements text[], name text,
    created_by text, idempotency_key text unique, rollback text[]);"
for f in "$MIG"/*.sql; do
  b="$(basename "$f" .sql)"; [[ "$b" < "$FIRST" ]] || continue
  $P -d base97 -c "insert into supabase_migrations.schema_migrations (version, name) values ('${b:0:14}', '${b:15}');"
done
# Existant : une clé disponible ; un hommage Premium en brouillon, un publié
# (Intemporel, sombre) et un publié Épure, avec un chapitre de 4 000 caractères,
# une copie publiée, un message et des gestes reçus.
$P -d base97 >/dev/null <<'SQL'
do $$ declare o uuid; k uuid; m uuid; skin text; n integer := 0; begin
  insert into owners (email, auth_user_id) values ('essai-c13@heritage.test', gen_random_uuid()) returning id into o;
  insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct', 'intemporel', repeat('b', 64));
  foreach skin in array array['brouillon', 'intemporel', 'epure'] loop
    n := n + 1;
    insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct', 'intemporel', repeat(n::text, 64)) returning id into k;
    perform consume_activation_key_v2(gen_random_uuid(), k, repeat(n::text, 64), o, 'activate', gen_random_uuid(), 'person', 'intemporel', 'light', null, null);
    select id into m from memorials where entitlement_id = k;
    perform set_config('session_replication_role', 'replica', true);
    update memorial_drafts set content = jsonb_build_object('legacy', jsonb_build_object('text', repeat('é', 4000))) where memorial_id = m;
    if skin <> 'brouillon' then
      update memorials set skin_id = skin, skin_variant = 'dark', slug = 'essai-' || skin, status = 'published', first_published_at = now(), complete_started_at = now(), complete_until = now() + interval '10 years',
        complete_pending_publication = false,
        complete_recovery_until = now() + interval '11 years', complete_archive_until = now() + interval '12 years' where id = m;
      insert into memorial_published_snapshots (memorial_id, skin_id, skin_variant, content) values (m, skin, 'dark', '{"hero":{"displayName":"Essai"}}');
      insert into symbolic_offering_eligibility (memorial_id, opens_at) values (m, now()) on conflict (memorial_id) do nothing;
      insert into symbolic_offerings (memorial_id, kind, idempotency_key) select m, g, gen_random_uuid() from unnest(array['bougie', 'lys', 'coeur']) g;
      insert into messages (memorial_id, message_type, author_name, content) values (m, 'condolence', 'Voisin', 'Un souvenir');
    end if;
    perform set_config('session_replication_role', 'origin', true);
  end loop;
end $$;
SQL
# Toutes les lignes, sans la seule colonne ajoutée.
DATA="select md5(string_agg(t::text, ',' order by t::text)) || '|' || count(*) from (select to_jsonb(x) - 'artistic_universe' t from entitlements x union all select to_jsonb(x) - 'artistic_universe' from memorials x
  union all select to_jsonb(x) from memorial_drafts x union all select to_jsonb(x) - 'artistic_universe' from memorial_published_snapshots x union all select to_jsonb(x) from symbolic_offerings x
  union all select to_jsonb(x) from messages x union all select to_jsonb(x) from memorial_access_events x union all select to_jsonb(x) from heritage_hh1.consumptions x union all select to_jsonb(x) from heritage_hh1.rights x) d;"

clone() { $P -d postgres -c "create database $1 template $2;"; }
run()   { $P -d "$1" -c "$(cat "$2")" 2>&1 || true; }
rows()  { $P -d "$1" -t -A -F'|' -c "$(cat "$2")" 2>&1 || true; }
# « OK | ECHEC ou erreur SQL » : une erreur ne passe jamais pour un succès.
state() { local o; o="$(rows "$1" "$2")"; echo "$(grep -c '|OK$' <<<"$o" || true)|$(grep -cE 'ECHEC|ERROR' <<<"$o" || true)"; }
hist()  { $P -d "$1" -t -A -c "select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;"; }
data()  { $P -d "$1" -t -A -c "$DATA"; }
q()     { $P -d "$1" -t -A -v VERBOSITY=sqlstate -c "$2" 2>&1 || true; }
schema(){ "$PGB/pg_dump" -h "$SOCK" -U postgres -s ${2:-} --exclude-schema=supabase_migrations "$1" | grep -v -E '^\\(un)?restrict ' ; }
F() { ls "$INST"/$1; }
D0="$(data base97)"
check "existant : 3 hommages, 2 copies publiées, 6 gestes, 2 messages, 3 chapitres longs" "3|2|6|2|3" \
  "$(q base97 "select (select count(*) from memorials) || '|' || (select count(*) from memorial_published_snapshots) || '|' || (select count(*) from symbolic_offerings) || '|' || (select count(*) from messages) || '|' || (select count(*) from memorial_drafts where char_length(content #>> '{legacy,text}') = 4000)")"

echo "== 1. Refus, sans aucune écriture"
clone ed base97; S0="$(schema ed)"
unchanged() { echo "$([ "$(schema ed)" = "$S0" ] && echo same || echo DIFF)|$(hist ed)|$(data ed)"; }
SAME="same|97|20261226090000|$D0"
check "00_etat_avant : aucun ECHEC" "0" "$(state ed "$(F '00_*')" | cut -d'|' -f2)"
python3 -I - "$(F '01_*')" "$WORK/altere.sql" <<'PY'
import re, sys
lines = open(sys.argv[1], encoding="utf-8").read().split("\n")
i = [n for n, l in enumerate(lines) if re.fullmatch(r"[A-Za-z0-9+/=]{76}", l)][-3]
lines[i] = lines[i][:10] + ("A" if lines[i][10] != "A" else "B") + lines[i][11:]
open(sys.argv[2], "w", encoding="utf-8", newline="").write("\n".join(lines))
PY
check "dernier texte altéré : STOP avant la première migration" "1" "$(run ed "$WORK/altere.sql" | grep -c 'STOP \[texte 15\] : altéré' || true)"
sed 's/$/\r/' "$(F '01_*')" > "$WORK/crlf.sql"
clone crlf base97
check "fins de ligne Windows : acceptées, 5 OK" "5" "$(run crlf "$WORK/crlf.sql" | grep -c 'OK — étape' || true)"
$P -d ed -c "delete from supabase_migrations.schema_migrations where version = '20261226090000';"
check "base au mauvais niveau : STOP ordre" "1" "$(run ed "$(F '01_*')" | grep -c 'ordre non respecté' || true)"
$P -d ed -c "insert into supabase_migrations.schema_migrations (version, name) values ('20261226090000', 'chef10_s2_recovery_guard');"
# Échec au quatrième contrôle : les trois premières migrations sont annulées avec lui.
clone milieu base97
$P -d milieu -c "alter table symbolic_offerings drop constraint symbolic_offerings_kind_check;"
SM="$(schema milieu)"
check "contrôle en échec à la 4e migration : STOP, et les trois premières annulées" "1|same|97|20261226090000|$D0" \
  "$(run milieu "$(F '01_*')" | grep -c "STOP \[20261227090000\] : contrôle d'avant" || true)|$([ "$(schema milieu)" = "$SM" ] && echo same || echo DIFF)|$(hist milieu)|$(data milieu)"
# Une famille enregistre au même instant : arrêt net au bout de cinq secondes.
$P -d ed -c "begin; update memorial_drafts set updated_at = updated_at; select pg_sleep(9); rollback;" >/dev/null &
sleep 1
check "enregistrement en cours sur le site : STOP, à relancer" "1" "$(run ed "$(F '01_*')" | grep -c 'un enregistrement était en cours' || true)"
wait $!
check "rien n'a changé après les refus" "$SAME" "$(unchanged)"

echo "== 2. Installation en un seul envoi"
check "installation groupée : 5 lignes OK" "5" "$(run ed "$(F '01_*')" | grep -c 'OK — étape ./5 installée' || true)"
check "relancée : STOP déjà installée" "1" "$(run ed "$(F '01_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "historique final" "102|20261228090000" "$(hist ed)"
check "99_etat_apres : aucun ECHEC" "0" "$(state ed "$(F '99_*')" | cut -d'|' -f2)"
check "02_lecture_recette : aucun ECHEC, trois hommages lus, rien écrit" "0|3|$D0" "$(state ed "$(F '02_*')" | cut -d'|' -f2)|$(rows ed "$(F '02_*')" | grep -c '^1\. hommages|' || true)|$(data ed)"
# Celui d'UX-H est joué pendant l'installation : il compare une fonction que la cinquième migration réécrit ensuite.
check "postflights Récit, gestes, conflits : aucun ECHEC" "0|0|0" "$(for k in chef13_b06 chef13_b10 chef14_conflits; do state ed "$VER/${k}_postflight.sql" | cut -d'|' -f2; done | xargs | tr ' ' '|')"
check "hommages, brouillons, copies publiées, droits, gestes, messages : intacts" "$D0" "$(data ed)"
check "aucun univers attribué d'office" "0|0" "$(q ed "select (select count(*) from memorials where artistic_universe is not null) || '|' || (select count(*) from memorial_published_snapshots where artistic_universe is not null)")"
clone ref base97
for v in $STEPS; do $P -d ref -f "$(ls "$MIG"/${v}_*.sql)" >/dev/null 2>&1; done
check "schéma et DROITS identiques à psql -f" "identique" "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"
check "qualifications S2 et cadeaux toujours sans ECHEC" "0|0|0" "$(for k in chef14_s2_qualification chef10_r2_qualification_croisee chef12_gifts_postflight; do state ed "$VER/$k.sql" | cut -d'|' -f2; done | xargs | tr ' ' '|')"

echo "== 3. Usage après installation"
clone usage ed
SR="set role service_role;"
check "une clé disponible s'utilise toujours" "consumed" "$(q usage "create temp view v as select (select id from owners limit 1) o, (select id from entitlements where activation_key_hash = repeat('b', 64)) k; grant select on v to service_role; $SR
  select consume_activation_key_v2(gen_random_uuid(), k, repeat('b', 64), o, 'activate', gen_random_uuid(), 'person', 'intemporel', 'light', null, null)->>'kind' from v;")"
check "la page publique existante se lit, sans univers" "intemporel|dark|-" "$(q usage "$SR select skin || '|' || skin_variant || '|' || coalesce(artistic_universe, '-') from read_public_memorial_v1('essai-intemporel')")"
check "un geste du catalogue universel est reçu, un geste culturel refusé hors de son univers" "recorded|refused|0" \
  "$(q usage "$SR select outcome from record_symbolic_offering_v1('essai-intemporel', 'bougie', gen_random_uuid())")|$(q usage "$SR select outcome from record_symbolic_offering_v1('essai-intemporel', 'pierre', gen_random_uuid())")|$(q usage "select count(*) from symbolic_offerings where kind = 'pierre'")"

DRAFT="$SR select e.revision from b, commit_memorial_draft_edit_v1(m, o, r + %s, 'draft', null, '{\"hero\":{\"displayName\":\"Essai\"}}', 'content.saved', array['content.hero.displayName']) e;"
q usage "create table public.b as select m.id m, m.owner_id o, d.revision r from memorials m join memorial_drafts d on d.memorial_id = m.id where m.status = 'draft' limit 1; grant select on public.b to service_role;" >/dev/null
check "un brouillon à jour s'enregistre, un brouillon périmé est refusé en HA409" "1|HA409" \
  "$(q usage "$(printf "$DRAFT" 0)" | grep -c '^[0-9]' || true)|$(q usage "$(printf "$DRAFT" 7)" | grep -o 'HA409' | head -1)"

echo "== 4. Retours arrière 5 → 1, refus et réinstallation"
check "R1 avant les autres : STOP" "1" "$(run ed "$(F 'R1_*')" | grep -c 'migration plus récente' || true)"
clone univers ed
run univers "$(F 'R5_*')" >/dev/null
$P -d univers -c "set session_replication_role = replica; update memorials set artistic_universe = 'juif' where slug = 'essai-epure';
  insert into symbolic_offerings (memorial_id, kind, idempotency_key) select id, 'pierre', gen_random_uuid() from memorials where slug = 'essai-epure';" >/dev/null
B4="$(run univers "$(F 'R4_*')" | grep -ci 'error' || true)"
$P -d univers -c "set session_replication_role = replica; delete from symbolic_offerings where kind = 'pierre';" >/dev/null
for n in 4 3 2; do run univers "$(F "R${n}_*")" >/dev/null; done
check "geste culturel reçu : R4 refusé ; univers enregistré : R1 refusé ; rien de perdu" "1|1|98|20261226120000|juif" \
  "$B4|$(run univers "$(F 'R1_*')" | grep -ci 'error' || true)|$(hist univers)|$(q univers "select artistic_universe from memorials where slug = 'essai-epure'")"
for n in 5 4 3 2 1; do check "R$n : verdict OK" "1" "$(run ed "$(F "R${n}_*")" | grep -c "OK — retour arrière $n/5" || true)"; done
# Seule trace : le commentaire documentaire de read_public_memorial_v1, que la
# migration remplace par sa nouvelle définition (aucun effet sur le produit).
check "retour à 97 versions : schéma, droits et données d'origine (commentaires exclus)" "same|97|20261226090000|$D0" \
  "$(diff <(schema base97 --no-comments) <(schema ed --no-comments) >/dev/null && echo same || echo DIFF)|$(hist ed)|$(data ed)"
check "réinstallation : 5 OK, schéma identique, données intactes" "5|102|20261228090000|identique|$D0" \
  "$(run ed "$(F '01_*')" | grep -c 'OK — étape' || true)|$(hist ed)|$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)|$(data ed)"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
