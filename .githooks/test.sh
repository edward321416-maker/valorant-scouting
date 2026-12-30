#!/bin/sh
# Self-test for the data guard: builds a throwaway repository, tries to commit and push
# data-like files, and checks that every one is blocked with a clear message.
# Nothing here touches the real repository or any remote.
#
#   sh .githooks/test.sh

set -u
src=$(cd "$(dirname "$0")" && pwd) || exit 1
work=$(mktemp -d "${TMPDIR:-/tmp}/data-guard-test.XXXXXX") || exit 1
trap 'rm -rf "$work"' EXIT INT TERM

failures=0
pass() { printf '  ok    %s\n' "$1"; }
fail() {
  printf '  FAIL  %s\n' "$1"
  failures=$((failures + 1))
}

mkdir "$work/repo" "$work/remote.git" && cd "$work/repo" || exit 1
git init -q -b main . && git init -q --bare "$work/remote.git" || exit 1
git config user.name tester && git config user.email tester@example.com
git config core.autocrlf false
mkdir .githooks && cp "$src/data-guard.sh" "$src/pre-commit" "$src/pre-push" .githooks/
chmod +x .githooks/pre-commit .githooks/pre-push
git config core.hooksPath .githooks
git remote add origin "$work/remote.git"

echo hello >README.md
git add README.md && git commit -q -m "initial" || {
  echo "setup failed: a clean commit was blocked"
  exit 1
}
git push -q origin main 2>/dev/null || {
  echo "setup failed: a clean push was blocked"
  exit 1
}

# expect_block <label> <expected text in the message>: the staged change must be refused by pre-commit.
expect_block() {
  label=$1
  expected=$2
  if out=$(git commit -q -m "should be blocked" 2>&1); then
    fail "$label: the commit went through"
    git reset -q --soft HEAD~1
  elif printf '%s' "$out" | grep -Fq -e "$expected" && printf '%s' "$out" | grep -Fq 'why:'; then
    pass "$label"
  else
    fail "$label: blocked, but the message does not name the file and the reason"
    printf '%s\n' "$out"
  fi
  git reset -q
}

echo '{}' >x.jsonl && git add x.jsonl
expect_block "pre-commit blocks x.jsonl" "x.jsonl"
rm -f x.jsonl

echo '{}' >X.JSONL && git add X.JSONL
expect_block "pre-commit blocks upper-case X.JSONL" "X.JSONL"
rm -f X.JSONL

mkdir stl-hackathon-2026-grid-starter && echo note >stl-hackathon-2026-grid-starter/notes.txt
git add stl-hackathon-2026-grid-starter/notes.txt
expect_block "pre-commit blocks a path inside stl-hackathon-2026-grid-starter" "stl-hackathon-2026-grid-starter/notes.txt"
rm -rf stl-hackathon-2026-grid-starter

mkdir -p tools && echo '{}' >"tools/my file.jsonl" && git add "tools/my file.jsonl"
expect_block "pre-commit blocks a name with spaces" "tools/my file.jsonl"
rm -rf tools

mkdir -p meta && echo a,b >meta/teams.csv && git add meta/teams.csv
expect_block "pre-commit blocks a copy of meta/*.csv" "meta/teams.csv"
rm -rf meta

mkdir -p web/public/data/teams && echo '{"made_up":1}' >web/public/data/teams/9.json && git add web/public/data/teams/9.json
if git commit -q -m "a team snapshot" 2>/dev/null; then pass "pre-commit allows a team snapshot in web/public/data/teams"; else fail "a team snapshot was blocked"; fi
for f in match_prep match_outcome match_scenes match_starts match_path match_record match_record_summary reminder_candidates reminder_outcome own_habits example_lines private-manifest private-reconciliation; do
  mkdir -p prep && echo '{"made_up":1}' >"prep/$f.json" && git add "prep/$f.json"
  expect_block "pre-commit blocks the prep page's $f.json" "prep/$f.json"
  rm -rf prep
done

# match_record.json: also inside a match's folder, under web/public and in a build folder; a look-alike name is not blocked.
for d in 123 web/public/prep-data/123 web/dist/prep-data/123; do
  mkdir -p "$d" && echo '{"made_up":1}' >"$d/match_record.json" && git add -f "$d/match_record.json"
  expect_block "pre-commit blocks $d/match_record.json" "$d/match_record.json"
  git restore --staged "$d/match_record.json" 2>/dev/null
  rm -rf "${d%%/*}"
done
mkdir -p docs && echo 'about match records' >docs/match_records.md && git add docs/match_records.md
if git commit -q -m "a look-alike name" 2>/dev/null; then pass "pre-commit allows docs/match_records.md"; else fail "docs/match_records.md was blocked"; fi

mkdir -p web/public/paths && echo '{"made_up":1}' >web/public/paths/9.json && git add web/public/paths/9.json
expect_block "pre-commit blocks web/public/paths/9.json" "web/public/paths/9.json"
rm -rf web/public/paths

dd if=/dev/zero of=big.bin bs=1024 count=1100 2>/dev/null && git add big.bin
expect_block "pre-commit blocks a file over 1 MB" "big.bin"

# The limit is "over 1 MB": exactly 1 MB is fine, and an allow-listed path is fine.
rm -f big.bin
dd if=/dev/zero of=exact.bin bs=1024 count=1024 2>/dev/null && git add exact.bin
if git commit -q -m "exactly 1 MB" 2>/dev/null; then pass "pre-commit allows a file of exactly 1 MB"; else fail "a file of exactly 1 MB was blocked"; fi
dd if=/dev/zero of=design.bin bs=1024 count=1100 2>/dev/null
echo design.bin >.githooks/large-files.allow
git add design.bin .githooks/large-files.allow
if git commit -q -m "allow-listed large file" 2>/dev/null; then pass "pre-commit allows a large file listed in large-files.allow"; else fail "an allow-listed large file was blocked"; fi

# A clean change still goes through.
echo more >>README.md && git add README.md
if git commit -q -m "clean change" 2>/dev/null; then pass "pre-commit allows a normal change"; else fail "a normal change was blocked"; fi

# pre-push: build a commit that contains data (--no-verify only here, in the throwaway repo) and try to push it.
git switch -q -c scratch
echo '{}' >leak.jsonl && git add leak.jsonl && git commit -q --no-verify -m "contains data"
echo fine >fine.txt && git add fine.txt && git commit -q -m "later commit that is clean"
if out=$(git push origin scratch 2>&1); then
  fail "pre-push: the push went through"
elif printf '%s' "$out" | grep -Fq 'leak.jsonl' && printf '%s' "$out" | grep -Fq 'why:'; then
  pass "pre-push blocks a branch whose earlier commit contains leak.jsonl"
else
  fail "pre-push: blocked, but the message does not name the file and the reason"
  printf '%s\n' "$out"
fi
if git -C "$work/remote.git" rev-parse -q --verify refs/heads/scratch >/dev/null; then fail "pre-push: the remote received the branch"; else pass "pre-push: nothing reached the remote"; fi

# Deleting the data in a later commit does not make the push safe.
git rm -q leak.jsonl && git commit -q -m "delete it again"
if git push -q origin scratch 2>/dev/null; then fail "pre-push: a push with data hidden in history went through"; else pass "pre-push still blocks after the file is deleted in a newer commit"; fi

# tree mode (used by CI) on a tree that tracks data.
git switch -q -c tracked main
echo '{}' >tracked.jsonl && git add tracked.jsonl && git commit -q --no-verify -m "tracked data"
if sh .githooks/data-guard.sh tree >/dev/null 2>&1; then fail "tree mode did not flag a tracked .jsonl"; else pass "tree mode flags a tracked .jsonl"; fi
git rm -q tracked.jsonl && git commit -q -m "untrack"
if sh .githooks/data-guard.sh tree >/dev/null 2>&1; then pass "tree mode passes on a clean tree"; else fail "tree mode failed on a clean tree"; fi

# A clean branch pushes normally.
git switch -q -c clean main
echo ok >ok.txt && git add ok.txt && git commit -q -m "clean branch"
if git push -q origin clean 2>/dev/null; then pass "pre-push allows a clean branch"; else fail "a clean push was blocked"; fi

echo
if [ "$failures" -eq 0 ]; then
  echo "data-guard self-test: all checks passed"
else
  echo "data-guard self-test: $failures check(s) failed"
  exit 1
fi
