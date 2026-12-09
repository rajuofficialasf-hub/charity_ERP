#!/bin/sh
# Prints infra/db/logins.sql with the deployment's login names and passwords from its db.env, for
# the release to pipe into psql as the superuser:
#   infra/db/logins.sh <env-dir>/db.env | docker compose ... exec -T postgres psql ...
# The passwords never appear on a command line. Each must be 24 or more letters, digits, '-' or
# '_' (what gen-secrets.sh writes), so it is safe inside the SQL quotes.
set -eu

env_file=${1:?usage: logins.sh <db.env>}
[ -r "$env_file" ] || { echo "logins.sh: cannot read $env_file" >&2; exit 1; }
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

value() {
  sed -n "s/^$1=//p" "$env_file" | tail -n 1
}

check_password() {
  case $2 in
    '' | *[!A-Za-z0-9_-]*)
      echo "logins.sh: $1 must hold only letters, digits, '-' and '_'" >&2
      exit 1
      ;;
  esac
  if [ "${#2}" -lt 24 ]; then
    echo "logins.sh: $1 must be at least 24 characters" >&2
    exit 1
  fi
}

migrator_password=$(value CSS_MIGRATOR_PASSWORD)
api_password=$(value CSS_API_PASSWORD)
worker_password=$(value CSS_WORKER_PASSWORD)
check_password CSS_MIGRATOR_PASSWORD "$migrator_password"
check_password CSS_API_PASSWORD "$api_password"
check_password CSS_WORKER_PASSWORD "$worker_password"

sed \
  -e "s/__MIGRATOR_PASSWORD__/$migrator_password/g" \
  -e "s/__API_PASSWORD__/$api_password/g" \
  -e "s/__WORKER_PASSWORD__/$worker_password/g" \
  -e 's/__MIGRATOR__/css_erp_migrator/g' \
  -e 's/__API__/css_erp_api/g' \
  -e 's/__WORKER__/css_erp_worker/g' \
  "$here/logins.sql"
