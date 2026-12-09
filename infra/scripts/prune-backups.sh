#!/bin/sh
# Prunes the encrypted database dumps of a backup target (docs/ops/RUNBOOK.md, section 1):
#   infra/scripts/prune-backups.sh <backup target>     removes the dumps outside the retention
#   infra/scripts/prune-backups.sh --dry-run <target>  names them and removes nothing
#   infra/scripts/prune-backups.sh --self-test         checks the choice on a year of made-up names
# Keeps the newest dump of each of the last 14 days, of the last 8 ISO weeks (Monday to Sunday)
# and of the last 12 months, and always the newest dump of all. A dump is
# <target>/db/<stamp>.dump.age with the stamp YYYYMMDDTHHMMSSZ (UTC). The files mirror is never
# pruned: the data is permanent.
set -eu

DAILY=14
WEEKLY=8
MONTHLY=12

# Reads stamps (one per line, any order) and prints those to keep, newest first.
keep() {
  sort -r | awk -v daily="$DAILY" -v weekly="$WEEKLY" -v monthly="$MONTHLY" '
    # the Julian day number of a date
    function jd(y, m, d,   a, yy, mm) {
      a = int((14 - m) / 12); yy = y + 4800 - a; mm = m + 12 * a - 3
      return d + int((153 * mm + 2) / 5) + 365 * yy + int(yy / 4) - int(yy / 100) + int(yy / 400) - 32045
    }
    # the ISO week number of a date in its own year (0 or 53 may belong to the next or last year)
    function raw_week(y, m, d,   j) {
      j = jd(y, m, d)
      return int((j - jd(y, 1, 1) + 1 - (j % 7 + 1) + 10) / 7)
    }
    function weeks_in(y) { return raw_week(y, 12, 28) }
    function iso_week(s,   y, m, d, w) {
      y = substr(s, 1, 4) + 0; m = substr(s, 5, 2) + 0; d = substr(s, 7, 2) + 0
      w = raw_week(y, m, d)
      if (w < 1) return sprintf("%04d-%02d", y - 1, weeks_in(y - 1))
      if (w > weeks_in(y)) return sprintf("%04d-01", y + 1)
      return sprintf("%04d-%02d", y, w)
    }
    function take(s) { if (!(s in kept)) { kept[s] = 1; print s } }
    {
      s = $0
      if (NR == 1) take(s)
      day = substr(s, 1, 8); mon = substr(s, 1, 6); wk = iso_week(s)
      if (!(day in days) && ndays < daily) { days[day] = 1; ndays++; take(s) }
      if (!(wk in weeks) && nweeks < weekly) { weeks[wk] = 1; nweeks++; take(s) }
      if (!(mon in months) && nmonths < monthly) { months[mon] = 1; nmonths++; take(s) }
    }'
}

self_test() {
  dir=$(mktemp -d)
  trap 'rm -rf -- "$dir"' EXIT
  # one dump a night at 20:00 UTC through 2025, and a second one late on the last day
  awk 'BEGIN {
    split("31 28 31 30 31 30 31 31 30 31 30 31", len, " ")
    for (m = 1; m <= 12; m++) for (d = 1; d <= len[m]; d++) printf "2025%02d%02dT200000Z\n", m, d
    print "20251231T230000Z"
  }' >"$dir/all"
  keep <"$dir/all" | sort >"$dir/kept"
  fail=0
  check() { if [ "$2" != "$3" ]; then echo "self-test: $1: got $2, want $3" >&2; fail=1; fi; }
  has() { grep -c "^$1" "$dir/kept" || true; }
  check "the newest is kept" "$(tail -n 1 "$dir/kept")" "20251231T230000Z"
  check "one dump of the last day, the newest" "$(has 20251231)" 1
  check "the 14 days 18 to 31 December" "$(grep -c '^20251\(21[89]\|22[0-9]\|23[01]\)' "$dir/kept")" 14
  # the 8 newest ISO weeks: 2026-W01 (29 Dec to 4 Jan) and the weeks ending on the Sundays below
  for sunday in 20251214 20251207 20251130 20251123 20251116; do
    check "the week ending $sunday" "$(has "$sunday")" 1
  done
  check "the 9th week back is not kept" "$(has 20251109)" 0
  # the 12 months keep the newest dump of each: its last day
  for last in 20250131 20250228 20250331 20250430 20250531 20250630 20250731 20250831 20250930 20251031; do
    check "the month ending $last" "$(has "$last")" 1
  done
  check "a day inside an older month is not kept" "$(has 20250615)" 0
  # 14 days, 5 more weeks (3 fall inside the days), 10 more months (Nov and Dec already kept)
  check "kept in all" "$(wc -l <"$dir/kept" | tr -d ' ')" 29
  if [ "$fail" != 0 ]; then exit 1; fi
  echo "prune-backups self-test: ok (29 of 366 kept)"
}

dry_run=
case "${1:-}" in
  --self-test)
    self_test
    exit 0
    ;;
  --dry-run)
    dry_run=1
    shift
    ;;
esac
target=${1:?usage: prune-backups.sh [--dry-run] <backup target> | --self-test}
[ -d "$target/db" ] || {
  echo "prune-backups.sh: no folder $target/db" >&2
  exit 1
}

stamps=$(find "$target/db" -maxdepth 1 -name '*.dump.age' | sed -n 's|.*/\([0-9]\{8\}T[0-9]\{6\}Z\)\.dump\.age$|\1|p')
if [ -z "$stamps" ]; then
  echo "prune-backups: no dumps in $target/db"
  exit 0
fi
kept=$(printf '%s\n' "$stamps" | keep)
removed=0
for stamp in $stamps; do
  if ! printf '%s\n' "$kept" | grep -qx "$stamp"; then
    if [ -n "$dry_run" ]; then
      echo "would remove $stamp.dump.age"
    else
      rm -f -- "$target/db/$stamp.dump.age"
    fi
    removed=$((removed + 1))
  fi
done
echo "prune-backups: $(printf '%s\n' "$kept" | wc -l | tr -d ' ') kept, $removed ${dry_run:+would be }removed"
