#!/usr/bin/env bash
# Runs the commands of "Try it" on docs/getting-started/index.md and of "One command" on
# docs/getting-started/without-a-server.md as a reader copies them, so the pages cannot promise what
# does not work (.github/workflows/image-check.yml). Of "Try it", it runs the tabs that use the image:
# Docker and Docker Compose, each up to the click on the start page, and an older host. The README has
# the Docker tab's commands (test/repository/container.test.ts). Only what a release publishes is
# swapped for this checkout: the image, built as `pagestone`, and the files behind the release's
# address. A kernel without user namespaces, which the older host's command is for, is stood in for
# by a seccomp profile that refuses them. Needs Docker and port 8080, from the repository root:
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

# the page a failure names
page=docs/getting-started/index.md
# what a failure shows first, set by each way: the log of its server
logs=true
fail() {
  $logs
  echo "::error::$page: $1"
  exit 1
}

# the page with what a release publishes swapped for this checkout
of_checkout() {
  sed -e "s#https://raw\.githubusercontent\.com/eizedev/pagestone/v[0-9.]*/#file://$root/#" \
    -e 's#ghcr\.io/eizedev/pagestone:[0-9.]*#pagestone#' "$root/$page"
}
# the bash blocks of each tab, such as docker-1.sh
of_checkout | awk '
  /^=== "/ { tab = tolower($0); gsub(/^=== "|"$/, "", tab); gsub(/ /, "-", tab); count = 0; next }
  /^[^ ]/ { tab = "" }
  tab && /^    ```bash$/ { file = tab "-" ++count ".sh"; next }
  /^    ```$/ { file = "" }
  file { print substr($0, 5) > file }
'
for block in docker-1 docker-compose-1 older-host-or-nas-1; do
  test -s "$block.sh" || fail "the block $block is missing"
done

is_pdf() { head -c 5 "$1" | grep -q '%PDF-'; }

# Opens the start page and the example the page's text says to click, as a browser does.
click() {
  local address=http://127.0.0.1:8080 link
  curl --fail --silent --show-error --output start.html "$address/" || fail "$1: no start page"
  link=$(sed -n 's/.*<a href="\([^"]*\)">showcase\.pdf<.*/\1/p' start.html)
  test -n "$link" || fail "$1: the start page has no showcase.pdf to click"
  curl --fail --silent --show-error --header 'Sec-Fetch-Site: same-origin' \
    --output showcase.pdf "$address$link" || fail "$1: the click on showcase.pdf failed"
  is_pdf showcase.pdf || fail "$1: the click on showcase.pdf gave no PDF"
  rm start.html showcase.pdf
}

# Every way works in the folder pagestone-try, removed after it.
echo "== Docker"
logs="cat server.log"
bash -euo pipefail docker-1.sh > server.log 2>&1 &
for _ in $(seq 60); do
  if curl --fail --silent --output ready.json http://127.0.0.1:8080/readyz; then break; fi
  sleep 1
done
click Docker
grep '"event":"ready"' server.log | grep -F '"sandbox":"namespaces+seccomp"' \
  || fail "the browser has not its whole sandbox"
stop
wait
rm -r pagestone-try

echo "== Docker Compose"
logs="docker compose --file pagestone-try/compose.yaml logs"
# the image is the one built here, so there is nothing to pull
sed '/^docker compose pull$/d' docker-compose-1.sh > compose.sh
bash -euo pipefail compose.sh || fail "the commands of Docker Compose failed"
click "Docker Compose"
stop
rm -r pagestone-try

# At the level full this profile gives browser-sandbox (image-check.yml), so a PDF shows the setuid
# helper at work. A kernel without seccomp is measured, not tested.
echo "== Older host or NAS"
logs=true
sed "s#^docker run #docker run --security-opt seccomp=$no_userns #" older-host-or-nas-1.sh > older.sh
grep -qF -- "--security-opt seccomp=$no_userns " older.sh \
  || fail "the older host's command does not get the profile without user namespaces"
bash -euo pipefail older.sh || fail "the commands of the older host failed"
is_pdf pagestone-try/sla.pdf || fail "the commands of the older host wrote no PDF"

echo "== One command, without a server"
page=docs/getting-started/without-a-server.md
mkdir one-command
cd one-command
of_checkout | awk '
  /^```bash$/ { file = "../command-" ++count ".sh"; next }
  /^```$/ { file = "" }
  file { print > file }
'
for block in 1 2; do
  test -s "../command-$block.sh" || fail "the block $block is missing"
  bash -euo pipefail "../command-$block.sh" || fail "the block $block failed"
done
is_pdf report.pdf || fail "the command wrote no PDF"
# a request that cannot print has the exit code the page links, and leaves an empty file
echo '{}' > request.json
status=0
bash ../command-2.sh || status=$?
[ "$status" = 1 ] || fail "a request that is not valid ended with exit code $status, not 1"
[ ! -s report.pdf ] || fail "a request that is not valid left a PDF"
