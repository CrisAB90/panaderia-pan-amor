#!/usr/bin/env bash
# Ejecuta las migraciones y las pruebas de seguridad (RLS) en una base PostgreSQL desechable.
# Uso: PGURL=postgres://postgres@localhost:5432/postgres ./supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")"
ADMIN_URL="${PGURL:-postgresql:///postgres}"
DB="familyhub_test_$$"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "create database $DB"
trap 'psql "$ADMIN_URL" -q -c "drop database if exists $DB" >/dev/null' EXIT
TEST_URL="${ADMIN_URL%/*}/$DB"
psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f 00_stub_supabase.sql
for f in ../migrations/*.sql; do psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$f"; done
[ -f ../seed/holidays_cl.sql ] && psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f ../seed/holidays_cl.sql
for f in [1-9]*_test.sql; do
  echo "▶ $f"
  psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -o /dev/null -f "$f"
done
echo "✔ Todas las pruebas SQL pasaron"
