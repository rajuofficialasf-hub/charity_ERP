#!/bin/sh
# The monthly restore drill, run by IT by hand with the private key (docs/ops/RUNBOOK.md, section 2):
#   infra/scripts/restore-drill.sh --identity <identity file> <settings folder>
# Restores the newest dump into the scratch database css_erp_restore_drill (no other name), checks
# that its row counts lie between the counts the backup recorded before and after its dump,
# decrypts 50 sampled permanent files of the restored database from the mirror into a scratch
# folder and checks each one's size and SHA-256 against its row, then writes
# <status folder>/drill-last-success with the time the restore took. The scratch database and the
# scratch folder are removed afterwards, whether the drill passes or fails; the identity file is
# only read, never copied.
set -eu
# the decrypted sample is personal data: readable by its owner alone
umask 077

usage="usage: restore-drill.sh --identity <identity file> <settings folder>"
[ "${1:-}" = --identity ] || {
  echo "$usage" >&2
  exit 1
}
identity=${2:?$usage}
settings=${3:?$usage}
# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
compose_file="$here/../docker-compose.prod.yml"
DRILL_DB=css_erp_restore_drill
SAMPLE=50

fail() {
  echo "restore-drill: FAILED: $1" >&2
  exit 1
}
setting() { sed -n "s/^$2=//p" "$settings/$1" | tail -n 1; }
compose() { docker compose -f "$compose_file" --env-file "$settings/compose.env" "$@"; }
as_superuser() {
  compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}
in_drill_db() {
  compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -X -q -At -U "$POSTGRES_USER" -d "$1"' sh "$DRILL_DB"
}

target=$(setting backup.env BACKUP_TARGET)
status_dir=$(setting backup.env BACKUP_STATUS_DIR)
marker="$status_dir/backup-last-success"
[ -r "$marker" ] || fail "no backup marker at $marker"
command -v sha256sum >/dev/null || fail "sha256sum is not installed"

scratch=$(mktemp -d)
cleanup() {
  rm -rf -- "$scratch"
  printf "set client_min_messages = warning;
drop database if exists %s with (force);
" "$DRILL_DB" |
    as_superuser >/dev/null 2>&1 || true
  left=$(echo "select count(*) from pg_database where datname = '$DRILL_DB';" | as_superuser 2>/dev/null || echo unknown)
  [ "$left" = 0 ] || echo "restore-drill: WARNING the scratch database $DRILL_DB may remain; drop it by hand" >&2
}
trap cleanup EXIT
# an interrupted drill (Ctrl-C) still removes the decrypted sample and the scratch database
trap 'exit 1' INT TERM HUP
# a scratch database left by an interrupted drill goes first; the name is the drill's own
printf "set client_min_messages = warning;
drop database if exists %s with (force);
" "$DRILL_DB" | as_superuser

dump=$(find "$target/db" -maxdepth 1 -name '*.dump.age' | sort | tail -n 1)
[ -n "$dump" ] || fail "no dump in $target/db"
[ "$(basename -- "$dump")" = "$(sed -n 's/^dump=//p' "$marker")" ] ||
  fail "the newest dump $(basename -- "$dump") is not the one the marker describes"

started=$(date +%s)
sh "$here/restore.sh" "$settings" "$dump" "$identity" "$DRILL_DB" || fail "the restore did not finish"
restore_seconds=$(($(date +%s) - started))

# the restored counts lie between the counts before and after the dump
in_drill_db <"$here/row-counts.sql" >"$scratch/restored"
while IFS='|' read -r table count; do
  before=$(sed -n "s/^rows_before_$table=//p" "$marker")
  after=$(sed -n "s/^rows_after_$table=//p" "$marker")
  [ -n "$before" ] && [ -n "$after" ] || fail "the marker holds no count for $table"
  [ "$count" -ge "$before" ] && [ "$count" -le "$after" ] ||
    fail "$table holds $count rows; the backup counted $before before and $after after its dump"
done <"$scratch/restored"
tables=$(wc -l <"$scratch/restored" | tr -d ' ')

# a sample of the permanent files, decrypted and compared with their rows
in_drill_db >"$scratch/sample" <<SQL
select bucket || '|' || object_key || '|' || size_bytes || '|' || sha256 from files
  where bucket not in ('exports', 'uploads') and virus_scan = 'clean' and storage_driver = 'nas'
  order by random() limit $SAMPLE;
SQL
checked=0
while IFS='|' read -r bucket key size sha; do
  encrypted="$target/files/$bucket/$key.age"
  [ -f "$encrypted" ] || fail "the mirror holds no copy of $bucket/$key"
  plain="$scratch/file"
  age -d -i "$identity" -o "$plain" "$encrypted" || fail "could not decrypt $bucket/$key"
  [ "$(wc -c <"$plain" | tr -d ' ')" = "$size" ] || fail "$bucket/$key has another size than its row"
  [ "$(sha256sum "$plain" | cut -d ' ' -f 1)" = "$sha" ] || fail "$bucket/$key has another SHA-256 than its row"
  rm -f -- "$plain"
  checked=$((checked + 1))
done <"$scratch/sample"

took=$(($(date +%s) - started))
{
  date -u +%Y-%m-%dT%H:%M:%SZ
  echo "dump=$(basename -- "$dump")"
  echo "restore_seconds=$restore_seconds"
  echo "seconds=$took"
  echo "tables_checked=$tables"
  echo "files_checked=$checked"
} >"$status_dir/drill-last-success.part"
# the worker's operations check reads it as another user, past this script's umask; it holds
# times and counts only
chmod 644 "$status_dir/drill-last-success.part"
mv "$status_dir/drill-last-success.part" "$status_dir/drill-last-success"
echo "restore-drill: ok, $(basename -- "$dump") restored in $restore_seconds s, $tables tables and $checked files checked, $took s in all"
