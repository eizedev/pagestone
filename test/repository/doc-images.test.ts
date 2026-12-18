// The doc images in docs/images/ are drawn by scripts/doc-images.ts. These tests are the drift
// check: a committed image that differs from what the script draws, an image nobody draws, or an
// alt text that differs from the image's title fails. `npm run images` redraws them.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DIRECTORY, IMAGES, render } from "../../scripts/doc-images.ts";

const root = new URL("../../", import.meta.url);
const drawn = render();

test("every committed doc image is what scripts/doc-images.ts draws (npm run images)", () => {
  for (const [file, content] of drawn) {
    assert.equal(readFileSync(new URL(file, DIRECTORY), "utf8"), content, `docs/images/${file}`);
  }
});

test("docs/images/ holds no SVG the script does not draw", () => {
  const files = readdirSync(DIRECTORY).filter((f) => f.endsWith(".svg"));
  assert.deepEqual(files.sort(), [...drawn.keys()].sort());
});

test("each image comes light and dark in one fixed size", () => {
  for (const image of IMAGES) {
    for (const variant of ["light", "dark"]) {
      const svg = drawn.get(`${image.name}-${variant}.svg`) ?? "";
      assert.match(
        svg,
        new RegExp(`^<svg [^>]*width="${String(image.width)}" height="${String(image.height)}"`),
      );
    }
  }
});

// Where an image is shown, its alt text is the image's title, word for word.
const pages: Record<string, string[]> = {
  "README.md": ["flow", "flow-narrow"],
  "docs/index.md": ["flow", "flow-narrow"],
};

for (const [page, names] of Object.entries(pages)) {
  test(`${page} shows its doc images, light and dark, with the image's title as alt text`, () => {
    const markdown = readFileSync(new URL(page, root), "utf8");
    for (const name of names) {
      const image = IMAGES.find((i) => i.name === name);
      assert.ok(image, name);
      for (const variant of ["light", "dark"]) {
        assert.ok(markdown.includes(`${name}-${variant}.svg`), `${page}: ${name}-${variant}.svg`);
      }
      // Markdown images and HTML <img> tags that show a doc image
      const alts = [
        ...[...markdown.matchAll(/!\[([^\]]*)\]\([^)]*images\//g)].map((m) => m[1]),
        ...[...markdown.matchAll(/<img [^>]*images\/[^>]*>/g)].map(
          (m) => /alt="([^"]*)"/.exec(m[0])?.[1],
        ),
      ];
      assert.ok(alts.length > 0, `${page}: no alt text`);
      for (const alt of alts) assert.equal(alt, image.title, `${page}: alt text`);
    }
  });
}

// The start page shows both layouts of the flow diagram; its stylesheet hides the one that does not
// fit the width, or the page shows both, one above the other.
test("the docs site's stylesheet hides the flow layout that does not fit the width", () => {
  const css = readFileSync(new URL("docs/stylesheets/flow.css", root), "utf8");
  // one boundary for both: the wide layout up to it, the narrow one above it
  const hides = (query: string, layout: string) =>
    new RegExp(`@media ${query} \\{\\s*\\.md-typeset img\\.${layout} \\{\\s*display: none;`);
  assert.match(css, hides("\\(max-width: 53\\.75em\\)", "flow-wide"));
  assert.match(css, hides("not all and \\(max-width: 53\\.75em\\)", "flow-narrow"));
  const toml = readFileSync(new URL("zensical.toml", root), "utf8");
  assert.match(toml, /extra_css = \[[^\]]*"stylesheets\/flow\.css"/);
});
