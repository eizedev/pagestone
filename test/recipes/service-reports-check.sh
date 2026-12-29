#!/usr/bin/env bash
# Runs the commands of docs/recipes/service-reports.md and docs/recipes/web-application.md on Linux as
# a reader copies them, so the pages cannot promise what does not work
# (.github/workflows/image-check.yml). Only what a release publishes is swapped for this checkout: the
# image, and the files behind the release's addresses. It needs Docker, curl and the ports 3000 and
# 8080. Node.js runs in the image. From the repository root, as a user who may use Docker, not as root:
#
#   test/recipes/service-reports-check.sh <image>
set -euo pipefail
image=${1:?the image to check}
root=$PWD
work=$(mktemp -d)
cd "$work"

fail() {
  echo "::error::$1"
  exit 1
}
stop() {
  docker rm --force recipe-portal > /dev/null 2>&1 || true
  docker ps --quiet --filter "ancestor=$image" --filter publish=8080 | xargs -r docker stop > /dev/null
}
trap 'stop; rm -rf "$work"' EXIT

swap() {
  sed -e "s#https://raw\.githubusercontent\.com/eizedev/pagestone/v[0-9.]*/#file://$root/#" \
    -e "s#https://pagestone\.dev/assets/recipes/#file://$root/recipes/#" \
    -e "s#ghcr\.io/eizedev/pagestone:[0-9.]*#$image#"
}
# Writes each code block of a page as <page>-<anchor of its heading>-<number>.<language>
blocks() {
  swap < "$root/docs/recipes/$1.md" | awk -v page="$1" '
    !file && /^#+ .*\{ #[a-z-]+ \}$/ {
      anchor = $0; sub(/.*\{ #/, "", anchor); sub(/ \}$/, "", anchor); count = 0; next
    }
    !file && match($0, /^ *```[a-z]+$/) {
      indent = index($0, "`") - 1
      file = page "-" anchor "-" ++count "." substr($0, indent + 4)
      printf "" > file
      next
    }
    file && /^ *```$/ { close(file); file = ""; next }
    file { print substr($0, indent + 1) > file }
  '
}
# the reports of a month: one PDF per customer and no other
are_reports() {
  local customer
  for customer in northwind harbour lakeside; do
    head -c 5 "pdfs/$1/$customer.pdf" | grep -q '%PDF-' || fail "$customer has no PDF for $1"
  done
  [ "$(find "pdfs/$1" -name '*.pdf' | wc -l)" -eq 3 ] || fail "pdfs/$1 has more than three PDFs"
}
# A run that has to stop with a message, and leave the month's folder as it was
stops() {
  local status=0 before
  before=$(cksum pdfs/2026-11/*)
  ./print.sh 2026-11 > stopped.txt 2>&1 || status=$?
  cat stopped.txt
  [ "$status" = 1 ] || fail "$1: the run ended with exit code $status, not 1"
  grep -qF -- "$2" stopped.txt || fail "$1: the message does not say: $2"
  [ "$(cksum pdfs/2026-11/*)" = "$before" ] || fail "$1: the run changed pdfs/2026-11"
}

blocks service-reports
blocks web-application

echo "== The monthly reports"
# in this shell, as the reader stays in the folder it makes
# shellcheck source=/dev/null
source service-reports-print-1.bash
swap < print.sh > swapped.sh
mv swapped.sh print.sh
bash -euo pipefail ../service-reports-print-2.bash
are_reports 2026-11

echo "== Wrong data stops the run"
echo "sent on 2 December" > pdfs/2026-11/notes.txt
cp availability.csv good.csv
sed '1s/availability/uptime/' good.csv > availability.csv
stops "a renamed column" "availability.csv has no column availability"
: > availability.csv
stops "an empty file" "availability.csv is empty"
grep -v '^2026-11' good.csv > availability.csv
stops "a month without rows" "availability.csv has no rows for 2026-11"
grep -v '^2026-11,harbour,Mail' good.csv > availability.csv
stops "a service without a row" "harbour, 2026-11"
sed 's/^\(2026-11,harbour,Mail,.*,\)99$/\1/' good.csv > availability.csv
stops "a blank downtime" 'harbour, 2026-11, Mail, downtime: ""'
# only Pagestone knows its fonts: that report keeps its earlier PDF, the others print
cp customers.csv good-customers.csv
sed 's/Mail/Mail 📧/' good-customers.csv > customers.csv
sed 's/Mail/Mail 📧/' good.csv > availability.csv
cp pdfs/2026-11/{northwind,harbour,lakeside}.pdf ..
if ./print.sh 2026-11 2> failed.txt; then fail "an emoji did not fail the run"; fi
cat failed.txt
grep -qxF "pdfs/2026-11/harbour.pdf was not printed. The PDF there is from an earlier run." failed.txt ||
  fail "the run does not say that the PDF is from an earlier run"
cmp pdfs/2026-11/harbour.pdf ../harbour.pdf || fail "the earlier PDF was not kept"
for customer in northwind lakeside; do
  [ "pdfs/2026-11/$customer.pdf" -nt "../$customer.pdf" ] || fail "an emoji stopped the report of $customer"
done
are_reports 2026-11
[ -s pdfs/2026-11/notes.txt ] || fail "a file the script did not make is gone"
mv good.csv availability.csv
mv good-customers.csv customers.csv

echo "== The schedule's units and their commands"
last_month=$(date --utc --date "$(date --utc +%Y-%m-01) -1 day" +%Y-%m)
# last month's data, as the monitoring would offer it
sed "s/^2026-11/$last_month/; /^2026-10/d" availability.csv > ../monitoring.csv
for unit in service timer; do
  number=$([ "$unit" = service ] && echo 2 || echo 3)
  sed -e "s#/opt/service-reports#$PWD#" -e "s#https://monitoring.example/availability.csv#file://$work/monitoring.csv#" \
    "../service-reports-schedule-$number.ini" > "../service-reports.$unit"
done
if command -v systemd-analyze > /dev/null; then
  systemd-analyze verify ../service-reports.service ../service-reports.timer
  systemd-analyze calendar "$(sed -n 's/^OnCalendar=//p' ../service-reports.timer)"
else
  echo "systemd-analyze is not here: the units are not verified."
fi
# this image is in no registry, so the pull is compared and not run
grep -qxF "ExecStartPre=-/usr/bin/docker pull $image" ../service-reports.service ||
  fail "the unit does not pull the image"
grep -qF -- " $image " print.sh || fail "print.sh runs another image than the unit pulls"
cp availability.csv good.csv
sed -n 's/^ExecStart=//p' ../service-reports.service > ../unit.bash
[ "$(wc -l < ../unit.bash)" -eq 2 ] || fail "the unit does not run two commands"
bash -euo pipefail ../unit.bash
are_reports "$last_month"
mv good.csv availability.csv

echo "== The web application"
bash -euo pipefail ../web-application-try-1.bash > ../server.log 2>&1 &
# the reader's own Node.js is the image's here
grep -qx 'node portal.mts' ../web-application-try-3.bash || fail "the page starts the portal another way"
sed '/^node portal\.mts$/d' ../web-application-try-3.bash > ../portal.bash
bash -euo pipefail ../portal.bash
for _ in $(seq 60); do
  if curl -fs -o /dev/null http://127.0.0.1:8080/readyz; then break; fi
  sleep 1
done
docker run --detach --name recipe-portal --network host --user "$(id -u):$(id -g)" \
  --volume "$PWD:/work:ro" --workdir /work --entrypoint node "$image" portal.mts > /dev/null
portal=http://127.0.0.1:3000
problem() {
  cat ../server.log
  docker logs recipe-portal
  fail "$1"
}
curl -fsS --retry 30 --retry-all-errors --retry-delay 1 -o start.html "$portal/" || problem "no start page"
# what a click on the newest month's Download opens
link=$(grep -o 'href="[^"]*"' start.html | head -1 | cut -d '"' -f 2)
curl -fsS -D headers.txt -o download.pdf "$portal$link" || problem "the click on Download failed"
head -c 5 download.pdf | grep -q '%PDF-' || problem "the click on Download gave no PDF"
grep -qi 'filename="service-report-2026-11.pdf"' headers.txt || problem "the download has no file name"
# the request the page shows is one the server prints
curl -fsS -H 'content-type: application/json' --data-binary @../web-application-request-1.json \
  -o request.pdf http://127.0.0.1:8080/v1/render || problem "the request on the page does not print"
head -c 5 request.pdf | grep -q '%PDF-' || problem "the request on the page gave no PDF"
echo "Every command of the two pages works."
