# Golden tests

CI prints each example request in [`examples/`](../../examples/) and compares every page, drawn as an
image, with its reference in [`references/`](references/). A line that moves by a point, a changed
digit or a changed colour fails. The edges of glyphs that anti-aliasing smooths do not count.
The finished PDF of each example, `examples/<name>.pdf`, which the docs offer as a download, must be
the one it prints now, byte for byte apart from its dates.
`npm test` leaves these tests out, so the local checks stay fast; `npm run golden` runs them.

The references are drawn on Linux, where CI runs. macOS draws the edges of glyphs differently, so the
comparison fails there. When a change moves a page on purpose, such as a change to a template, a
token, a font or Chromium, one command on Linux redraws all of them:

```bash
PAGESTONE_UPDATE_GOLDEN=1 npm run golden
```

It writes every reference and every PDF that changed, and deletes those of removed examples. Look at
every changed page before you commit it.

Without Linux, take the pages from CI:

1. Push the change. The `golden` job fails and uploads the artifact `golden-pages` to the run: each
   differing page as printed (`-actual.png`), and with the differing pixels in red (`-diff.png`).
   Beside them lies the PDF of each example that failed, as printed.
2. Look at every diff. If each change is intended, copy each `-actual.png` over the reference of the
   same name without `-actual`, and each PDF over the one in `examples/`.
3. Delete what the job names: references of pages an example no longer prints, and the references
   and the PDF of a removed or renamed example.
4. Commit the references and the PDFs, and link the failed run in the pull request, so its review
   sees the diffs.

A new example fails until its references and its PDF exist.
Dependabot updates `playwright-core`, and with it Chromium, in a pull request of its own: its
`golden` job shows what the new Chromium moves. Before a release, a maintainer raises it by hand
the same way when Dependabot has not yet. When every page
differs after a change that touches none of them, look at what changed on the runner, such as its
Ubuntu image.
