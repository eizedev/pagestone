// A text block's links and quotes in print take the design (#570): a link the accent, a quote a rule
// in the strong line colour. Without rules of their own, a link printed in the browser's blue and a
// quote as a plain indented paragraph, whatever the design.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { renderPdf, type ChromiumEngine } from "../../../src/engine/index.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";
import type { TokenDocument } from "../../../src/engine/schema/types.ts";
import { drawPages, openDrawingPage } from "../../golden/draw.ts";
import { testEngine } from "../pdf/trap.ts";
import { wearing } from "../operator-design.ts";

type Rgb = readonly [number, number, number];

const RED: Rgb = [200, 0, 0];
const GREEN: Rgb = [0, 140, 0];

const colour = ([r, g, b]: Rgb) => ({
  $type: "color" as const,
  $value: { colorSpace: "srgb" as const, components: [r / 255, g / 255, b / 255] as const },
});

/** A design whose accent and strong line colour no default colour comes near. */
const design: TokenDocument = {
  schemaVersion: 1,
  tokens: { color: { accent: colour(RED), line: { strong: colour(GREEN) } } },
};

/** How many pixels of a drawn page (PNG, base64) are near each colour. Runs in the drawing page. */
async function pixelsNear(input: { png: string; colours: number[][] }): Promise<number[]> {
  const bytes = Uint8Array.from(atob(input.png), (c) => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d canvas");
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);
  return input.colours.map(([r = 0, g = 0, b = 0]) => {
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      const off = Math.max(
        Math.abs((data[i] ?? 0) - r),
        Math.abs((data[i + 1] ?? 0) - g),
        Math.abs((data[i + 2] ?? 0) - b),
      );
      if (off <= 24) count += 1;
    }
    return count;
  });
}

let engine: ChromiumEngine;
let browser: Browser;
let page: Page;
before(async () => {
  engine = testEngine();
  browser = await startChromium();
  page = await openDrawingPage(browser);
});
after(async () => {
  await engine.close();
  await closeChromium(browser);
});

/** The pixels near each colour on the first page of a text block printed with the design. */
async function printed(content: string): Promise<number[]> {
  const pdf = await renderPdf(
    {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [{ blocks: [{ type: "text", format: "markdown", content }] }],
      },
    },
    { engine, ...wearing(design) },
  );
  const [first] = await drawPages(page, pdf, [], { scale: 2, threshold: 0 });
  assert.ok(first);
  return page.evaluate(pixelsNear, { png: first.png, colours: [[...RED], [...GREEN]] });
}

test("a link prints in the design's accent, a quote with a rule in its strong line colour", async () => {
  const [link = 0, rule = 0] = await printed(
    "See [the agreement](https://example.com/agreement) for the terms.\n\n> Uptime is measured monthly.",
  );
  assert.ok(link > 50, `${String(link)} pixels in the accent`);
  assert.ok(rule > 50, `${String(rule)} pixels in the strong line colour`);
});

test("plain text, and a link that lost its address, print neither colour", async () => {
  // the sanitiser keeps the text of a link to `http` and drops its address: no link is left
  const [link = 0, rule = 0] = await printed("Uptime is [measured](http://example.com) monthly.");
  assert.deepEqual({ link, rule }, { link: 0, rule: 0 });
});
