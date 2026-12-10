#!/bin/sh
# One release of a deployment (docs/ops/DEPLOYMENT.md, section 5):
#   infra/scripts/release.sh <settings folder> <tag> [--no-backup]
# The images css-erp-{api,worker,tools,web}:<tag> are built (section 3) or loaded beforehand.
# Steps: (1) the checks before anything changes, (2) stop the API and the worker, start PostgreSQL,
# (3) the backup, kept apart from the nightly retention (--no-backup only on a first install, which
# has nothing to save), (4) the logins, (5) the migrations under the migrator login, (6) the grants
# of the new tag's roles.sql, (7) the new images up and healthy, (8) the smoke checks. A failure
# before the migrations starts the previous images again; a failure at or after them leaves the API
# and the worker stopped and names the two ways back, for a person to choose. On success the
# settings folder's compose.env names the new tag, so a later start uses it.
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
locked=
work=$(mktemp -d)
: >"$work/before"

stop_api_and_worker() {
  if compose "$tag" stop api worker >&2; then
    echo "release: the API and the worker are stopped; the web says the service is away." >&2
  else
    echo "release: COULD NOT STOP the API and the worker: run 'docker compose ... stop api worker' now" >&2
  fi
}
explain() {
  case "$stage" in
  checks)
    echo "release: FAILED during the checks; nothing was changed" >&2
    ;;
  stopped | backup | logins)
    echo "release: FAILED during the $stage, before the migrations" >&2
    if [ -n "$previous" ]; then
      echo "release: starting the previous images ($previous) again" >&2
      compose "$previous" up -d --wait --wait-timeout 300 api worker web >&2 ||
        echo "release: the previous images did not come up; look at 'docker compose ps'" >&2
    fi
    ;;
  record)
    echo "release: $tag serves, but $settings/compose.env could not be written: set CSS_ERP_TAG=$tag there by hand" >&2
    ;;
  *)
    echo "release: FAILED during the $stage, at or after the migrations" >&2
    stop_api_and_worker
    echo "release: choose one way back (docs/ops/RUNBOOK.md, section 2):" >&2
    if all=$(applied_migrations 2>/dev/null); then
      mine=$(printf '%s\n' "$all" | grep -vxF -f "$work/before" | grep . || true)
      if [ -n "$mine" ]; then
        echo "release:   1. undo this release's migrations, newest first, then release ${previous:-the previous tag} again:" >&2
        for m in $mine; do echo "release:        infra/scripts/rollback-migration.sh $settings $tag $m" >&2; done
      else
        echo "release:   1. this release applied no migration: release ${previous:-the previous tag} again" >&2
      fi
    else
      echo "release:   1. could not read the applied migrations: compare _prisma_migrations by hand with the list before the release, then undo this release's ones newest first (infra/scripts/rollback-migration.sh)" >&2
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
  [ -z "$locked" ] || rm -rf -- "$locked"
  rm -rf -- "$work"
}
trap on_exit EXIT
trap 'exit 1' INT TERM HUP

# 1. the checks: one release at a time; every settings file present, private and written in full;
# the images here; the compose file valid; the NAS mounted; room on the disks; the backup key
lock="$settings/.release-running"
mkdir "$lock" 2>/dev/null ||
  refuse "another release is running ($lock exists; after a crash, remove it once no release runs)"
locked=$lock
for f in compose.env db.env api.env worker.env tools.env backup.env; do
  [ -f "$settings/$f" ] || refuse "$settings/$f is missing"
  if [ "$(uname -s)" = Linux ] && [ -n "$(find "$settings/$f" -perm /077)" ]; then
    refuse "$settings/$f is readable by others; chmod 600 it"
  fi
done
if grep -l '^[A-Z0-9_]*=<' "$settings"/*.env >"$work/unwritten"; then
  refuse "values still to write by hand in: $(tr '\n' ' ' <"$work/unwritten")"
fi
grep -q '^CSS_ERP_TAG=' "$settings/compose.env" || refuse "$settings/compose.env has no CSS_ERP_TAG line"
previous=$(setting compose.env CSS_ERP_TAG)
for image in api worker tools web; do
  docker image inspect "css-erp-$image:$tag" >/dev/null 2>&1 ||
    refuse "the image css-erp-$image:$tag is not on this server"
done
if [ -n "$previous" ] && [ "$previous" != "$tag" ]; then
  for image in api worker web; do
    docker image inspect "css-erp-$image:$previous" >/dev/null 2>&1 ||
      say "WARNING the previous image css-erp-$image:$previous is gone, so a failure before the migrations cannot start it again"
  done
fi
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
# the grants of the new tag, from its own image, so they match its migrations
compose "$tag" --profile tools run --rm -T tools cat prisma/sql/roles.sql >"$work/roles.sql"
[ -s "$work/roles.sql" ] || refuse "the tools image of $tag holds no prisma/sql/roles.sql"
# the logins as SQL first, so a refused db.env stops the release here and not inside a pipe
sh "$repo/infra/db/logins.sh" "$settings/db.env" >"$work/logins.sql"
say "checks passed for $tag (running now: ${previous:-nothing})"

# 2. the API and the worker stop, so nothing writes from here to the migrations
stage=stopped
compose "$tag" stop api worker
compose "$tag" up -d --wait --wait-timeout 300 postgres

# 3. the backup of this moment, kept beside the nightly ones where their retention never removes
# it; the release keeps its five newest
if [ "$backup" = yes ]; then
  stage=backup
  sh "$here/backup.sh" "$settings"
  target=$(setting backup.env BACKUP_TARGET)
  taken=$(sed -n 's/^dump=//p' "$(setting backup.env BACKUP_STATUS_DIR)/backup-last-success")
  mkdir -p "$target/pre-release"
  dump="$target/pre-release/${taken%.dump.age}-$tag.dump.age"
  ln "$target/db/$taken" "$dump" 2>/dev/null || cp "$target/db/$taken" "$dump"
  find "$target/pre-release" -maxdepth 1 -name '*.dump.age' | sort -r | tail -n +6 |
    while IFS= read -r old; do rm -f -- "$old"; done
fi

# 4. the logins (made or given their passwords again), and the migrations applied so far
stage=logins
superuser <"$work/logins.sql"
installed=$(echo "select count(*) from pg_tables where schemaname = 'public' and tablename = '_prisma_migrations';" | superuser)
[ "$installed" = 0 ] || applied_migrations >"$work/before"

# 5. the migrations, the syncs and the job queues, under the migrator login
stage=migrations
compose "$tag" --profile tools run --rm -T migrate

# 6. the grants, after the migrations made every table they name
stage=grants
superuser <"$work/roles.sql"

# 7. the new images, healthy
stage=start
compose "$tag" up -d --wait --wait-timeout 300 api worker web

# 8. the smoke checks
stage=smoke
sh "$here/smoke.sh" "$settings"

# the new tag stays in the settings for every later start (written in place, keeping the mode)
stage=record
sed "s/^CSS_ERP_TAG=.*/CSS_ERP_TAG=$tag/" "$settings/compose.env" >"$work/compose.env"
cat "$work/compose.env" >"$settings/compose.env"
stage=finished
say "ok: $tag is serving (was ${previous:-nothing})${dump:+, backup $dump}"
