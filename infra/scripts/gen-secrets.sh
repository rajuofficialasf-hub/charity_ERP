#!/bin/sh
# Makes a deployment's folder of settings from the examples (docs/ops/DEPLOYMENT.md, section 4):
#   infra/scripts/gen-secrets.sh <new folder> [example | local-staging-example]
# Copies infra/env/<examples>/*.env into the new folder (mode 700, each file mode 600) and replaces
# every __NAME__ with a random value made here, one per name, so a password shared by two files
# (db.env and a login's DATABASE_URL) matches. Values are 48 hexadecimal characters: safe inside a
# URL, the SQL quotes of logins.sh and its check. The values reach sed on its standard input,
# never on a command line, and are never printed. Refuses a folder that already exists, so a
# deployment's secrets are never replaced by accident. Lists the <...> values still to write.
set -eu

target=${1:?usage: gen-secrets.sh <new folder> [example | local-staging-example]}
examples=${2:-example}
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
source_dir="$here/../env/$examples"

case "$examples" in
  example | local-staging-example) ;;
  *) echo "gen-secrets.sh: unknown examples '$examples'" >&2; exit 1 ;;
esac
[ -d "$source_dir" ] || { echo "gen-secrets.sh: no folder $source_dir" >&2; exit 1; }
if [ -e "$target" ]; then
  echo "gen-secrets.sh: $target already exists; its secrets are left as they are" >&2
  exit 1
fi

umask 077
mkdir -p "$target"
# a run that stops half way leaves no folder with placeholders in it (a rerun would refuse it)
done_ok=
cleanup() {
  rm -f "$target/.substitutions"
  [ -n "$done_ok" ] || rm -rf -- "$target"
}
trap cleanup EXIT
# the Docker client reads the files itself: under Git Bash on Windows it needs the Windows path
target=$(CDPATH='' cd -- "$target" && { pwd -W 2>/dev/null || pwd; })
cp "$source_dir"/*.env "$target"/

secret() { od -An -tx1 -N24 /dev/urandom | tr -d ' \n'; }
script="$target/.substitutions"
: >"$script"
grep -hv '^#' "$target"/*.env | grep -o '__[A-Z0-9_]*__' | sort -u | while read -r token; do
  printf 's/%s/%s/g\n' "$token" "$(secret)" >>"$script"
done
# the folder's own path stands where the compose file asks for it
printf 's|^CSS_ENV_DIR=.*|CSS_ENV_DIR=%s|\n' "$target" >>"$script"
for file in "$target"/*.env; do
  sed -f "$script" "$file" >"$file.new"
  mv "$file.new" "$file"
  chmod 600 "$file"
done
rm -f "$script"
if grep -v '^#' "$target"/*.env | grep -q '__[A-Z0-9_]*__'; then
  echo "gen-secrets.sh: a placeholder was left unfilled" >&2
  exit 1
fi
done_ok=1

echo "Settings written to $target (mode 600)."
if grep -q '^[A-Z0-9_]*=.*<' "$target"/*.env; then
  echo "Write these values by hand before the start:"
  grep -n '^[A-Z0-9_]*=.*<' "$target"/*.env | sed 's/=.*//; s|.*/||'
fi
