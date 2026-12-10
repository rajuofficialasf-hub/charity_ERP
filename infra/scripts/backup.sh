#!/bin/sh
# The nightly backup of a deployment (docs/ops/RUNBOOK.md, section 1), run by cron on the server:
#   infra/scripts/backup.sh <settings folder>
# Reads backup.env (target, recipient, status folder) and compose.env (the compose project and the
# NAS folder) of the deployment's settings folder, then:
#  1. dumps the database with pg_dump -Fc inside the postgres container and encrypts it with age
#     to the recipient public key: <target>/db/<UTC stamp>.dump.age;
#  2. encrypts every permanent stored file the mirror does not hold yet into
#     <target>/files/<bucket>/<key>.age, with its thumbnails and its .meta.json: the files whose
#     scan passed, never an export, an upload part or a file infected or not yet cleared. Stored
#     files never change, so each is encrypted once;
#  3. writes the marker <status folder>/backup-last-success: the time on the first line, then
#     key=value lines (the dump, the files, the row counts the restore drill compares).
# Nothing is ever decrypted here: the private key stays off the server. Needs docker and age.
set -eu

settings=${1:?usage: backup.sh <settings folder>}
# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
compose_file="$here/../docker-compose.prod.yml"

fail() {
  echo "backup: $1" >&2
  exit 1
}
# a value of a settings file, without sourcing it (values may hold spaces)
setting() { sed -n "s/^$2=//p" "$settings/$1" | tail -n 1; }

for f in backup.env compose.env; do [ -r "$settings/$f" ] || fail "cannot read $settings/$f"; done
command -v age >/dev/null || fail "age is not installed"
command -v docker >/dev/null || fail "docker is not installed"

target=$(setting backup.env BACKUP_TARGET)
recipient=$(setting backup.env BACKUP_RECIPIENT)
status_dir=$(setting backup.env BACKUP_STATUS_DIR)
same_fs=$(setting backup.env BACKUP_ALLOW_SAME_FS)
storage=$(setting compose.env CSS_STORAGE_DIR)
[ -n "$target" ] || fail "BACKUP_TARGET is not set"
[ -n "$status_dir" ] || fail "BACKUP_STATUS_DIR is not set"
[ -n "$storage" ] || fail "CSS_STORAGE_DIR is not set"
case "$recipient" in
  age1*) ;;
  *) fail "BACKUP_RECIPIENT is not an age public key (age1...)" ;;
esac
[ -d "$target" ] || fail "the target $target does not exist (is the backup disk mounted?)"
[ -d "$storage" ] || fail "the storage folder $storage does not exist (is the NAS mounted?)"
mkdir -p "$status_dir"

# the backup lives apart from what it saves: never inside the storage folder, never on the disk of
# the storage folder or of Docker's volumes, except on a local staging copy that says so
target_real=$(CDPATH='' cd -- "$target" && pwd -P)
storage_real=$(CDPATH='' cd -- "$storage" && pwd -P)
case "$target_real/" in
  "$storage_real"/*) fail "the target is inside the storage folder" ;;
esac
if [ "$same_fs" != 1 ]; then
  device() { df -P "$1" 2>/dev/null | awk 'NR == 2 { print $1 }'; }
  docker_root=$(docker info --format '{{.DockerRootDir}}' 2>/dev/null || true)
  [ "$(device "$target")" != "$(device "$storage")" ] ||
    fail "the target is on the storage folder's disk"
  [ -n "$docker_root" ] && [ -d "$docker_root" ] ||
    fail "cannot find Docker's data folder to compare disks with"
  [ "$(device "$target")" != "$(device "$docker_root")" ] ||
    fail "the target is on the disk of Docker's volumes, where the database lives"
fi

compose() { docker compose -f "$compose_file" --env-file "$settings/compose.env" "$@"; }
psql_db() {
  compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -X -q -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}

mkdir -p "$target/db" "$target/files"
lock="$target/.backup-running"
if ! mkdir "$lock" 2>/dev/null; then
  # a lock whose process has ended was left by a crash; any other means a backup is running
  holder=$(cat "$lock/pid" 2>/dev/null || true)
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    echo "backup: removing the lock of an ended run (process $holder)" >&2
    rm -rf -- "$lock"
    mkdir "$lock" || fail "could not take the lock $lock"
  else
    fail "another backup is running ($lock, process ${holder:-unknown})"
  fi
fi
echo $$ >"$lock/pid"
work=$(mktemp -d)
writing=
cleanup() {
  rm -rf -- "$work" "$lock"
  rm -f -- "$target/db/"*.part
  # a file of the mirror cut short by a failure never stays half written
  [ -z "$writing" ] || rm -f -- "$writing"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
# a file of the mirror cut short by a crash (no cleanup ran) is written again from the start
find "$target/files" -name '*.age.part' -exec rm -f -- {} +

started=$(date +%s)
stamp=$(date -u +%Y%m%dT%H%M%SZ)

psql_db <"$here/row-counts.sql" >"$work/before" || fail "could not count the rows"

dump="$target/db/$stamp.dump.age"
{
  # an if keeps set -e from ending this part of the pipe before it records the result
  if compose exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"'; then
    echo 0 >"$work/dump-status"
  else
    echo 1 >"$work/dump-status"
  fi
} | age -r "$recipient" -o "$dump.part" || fail "age could not encrypt the dump"
[ "$(cat "$work/dump-status")" = 0 ] || fail "pg_dump failed"
mv "$dump.part" "$dump"
dump_bytes=$(wc -c <"$dump" | tr -d ' ')

psql_db <"$here/row-counts.sql" >"$work/after" || fail "could not count the rows"

# every object of the permanent files, its thumbnails and its meta file
psql_db >"$work/objects" <<'SQL' || fail "could not list the files"
select bucket || '|' || key from (
  select bucket, object_key as key from files
    where bucket not in ('exports', 'uploads') and virus_scan = 'clean' and storage_driver = 'nas'
  union all select bucket, thumbnail_small_key from files
    where bucket not in ('exports', 'uploads') and virus_scan = 'clean' and storage_driver = 'nas'
      and thumbnail_small_key is not null
  union all select bucket, thumbnail_medium_key from files
    where bucket not in ('exports', 'uploads') and virus_scan = 'clean' and storage_driver = 'nas'
      and thumbnail_medium_key is not null
) o order by 1;
SQL
off_nas=$(echo "select count(*) from files where storage_driver <> 'nas' and bucket not in ('exports', 'uploads');" | psql_db)
# kept files the scan has not cleared yet (pending, failed): taken on a later night once clean
not_cleared=$(echo "select count(*) from files where virus_scan in ('pending', 'failed') and bucket not in ('exports', 'uploads');" | psql_db)

new=0
held=0
missing=0
while IFS='|' read -r bucket key; do
  case "$bucket/$key" in
    *..* | /* | *//*) fail "refused a stored key that leaves its folder: $bucket/$key" ;;
  esac
  for suffix in '' '.meta.json'; do
    source="$storage/$bucket/$key$suffix"
    mirror="$target/files/$bucket/$key$suffix.age"
    if [ -e "$mirror" ]; then
      [ -n "$suffix" ] || held=$((held + 1))
      continue
    fi
    if [ ! -f "$source" ]; then
      [ -n "$suffix" ] || {
        missing=$((missing + 1))
        echo "backup: WARNING the stored file $bucket/$key is missing" >&2
      }
      continue
    fi
    mkdir -p "$(dirname -- "$mirror")"
    writing="$mirror.part"
    age -r "$recipient" -o "$writing" "$source" || fail "age could not encrypt $bucket/$key$suffix"
    mv "$writing" "$mirror"
    writing=
    [ -n "$suffix" ] || new=$((new + 1))
  done
done <"$work/objects"

took=$(($(date +%s) - started))
marker="$status_dir/backup-last-success"
{
  date -u +%Y-%m-%dT%H:%M:%SZ
  echo "dump=$stamp.dump.age"
  echo "dump_bytes=$dump_bytes"
  echo "files_new=$new"
  echo "files_held=$held"
  echo "files_missing=$missing"
  echo "files_off_nas=$off_nas"
  echo "files_not_cleared=$not_cleared"
  echo "seconds=$took"
  sed 's/^\([a-z_]*\)|/rows_before_\1=/' "$work/before"
  sed 's/^\([a-z_]*\)|/rows_after_\1=/' "$work/after"
} >"$marker.part"
# the worker's operations check reads it as another user; it holds times and counts only
chmod 644 "$marker.part"
mv "$marker.part" "$marker"

echo "backup: ok $stamp, dump $dump_bytes bytes, files $new new, $held already held, $missing missing, $took s"
[ "$missing" = 0 ] || echo "backup: WARNING $missing stored files are missing from the NAS" >&2
