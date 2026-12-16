#!/bin/sh
# Copies the brand images the docs site uses from assets/ (the one place, made in eizedev/brand)
# into docs/assets/, where Zensical finds them. Run from the repository root before a build or a
# preview; the docs build in CI does the same. The copies are not committed (.gitignore).
set -eu
mkdir -p docs/assets
cp assets/icon.svg assets/icon-small.svg assets/social-preview.png docs/assets/
