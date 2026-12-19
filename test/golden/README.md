# Golden tests

CI prints each example request in [`examples/`](../../examples/) and compares every page, drawn as an
image, with its reference in [`references/`](references/). A line that moves by a point, a changed
digit or a changed colour fails. The edges of glyphs that anti-aliasing smooths do not count.
`npm test` leaves these tests out, so the local checks stay fast; `npm run golden` runs them.

The references are drawn on Linux, where CI runs. macOS draws the edges of glyphs differently, so the
comparison fails there. When a change moves a page on purpose, such as a change to a template, a
token, a font or Chromium:

1. Push it. The `golden` job fails and uploads the artifact `golden-pages` to the run: each
   differing page as printed (`-actual.png`), and with the differing pixels in red (`-diff.png`).
2. Look at every diff. If each change is intended, copy each `-actual.png` over the reference of
   the same name without `-actual`. Delete the references of pages an example no longer prints,
   and of a removed or renamed example; the job names them.
3. Commit the references and link the failed run in the pull request, so its review sees the diffs.

On Linux, `PAGESTONE_UPDATE_GOLDEN=1 npm run golden` does steps 1 and 2 at once: it writes every
reference and deletes those of removed examples. A new example fails until its references exist.
Dependabot updates `playwright-core`, and with it Chromium, in a pull request of its own: its
`golden` job shows what the new Chromium moves. Before a release, a maintainer raises it by hand
the same way when Dependabot has not yet ([RELEASING.md](../../RELEASING.md)). When every page
differs after a change that touches none of them, look at what changed on the runner, such as its
Ubuntu image.
