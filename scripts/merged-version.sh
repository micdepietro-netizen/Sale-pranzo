#!/usr/bin/env bash
# Prints the version to release after a merge into main: the vX.Y.Z tag on the
# merged branch (the second parent of HEAD). Prints nothing if there is no
# release to make. Fails if the merged content differs from the tagged one,
# which is the content CI tested.
# Needs the full history and the tags (fetch-depth: 0).
# Usage: merged-version.sh   (run inside the repository)
set -euo pipefail

# A shallow clone hides the second parent: it would look like "no release".
shallow="$(git rev-parse --is-shallow-repository)"
if [[ "$shallow" == true ]]; then
  echo "This is a shallow repository: the merged tag cannot be read. Check out with fetch-depth: 0." >&2
  exit 1
fi
# Not a merge commit: nothing to release.
git rev-parse --verify --quiet 'HEAD^2' >/dev/null || exit 0

# Same pattern as release-version.sh; with more than one tag, the highest wins.
tags="$(git tag --points-at 'HEAD^2')"
tag="$(sed -nE '/^v[0-9]+\.[0-9]{1,2}\.[0-9]{1,2}$/p' <<<"$tags" | sort -V | tail -1)"
[[ -n "$tag" ]] || exit 0

# Exit code 1 means "different"; any other failure keeps its own code.
rc=0
git diff --quiet 'HEAD^2' HEAD || rc=$?
if ((rc == 1)); then
  echo "The merged content differs from what was tested with $tag: no release." >&2
  echo "Update the branch from main and tag it with a new version number." >&2
fi
((rc == 0)) || exit "$rc"
echo "$tag"
