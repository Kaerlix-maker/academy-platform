#!/usr/bin/env bash
# Runs every database test against a fresh, throw-away PostgreSQL cluster.
# Usage: scripts/test-db.sh            (needs PostgreSQL 15+ binaries installed)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
PORT="${TEST_PG_PORT:-54329}"
WORK="$(mktemp -d)"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then RUN_AS=(runuser -u postgres --); chown postgres "$WORK"; fi

cleanup() { "${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

"${RUN_AS[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust -E UTF8 >/dev/null
"${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null

PSQL=(psql -h "$WORK" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1)
"${PSQL[@]}" -c "create database app" >/dev/null
DB=("${PSQL[@]}" -d app)

python3 "$ROOT/scripts/lint-sql.py"
echo "== loading Supabase stand-in, migrations, helpers"
"${DB[@]}" -f "$ROOT/tests/db/00_supabase_stub.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "   migration: $(basename "$f")"
  "${DB[@]}" -f "$f" >/dev/null
done
"${DB[@]}" -f "$ROOT/tests/db/01_test_helpers.sql" >/dev/null

pass=0; fail=0; failed=()
for t in "$ROOT"/tests/db/*.test.sql; do
  name="$(basename "$t")"
  if out="$("${DB[@]}" -f "$t" 2>&1)"; then
    n=$(grep -c "ok - " <<<"$out" || true)
    echo "PASS $name ($n assertions)"
    pass=$((pass+1))
  else
    echo "FAIL $name"
    grep -E "FAIL|ERROR" <<<"$out" | head -5 | sed 's/^/     /'
    fail=$((fail+1)); failed+=("$name")
  fi
done

echo "== $pass passed, $fail failed"
[ "$fail" -eq 0 ]
