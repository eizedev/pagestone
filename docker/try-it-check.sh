#!/usr/bin/env bash
# Runs the commands of "Try it" on docs/getting-started/index.md as a reader copies them, so the page
# cannot promise what does not work (.github/workflows/image-check.yml). It runs the tabs that use the
# image: Docker, Docker Compose, and an older host. The README has the Docker tab's commands
# (test/repository/container.test.ts). Only what a release publishes is swapped for this checkout:
# the image, built as `pagestone`, and the files behind the release's address. A kernel without user
# namespaces, which the older host's command is for, is stood in for by a seccomp profile that
# refuses them. Needs Docker and port 8080, from the repository root:
#
#   docker/try-it-check.sh <profile that refuses new user namespaces>
set -euo pipefail
root=$PWD
no_userns=$1
work=$(mktemp -d)
cd "$work"
export PAGESTONE_IMAGE=pagestone PAGESTONE_REPORTS=.

stop() {
  local id
  id=$(docker ps --quiet --filter ancestor=pagestone --filter publish=8080)
  test -z "$id" || docker stop "$id" > /dev/null
  test ! -f pagestone-try/compose.yaml || docker compose --file pagestone-try/compose.yaml down
}
trap 'stop; rm -rf "$work"' EXIT

fail() {
  test ! -f server.log || cat server.log
  echo "::error::\"Try it\" on docs/getting-started/index.md: $1"
  exit 1
}

# the bash blocks of each tab, such as docker-1.sh and docker-2.sh
sed -e "s#https://raw\.githubusercontent\.com/eizedev/pagestone/v[0-9.]*/#file://$root/#" \
  -e 's#ghcr\.io/eizedev/pagestone:[0-9.]*#pagestone#' \
  "$root/docs/getting-started/index.md" | awk '
  /^=== "/ { tab = tolower($0); gsub(/^=== "|"$/, "", tab); gsub(/ /, "-", tab); count = 0; next }
  /^[^ ]/ { tab = "" }
  tab && /^    ```bash$/ { file = tab "-" ++count ".sh"; next }
  /^    ```$/ { file = "" }
  file { print substr($0, 5) > file }
'
for block in docker-1 docker-2 docker-compose-1 docker-compose-2 older-host-or-nas-1; do
  test -s "$block.sh" || fail "the block $block is missing"
done

# Runs a block that writes the PDF. Every way works in the folder pagestone-try, removed after it.
print() {
  bash -euo pipefail "$1.sh" || fail "$1 failed"
  head -c 5 pagestone-try/sla.pdf | grep -q '%PDF-' || fail "$1 wrote no PDF"
}

echo "== Docker"
bash -euo pipefail docker-1.sh > server.log 2>&1 &
for _ in $(seq 60); do
  if curl --fail --silent --output ready.json http://127.0.0.1:8080/readyz; then break; fi
  sleep 1
done
print docker-2
grep '"event":"ready"' server.log | grep -F '"sandbox":"namespaces+seccomp"' \
  || fail "the browser has not its whole sandbox"
stop
wait
rm -r pagestone-try

echo "== Docker Compose"
# in one terminal, as a reader does; the image is the one built here, so there is nothing to pull
sed '/^docker compose pull$/d' docker-compose-1.sh docker-compose-2.sh > compose.sh
print compose
stop
rm -r pagestone-try

# At the level full this profile gives browser-sandbox (image-check.yml), so a PDF shows the setuid
# helper at work. A kernel without seccomp is measured, not tested.
echo "== Older host or NAS"
sed "s#^docker run #docker run --security-opt seccomp=$no_userns #" older-host-or-nas-1.sh > older.sh
print older
