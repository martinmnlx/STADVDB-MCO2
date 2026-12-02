#!/usr/bin/env bash
# Reset one node to its seeded state: clear services > load the extract > prune to the node's shard
# Run ON the node, in the folder holding extract.csv, load_extract.sql and the prune_*.sql files:
#   ./reset_seed.sh <1|2|3>
# Expected counts are for extract.csv made with --target 21000 --seed 42.
set -euo pipefail

node="${1:-}"
case "$node" in
  1) expected=21000 ;;
  2) expected=9700 ;;
  3) expected=11300 ;;
  *) echo "usage: $0 <1|2|3>" >&2; exit 1 ;;
esac

if [[ "$(hostname)" != *"server$((node - 1))" ]]; then
  echo "refusing: hostname '$(hostname)' is not Node $node (expected to end in server$((node - 1)))" >&2
  exit 1
fi

cd "$(dirname "$0")"
for f in extract.csv load_extract.sql; do
  [[ -f "$f" ]] || { echo "missing $f in $(pwd)" >&2; exit 1; }
done
if [[ "$node" != 1 && ! -f "prune_node$node.sql" ]]; then
  echo "missing prune_node$node.sql in $(pwd)" >&2
  exit 1
fi

if [[ ! -f ../checks/check5_row_hashes.sql && ! -f checks/check5_row_hashes.sql ]]; then
  echo "missing checks/check5_row_hashes.sql" >&2
  exit 1
fi

if [[ "$(sudo mysql -N -e 'SELECT @@GLOBAL.local_infile;')" != 1 ]]; then
  echo "refusing: server local_infile is off; fix it first (SET GLOBAL local_infile = 1;)" >&2
  exit 1
fi

sudo mysql -e "TRUNCATE TABLE stadvdb_mco2.services;"

load_out="$(sudo mysql --local-infile=1 < load_extract.sql)"
if grep -qE '^(Warning|Error|Note)[[:space:]]' <<< "$load_out"; then
  echo "FAIL: load produced warnings:" >&2
  echo "$load_out" >&2
  exit 1
fi

if [[ "$node" != 1 ]]; then
  sudo mysql < "prune_node$node.sql"
fi

actual="$(sudo mysql -N -e "SELECT COUNT(*) FROM stadvdb_mco2.services;")"
if [[ "$actual" != "$expected" ]]; then
  echo "FAIL: Node $node has $actual rows, expected $expected" >&2
  exit 1
fi
echo "OK: Node $node has $actual rows"

if [[ -f ../checks/check5_row_hashes.sql ]]; then hash_sql=../checks/check5_row_hashes.sql; else hash_sql=checks/check5_row_hashes.sql; fi
sudo mysql -N -B < "$hash_sql" > "hashes_node$node.txt"
echo "Wrote hashes_node$node.txt; compare all three nodes with the comm steps in check5_row_hashes.sql"
