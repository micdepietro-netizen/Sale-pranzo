#!/usr/bin/env bash
# Cancels the runs of the CI still working on an older commit of the branch of a
# pull request, the one its tag started included, and no run of another branch.
# Usage: cancel-older-runs.sh <branch> <head commit>
# Needs GH_TOKEN with actions: write, GITHUB_REPOSITORY and the full history.
set -euo pipefail

branch="${1:?branch}"
head="${2:?head commit}"
: "${GH_TOKEN:?GH_TOKEN}" "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY}"

# The last 100 runs hold every one still going.
runs="$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/ci.yml/runs?per_page=100" --jq '.workflow_runs[]
  | select(.status != "completed" and .head_repository.full_name == env.GITHUB_REPOSITORY)
  | [.id, .event, .head_branch, .head_sha] | @tsv')"

while IFS=$'\t' read -r id event name sha; do
  [[ -n "$id" && "$sha" != "$head" ]] || continue
  # An older commit of this branch, not one that came from main.
  git merge-base --is-ancestor "$sha" "$head" 2>/dev/null || continue
  if git merge-base --is-ancestor "$sha" origin/main; then continue; fi
  if [[ "$name" != "$branch" ]]; then
    # The run a tag started is named after the tag. It is of this branch only
    # if no other branch holds its commit.
    [[ "$event" == push && "$(git rev-parse --quiet --verify "refs/tags/$name^{commit}")" == "$sha" ]] || continue
    others="$(git for-each-ref --contains "$sha" --format='%(refname)' refs/remotes/origin |
      { grep -vxF -e "refs/remotes/origin/$branch" -e refs/remotes/origin/HEAD || true; })"
    [[ -z "$others" ]] || continue
  fi
  echo "Cancelling run $id ($event $name, commit ${sha::7})"
  # A run that ended meanwhile cannot be cancelled.
  gh api --method POST "repos/$GITHUB_REPOSITORY/actions/runs/$id/cancel" >/dev/null ||
    echo "::warning::Run $id was not cancelled."
done <<<"$runs"
