#!/usr/bin/env bash
# Opens or updates the pull request towards main for a release tag.
# The tag must be on the last commit of exactly one branch other than main.
# Usage: release-pr.sh <tag>   (needs GH_TOKEN; run inside the repository)
set -euo pipefail

tag="${1:?tag}"
: "${GH_TOKEN:?GH_TOKEN}"

# ^{commit}: an annotated tag is an object of its own, not the commit.
if ! commit="$(git rev-parse --verify --quiet "refs/tags/$tag^{commit}")"; then
  echo "Unknown tag: $tag" >&2
  exit 1
fi

# Ask origin: after actions/checkout of a tag there are no local branches.
heads="$(git ls-remote --heads origin)"
branches=()
while read -r sha ref; do
  if [[ "$sha" == "$commit" && "$ref" != refs/heads/main ]]; then
    branches+=("${ref#refs/heads/}")
  fi
done <<<"$heads"
if ((${#branches[@]} == 0)); then
  echo "Tag $tag is not on the last commit of a branch other than main." >&2
  echo "Tag the last commit of your branch, with a new version number, and push both." >&2
  exit 1
fi
if ((${#branches[@]} > 1)); then
  echo "Tag $tag is on the last commit of more than one branch: ${branches[*]}." >&2
  echo "Keep only one of them on that commit." >&2
  exit 1
fi
branch="${branches[0]}"

title="Release $tag"
# Set only on creation, so a hand-written description survives the next tags.
# That is why it does not name the version.
body="Merging this pull request publishes the version in the title. Use a merge commit."
# A pull request from a fork can have a branch with the same name: skip it.
number="$(gh pr list --head "$branch" --base main --state open --json number,isCrossRepository \
  --jq 'map(select(.isCrossRepository | not)) | .[0].number // empty')"
if [[ -n "$number" ]]; then
  gh pr edit "$number" --title "$title"
else
  gh pr create --base main --head "$branch" --title "$title" --body "$body"
fi
