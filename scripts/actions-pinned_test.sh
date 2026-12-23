#!/usr/bin/env bash
# Tests for actions-pinned.sh, with temporary workflow files.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail=0
sha=3d3c42e5aac5ba805825da76410c181273ba90b1

case_() {
  local name="$1" file="$2" content="$3" want_rc="$4" want_msg="$5" got got_rc=0
  rm -rf "$work/w"
  mkdir "$work/w"
  if [[ -n "$file" ]]; then printf '%s\n' "$content" >"$work/w/$file"; fi
  got="$("$here/actions-pinned.sh" "$work/w" 2>&1)" || got_rc=$?
  if [[ "$got_rc" == "$want_rc" && "$got" == *"$want_msg"* ]]; then
    echo "✓ $name"
  else
    echo "✗ $name: $got_rc «$got»"
    fail=1
  fi
}

case_ "SHA with version" ci.yml "      - uses: actions/checkout@$sha # v7.0.1" 0 ""
case_ "tag only" ci.yml "jobs:
      - uses: actions/checkout@v7.0.1" 1 "ci.yml:2:"
case_ "SHA without comment" ci.yml "      - uses: actions/checkout@$sha" 1 "ci.yml:1:"
case_ "SHA of 39 characters" ci.yml "      - uses: actions/checkout@${sha:1} # v7.0.1" 1 "ci.yml:1:"
case_ "comment without full version" ci.yml "      - uses: actions/checkout@$sha # v7" 1 "ci.yml:1:"
case_ "local workflow" ci.yml "    uses: ./.github/workflows/build.yml" 0 ""
case_ "uses without a dash" ci.yml "      - name: Checkout
        uses: actions/checkout@v7.0.1" 1 "ci.yml:2:"
case_ "action in a subfolder" ci.yml "      - uses: gradle/actions/setup-gradle@$sha # v6.5.0" 0 ""
case_ "flow style step" ci.yml "      - { uses: actions/checkout@v7.0.1 }" 1 "ci.yml:1:"
case_ "quoted key" ci.yml "      - \"uses\": actions/checkout@v7.0.1" 1 "ci.yml:1:"
case_ "commented line" ci.yml "      # uses: actions/checkout@v7.0.1" 0 ""
case_ ".yaml file" ci.yaml "      - uses: actions/checkout@v7.0.1" 1 "ci.yaml:1:"
case_ "other files are ignored" notes.txt "uses: actions/checkout@v7.0.1" 1 "No workflow files"
case_ "folder without workflows" "" "" 1 "No workflow files"
exit "$fail"
