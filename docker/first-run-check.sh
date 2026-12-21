#!/usr/bin/env bash
# Runs the commands of "Try it" on docs/getting-started/container.md as a reader copies them, so the
# page cannot promise what does not work (.github/workflows/image-check.yml). Both starts are
# checked, the usual one and the one for an older host, each with the page's two commands that fetch
# and print an example. Only what a release publishes is swapped for this checkout: the image, built
# as `pagestone`, and the files behind the release's address. Needs Docker and port 8080, from the
# repository root:
#
#   docker/first-run-check.sh
set -euo pipefail
root=$PWD
page=$root/docs/getting-started/container.md
work=$(mktemp -d)
cd "$work"

# the section's bash blocks, in their order on the page, as 1.sh, 2.sh and 3.sh
awk '
  /^## / { inside = /\{ #try-it \}/ }
  inside && /^```bash$/ { file = ++count ".sh"; next }
  /^```$/ { file = "" }
  file { print > file }
' "$page"
blocks=(./*.sh)
test "${#blocks[@]}" -eq 3 || { echo "::error::\"Try it\" has not three blocks of commands"; exit 1; }
sed -i \
  -e "s#https://raw\.githubusercontent\.com/eizedev/pagestone/v[0-9.]*/#file://$root/#" \
  -e 's#ghcr\.io/eizedev/pagestone:[0-9.]*#pagestone#' ./*.sh

stop() {
  local id
  id=$(docker ps --quiet --filter ancestor=pagestone --filter publish=8080)
  test -z "$id" || docker stop "$id" > /dev/null
}
trap stop EXIT

# The first block starts the server on a usual host, the third on an older one; the second prints.
# CI's kernel has user namespaces, so Chromium uses them in the third too: this shows that the
# command works, and image-check.yml checks the setuid helper itself.
for start in 1 3; do
  echo "== block $start"
  cat "$start.sh"
  bash -euo pipefail "$start.sh" > "$start.log" 2>&1 &
  for _ in $(seq 60); do
    if curl --fail --silent --output ready.json http://127.0.0.1:8080/readyz; then break; fi
    sleep 1
  done
  rm -f ./*.pdf
  if ! bash -euo pipefail 2.sh || ! head -c 5 ./*.pdf | grep -q '%PDF-'; then
    cat "$start.log"
    echo "::error::The commands of block $start on the container page print no PDF"
    exit 1
  fi
  grep '"event":"ready"' "$start.log"
  stop
  wait
done
