#!/bin/sh
# Undo one migration after a failed release (docs/ops/RUNBOOK.md, section 2):
#   infra/scripts/rollback-migration.sh <settings folder> <tag> <migration name>
# Only the newest applied migration, so several are undone newest first, and only while the API
# and the worker are stopped. Its down.sql, from the tools image of the release that applied it
# (<tag>), runs in one transaction as the migrator login with Prisma's record of it. Read the
# deploy note of the migration first (DEPLOYMENT section 5): a down.sql may stop before changing
# anything, or keep rows it names.
set -eu

usage="usage: rollback-migration.sh <settings folder> <tag> <migration name>"
settings=${1:?$usage}
tag=${2:?$usage}
name=${3:?$usage}
case "$name" in
*[!a-z0-9_]* | '')
  echo "rollback-migration: a migration name holds lower-case letters, digits and underscores" >&2
  exit 1
  ;;
esac
# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
compose_file="$here/../docker-compose.prod.yml"

fail() {
  echo "rollback-migration: $1" >&2
  exit 1
}
compose() { CSS_ERP_TAG=$tag docker compose -f "$compose_file" --env-file "$settings/compose.env" "$@"; }
superuser() {
  compose exec -T postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}

work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
trap 'exit 1' INT TERM HUP

# a restarting or paused API counts as running; a status that cannot be read refuses too
running=$(compose ps --services --status running --status restarting --status paused api worker) ||
  fail "could not read whether the API and the worker run"
[ -z "$running" ] || fail "stop the API and the worker first (running: $(echo "$running" | tr '\n' ' '))"
newest=$(echo "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by finished_at desc, migration_name desc limit 1;" | superuser)
[ "$name" = "$newest" ] || fail "$name is not the newest applied migration ($newest); undo that one first"

# the down.sql of the tools image of the release that applied it; it runs in one
# transaction as the migrator, who owns the schema, so anything it makes again belongs to it
compose --profile tools run --rm -T tools cat "prisma/migrations/$name/down.sql" >"$work/down.sql" ||
  fail "no down.sql for $name in the tools image"
grep -q '[^[:space:]]' "$work/down.sql" || fail "the down.sql of $name is empty"
{
  echo "set role css_erp_migrator;"
  # a down.sql's own BEGIN or COMMIT line would end the one transaction early, before the record
  # below; the whole file already runs as one transaction, so those lines are left out
  grep -viE '^[[:space:]]*(begin|commit|start transaction)[[:space:]]*;[[:space:]]*$' "$work/down.sql"
  # Prisma's own record of the migration, in the same transaction: a later migrate deploy applies
  # it again ('migrate resolve --rolled-back' accepts only a migration that failed); no record
  # means nothing was undone
  echo "do \$\$ begin
  update _prisma_migrations set rolled_back_at = now() where migration_name = '$name' and rolled_back_at is null;
  if not found then raise exception 'no applied record of $name'; end if;
end \$\$;"
} | compose exec -T postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -q --single-transaction -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
echo "rollback-migration: $name undone; release the previous tag next (infra/scripts/release.sh)"
