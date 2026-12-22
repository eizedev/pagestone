// The templates reference shows each page of each template's example as the golden tests print it,
// and the examples page those of the showcase: the images
// are the references in test/golden/references/, which scripts/docs-assets.sh copies into the site,
// so they never drift from what the engine prints. These tests fail when a reference is not shown,
// when the page shows an image that is no reference, or when a page stands under another template.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const page = ["docs/reference/templates.md", "docs/getting-started/examples.md"]
  .map((file) => readFileSync(new URL(file, root), "utf8"))
  .join("\n");
const references = readdirSync(new URL("test/golden/references/", root)).filter((file) =>
  file.endsWith(".png"),
);

/** The height of every preview, in CSS pixels: a portrait A4 page 200 wide. */
const HEIGHT = 283;

/** The width and height of a PNG, from its header. */
function sizeOf(file: string): { width: number; height: number } {
  const png = readFileSync(new URL(`test/golden/references/${file}`, root));
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

interface Preview {
  file: string;
  heading: string;
  alt: string;
  width: number;
  height: number;
  link: string;
}

/** Each preview on the pages: the reference it shows, and the heading of its example above it. */
function previews(): Preview[] {
  const found: Preview[] = [];
  let heading = "";
  for (const line of page.split("\n")) {
    heading = /^## `([^`]+)`$/u.exec(line)?.[1] ?? heading;
    // [![alt](image){ attributes }](link): the link opens the page the preview shows
    const image =
      /\[!\[([^\]]*)\]\(\.\.\/assets\/templates\/([^)]+)\)\{[^}]*width="(\d+)" height="(\d+)"[^}]*\}\]\(\.\.\/assets\/templates\/([^)]+)\)/gu;
    for (const match of line.matchAll(image)) {
      found.push({
        alt: match[1] ?? "",
        file: match[2] ?? "",
        heading,
        width: Number(match[3]),
        height: Number(match[4]),
        link: match[5] ?? "",
      });
    }
  }
  return found;
}

test("the two pages show every golden reference once, and nothing else", () => {
  const shown = previews().map(({ file }) => file);
  assert.deepEqual([...shown].sort(), [...references].sort());
});

test("each page stands under its example, in page order, and says which page it is", () => {
  const pages = previews();
  const pageOf = (file: string) => Number(/-(\d+)\.png$/u.exec(file)?.[1]);
  for (const [index, { file, heading, alt }] of pages.entries()) {
    assert.equal(/^(.+)-\d+\.png$/u.exec(file)?.[1], heading, file);
    // the heading above names the example
    assert.equal(alt, `Page ${String(pageOf(file))} of the printed example`, file);
    const before = pages[index - 1];
    if (before?.heading === heading) assert.ok(pageOf(file) > pageOf(before.file), file);
  }
});

test("every preview has the same height, whether its page is portrait or landscape", () => {
  for (const { file, width, height, link } of previews()) {
    const size = sizeOf(file);
    // the height is given too, so the page keeps its place while a preview loads
    assert.equal(height, HEIGHT, file);
    assert.equal(width, Math.round((size.width * HEIGHT) / size.height), file);
    assert.equal(link, file, `${file} opens another page`);
  }
});

test("the docs build copies the golden references into the site", () => {
  const script = readFileSync(new URL("scripts/docs-assets.sh", root), "utf8");
  assert.match(script, /^cp test\/golden\/references\/\*\.png docs\/assets\/templates\/$/mu);
  const ignored = readFileSync(new URL(".gitignore", root), "utf8");
  assert.match(ignored, /^docs\/assets\/templates\/$/mu);
});
