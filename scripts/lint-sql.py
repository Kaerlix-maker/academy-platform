#!/usr/bin/env python3
"""Static checks for migrations that the local test database cannot catch.

Supabase enables pg-safeupdate for API requests: an UPDATE or DELETE without a
WHERE clause fails with "UPDATE requires a WHERE clause". Our local PostgreSQL
does not have it, so we scan the migrations instead.
"""
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
problems = []
for f in sorted((root / "supabase" / "migrations").glob("*.sql")):
    text = re.sub(r"--[^\n]*", "", f.read_text())  # drop comments
    # Only function bodies run through the API (where pg-safeupdate applies);
    # top-level migration statements run from the SQL editor and are fine.
    for body in re.finditer(r"\$\$(.*?)\$\$", text, re.S):
        for m in re.finditer(r"\b(update|delete\s+from)\s+(?!of\b|on\b|to\b)[\w.]+\s(.*?);", body.group(1), re.I | re.S):
            stmt = m.group(0)
            if not re.search(r"\bwhere\b", stmt, re.I):
                line = text[: body.start(1) + m.start()].count("\n") + 1
                problems.append(f"{f.name}:{line}: {' '.join(stmt.split())[:90]}")

if problems:
    print("FAIL sql lint: UPDATE/DELETE without WHERE (blocked by Supabase pg-safeupdate):")
    print("\n".join("     " + p for p in problems))
    sys.exit(1)
print("PASS sql lint (no UPDATE/DELETE without WHERE)")
