#!/bin/sh
# The checks after a deployment or a release (docs/ops/DEPLOYMENT.md, section 5):
#   infra/scripts/smoke.sh <settings folder>
# Through Caddy on this server, by the site's own name: livez and readyz answer pass, the page is
# served with no-cache and a hashed file as immutable, the public settings answer 200 and a request
# without a session 401, plus framing refused. Inside: no demo account (an @example.org address)
# exists, and the worker's Chromium starts inside its sandbox. Prints one line per check and
# exits non-zero on the first failure.
set -eu

settings=${1:?usage: smoke.sh <settings folder>}
# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
compose_file="$here/../docker-compose.prod.yml"

setting() { sed -n "s/^$2=//p" "$settings/$1" | tail -n 1; }
compose() { docker compose -f "$compose_file" --env-file "$settings/compose.env" "$@"; }
fail() {
  echo "smoke: FAILED: $1" >&2
  exit 1
}
# the bodies go to a file of our own: a Windows curl cannot open /dev/null
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
trap 'exit 1' INT TERM HUP
ok() { echo "smoke: ok   $1"; }

site=$(setting compose.env SITE_ADDRESS)
port=$(setting compose.env CSS_HTTPS_PORT)
port=${port:-443}
[ -n "$site" ] || fail "SITE_ADDRESS is not set"
# the server asks itself by the site's name; Caddy's own certificate authority (a local staging
# copy) is not in this machine's trust store, a real certificate is checked
insecure=
[ "$(setting compose.env CADDY_TLS)" != internal ] || insecure=-k
get() {
  curl -sS $insecure --max-time 20 --resolve "$site:$port:127.0.0.1" "$@"
}
base="https://$site:$port"

body=$(get "$base/api/v1/livez") || fail "livez did not answer"
case "$body" in *'"pass"'*) ok "livez" ;; *) fail "livez answered $body" ;; esac
body=$(get "$base/api/v1/readyz") || fail "readyz did not answer"
case "$body" in *'"pass"'*) ok "readyz" ;; *) fail "readyz answered $body" ;; esac

headers=$(get -D - -o "$work/body" "$base/") || fail "the page did not answer"
echo "$headers" | grep -qi '^cache-control: no-cache' || fail "the page is not served with no-cache"
echo "$headers" | grep -qi '^x-frame-options: deny' || fail "the page may be framed"
ok "the page with no-cache, framing refused"
asset=$(get "$base/" | grep -o '/assets/[^"]*\.js' | head -n 1)
[ -n "$asset" ] || fail "the page names no hashed file"
get -D - -o "$work/body" "$base$asset" | grep -qi '^cache-control: public, max-age=31536000, immutable' ||
  fail "$asset is not served as immutable"
ok "the hashed files as immutable"

code=$(get -o "$work/body" -w '%{http_code}' "$base/api/v1/public/settings")
[ "$code" = 200 ] || fail "the public settings answered $code"
ok "the public settings 200"
code=$(get -o "$work/body" -w '%{http_code}' "$base/api/v1/auth/me")
[ "$code" = 401 ] || fail "a request without a session answered $code, not 401"
ok "a request without a session 401"

demo=$(compose exec -T postgres sh -c 'psql -X -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select count(*) from users where email ilike '"'"'%@example.org'"'"'"')
[ "$demo" = 0 ] || fail "$demo demo accounts (@example.org) exist"
ok "no demo account"

compose exec -T worker node -e "require('playwright-core').chromium.launch({ chromiumSandbox: true }).then((b) => b.close()).then(() => console.log('sandbox ok'))" 2>&1 |
  grep -q 'sandbox ok' || fail "the worker's Chromium did not start inside its sandbox"
ok "the worker's Chromium in its sandbox"
