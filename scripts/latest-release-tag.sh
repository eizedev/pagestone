#!/bin/sh
# Prints the highest release tag, v<major>.<minor>.<patch>, of the repository's tags, or nothing
# when there is none. The weekly image rebuild rebuilds it, and only it may move the image tag
# `latest` (.github/workflows/image.yml, image-publish.yml). Needs the tags fetched.
set -eu
git tag --list 'v[0-9]*' --sort=-v:refname | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -n 1 || true
