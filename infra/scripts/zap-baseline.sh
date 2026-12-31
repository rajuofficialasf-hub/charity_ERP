#!/bin/sh
# The ZAP baseline scan (docs/ops/RUNBOOK.md, "Security scan of a deployment"): a passive scan of a
# deployed web origin. ZAP walks the pages it finds for a minute and reads every answer; it sends no
# attack, signs in nowhere and writes nothing:
#   infra/scripts/zap-baseline.sh <https address> [--host-gateway]
# --host-gateway makes the address's host name reach this machine, for a local staging copy or the
# drill's copy, whose names have no DNS entry. infra/zap/rules.tsv decides each rule: FAIL fails the
# scan, WARN is reported, IGNORE is dropped, each with its reason. The HTML and Markdown reports go
# to test-results/zap/. Exit status: 0 nothing failed, 1 a FAIL rule fired, 3 ZAP itself failed.
set -eu

target=${1:-}
case $target in
  https://*) ;;
  *)
    echo "usage: zap-baseline.sh <https address> [--host-gateway]" >&2
    exit 1
    ;;
esac
gateway=
case ${2:-} in
  '') ;;
  --host-gateway)
    host=$(printf '%s\n' "$target" | sed 's|^https://||; s|[:/].*$||')
    gateway="--add-host=$host:host-gateway"
    ;;
  *)
    echo "usage: zap-baseline.sh <https address> [--host-gateway]" >&2
    exit 1
    ;;
esac

# the version and the digest are pinned together: a new ZAP is a change of this line
image=ghcr.io/zaproxy/zaproxy:2.17.1@sha256:fe2488fefce791fb4cb8588a19b0a3b055f50c66fb6fb729e0f91e3a2c9d88d8

# pwd -W gives the Windows form Docker Desktop reads on a developer's machine; Linux has plain pwd
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && { pwd -W 2>/dev/null || pwd; })
out="$here/../../test-results/zap"
mkdir -p "$out"
out=$(CDPATH='' cd -- "$out" && { pwd -W 2>/dev/null || pwd; })
cp "$here/../zap/rules.tsv" "$out/rules.tsv"
# ZAP runs as its own user inside the container: it reads the rules and writes the reports into
# this folder, whatever umask the caller set (the staging drill runs under 077)
chmod 0644 "$out/rules.tsv"
chmod 0777 "$out"

echo "zap-baseline: scanning $target"
status=0
# shellcheck disable=SC2086 # $gateway is one option or nothing
docker run --rm $gateway -v "$out:/zap/wrk:rw" "$image" \
  zap-baseline.py -t "$target" -c rules.tsv -r zap-report.html -w zap-report.md -I || status=$?
case $status in
  0) echo "zap-baseline: passed; reports in test-results/zap/" ;;
  1) echo "zap-baseline: FAILED: a FAIL rule fired; see test-results/zap/zap-report.md" >&2 ;;
  *) echo "zap-baseline: FAILED: ZAP stopped with status $status" >&2 ;;
esac
exit "$status"
