#!/bin/sh
# data-guard.sh - keeps GRID hackathon data (and anything derived from it) out of git.
#
# The GRID data is licensed only for building our project. Committing it and pushing it is
# redistribution, even to a private repository, and git history keeps it forever.
# This script is the single check behind the pre-commit hook, the pre-push hook and the
# GitHub Actions job "data-guard". It needs only git and a POSIX shell (Git Bash on Windows is enough).
#
# Usage (run from anywhere inside the repository):
#   sh .githooks/data-guard.sh staged                    files staged for the next commit
#   sh .githooks/data-guard.sh commits <rev-list args>   files added or changed by those commits,
#                                                        e.g.  commits origin/main..HEAD
#   sh .githooks/data-guard.sh tree                      every tracked file (git ls-files)
#
# Blocked: GRID data file types, any path containing "stl-hackathon-2026-grid-starter",
# copies of the starter repo's meta/ tables, the prep page's data files, and files over 1 MB (see MAX_BYTES below).
# Exit codes: 0 = nothing blocked, 1 = something was blocked, 2 = usage or git error.

set -u

MAX_BYTES=${DATA_GUARD_MAX_BYTES:-1048576} # 1 MB
ALLOW_FILE=.githooks/large-files.allow     # exact paths of large files that may be committed
TAB=$(printf '\t')

usage() {
  echo "usage: sh .githooks/data-guard.sh staged | commits <rev-list args> | tree" >&2
  exit 2
}

# Name rules, one per line: <regex>TAB<reason>. Regexes are extended and case-insensitive.
# Keep the first five in line with the data README: "Keep the data out of your project repo".
rules() {
  printf '%s\t%s\n' \
    'stl-hackathon-2026-grid-starter' 'the path contains the GRID data repository folder name, so it is (or was copied from) the licensed data' \
    '\.zst$' 'Zstandard file: the GRID event feeds and ability supplements are .jsonl.zst files' \
    '\.(jsonl|ndjson)$' 'JSON Lines file: a GRID event feed, or a decompressed copy or extract of one' \
    '\.(parquet|feather|arrow)$' 'columnar data file: an extract built from the GRID data' \
    '\.(sqlite|sqlite3|duckdb|db)$' 'database file: it may contain GRID data' \
    '\.(pkl|pickle|npy|npz|h5|hdf5)$' 'binary dump or cache: it may contain data built from GRID data' \
    '(^|/)meta/.*\.csv$' 'copy of the starter repo meta/ tables (teams, players, games ...), which are licensed data' \
    '(^|/)(val|lol)/series\.csv$' 'copy of the starter repo series index, which is licensed data' \
    '(^|/)(match_prep|match_outcome|match_scenes|match_starts|match_path|match_record|match_record_summary|reminder_candidates|reminder_outcome|own_habits|example_lines|private-manifest|private-reconciliation)\.json$' 'a data file of the match prep page: it is built from GRID data for one match and stays outside the repository' \
    '(^|/)paths/[0-9]+\.json$' 'habits of one team, built from GRID data'
}

# Reads diff --raw lines on stdin and prints "<blob id> <path>" for each one.
raw_to_entries() {
  while IFS= read -r line; do
    case $line in
      :*) ;;
      *) continue ;;
    esac
    meta=${line%%"$TAB"*}
    path=${line#*"$TAB"}
    set -- $meta
    [ "$2" = 160000 ] && continue # submodule pointer, not a file
    printf '%s %s\n' "$4" "$path"
  done
}

is_allowed() {
  [ -f "$ALLOW_FILE" ] && grep -Fxq -e "$1" "$ALLOW_FILE"
}

mode=${1:-}
[ -n "$mode" ] || usage
shift

root=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "data-guard: this is not a git repository" >&2
  exit 2
}
cd "$root" || exit 2

RANGE=''
case $mode in
  staged)
    SCOPE='the staged files'
    entries=$(git -c core.quotePath=false diff --cached --no-renames --diff-filter=ACMRT --raw --no-abbrev | raw_to_entries)
    ;;
  commits)
    [ $# -gt 0 ] || usage
    RANGE="$*"
    SCOPE="the commits in: $RANGE"
    git rev-list "$@" >/dev/null || {
      echo "data-guard: git could not list the commits for: $RANGE" >&2
      exit 2
    }
    entries=$(git rev-list "$@" |
      git -c core.quotePath=false diff-tree --stdin -r -m --root --no-commit-id --no-renames --diff-filter=ACMRT --raw --no-abbrev |
      raw_to_entries)
    ;;
  tree)
    SCOPE='every tracked file'
    entries=$(git -c core.quotePath=false ls-files -s | while IFS= read -r line; do
      meta=${line%%"$TAB"*}
      path=${line#*"$TAB"}
      set -- $meta
      [ "$1" = 160000 ] && continue
      printf '%s %s\n' "$2" "$path"
    done)
    ;;
  *) usage ;;
esac

entries=$(printf '%s\n' "$entries" | sort -u | grep -v '^$')
if [ -z "$entries" ]; then
  echo "data-guard: ok, no files to check in $SCOPE"
  exit 0
fi
count=$(printf '%s\n' "$entries" | wc -l | tr -d ' ')
paths=$(printf '%s\n' "$entries" | sed 's/^[^ ]* //' | sort -u)

# Which commit brought a path in (commits mode only), for a clearer message.
where() {
  [ -n "$RANGE" ] || return 0
  # shellcheck disable=SC2086
  found=$(git log -n 1 --format='%h %s' $RANGE -- "$1" 2>/dev/null)
  [ -n "$found" ] && printf '           in commit: %s\n' "$found"
}

# 1. Name rules.
name_report=$(
  remaining=$paths
  rules | while IFS="$TAB" read -r regex reason; do
    hits=$(printf '%s\n' "$remaining" | grep -Ei -e "$regex")
    [ -n "$hits" ] || continue
    printf '%s\n' "$hits" | while IFS= read -r p; do
      printf '  BLOCKED  %s\n           why: %s\n' "$p" "$reason"
      where "$p"
    done
    remaining=$(printf '%s\n' "$remaining" | grep -Eiv -e "$regex")
  done
)

# 2. Size rule (looks at the exact blob that would be committed, not the file on disk).
size_report=$(
  printf '%s\n' "$entries" | git cat-file --batch-check='%(objecttype) %(objectsize) %(rest)' |
    while read -r type size path; do
      [ "$type" = blob ] || continue
      [ "$size" -gt "$MAX_BYTES" ] || continue
      is_allowed "$path" && continue
      printf '  BLOCKED  %s\n           why: the file is %s bytes; the limit is %s bytes (1 MB). Big files are usually data or build output\n' "$path" "$size" "$MAX_BYTES"
      where "$path"
    done
)

if [ -z "$name_report$size_report" ]; then
  echo "data-guard: ok, $count file(s) checked in $SCOPE"
  exit 0
fi

{
  echo
  echo "data-guard: BLOCKED. Problems found in $SCOPE:"
  echo
  [ -n "$name_report" ] && printf '%s\n' "$name_report"
  [ -n "$size_report" ] && printf '%s\n' "$size_report"
  echo
  echo "Why this check exists: the GRID data is licensed only for building this project."
  echo "Putting it in git and pushing it is redistribution, even in a private repo, and history keeps it."
  echo "Keep data, extracts and caches outside the repo (the folder STL_DATA_DIR points to). See AGENTS.md."
  echo
  case $mode in
    staged)
      echo 'Fix: take the file out of this commit; it stays on your disk:'
      echo '  git restore --staged "<path>"'
      echo "Do not use --no-verify: GitHub runs the same check on every pull request and will block it."
      ;;
    commits)
      echo "These commits already contain the blocked file. Do NOT push them, and do not just delete the"
      echo "file in a new commit: the old commit would still carry it."
      echo "Before pushing: undo the commit(s) (for example git reset --soft <commit before the first bad one>),"
      echo '  git restore --staged "<path>", then commit again.'
      echo "If it shows up in GitHub Actions, the data is already on GitHub: follow CONTRIBUTING.md, section 5"
      echo '  "If data was pushed" (git filter-repo, force-push, tell the organizers).'
      ;;
    tree)
      echo 'Fix: git rm --cached "<path>" stops tracking the file (it stays on your disk).'
      echo "If it was ever pushed, history needs cleaning too: follow CONTRIBUTING.md."
      ;;
  esac
  if [ -n "$size_report" ]; then
    echo
    echo "Large file that really belongs in the repo (for example a design image)? Shrink it first. If it must stay,"
    echo "add its exact path as one line to $ALLOW_FILE in the same pull request."
  fi
  echo
  echo "한국어: 위 파일은 GRID 데이터이거나 데이터에서 만든 파일일 수 있어 막았습니다. CONTRIBUTING.md를 참고하세요."
  echo
} >&2
exit 1
