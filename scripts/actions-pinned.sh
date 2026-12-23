#!/usr/bin/env bash
# Checks that every external action is pinned to a full commit SHA, with its
# version in a comment: uses: owner/action@<40 hex> # vX.Y.Z
# A tag can be moved to other code, a commit SHA cannot.
# Local references (./...) are allowed.
# Usage: actions-pinned.sh [folder]   (default: .github/workflows)
set -euo pipefail
shopt -s nullglob

dir="${1:-.github/workflows}"
files=("$dir"/*.yml "$dir"/*.yaml)
if ((${#files[@]} == 0)); then
  echo "No workflow files in $dir." >&2
  exit 1
fi

# Any "uses" key, also quoted or in a flow mapping, but not in a comment.
key="(^[[:space:]]*(-[[:space:]]+)?|^[^#]*[{,][[:space:]]*)[\"']?uses[\"']?[[:space:]]*:"
# The only accepted forms.
local_ref='\./[^[:space:]]+([[:space:]]+#.*)?'
pinned_ref='[A-Za-z0-9_.-]+(/[A-Za-z0-9_.-]+)+@[0-9a-f]{40}[[:space:]]+#[[:space:]]+v[0-9]+\.[0-9]+\.[0-9]+'
good="^[[:space:]]*(-[[:space:]]+)?uses:[[:space:]]+($local_ref|$pinned_ref)[[:space:]]*$"

fail=0
for file in "${files[@]}"; do
  n=0
  while IFS= read -r line || [[ -n "$line" ]]; do
    n=$((n + 1))
    [[ "$line" =~ $key ]] || continue
    [[ "$line" =~ $good ]] && continue
    echo "$file:$n: not pinned to a commit SHA with a version comment: ${line#"${line%%[![:space:]]*}"}" >&2
    fail=1
  done <"$file"
done
exit "$fail"
