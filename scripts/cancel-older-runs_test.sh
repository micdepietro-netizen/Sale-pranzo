#!/usr/bin/env bash
# Tests for cancel-older-runs.sh, with a local origin and a fake gh that filters
# a list of runs with jq, as gh does.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null

mkdir "$work/bin"
cat >"$work/bin/gh" <<FAKE
#!/usr/bin/env bash
if [[ "\$2" == --method ]]; then
  echo "\$4" >>"$work/cancelled"
  [[ ! -e "$work/refused" ]]
  exit
fi
[[ ! -e "$work/broken" ]] || exit 4
echo "\$2" >"$work/listed"
jq -r "\$4" "$work/runs.json"
FAKE
chmod +x "$work/bin/gh"

repo="$work/repo"
g() { git -C "$repo" "$@"; }
# commit <message>: prints the new commit.
commit() {
  g commit -q --allow-empty -m "$1"
  g rev-parse HEAD
}

git init -q --bare -b main "$work/origin.git"
git init -q -b main "$repo"
g config user.name Test
g config user.email test@example.com
g config commit.gpgsign false
g config tag.gpgsign false
g remote add origin "$work/origin.git"
base="$(commit base)"
g tag v1.0.0

# The branch of the pull request: two tags, then more commits.
g switch -q -c feature/one
first="$(commit first)"
g tag v3.0.0
# Another branch starts from this commit, tagged: it is of both.
g switch -q -c feature/stacked
stacked="$(commit stacked)"
g tag v5.0.0
g switch -q feature/one
second="$(commit second)"
g tag -a -m annotated v3.0.1
head="$(commit third)"
# A branch of its own.
g switch -q -c feature/two main
other="$(commit other)"
g tag v4.0.0
g push -q origin main feature/one feature/stacked feature/two
g push -q origin --tags
g fetch -q origin

# one_run <id> <event> <head_branch> <sha> [status] [repository]
one_run() {
  printf '{"id":%s,"event":"%s","head_branch":"%s","head_sha":"%s","status":"%s","head_repository":{"full_name":"%s"}}' \
    "$1" "$2" "$3" "$4" "${5:-in_progress}" "${6:-owner/app}"
}
runs() {
  local IFS=,
  echo "{\"workflow_runs\":[$*]}" >"$work/runs.json"
}
run() {
  rm -f "$work/cancelled" "$work/listed"
  rc=0
  out="$(cd "$repo" && PATH="$work/bin:$PATH" GH_TOKEN=fake GITHUB_REPOSITORY=owner/app \
    "$here/cancel-older-runs.sh" feature/one "$head" 2>&1)" || rc=$?
  cancelled="$(sed -E 's|.*/runs/([0-9]+)/cancel|\1|' "$work/cancelled" 2>/dev/null | tr '\n' ' ' || true)"
}
check() {
  if ((rc == $2)) && [[ "$cancelled" == "$3" ]]; then
    echo "✓ $1"
  else
    echo "✗ $1: $rc, cancelled «$cancelled», «$out»"
    fail=1
  fi
}

runs "$(one_run 1 push v3.0.1 "$second")" "$(one_run 2 pull_request feature/one "$second" queued)" \
  "$(one_run 3 push v3.0.0 "$first")" "$(one_run 4 push feature/one "$second" waiting)"
run
check "older runs of the branch are cancelled, the tag's included" 0 "1 2 4 "
if [[ "$(cat "$work/listed")" == "repos/owner/app/actions/workflows/ci.yml/runs?per_page=100" ]]; then
  echo "✓ only runs of the CI are listed"
else
  echo "✗ only runs of the CI are listed: $(cat "$work/listed")"
  fail=1
fi

runs "$(one_run 1 pull_request feature/one "$head")" "$(one_run 2 push v3.0.1 "$head")"
run
check "runs of the newest commit go on" 0 ""

runs "$(one_run 1 push v4.0.0 "$other")" "$(one_run 2 pull_request feature/two "$other")" \
  "$(one_run 3 push v5.0.0 "$stacked")" "$(one_run 4 pull_request feature/stacked "$first")" \
  "$(one_run 5 push v1.0.0 "$base")"
run
check "runs of other branches and of main go on" 0 ""

runs "$(one_run 1 push v3.0.1 "$second" completed)" "$(one_run 2 pull_request feature/one "$second" in_progress someone/fork)"
run
check "finished runs and runs of a fork are left alone" 0 ""

runs "$(one_run 1 push v9.9.9 "$second")" "$(one_run 2 pull_request feature/one 0000000000000000000000000000000000000000)"
run
check "an unknown tag or commit is left alone" 0 ""

runs
run
check "no runs" 0 ""

touch "$work/refused"
runs "$(one_run 1 push v3.0.1 "$second")" "$(one_run 2 pull_request feature/one "$second")"
run
check "a run that cannot be cancelled does not stop the others" 0 "1 2 "
rm "$work/refused"

touch "$work/broken"
run
check "a gh list error is passed on" 4 ""
exit "$fail"
