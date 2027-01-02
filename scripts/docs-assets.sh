#!/bin/sh
# Copies the images the docs site shows from the one place each is made into docs/assets/, where
# Zensical finds them: the brand images from assets/ (made in eizedev/brand), the pages of the
# example requests from test/golden/references/, which the templates reference shows, and the
# examples' files with their finished PDFs from examples/ and the recipes' files from recipes/, which
# the pages offer as downloads. The
# golden tests keep the pages and the PDFs current. Run from the repository root before a build or a preview; the docs
# build in CI does the same. The copies are not committed (.gitignore).
set -eu
mkdir -p docs/assets/templates docs/assets/examples
cp assets/icon.svg assets/icon-small.svg assets/social-preview.png docs/assets/
# a removed example's files go with it
rm -f docs/assets/templates/*.png docs/assets/examples/*
cp test/golden/references/*.png docs/assets/templates/
cp examples/*.* docs/assets/examples/
rm -rf docs/assets/recipes
cp -R recipes docs/assets/recipes
