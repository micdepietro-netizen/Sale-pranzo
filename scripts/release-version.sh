#!/usr/bin/env bash
# Versione da un tag di release: v3.0.1 -> nome 3.0.1, codice Android 30001.
# Uso: release-version.sh <tag>   (stampa: name=... e code=...)
set -euo pipefail

tag="${1:-}"
if [[ ! "$tag" =~ ^v([0-9]+)\.([0-9]{1,2})\.([0-9]{1,2})$ ]]; then
  echo "Tag non valido: «$tag». Usa la forma v3.0.1 (minore e correzione fino a 99)." >&2
  exit 1
fi
major="${BASH_REMATCH[1]}"
minor="${BASH_REMATCH[2]}"
patch="${BASH_REMATCH[3]}"
code=$((10#$major * 10000 + 10#$minor * 100 + 10#$patch))
# L'app 2.2 aveva il codice 13: una versione più bassa non si installa sopra.
if ((code <= 14)); then
  echo "La versione $tag è più vecchia dell'app già installata (codice 14)." >&2
  exit 1
fi
echo "name=${major}.$((10#$minor)).$((10#$patch))"
echo "code=$code"
