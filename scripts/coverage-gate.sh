#!/usr/bin/env bash
# Fails when total Go test coverage in a profile is below a minimum.
# Usage: coverage-gate.sh <coverage profile> <minimum percent>
set -euo pipefail

profile="${1:?coverage profile missing}"
minimum="${2:?minimum percent missing}"

total=$(go tool cover -func="$profile" | awk '/^total:/ { sub("%", "", $NF); print $NF }')
echo "Total coverage: ${total}% (minimum ${minimum}%)"
if awk -v t="$total" -v m="$minimum" 'BEGIN { exit !(t < m) }'; then
  echo "::error::Coverage ${total}% is below the minimum of ${minimum}%"
  exit 1
fi
