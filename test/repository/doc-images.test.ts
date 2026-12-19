// The doc images in docs/images/ are drawn by scripts/doc-images.ts. These tests are the drift
// check: a committed image that differs from what the script draws, an image nobody draws, or an
// alt text that differs from the image's title fails. `npm run images` redraws them.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DIRECTORY, IMAGES, render } from "../../scripts/doc-images.ts";
import { SNIPPET } from "../../scripts/doc-images/flow-parts.ts";
import { CALLOUTS, EXCERPT } from "../../scripts/doc-images/page-callouts.ts";
import { validateReport } from "../../src/engine/schema/validate.ts";
import { BLOCK_TYPES } from "../../src/engine/schema/blocks/index.ts";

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
  "README.md": ["flow", "flow-narrow", "page", "page-narrow"],
  "docs/index.md": ["flow", "flow-narrow", "page", "page-narrow"],
  "docs/concepts/index.md": ["pipeline", "pipeline-narrow"],
  "docs/concepts/chain.md": ["chain", "chain-narrow"],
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
    }
    // Markdown images and HTML <img> tags that show a doc image: each alt text is its own image's
    const shown = [
      ...[...markdown.matchAll(/!\[([^\]]*)\]\([^)]*images\/([\w-]+)-(?:light|dark)\.svg/g)].map(
        (m) => [m[2], m[1]],
      ),
      ...[...markdown.matchAll(/<img [^>]*images\/([\w-]+)-(?:light|dark)\.svg[^>]*>/g)].map(
        (m) => [m[1], /alt="([^"]*)"/.exec(m[0])?.[1]],
      ),
    ];
    assert.ok(shown.length > 0, `${page}: no alt text`);
    // on the docs site, each layout carries the class the stylesheet hides it by
    for (const m of markdown.matchAll(/images\/([\w-]+)-(?:light|dark)\.svg[^)]*\)(\{[^}]*\})?/g)) {
      if (page === "README.md") break;
      const layout = (m[1] ?? "").endsWith("-narrow") ? "layout-narrow" : "layout-wide";
      assert.ok(m[2]?.includes(`.${layout}`), `${page}: ${String(m[1])} needs .${layout}`);
    }
    for (const [name, alt] of shown) {
      const image = IMAGES.find((i) => i.name === name);
      assert.ok(image, `${page}: ${String(name)} is no doc image`);
      assert.equal(alt, image.title, `${page}: alt text of ${String(name)}`);
    }
  });
}

// The start page shows both layouts of each image; its stylesheet hides the one that does not fit
// the width, or the page shows both, one above the other.
test("the docs site's stylesheet hides the image layout that does not fit the width", () => {
  const css = readFileSync(new URL("docs/stylesheets/layouts.css", root), "utf8");
  // one boundary for both: the wide layout up to it, the narrow one above it
  const hides = (query: string, layout: string) =>
    new RegExp(`@media ${query} \\{\\s*\\.md-typeset img\\.${layout} \\{\\s*display: none;`);
  assert.match(css, hides("\\(max-width: 53\\.75em\\)", "layout-wide"));
  assert.match(css, hides("not all and \\(max-width: 53\\.75em\\)", "layout-narrow"));
  const toml = readFileSync(new URL("zensical.toml", root), "utf8");
  assert.match(toml, /extra_css = \[[^\]]*"stylesheets\/layouts\.css"/);
});

// The page image names the blocks behind its parts, in its callouts and its excerpt of a report:
// each one is a block of the report schema, so the image cannot show a block that is gone.
test("the page image names only block types of the report schema", () => {
  // every row names a block, but the last one, which says the list goes on
  const excerpt = EXCERPT.slice(0, -1).map((row) => /"type": "([^"]+)"/.exec(row)?.[1]);
  assert.equal(EXCERPT.at(-1), "...");
  const named = [...excerpt, ...CALLOUTS.flatMap((callout) => callout.blocks)];
  for (const type of named) {
    assert.ok((BLOCK_TYPES as readonly unknown[]).includes(type), String(type));
  }
});

// The flow diagram shows a whole report; it must pass the report schema as it is shown.
test("the flow diagram's report is valid against the report schema", () => {
  const result = validateReport(JSON.parse(SNIPPET.join("\n")));
  assert.ok(result.valid, JSON.stringify(result.valid ? [] : result.errors));
});
