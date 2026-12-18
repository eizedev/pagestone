#!/bin/sh
# Prints the next rebuild number of a release's container image: one more than the highest
# <version>-r<n> among the image tags on standard input, one per line, or 1 when there is none.
# The weekly rebuild tags each rebuild <version>-r<n> once and never moves it
# (.github/workflows/image.yml).
#
#   printf '0.1.0\n0.1.0-r1\n0.1\n' | scripts/next-image-revision.sh 0.1.0   # prints 2
set -eu
version="$1"
case "$version" in *[!0-9.]* | "") echo "not a version: $version" >&2; exit 2 ;; esac
grep -E "^$(printf '%s' "$version" | sed 's/\./\\./g')-r[0-9]+$" \
  | sed 's/.*-r//' | sort -n | tail -n 1 | awk '{ n = $1 } END { print n + 1 }'
