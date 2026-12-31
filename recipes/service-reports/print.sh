#!/bin/sh
# Prints the service reports of a month in a container that has no network and is removed afterwards.
# seccomp.json lies beside this script. Without a month, it takes the last one.
#
#   ./print.sh 2026-11
set -eu
cd "$(dirname "$0")"
exec docker run --rm --init --network none --user "$(id -u):$(id -g)" \
  --read-only --tmpfs /tmp:size=512m,mode=1777 --memory 2g --memory-swap 2g --pids-limit 512 \
  --cap-drop ALL --security-opt no-new-privileges --security-opt seccomp=seccomp.json \
  --volume "$PWD:/work" --workdir /work \
  --entrypoint node ghcr.io/eizedev/pagestone:0.4 service-reports.mts "$@"
