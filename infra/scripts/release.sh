#!/bin/sh
# One release of a deployment (docs/ops/DEPLOYMENT.md, section 5):
#   infra/scripts/release.sh <settings folder> <tag> [--no-backup]
# The images css-erp-{api,worker,tools,web}:<tag> are built (section 3) or loaded beforehand.
# Steps: (1) the checks before anything changes, (2) the backup (--no-backup only on a first
# install, which has nothing to save), (3) stop the API and the worker, start PostgreSQL, (4) the
# logins and the grants, (5) the migrations under the migrator login, (6) the grants again for the
# new tables, (7) the new images up and healthy, (8) the smoke checks. A failure before the
# migrations starts the previous images again; a failure at or after them leaves the API and the
# worker stopped and names the two ways back, for a person to choose. On success the settings
# folder's compose.env names the new tag, so a later start uses it.
set -eu

usage="usage: release.sh <settings folder> <tag> [--no-backup]"
settings=${1:?$usage}
tag=${2:?$usage}
backup=yes
[ "${3:-}" != --no-backup ] || backup=no
case "$tag" in
*[!A-Za-z0-9._-]*)
  echo "release: the tag may hold letters, digits, dots, dashes and underscores only" >&2
  exit 1
  ;;
esac
# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
repo="$here/../.."
compose_file="$here/../docker-compose.prod.yml"

say() { echo "release: $1"; }
refuse() {
  echo "release: $1" >&2
  exit 1
}
setting() { sed -n "s/^$2=//p" "$settings/$1" | tail -n 1; }
# the first argument is the tag the images take, the rest go to docker compose
compose() {
  t=$1
  shift
  CSS_ERP_TAG=$t docker compose -f "$compose_file" --env-file "$settings/compose.env" "$@"
}
superuser() {
  compose "$tag" exec -T postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}
applied_migrations() {
  echo "select migration_name from _prisma_migrations where finished_at is not null and rolled_back_at is null order by finished_at desc, migration_name desc;" |
    superuser
}

stage=checks
previous=
dump=
work=$(mktemp -d)
: >"$work/before"

explain() {
  case "$stage" in
  checks | backup)
    echo "release: FAILED during the $stage; nothing was changed" >&2
    ;;
  stopped | logins)
    echo "release: FAILED during the $stage, before the migrations" >&2
    if [ -n "$previous" ]; then
      echo "release: starting the previous images ($previous) again" >&2
      compose "$previous" up -d --wait --wait-timeout 300 api worker web >&2 ||
        echo "release: the previous images did not come up; look at 'docker compose ps'" >&2
    fi
    ;;
  *)
    echo "release: FAILED during the $stage, at or after the migrations" >&2
    compose "$tag" stop api worker >&2 || true
    echo "release: the API and the worker are stopped; the web says the service is away." >&2
    echo "release: choose one way back (docs/ops/RUNBOOK.md, section 2):" >&2
    mine=$(applied_migrations 2>/dev/null | grep -vxF -f "$work/before" || true)
    if [ -n "$mine" ]; then
      echo "release:   1. undo this release's migrations, newest first, then release ${previous:-the previous tag} again:" >&2
      for m in $mine; do echo "release:        infra/scripts/rollback-migration.sh $settings $tag $m" >&2; done
    else
      echo "release:   1. this release applied no migration: release ${previous:-the previous tag} again" >&2
    fi
    if [ -n "$dump" ]; then
      echo "release:   2. restore the backup this release took first, $dump, with infra/scripts/restore.sh" >&2
    else
      echo "release:   2. restore the newest backup with infra/scripts/restore.sh; this release took none" >&2
    fi
    ;;
  esac
}
on_exit() {
  code=$?
  [ "$code" = 0 ] || explain
  rm -rf -- "$work"
}
trap on_exit EXIT
trap 'exit 1' INT TERM HUP

# 1. the checks: every settings file present, private and written in full; the images here; the
# compose file valid; the NAS mounted; room on the disks; the backup key present
for f in compose.env db.env api.env worker.env tools.env backup.env; do
  [ -f "$settings/$f" ] || refuse "$settings/$f is missing"
  if [ "$(uname -s)" = Linux ] && [ -n "$(find "$settings/$f" -perm /077)" ]; then
    refuse "$settings/$f is readable by others; chmod 600 it"
  fi
done
if grep -l '^[A-Z0-9_]*=<' "$settings"/*.env >"$work/unwritten"; then
  refuse "values still to write by hand in: $(tr '\n' ' ' <"$work/unwritten")"
fi
previous=$(setting compose.env CSS_ERP_TAG)
for image in api worker tools web; do
  docker image inspect "css-erp-$image:$tag" >/dev/null 2>&1 ||
    refuse "the image css-erp-$image:$tag is not on this server"
done
compose "$tag" config -q
storage=$(setting compose.env CSS_STORAGE_DIR)
# IT writes this file once on the NAS share after mounting it; a folder without the share lacks it
[ -f "$storage/.css-erp-storage" ] || refuse "$storage/.css-erp-storage is missing: is the NAS mounted?"
min_free_kb=$((${RELEASE_MIN_FREE_GB:-5} * 1024 * 1024))
for dir in "$storage" "$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || true)"; do
  [ -n "$dir" ] && [ -d "$dir" ] || continue
  free=$(df -Pk "$dir" | awk 'NR == 2 { print $4 }')
  [ "$free" -ge "$min_free_kb" ] || refuse "only $((free / 1024)) MB free under $dir"
done
if [ "$backup" = yes ]; then
  case "$(setting backup.env BACKUP_RECIPIENT)" in
  age1*) ;;
  *) refuse "backup.env names no age public key" ;;
  esac
fi
say "checks passed for $tag (running now: ${previous:-nothing})"

# 2. the backup, before anything changes
if [ "$backup" = yes ]; then
  stage=backup
  sh "$here/backup.sh" "$settings"
  dump=$(sed -n 's/^dump=//p' "$(setting backup.env BACKUP_STATUS_DIR)/backup-last-success")
fi

# 3. the API and the worker stop, so nothing writes while the schema changes
stage=stopped
compose "$tag" stop api worker
compose "$tag" up -d --wait --wait-timeout 300 postgres

# 4. the logins, and the grants on the tables that exist (none on a first install)
stage=logins
sh "$repo/infra/db/logins.sh" "$settings/db.env" | superuser
installed=$(echo "select count(*) from pg_tables where schemaname = 'public' and tablename = '_prisma_migrations';" | superuser)
if [ "$installed" = 1 ]; then
  superuser <"$repo/apps/api/prisma/sql/roles.sql"
  applied_migrations >"$work/before"
fi

# 5. the migrations, the syncs and the job queues, under the migrator login
stage=migrations
compose "$tag" --profile tools run --rm migrate

# 6. the grants again, for the tables the migrations added
stage=grants
superuser <"$repo/apps/api/prisma/sql/roles.sql"

# 7. the new images, healthy
stage=start
compose "$tag" up -d --wait --wait-timeout 300 api worker web

# 8. the smoke checks
stage=smoke
sh "$here/smoke.sh" "$settings"

# the new tag stays in the settings for every later start (written in place, keeping the mode)
sed "s/^CSS_ERP_TAG=.*/CSS_ERP_TAG=$tag/" "$settings/compose.env" >"$work/compose.env"
cat "$work/compose.env" >"$settings/compose.env"
stage=finished
say "ok: $tag is serving (was ${previous:-nothing})${dump:+, backup $dump}"
