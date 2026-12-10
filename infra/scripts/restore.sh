#!/bin/sh
# Restores an encrypted backup (docs/ops/RUNBOOK.md, section 2):
#   infra/scripts/restore.sh <settings folder> <dump.age> <identity file> <new database> [--files <folder>]
# Decrypts the dump with the age identity (the private key IT brings for the run) straight into
# pg_restore, into a NEW database of the deployment's PostgreSQL; it refuses the live database and
# any name that already exists, so a restore never writes over data. With --files it also decrypts
# the files mirror of the backup target into <folder> (the NAS layout: <bucket>/<key>), which must
# be empty or new. Nothing decrypted is written anywhere else; the identity file is only read.
# Bringing a restored database into service is a person's decision (RUNBOOK section 2).
set -eu
# the decrypted files are personal data: readable by their owner alone
umask 077

usage="usage: restore.sh <settings folder> <dump.age> <identity file> <new database> [--files <folder>]"
settings=${1:?$usage}
dump=${2:?$usage}
identity=${3:?$usage}
database=${4:?$usage}
files_to=
if [ "${5:-}" = --files ]; then files_to=${6:?$usage}; fi
# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
compose_file="$here/../docker-compose.prod.yml"

fail() {
  echo "restore: $1" >&2
  exit 1
}
setting() { sed -n "s/^$2=//p" "$settings/$1" | tail -n 1; }

command -v age >/dev/null || fail "age is not installed"
[ -r "$dump" ] || fail "cannot read the dump $dump"
[ -r "$identity" ] || fail "cannot read the identity file"
case "$database" in
  *[!a-z0-9_]* | '' | [0-9]*) fail "the database name may hold only a-z, 0-9 and _" ;;
esac
live=$(setting db.env POSTGRES_DB)
[ "$database" != "${live:-css_erp}" ] || fail "refused: $database is the live database"

compose() { docker compose -f "$compose_file" --env-file "$settings/compose.env" "$@"; }
as_superuser() {
  compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}

# a dump encrypted to another key fails here, before any database is made
age -d -i "$identity" "$dump" 2>/dev/null | head -c 5 | grep -q PGDMP ||
  fail "the dump does not open with this identity (encrypted to another key, or damaged)"

# the dump's owners and grants name these roles; on a new server run infra/db/logins.sh first
roles=$(echo "select count(*) from pg_roles where rolname in ('css_migrate', 'css_app', 'css_jobs_cleanup', 'css_readonly', 'css_erp_migrator', 'css_erp_api', 'css_erp_worker');" | as_superuser)
[ "$roles" = 7 ] || fail "the database roles are missing; run infra/db/logins.sh first (DEPLOYMENT section 5, step 3)"

exists=$(echo "select count(*) from pg_database where datname = '$database';" | as_superuser)
[ "$exists" = 0 ] || fail "the database $database already exists; choose a new name"
echo "create database $database;" | as_superuser || fail "could not create $database"

status=$(mktemp)
trap 'rm -f -- "$status"' EXIT
{
  if age -d -i "$identity" "$dump"; then echo 0 >"$status"; else echo 1 >"$status"; fi
} | compose exec -T postgres sh -c 'pg_restore --exit-on-error -U "$POSTGRES_USER" -d "$1"' sh "$database" ||
  fail "pg_restore failed; the partly restored database $database is left for inspection"
[ "$(cat "$status")" = 0 ] || fail "age could not decrypt the dump"
echo "restore: the database $database holds the dump $(basename -- "$dump")"

if [ -n "$files_to" ]; then
  mirror="$(setting backup.env BACKUP_TARGET)/files"
  [ -d "$mirror" ] || fail "no files mirror at $mirror"
  mkdir -p "$files_to"
  [ -z "$(ls -A "$files_to")" ] || fail "the folder $files_to is not empty"
  find "$mirror" -type f -name '*.age' | while read -r encrypted; do
    relative=${encrypted#"$mirror"/}
    out="$files_to/${relative%.age}"
    mkdir -p "$(dirname -- "$out")"
    age -d -i "$identity" -o "$out" "$encrypted" || fail "could not decrypt $relative"
  done
  echo "restore: the files mirror decrypted into $files_to"
fi
