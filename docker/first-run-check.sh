#!/usr/bin/env bash
# Runs the commands of "Try it" on docs/getting-started/container.md as a reader copies them, so the
# page cannot promise what does not work (.github/workflows/image-check.yml). Only what a release
# publishes is swapped for this checkout: the image, built as `pagestone`, and the files behind the
# release's address. A kernel without user namespaces, which the command for an older host is for,
# is stood in for by a seccomp profile that refuses them: that command runs under it. Needs Docker
# and port 8080, from the repository root:
#
#   docker/first-run-check.sh <profile that refuses new user namespaces>
set -euo pipefail
root=$PWD
no_userns=$1
work=$(mktemp -d)
cd "$work"

stop() {
  local id
  id=$(docker ps --quiet --filter ancestor=pagestone --filter publish=8080)
  test -z "$id" || docker stop "$id" > /dev/null
}
trap 'stop; rm -rf "$work"' EXIT

fail() {
  test ! -f server.log || cat server.log
  echo "::error::The first run on the container page: $1"
  exit 1
}

# the section's bash blocks, in their order on the page, as 1.sh to 3.sh
sed -e "s#https://raw\.githubusercontent\.com/eizedev/pagestone/v[0-9.]*/#file://$root/#" \
  -e 's#ghcr\.io/eizedev/pagestone:[0-9.]*#pagestone#' \
  "$root/docs/getting-started/container.md" | awk '
  /^## / { inside = /\{ #try-it \}/ }
  inside && /^```bash$/ { file = ++count ".sh"; next }
  /^```$/ { file = "" }
  file { print > file }
'
blocks=(./*.sh)
test "${#blocks[@]}" -eq 3 || fail "\"Try it\" has not three blocks of commands"
sed "s#^docker run #docker run --security-opt seccomp=$no_userns #" 3.sh > older.sh

# Runs a block that writes the PDF.
print() {
  rm -f ./*.pdf
  bash -euo pipefail "$1" || fail "$1 failed"
  head -c 5 ./*.pdf | grep -q '%PDF-' || fail "$1 wrote no PDF"
}

echo "== a usual host: the server"
bash -euo pipefail 1.sh > server.log 2>&1 &
for _ in $(seq 60); do
  if curl --fail --silent --output ready.json http://127.0.0.1:8080/readyz; then break; fi
  sleep 1
done
print 2.sh
grep '"event":"ready"' server.log | grep -F '"sandbox":"namespaces+seccomp"' \
  || fail "the browser has not its whole sandbox"
stop
wait

# At the level full this profile gives browser-sandbox (image-check.yml), so a PDF shows the helper
# at work; its warning about a missing filter appears only on a kernel without seccomp.
echo "== an older host: the command line"
print older.sh
