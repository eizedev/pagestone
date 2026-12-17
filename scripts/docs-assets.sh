#!/bin/sh
# Copies the images the docs site shows from the one place each is made into docs/assets/, where
# Zensical finds them: the brand images from assets/ (made in eizedev/brand), and the pages of the
# example requests from test/golden/references/, which the golden tests keep current and the
# templates reference shows. Run from the repository root before a build or a preview; the docs
# build in CI does the same. The copies are not committed (.gitignore).
set -eu
mkdir -p docs/assets/templates
cp assets/icon.svg assets/icon-small.svg assets/social-preview.png docs/assets/
# a removed example's pages go with it
rm -f docs/assets/templates/*.png
cp test/golden/references/*.png docs/assets/templates/
