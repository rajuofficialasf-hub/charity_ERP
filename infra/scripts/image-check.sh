#!/bin/sh
# Checks the four production images of docker/app/Dockerfile once they are built and tagged
# css-erp-<target>:<tag> (docs/ops/DEPLOYMENT.md, section 3):
#   CHECK_DATABASE_URL=<a database url the api container can reach> infra/scripts/image-check.sh <tag>
# Each image runs as a user other than root; the API image holds no development tools, seed or
# sources; the API starts on the given database and answers its liveness probe, which proves it
# found the permissions file and the workflow templates; the worker's Chromium starts inside its
# sandbox under the seccomp profile. The database is only read; use a test or staging one. Its URL
# comes from the environment, so its password never stands on a command line.
set -eu

tag=${1:?usage: CHECK_DATABASE_URL=<url> image-check.sh <tag>}
: "${CHECK_DATABASE_URL:?usage: CHECK_DATABASE_URL=<url> image-check.sh <tag>}"
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
# the Docker client reads the profile itself: under Git Bash on Windows it needs the Windows path
seccomp_dir=$(CDPATH='' cd -- "$here/../seccomp" && { pwd -W 2>/dev/null || pwd; })
seccomp="$seccomp_dir/chromium.json"
name="css-erp-image-check-$$"

fail() {
  echo "image-check: $1" >&2
  exit 1
}

for target in api worker tools web; do
  uid=$(docker run --rm --entrypoint id "css-erp-$target:$tag" -u) || fail "$target does not start"
  [ "$uid" != 0 ] || fail "$target runs as root"
  echo "ok   $target runs as user $uid"
done

docker run --rm --entrypoint sh "css-erp-api:$tag" -c \
  'for p in node_modules/tsx node_modules/vitest node_modules/prisma node_modules/.pnpm/tsx@* seed src scripts test prisma; do
     if [ -e "$p" ]; then echo "$p"; exit 1; fi
   done' >/dev/null || fail "the api image holds development files"
echo "ok   api holds no development tools, seed or sources"

# development mode with throwaway secrets made for this run: the image and its shipped files are
# what is checked, not a deployment's configuration
secret() { od -An -tx1 -N24 /dev/urandom | tr -d ' \n'; }
DATABASE_URL=$CHECK_DATABASE_URL
export DATABASE_URL
docker run -d --name "$name" --add-host host.docker.internal:host-gateway \
  -e NODE_ENV=development -e DATABASE_URL -e JOBS_INLINE=false \
  -e STORAGE_DRIVER=nas -e STORAGE_ROOT=/tmp/storage -e FILE_SCANNER=skip \
  -e CURSOR_SECRET="$(secret)" -e JWT_SECRET="$(secret)" -e AUTH_CSRF_SECRET="$(secret)" \
  -e OTP_SECRET="$(secret)" -e LOCAL_KEY_SECRET="$(secret)" \
  "css-erp-api:$tag" >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
live=""
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if docker exec "$name" node -e \
    "fetch('http://127.0.0.1:4000/api/v1/livez').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" \
    2>/dev/null; then
    live=yes
    break
  fi
  sleep 1
done
if [ -z "$live" ]; then
  docker logs "$name" 2>&1 | tail -n 20 >&2
  fail "the api did not answer livez"
fi
echo "ok   api started and answered livez"

out=$(docker run --rm --security-opt "seccomp=$seccomp" --entrypoint node "css-erp-worker:$tag" -e \
  "require('playwright-core').chromium.launch({ chromiumSandbox: true }).then((b) => b.close()).then(() => console.log('sandbox ok'))") ||
  fail "the worker's Chromium did not start in its sandbox"
[ "$out" = "sandbox ok" ] || fail "the worker's sandbox check printed: $out"
echo "ok   worker's Chromium started inside its sandbox"
