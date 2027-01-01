#!/usr/bin/env bash
#
# HERITAGE HOMMAGE — 07-MUSIQUE-B (Chef 07) : essai local de l'installation
# groupée « SQL Editor » des deux migrations musicales.
#
# PostgreSQL local jetable, sans réseau ni projet Supabase. Chaque fichier est
# envoyé en UNE requête, comme le fait l'éditeur. Le point de départ est l'état
# du dépôt juste avant la musique : 104 versions au 1er janvier 2027, 106 si
# INFLUENCE-01 est intégrée avant (rien à changer ici). Prouve : fichiers à jour ;
# refus sans aucune écriture ; installation en un seul envoi ; schéma et droits
# identiques à psql -f ; hommages, brouillons et copies publiées intacts ; usage
# d'un hommage sans musique et d'un brouillon antérieur à A17 ; retours arrière,
# refusés dès qu'une chanson existe ; réinstallation.
#
# Usage : bash scripts/db/test-musique-sql-editor-installation.sh
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then
  src="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
  tmp="$(mktemp -d /tmp/heritage-mussqled.XXXXXX)"
  cp -r "$src/scripts" "$src/supabase" "$tmp/"
  chown -R postgres:postgres "$tmp"
  set +e; su postgres -c "bash '$tmp/scripts/db/test-musique-sql-editor-installation.sh'"; rc=$?; set -e
  rm -rf "$tmp"; exit $rc
fi
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
INST="$ROOT/supabase/installation/musique-sql-editor"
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
FIRST=20270101090000
LAST=20270101100000
before() { for f in "$MIG"/*.sql; do [[ "$(basename "$f")" < "$FIRST" ]] && echo "$f"; done; true; }
N0=$(before | wc -l); V0=$(basename "$(before | tail -1)" | cut -c1-14); N1=$((N0 + 2))

echo "== 0. Fichiers générés et base au niveau attendu ($N0 versions, dernière $V0)"
check "build-sql-editor-installation.py --check" "0" "$(python3 -I "$ROOT/scripts/db/build-sql-editor-installation.py" --lot mus --check >/dev/null 2>&1; echo $?)"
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
# Existant : un brouillon gratuit commencé avant A17 ; un hommage gratuit et deux Premium
# publiés (Intemporel, Épure), avec message et geste. Aucun ne connaît la musique.
$P -d base >/dev/null <<'SQL'
do $$ declare o uuid; k uuid; m uuid; h uuid; c jsonb; skin text; n integer := 0; begin
  insert into owners (email, auth_user_id) values ('essai-musique@heritage.test', gen_random_uuid()) returning id into o;
  foreach skin in array array['brouillon', 'intemporel', 'epure'] loop
    n := n + 1;
    insert into entitlements (access_level, source, offer_id, activation_key_hash) values ('complet', 'direct', 'intemporel', repeat(n::text, 64)) returning id into k;
    perform consume_activation_key_v2(gen_random_uuid(), k, repeat(n::text, 64), o, 'activate', gen_random_uuid(), 'person', 'intemporel', 'light', null, null);
    select id into m from memorials where entitlement_id = k;
    perform set_config('session_replication_role', 'replica', true);
    h := gen_random_uuid();
    insert into media (id, memorial_id, owner_id, storage_path, media_type, purpose, status, mime_type, size_bytes)
      values (h, m, o, m || '/' || h || '/original.webp', 'photo', 'hero', 'ready', 'image/webp', 100);
    c := jsonb_build_object('hero', jsonb_build_object('displayName', 'Essai', 'photo', jsonb_build_object('mediaId', h, 'crop', '{"focalX":0.5,"focalY":0.5,"zoom":1}'::jsonb)),
      'guidedFlow', '{"T08":{"status":"completed"},"A15":{"status":"skipped"},"A16":{"status":"completed"}}'::jsonb);
    update memorial_drafts set content = c where memorial_id = m;
    if skin <> 'brouillon' then
      update memorials set skin_id = skin, slug = 'essai-' || skin, status = 'published', first_published_at = now(), complete_started_at = now(), complete_until = now() + interval '10 years',
        complete_pending_publication = false, complete_recovery_until = now() + interval '11 years', complete_archive_until = now() + interval '12 years' where id = m;
      insert into memorial_published_snapshots (memorial_id, skin_id, skin_variant, content) values (m, skin, 'light', c);
      insert into symbolic_offering_eligibility (memorial_id, opens_at) values (m, now()) on conflict (memorial_id) do nothing;
      insert into symbolic_offerings (memorial_id, kind, idempotency_key) values (m, 'bougie', gen_random_uuid());
      insert into messages (memorial_id, message_type, author_name, content) values (m, 'condolence', 'Voisin', 'Un souvenir');
    end if;
    perform set_config('session_replication_role', 'origin', true);
  end loop;
end $$;
SQL
A="$($P -d base -t -A -c "select auth_user_id from owners;")"
$P -d base -c "set role service_role; select record_owner_email_verification_v1('$A', 'essai-musique@heritage.test', 'email_otp');" >/dev/null
DATA="select md5(string_agg(t::text, ',' order by t::text)) || '|' || count(*) from (select to_jsonb(x) t from entitlements x union all select to_jsonb(x) from memorials x
  union all select to_jsonb(x) from memorial_drafts x union all select to_jsonb(x) from memorial_published_snapshots x union all select to_jsonb(x) from symbolic_offerings x
  union all select to_jsonb(x) from messages x union all select to_jsonb(x) from memorial_access_events x union all select to_jsonb(x) from heritage_hh1.consumptions x union all select to_jsonb(x) from heritage_hh1.rights x) d;"
clone() { $P -d postgres -c "create database $1 template $2;"; }
run()   { $P -d "$1" -c "$(cat "$2")" 2>&1 || true; }
rows()  { $P -d "$1" -t -A -F'|' -c "$(cat "$2")" 2>&1 || true; }
# Une erreur SQL ne passe jamais pour un succès.
echec() { grep -cE 'ECHEC|ERROR' <<<"$(rows "$1" "$2")" || true; }
hist()  { $P -d "$1" -t -A -c "select count(*) || '|' || max(version) from supabase_migrations.schema_migrations;"; }
data()  { $P -d "$1" -t -A -c "$DATA"; }
q()     { $P -d "$1" -t -A -v VERBOSITY=sqlstate -c "$2" 2>&1 || true; }
schema(){ "$PGB/pg_dump" -h "$SOCK" -U postgres -s --exclude-schema=supabase_migrations "$1" | grep -v -E '^\\(un)?restrict ' ; }
mime()  { q "$1" "select coalesce((select string_agg(x, ',' order by x) from storage.buckets b, unnest(b.allowed_mime_types) x where b.id = 'memorial-media'), 'aucun');"; }
F() { ls "$INST"/$1; }
D0="$(data base)"; M0="$(mime base)"
check "existant : 3 hommages, 2 copies publiées, 3 brouillons sans A17" "3|2|3" \
  "$(q base "select (select count(*) from memorials) || '|' || (select count(*) from memorial_published_snapshots) || '|' || (select count(*) from memorial_drafts where not content #> '{guidedFlow}' ? 'A17')")"

echo "== 1. Refus, sans aucune écriture"
clone ed base; S0="$(schema ed)"
unchanged() { echo "$([ "$(schema ed)" = "$S0" ] && echo same || echo DIFF)|$(hist ed)|$(data ed)|$(mime ed)"; }
check "00_etat_avant : aucun ECHEC" "0" "$(echec ed "$(F '00_*')")"
python3 -I - "$(F '01_*')" "$WORK/altere.sql" <<'PY'
import re, sys
lines = open(sys.argv[1], encoding="utf-8").read().split("\n")
i = [n for n, l in enumerate(lines) if re.fullmatch(r"[A-Za-z0-9+/=]{76}", l)][-3]
lines[i] = lines[i][:10] + ("A" if lines[i][10] != "A" else "B") + lines[i][11:]
open(sys.argv[2], "w", encoding="utf-8", newline="").write("\n".join(lines))
PY
check "texte altéré au copier-coller : STOP" "1" "$(run ed "$WORK/altere.sql" | grep -c 'STOP \[texte 6\] : altéré' || true)"
$P -d ed -c "delete from supabase_migrations.schema_migrations where version = '$V0';"
check "base au mauvais niveau : STOP" "1" "$(run ed "$(F '01_*')" | grep -c 'ordre non respecté' || true)"
$P -d ed -c "insert into supabase_migrations.schema_migrations (version, name) values ('$V0', '$(basename "$(before | tail -1)" .sql | cut -c16-)');"
clone offre base
$P -d offre -c "set session_replication_role = replica; update memorial_access_settings set avis_snapshot_keys = array_append(avis_snapshot_keys, 'music');"
check "offre gratuite déjà ouverte à la musique : STOP au contrôle d'avant, rien d'installé" "1|$N0|$V0" "$(run offre "$(F '01_*')" | grep -c "STOP \[$FIRST\] : contrôle d'avant" || true)|$(hist offre)"
clone marque base
$P -d marque -c "alter table admin_notification_reads drop constraint admin_notification_reads_notification_id_check, add constraint admin_notification_reads_notification_id_check check (true);"
SM="$(schema marque)"
check "marques « lue » différentes de celles du dépôt : STOP, rien d'installé" "1|same|$N0|$V0" "$(run marque "$(F '01_*')" | grep -c 'STOP' || true)|$([ "$(schema marque)" = "$SM" ] && echo same || echo DIFF)|$(hist marque)"
$P -d ed -c "begin; update memorial_drafts set updated_at = updated_at; select pg_sleep(9); rollback;" >/dev/null &
sleep 1
check "enregistrement en cours sur le site : STOP, à relancer" "1" "$(run ed "$(F '01_*')" | grep -c 'un enregistrement était en cours' || true)"
wait $!
check "rien n'a changé après les refus" "same|$N0|$V0|$D0|$M0" "$(unchanged)"

echo "== 2. Installation en un seul envoi"
check "installation groupée : 2 lignes OK" "2" "$(run ed "$(F '01_*')" | grep -c 'OK — étape ./2 installée' || true)"
check "relancée : STOP déjà installée" "1" "$(run ed "$(F '01_*')" | grep -c 'DÉJÀ INSTALLÉE' || true)"
check "historique final" "$N1|$LAST" "$(hist ed)"
check "99_etat_apres et 02_lecture_recette : aucun ECHEC, rien écrit" "0|0|$D0" "$(echec ed "$(F '99_*')")|$(echec ed "$(F '02_*')")|$(data ed)"
clone ref base
for v in $FIRST $LAST; do $P -d ref -f "$(ls "$MIG"/${v}_*.sql)" >/dev/null 2>&1; done
check "schéma et DROITS identiques à psql -f" "identique" "$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)"
check "qualifications S2 et paiements toujours sans ECHEC" "0|0" "$(echec ed "$VER/chef14_s2_qualification.sql")|$(echec ed "$VER/chef10_r2_qualification_croisee.sql")"

echo "== 3. Usage après installation : rien ne change pour un hommage sans musique"
clone usage ed
SR="set role service_role;"
check "la page publique se lit, la musique est absente, rien n'est compté" "epure|-|0" \
  "$(q usage "$SR select skin from read_public_memorial_v1('essai-epure')")|$(q usage "$SR select coalesce((select music_id::text from issue_public_memorial_music_v1('essai-epure')), '-')")|$(q usage "select count(*) from memorial_music_traffic")"
q usage "create table public.b as select m.id m, m.owner_id o, d.revision r, d.content c, m.slug s, m.status t, m.first_published_at p from memorials m join memorial_drafts d on d.memorial_id = m.id; grant select on public.b to service_role;" >/dev/null
check "un brouillon antérieur à A17 s'enregistre tel quel, sans chanson ni étape ajoutée" "1|false|false" \
  "$(q usage "$SR select e.revision from b, commit_memorial_draft_edit_v1(m, o, r, t, p, c || '{\"personWords\":{\"text\":\"Toujours là\"}}', 'content.saved', array['content.personWords.text']) e where b.t = 'draft';" | grep -c '^[0-9]' || true)|$(q usage "select (d.content ? 'music')::text || '|' || (d.content #> '{guidedFlow}' ? 'A17')::text from memorial_drafts d join b on m = d.memorial_id and t = 'draft'")"
check "un hommage publié sans musique se republie, comme avant" "true|false" \
  "$(q usage "$SR select commit_memorial_republication_v1(m, o, read_memorial_republication_v1(m, o), c || '{\"personWords\":{\"text\":\"Toujours là\"}}', '{}') is not null from b where s = 'essai-epure';" >/dev/null; q usage "select (x.content = c || '{\"personWords\":{\"text\":\"Toujours là\"}}')::text || '|' || (x.content ? 'music')::text from memorial_published_snapshots x join b on m = x.memorial_id and s = 'essai-epure'")"
IFS='|' read -r UM UO <<<"$(q usage "select m || '|' || o from b where s = 'essai-epure'")"
UI="$(q usage "$SR select begin_memorial_music_v1('$UM', '$UO', repeat('a', 64), 1000, 60000, 'Essai')->>'id'")"
check "une famille prépare une chanson : importée et déclarée" "t" "$(q usage "$SR select complete_memorial_music_v1('$UI', '$UM', '$UO', gen_random_uuid(), '2027-01', 'fr')")"

echo "== 4. Retours arrière et réinstallation"
check "R1 avant R2 : STOP" "1" "$(run ed "$(F 'R1_*')" | grep -c 'migration plus récente' || true)"
SU="$(schema usage)"
check "une chanson importée : R2 passe, R1 REFUSE, aucune chanson perdue" "1|1|1|$((N0 + 1))" \
  "$(run usage "$(F 'R2_retour_*')" | grep -c 'OK — retour arrière 2/2' || true)|$(run usage "$(F 'R1_*')" | grep -c 'ERROR: .*rollback refused' || true)|$(q usage "select count(*) from memorial_music")|$(hist usage | cut -d'|' -f1)"
check "... et R2_remettre rend la seconde migration : schéma et historique identiques, 99 sans ECHEC" "1|identique|$N1|$LAST|0" \
  "$(run usage "$(F 'R2_remettre_*')" | grep -c 'OK — étape 2/2 installée' || true)|$([ "$(schema usage)" = "$SU" ] && echo identique || echo DIFFERENT)|$(hist usage)|$(echec usage "$(F '99_*')")"
for n in 2 1; do check "sans chanson, R$n : verdict OK" "1" "$(run ed "$(F "R${n}_retour_*")" | grep -c "OK — retour arrière $n/2" || true)"; done
check "retour au niveau d'origine : schéma, droits, données et rangement identiques" "same|$N0|$V0|$D0|$M0" "$(unchanged)"
check "réinstallation : 2 OK, schéma identique, données intactes" "2|$N1|$LAST|identique|$D0" \
  "$(run ed "$(F '01_*')" | grep -c 'OK — étape' || true)|$(hist ed)|$(diff <(schema ref) <(schema ed) >/dev/null && echo identique || echo DIFFERENT)|$(data ed)"

echo ""
echo "== Résultat : $PASS réussis, $FAIL échoués =="
[ "$FAIL" -eq 0 ]
