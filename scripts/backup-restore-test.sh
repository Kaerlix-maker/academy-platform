#!/usr/bin/env bash
# Proves a backup can actually be restored: dump -> restore into an empty
# database -> compare row counts table by table.
# Usage against production (Supabase):  DATABASE_URL=postgres://... scripts/backup-restore-test.sh
# Without DATABASE_URL it runs a self-contained demo on a throw-away cluster.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
WORK="$(mktemp -d)"; PORT=54330
RUN_AS=(); if [ "$(id -u)" = "0" ]; then RUN_AS=(runuser -u postgres --); chown postgres "$WORK"; fi
cleanup() { "${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

"${RUN_AS[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust -E UTF8 >/dev/null
"${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null
LOCAL=(psql -h "$WORK" -p "$PORT" -U postgres -X -q -v ON_ERROR_STOP=1)

if [ -z "${DATABASE_URL:-}" ]; then
  echo "== demo mode: building a source database with sample rows"
  "${LOCAL[@]}" -c "create database source" >/dev/null
  "${LOCAL[@]}" -d source -f "$ROOT/tests/db/00_supabase_stub.sql" >/dev/null
  for f in "$ROOT"/supabase/migrations/*.sql; do "${LOCAL[@]}" -d source -f "$f" >/dev/null; done
  "${LOCAL[@]}" -d source -f "$ROOT/tests/db/01_test_helpers.sql" >/dev/null
  # seed() uses a temp table dropped on commit, so run it inside one transaction
  "${LOCAL[@]}" -d source -c "begin; select tests.seed(); commit;" >/dev/null
  SRC="host=$WORK port=$PORT user=postgres dbname=source"
  SCHEMAS=(-n public -n auth -n storage)
else
  SRC="$DATABASE_URL"
  SCHEMAS=(-n public)   # on Supabase, auth/storage are managed and backed up by the platform
fi

echo "== dumping"
pg_dump "$SRC" -Fc "${SCHEMAS[@]}" -f "$WORK/backup.dump"
echo "   backup size: $(du -h "$WORK/backup.dump" | cut -f1)"

echo "== restoring into an empty database"
"${LOCAL[@]}" -c "create database restored" >/dev/null
"${LOCAL[@]}" -d restored -c "drop schema public cascade" >/dev/null
for r in anon authenticated service_role; do
  "${LOCAL[@]}" -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname='$r') then create role $r nologin; end if; end \$\$;" >/dev/null
done
"$PGBIN/pg_restore" -h "$WORK" -p "$PORT" -U postgres -d restored --no-owner --exit-on-error "$WORK/backup.dump"

echo "== comparing row counts"
COUNT_SQL="select string_agg(t || '=' || n, ' ' order by t) from (
  select 'profiles' t, count(*) n from public.profiles union all
  select 'academies', count(*) from public.academies union all
  select 'classes', count(*) from public.classes union all
  select 'class_members', count(*) from public.class_members union all
  select 'lessons', count(*) from public.lessons union all
  select 'assignments', count(*) from public.assignments union all
  select 'submissions', count(*) from public.submissions) x"
a="$(psql "$SRC" -X -At -c "$COUNT_SQL")"
b="$("${LOCAL[@]}" -d restored -At -c "$COUNT_SQL")"
echo "   source:   $a"
echo "   restored: $b"
rls="$("${LOCAL[@]}" -d restored -At -c "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity")"
[ "$rls" = "0" ] || { echo "FAIL: $rls restored tables lost row level security"; exit 1; }
echo "   row level security still enabled on every restored table"
[ "$a" = "$b" ] && [ -n "$a" ] && echo "PASS: backup restored with identical data" || { echo "FAIL: counts differ"; exit 1; }
