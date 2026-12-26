#!/usr/bin/env bash
#
# S2 raccordement — qualification croisée du journal Premium contre le
# VRAI moteur SQL, sur une base PostgreSQL jetable (aucun compte, aucun
# réseau, aucun Supabase distant).
#
#   1. Grappe PostgreSQL temporaire ; doublures Supabase reprises telles
#      quelles du bloc de scripts/db/test-local.sh (source unique).
#   2. Toutes les migrations, dans l'ordre (dont la migration Codex S2-B).
#   3. Banc Codex existant (preuves réutilisées) : permissions, identité,
#      microsecondes, restauration, suppression, C4, courses Stripe/HH1.
#   4. Suite TypeScript lib/premium-journal/sql-integration.test.ts : les
#      adaptateurs et décorateurs du raccordement contre ce moteur, avec le
#      vrai client @netlify/blobs sur le banc local. Dans la même exécution,
#      les suites HH1 (lib/entitlement/hh1-*.test.ts), qui créent chacune leur
#      propre grappe jetable à partir des mêmes binaires.
#   5. Contrôle du rapport : aucun test ignoré, effectif minimal par suite.
#
# Exécuté par la CI (job « PostgreSQL jetable »). Toute indisponibilité du
# moteur, migration en échec ou test ignoré sort en erreur.
#
# Usage : scripts/db/premium-journal-integration.sh   (en root ou en utilisateur courant)
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
MIGRATIONS_DIR="$REPO_ROOT/supabase/migrations"

PG_BINDIR=""
for d in /usr/lib/postgresql/*/bin; do [ -x "$d/initdb" ] && PG_BINDIR="$d"; done
[ -n "$PG_BINDIR" ] || { echo "initdb introuvable" >&2; exit 1; }

WORK="$(mktemp -d)"
SOCKET_DIR="$WORK/socket"
mkdir -p "$SOCKET_DIR" "$WORK/data"
as_pg() { if [ "$(id -u)" -eq 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
if [ "$(id -u)" -eq 0 ]; then chown -R postgres "$WORK"; chmod 755 "$WORK"; fi
cleanup() {
  as_pg "'$PG_BINDIR/pg_ctl' -D '$WORK/data' -m immediate stop" >/dev/null 2>&1 || true
  rm -rf -- "$WORK"
}
trap cleanup EXIT

as_pg "'$PG_BINDIR/initdb' -D '$WORK/data' -U postgres --auth=trust" >/dev/null
as_pg "'$PG_BINDIR/pg_ctl' -D '$WORK/data' -o \"-c listen_addresses='' -k $SOCKET_DIR -c timezone=UTC\" -l '$WORK/log' -w start" >/dev/null

PSQL="psql -h $SOCKET_DIR -U postgres -v ON_ERROR_STOP=1 -X -q"
DB_NAME="heritage_s2_integration"
$PSQL -d postgres -c "create database $DB_NAME;"
DB="$PSQL -d $DB_NAME"

echo "== Doublures Supabase (bloc de scripts/db/test-local.sh) =="
awk 'NR>=74 && /^\$DB <<.SQL.$/ {f=1; next} f && /^SQL$/ {exit} f' "$REPO_ROOT/scripts/db/test-local.sh" > "$WORK/standins.sql"
[ "$(wc -l < "$WORK/standins.sql")" -gt 100 ] || { echo "bloc des doublures introuvable" >&2; exit 1; }
$DB -f "$WORK/standins.sql" >/dev/null

echo "== Migrations =="
count=0
for f in "$MIGRATIONS_DIR"/*.sql; do
  if ! $DB -f "$f" >"$WORK/migration.log" 2>&1; then cat "$WORK/migration.log"; exit 1; fi
  count=$((count + 1))
done
echo "$count migrations appliquées"

echo "== Banc Codex S2-B (preuves réutilisées) =="
PGDATA_DIR="$WORK"
# shellcheck source=/dev/null
source "$REPO_ROOT/scripts/db/premium-journal-contract.sh"

echo "== S2-R1 : lecture paginée des attributions =="
[ "$(sha256sum "$MIGRATIONS_DIR/20261221090000_chef10_s2b_premium_journal.sql" | cut -c1-64)" = \
  cfa6497d969fdb0066ff34cf391839fbd08744b06da71430f45ddf2a69745f81 ] || { echo "migration Codex modifiée" >&2; exit 1; }
$PSQL -d postgres -c "create database heritage_s2r1 template $DB_NAME;"
$PSQL -d heritage_s2r1 -f "$REPO_ROOT/scripts/db/premium-access-events-read.sql"
$PSQL -d postgres -c "drop database heritage_s2r1;"

echo "== Raccordement TypeScript contre le moteur SQL =="
$PSQL -d postgres -c "create database heritage_s2_pristine template $DB_NAME;"
cd "$REPO_ROOT"
export HERITAGE_S2_PG_SOCKET="$SOCKET_DIR" HERITAGE_S2_PG_DB="$DB_NAME"
if [ "$#" -gt 0 ]; then "$@"; exit $?; fi   # diagnostic local : commande à la place de la suite
mkdir -p "$WORK/tests"
if [ "$(id -u)" -eq 0 ]; then chown postgres "$WORK/tests"; fi
# initdb refuse root : les suites HH1 tournent sous le même utilisateur que la grappe
# (configLoader=native : aucun fichier temporaire écrit dans node_modules).
as_pg "HH1_TEST_PG_BIN='$PG_BINDIR' PATH='$PATH' \
  npx vitest run --configLoader=native --allowOnly=false --testTimeout=60000 --reporter=default --reporter=json --outputFile.json='$WORK/tests/report.json' \
  lib/premium-journal/sql-integration.test.ts lib/entitlement/hh1-durability.test.ts lib/entitlement/hh1-redeem.test.ts"
node scripts/ci/test-report-guard.mjs sql "$WORK/tests/report.json"
echo "S2 RACCORDEMENT — QUALIFICATION SQL PASSED"
