#!/bin/sh
# The staging drill (docs/ops/DEPLOYMENT.md, "Deployment procedure"): on a machine with nothing deployed, a
# release of one tag goes through every step IT takes with a new server, then backs it up and
# restores it:
#   infra/scripts/staging-drill.sh <tag>
#  1. a settings folder from the local staging examples (gen-secrets.sh), its paths written in,
#     and a throwaway age key pair;
#  2. Mailpit and ClamAV, then release.sh <folder> <tag> --no-backup (logins, migrations, grants,
#     the services, the smoke checks);
#  3. the first Main Admin through the tools image, the password set through its link and a
#     sign-in with it;
#  4. no seed data and no dummy code in the deployment: one account, no demo address, the dummy
#     code off in the API and the worker;
#  5. with DRILL_ZAP=1, the ZAP baseline scan of the copy's web origin (zap-baseline.sh), its
#     reports in test-results/zap/;
#  6. backup.sh, then restore-drill.sh with the throwaway key.
# CI runs it on every pull request with the images it has just built. The images come from the
# tag; nothing is pulled. Everything lives in its own compose project and folder, removed at the
# end unless DRILL_KEEP=1. Settings (environment): DRILL_DIR (an empty or missing folder; default a
# new temporary one), DRILL_PROJECT (css-erp-drill), DRILL_HTTP_PORT (80), DRILL_HTTPS_PORT (443),
# DRILL_MAILPIT_PORT (18025), DRILL_SUBNET (10.251.0.0/29), DRILL_ZAP (off; 1 runs the scan). No
# secret is ever printed.
set -eu
umask 077

tag=${1:?usage: staging-drill.sh <tag>}
# the tag is written into the settings files, so it is a plain image tag and nothing more
case $tag in
  *[!A-Za-z0-9._-]* | [.-]*)
    echo "staging-drill: FAILED: the tag may hold only letters, digits, dot, dash and underscore" >&2
    exit 1
    ;;
esac
# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
compose_file="$here/../docker-compose.prod.yml"
project=${DRILL_PROJECT:-css-erp-drill}

fail() {
  echo "staging-drill: FAILED: $1" >&2
  exit 1
}
step() { echo "staging-drill: $1"; }
for program in docker age age-keygen curl; do
  command -v "$program" >/dev/null 2>&1 || fail "$program is not installed"
done

if [ -n "${DRILL_DIR:-}" ]; then
  mkdir -p "$DRILL_DIR"
  [ -z "$(ls -A "$DRILL_DIR")" ] || fail "$DRILL_DIR is not empty"
  dir=$DRILL_DIR
else
  dir=$(mktemp -d)
fi
dir=$(CDPATH='' cd -- "$dir" && { pwd -W 2>/dev/null || pwd; })
settings="$dir/settings"
compose() {
  docker compose -f "$compose_file" --env-file "$settings/compose.env" \
    --profile scanner --profile local "$@"
}
superuser() {
  compose exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -Atq -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}

cleanup() {
  status=$?
  if [ "${DRILL_KEEP:-}" = 1 ]; then
    echo "staging-drill: left running: project $project, folder $dir" >&2
  else
    # the drill's own project and folder only; its volumes hold nothing but the drill's data
    [ ! -f "$settings/compose.env" ] || compose down -v --remove-orphans >/dev/null 2>&1 || true
    # files the containers wrote belong to their user; what this user cannot remove stays behind
    rm -rf -- "$dir" 2>/dev/null || echo "staging-drill: some files under $dir were left" >&2
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

step "settings in $dir"
sh "$here/gen-secrets.sh" "$settings" local-staging-example >/dev/null
mkdir -p "$dir/storage" "$dir/status" "$dir/backups"
: >"$dir/storage/.css-erp-storage"
# the containers run as their image's own user, not this one: the stored files' folder takes
# their writes and the status folder their reads (on a server, the NAS share and the status folder
# are given to that user once)
chmod 777 "$dir/storage"
chmod 755 "$dir/status"
age-keygen -o "$dir/drill-key.txt" 2>/dev/null
recipient=$(age-keygen -y "$dir/drill-key.txt")
# one value per line, written with the file's own name so each line is replaced whole
set_value() {
  file="$settings/$1"
  # | is the sed separator: no path or value here holds one
  sed "s|^$2=.*|$2=$3|" "$file" >"$file.new" && mv -- "$file.new" "$file"
  grep -q "^$2=$3\$" "$file" || fail "$2 could not be written into $1"
}
set_value compose.env COMPOSE_PROJECT_NAME "$project"
set_value compose.env CSS_ERP_TAG "$tag"
set_value compose.env CSS_ENV_DIR "$settings"
set_value compose.env CSS_STORAGE_DIR "$dir/storage"
set_value compose.env CSS_BACKUP_STATUS_DIR "$dir/status"
set_value compose.env CSS_HTTP_PORT "${DRILL_HTTP_PORT:-80}"
set_value compose.env CSS_HTTPS_PORT "${DRILL_HTTPS_PORT:-443}"
set_value compose.env CSS_MAILPIT_PORT "${DRILL_MAILPIT_PORT:-18025}"
set_value compose.env CSS_FRONTEND_SUBNET "${DRILL_SUBNET:-10.251.0.0/29}"
set_value backup.env BACKUP_TARGET "$dir/backups"
set_value backup.env BACKUP_STATUS_DIR "$dir/status"
set_value backup.env BACKUP_RECIPIENT "$recipient"
chmod 600 "$settings"/*.env

step "Mailpit and ClamAV"
compose up -d --wait --wait-timeout 600 mailpit clamav >/dev/null

step "release $tag"
sh "$here/release.sh" "$settings" "$tag" --no-backup

step "the first Main Admin"
job_id=DRILL-ADMIN-1
compose --profile tools run --rm -T tools pnpm -s admin:bootstrap --job-id "$job_id" \
  --name "Staging drill" --designation "Release check" --email drill-admin@css-erp.test \
  >"$dir/bootstrap.out" || fail "admin:bootstrap refused"
token=$(sed -n 's|.*/invite#||p' "$dir/bootstrap.out" | head -n 1)
[ -n "$token" ] || fail "admin:bootstrap printed no set-password link"

site=$(sed -n 's/^SITE_ADDRESS=//p' "$settings/compose.env")
port=${DRILL_HTTPS_PORT:-443}
base="https://$site:$port/api/v1"
# a write carries the page's origin, as the browser sends it from the app (the API refuses any
# other); Caddy's own certificate authority signs the local copy's certificate
origin=$(sed -n 's/^APP_ORIGIN=//p' "$settings/api.env")
post() {
  curl -sS -k --max-time 20 --resolve "$site:$port:127.0.0.1" -o "$dir/answer" \
    -w '%{http_code}' -H 'content-type: application/json' -H "origin: $origin" \
    --data @"$2" "$base$1"
}
# the status and the error code of a refused answer; never its values
refused() {
  code=$(sed -n 's/.*"code":"\([a-z_.]*\)".*/\1/p' "$dir/answer" | head -n 1)
  fail "$1 (status $2${code:+, $code})"
}
# upper case and a digit, longer than a global role's twelve characters
password="Drill1$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')"
printf '{"token":"%s","password":"%s"}' "$token" "$password" >"$dir/accept.json"
status=$(post /auth/invitations/accept "$dir/accept.json")
[ "$status" = 204 ] || refused "the set-password link was refused" "$status"
printf '{"loginId":"%s","password":"%s"}' "$job_id" "$password" >"$dir/login.json"
status=$(post /auth/login "$dir/login.json")
[ "$status" = 200 ] || refused "the Main Admin could not sign in" "$status"
access=$(sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p' "$dir/answer")
[ -n "$access" ] || fail "the sign-in returned no access token"
me=$(curl -sS -k --max-time 20 --resolve "$site:$port:127.0.0.1" -o "$dir/answer" \
  -w '%{http_code}' -H "authorization: Bearer $access" "$base/auth/me")
[ "$me" = 200 ] || fail "the signed-in Main Admin was refused ($me)"
rm -f -- "$dir/bootstrap.out" "$dir/accept.json" "$dir/login.json" "$dir/answer"
step "ok   the Main Admin set a password and signed in"

step "no seed data and no dummy code"
users=$(echo "select count(*) from users;" | superuser) || fail "the accounts could not be counted"
[ "$users" = 1 ] || fail "$users accounts exist where the Main Admin alone should"
demo=$(echo "select count(*) from users where email like '%@example.org';" | superuser)
[ "$demo" = 0 ] || fail "a demo account exists"
for service in api worker; do
  dummy=$(compose exec -T "$service" sh -c 'printf %s "${OTP_DUMMY_ENABLED:-}"')
  case "$dummy" in
    '' | false | 0) ;;
    *) fail "the dummy code is on in the $service" ;;
  esac
done
step "ok   one account, no demo address, the dummy code off"

if [ "${DRILL_ZAP:-}" = 1 ]; then
  step "the ZAP baseline scan"
  sh "$here/zap-baseline.sh" "https://$site:$port/" --host-gateway || fail "the ZAP baseline scan"
  step "ok   the ZAP baseline scan"
fi

step "backup and restore drill"
sh "$here/backup.sh" "$settings"
sh "$here/restore-drill.sh" --identity "$dir/drill-key.txt" "$settings"
[ -s "$dir/status/drill-last-success" ] || fail "the restore drill wrote no marker"

step "ok: $tag released, signed in, backed up and restored"
