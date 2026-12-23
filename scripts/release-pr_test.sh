#!/usr/bin/env bash
# Tests for release-pr.sh, with a local origin and a fake gh.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null

# Fake gh: one file of arguments per call. "pr list" prints $work/open, the
# command named in $work/broken fails with code 4.
mkdir "$work/bin"
cat >"$work/bin/gh" <<FAKE
#!/usr/bin/env bash
printf '%s\n' "\$@" >"$work/gh-\$1-\$2"
if [[ "\$(cat "$work/broken" 2>/dev/null)" == "\$2" ]]; then
  echo "gh: boom" >&2
  exit 4
fi
[[ "\$2" != list ]] || cat "$work/open" 2>/dev/null || true
FAKE
chmod +x "$work/bin/gh"

repo="$work/repo"
g() { git -C "$repo" "$@"; }
commit() { g commit -q --allow-empty -m "$1"; }

git init -q --bare -b main "$work/origin.git"
git init -q -b main "$repo"
g config user.name Test
g config user.email test@example.com
g config commit.gpgsign false
g config tag.gpgsign false
g remote add origin "$work/origin.git"
commit base
g tag v1.0.0
g switch -q -c feature/one
commit first
g tag v3.0.0
commit second
g tag v3.0.1
g tag -a -m annotated v3.0.2
g switch -q -c twin-a main
commit twin
g tag v4.0.0
g branch twin-b
g push -q origin main feature/one twin-a twin-b
g push -q origin --tags
# Like actions/checkout of a tag: a detached HEAD and no local branches.
g switch -q --detach v3.0.1
g branch -q -D main feature/one twin-a twin-b

run() {
  rm -f "$work"/gh-*
  rc=0
  out="$(cd "$repo" && PATH="$work/bin:$PATH" GH_TOKEN=fake "$here/release-pr.sh" "$1" 2>&1)" || rc=$?
}
pass() { echo "✓ $1"; }
miss() {
  echo "✗ $1: $rc «$out»"
  fail=1
}
# called <command> <argument>...: gh pr <command> got each argument on its own line.
called() {
  local file="$work/gh-pr-$1" arg
  shift
  [[ -f "$file" ]] || return 1
  for arg; do grep -qxF -- "$arg" "$file" || return 1; done
}
no_pr() { [[ ! -e "$work/gh-pr-create" && ! -e "$work/gh-pr-edit" ]]; }
body="Merging this pull request publishes the version in the title. Use a merge commit."

run v3.0.1
if ((rc == 0)) && called create --base main --head feature/one --title "Release v3.0.1" --body "$body"; then
  pass "a tag on the last commit opens the pull request"
else miss "a tag on the last commit opens the pull request"; fi
if called list --head feature/one --base main --state open; then
  pass "it looks for an open pull request of that branch"
else miss "it looks for an open pull request of that branch"; fi

run v3.0.2
if ((rc == 0)) && called create --head feature/one --title "Release v3.0.2"; then
  pass "an annotated tag works"
else miss "an annotated tag works"; fi

run v3.0.0
if ((rc == 1)) && [[ "$out" == *"v3.0.0 is not on the last commit of a branch"* ]] && no_pr; then
  pass "a tag on an earlier commit is refused"
else miss "a tag on an earlier commit is refused"; fi

run v1.0.0
if ((rc == 1)) && [[ "$out" == *"v1.0.0 is not on the last commit of a branch"* ]] && no_pr; then
  pass "a tag only on main is refused"
else miss "a tag only on main is refused"; fi

run v4.0.0
if ((rc == 1)) && [[ "$out" == *"twin-a"* && "$out" == *"twin-b"* ]] && no_pr; then
  pass "two branches on the same commit are named"
else miss "two branches on the same commit are named"; fi

run v9.9.9
if ((rc != 0)) && [[ "$out" == *"v9.9.9"* ]] && no_pr; then
  pass "an unknown tag is refused"
else miss "an unknown tag is refused"; fi

echo 12 >"$work/open"
run v3.0.2
if ((rc == 0)) && called edit 12 --title "Release v3.0.2" && [[ ! -e "$work/gh-pr-create" ]]; then
  pass "an open pull request is updated, not duplicated"
else miss "an open pull request is updated, not duplicated"; fi
if ((rc == 0)) && [[ -f "$work/gh-pr-edit" ]] && ! grep -q -- '^--body' "$work/gh-pr-edit"; then
  pass "a hand-written description is kept"
else miss "a hand-written description is kept"; fi

echo edit >"$work/broken"
run v3.0.2
if ((rc == 4)); then pass "a gh edit error is passed on"; else miss "a gh edit error is passed on"; fi
rm "$work/open"

echo list >"$work/broken"
run v3.0.1
if ((rc == 4)) && no_pr; then pass "a gh list error is passed on"; else miss "a gh list error is passed on"; fi

echo create >"$work/broken"
run v3.0.1
if ((rc == 4)); then pass "a gh create error is passed on"; else miss "a gh create error is passed on"; fi
rm "$work/broken"

g remote set-url origin "$work/gone.git"
run v3.0.1
if ((rc != 0)) && [[ "$out" == *"gone.git"* ]] && no_pr; then
  pass "an unreachable origin stops it"
else miss "an unreachable origin stops it"; fi
exit "$fail"
