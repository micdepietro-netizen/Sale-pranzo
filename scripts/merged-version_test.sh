#!/usr/bin/env bash
# Tests for merged-version.sh, with temporary repositories.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null

repo="$work/repo"
g() { git -C "$repo" "$@"; }
# change <file>: one commit that adds a file.
change() {
  echo "$1" >"$repo/$1"
  g add "$1"
  g commit -q -m "$1"
}
# A new repository on branch "feature", one commit after main.
new() {
  rm -rf "$repo"
  git init -q -b main "$repo"
  g config user.name Test
  g config user.email test@example.com
  g config commit.gpgsign false
  g config tag.gpgsign false
  change base
  g switch -q -c feature
  change work
}
# Merge "feature" into main, as the pull request does.
merge() {
  g switch -q main
  g merge -q --no-ff -m merge feature
}

case_() {
  local name="$1" want_rc="$2" want_out="$3" want_err="${4:-}" got got_err got_rc=0
  got="$(cd "$repo" && "$here/merged-version.sh" 2>"$work/err")" || got_rc=$?
  got_err="$(cat "$work/err")"
  if [[ "$got_rc" == "$want_rc" && "$got" == "$want_out" && "$got_err" == *"$want_err"* ]] &&
    [[ -n "$want_err" || -z "$got_err" ]]; then
    echo "✓ $name"
  else
    echo "✗ $name: $got_rc «$got» «$got_err»"
    fail=1
  fi
}

new
g tag v3.0.1
merge
case_ "merge of a tagged branch" 0 v3.0.1

new
g tag -a -m annotated v3.0.1
merge
case_ "annotated tag" 0 v3.0.1

new
merge
case_ "merge without a tag" 0 ""

new
g switch -q main
g tag v3.0.1
case_ "not a merge commit" 0 ""

new
g switch -q main
change direct
g switch -q feature
merge
case_ "main moved on, no tag" 0 ""

new
g tag v3.0.9
g tag v3.0.10
merge
case_ "the highest of two tags" 0 v3.0.10

new
g tag v3.0.1
g tag v3.0.2-rc1
g tag v4.0
g tag v5.0.100
g tag other
merge
case_ "only vX.Y.Z tags count" 0 v3.0.1

new
g tag v4.0
merge
case_ "only a malformed tag" 0 ""

new
g tag v3.0.1
change later
merge
case_ "commits pushed on top of the tag" 0 v3.0.1

new
g tag v3.0.1
change later
g tag v3.0.2
change last
merge
case_ "the highest tag of the branch, also below its last commit" 0 v3.0.2

new
g switch -q main
g tag v9.0.0
g switch -q feature
merge
case_ "a tag already in main does not count" 0 ""

new
g tag v3.0.1
change later
g switch -q main
change direct
g switch -q feature
g merge -q --no-ff -m "update from main" main
merge
case_ "branch updated from main after the tag" 0 v3.0.1

new
g tag v3.0.1
g switch -q main
change direct
merge
case_ "main moved on after the tag" 1 "" "differs from what was tested with v3.0.1"

new
g tag v3.0.1
merge
git clone -q --depth 1 --no-single-branch "file://$repo" "$work/shallow"
rm -rf "$repo"
mv "$work/shallow" "$repo"
case_ "shallow repository" 1 "" "shallow"

rm -rf "$repo"
mkdir "$repo"
case_ "outside a repository" 128 "" "not a git repository"
exit "$fail"
