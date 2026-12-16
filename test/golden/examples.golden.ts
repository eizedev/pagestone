// The golden tests (#24): each example request in examples/ is printed by the real engine, each of
// its pages drawn as an image and compared with its reference in test/golden/references/. A change
// to Chromium, a template, the design tokens or the fonts that moves anything on a page fails here.
// CI runs them with `npm run golden`; `npm test` does not, so the local checks stay fast.
// `PAGESTONE_UPDATE_GOLDEN=1 npm run golden` writes the references instead: CONTRIBUTING.md says
// when, and on which system. A failed page leaves its image and a diff in test-results/golden/.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { after, before, suite, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { createChromiumEngine, renderPdf, type ChromiumEngine } from "../../src/engine/index.ts";
import { startChromium } from "../../src/engine/pdf/chromium/launch.ts";
import { examples } from "../engine/templates/examples.ts";
import { drawPages, openDrawingPage, type DrawnPage } from "./draw.ts";

const REFERENCES = new URL("references/", import.meta.url);
const RESULTS = new URL("../../test-results/golden/", import.meta.url);
const UPDATE = process.env["PAGESTONE_UPDATE_GOLDEN"] === "1";

/**
 * One pixel per PDF point: an A4 page is 595 by 842 pixels. A line of text that moves by a
 * point, a changed digit or a changed colour still differs, and a reference stays at about
 * 50 KiB.
 */
const SCALE = 1;
/** pixelmatch's default: a colour may move a little, as it does between two runs of the same print. */
const THRESHOLD = 0.1;
/** Pixels of a page that may differ beyond the anti-aliasing pixelmatch ignores. */
const DIFFERING_PIXELS = 0;

const referenceName = (example: string, page: number) => `${example}-${String(page)}.png`;

/** The reference files of an example, in page order: `report-1.png`, not `report-landscape-1.png`. */
function referenceFiles(example: string): string[] {
  const pattern = new RegExp(`^${example}-(\\d+)\\.png$`, "u");
  return readdirSync(REFERENCES)
    .map((file) => ({ file, page: Number(pattern.exec(file)?.[1]) }))
    .filter(({ page }) => Number.isInteger(page))
    .sort((a, b) => a.page - b.page)
    .map(({ file }) => file);
}

const referencesOf = (example: string): string[] =>
  referenceFiles(example).map((file) => readFileSync(new URL(file, REFERENCES)).toString("base64"));

function writeReferences(example: string, pages: readonly DrawnPage[]): void {
  for (const file of referenceFiles(example)) rmSync(new URL(file, REFERENCES));
  pages.forEach((page, index) => {
    writeFileSync(new URL(referenceName(example, index + 1), REFERENCES), page.png, "base64");
  });
}

/** Leaves a failed page's image and diff where CI collects them. */
function keepFailure(example: string, index: number, page: DrawnPage): void {
  mkdirSync(RESULTS, { recursive: true });
  const name = referenceName(example, index + 1).slice(0, -".png".length);
  writeFileSync(new URL(`${name}-actual.png`, RESULTS), page.png, "base64");
  if (page.diff !== undefined)
    writeFileSync(new URL(`${name}-diff.png`, RESULTS), page.diff, "base64");
}

let engine: ChromiumEngine;
let browser: Browser;
let page: Page;
before(async () => {
  engine = createChromiumEngine();
  browser = await startChromium();
  page = await openDrawingPage(browser);
  rmSync(RESULTS, { recursive: true, force: true });
  mkdirSync(REFERENCES, { recursive: true });
});
after(async () => {
  await browser.close();
  await engine.close();
});

suite("the examples as images", () => {
  for (const [example, request] of examples()) {
    test(example, async () => {
      const pdf = await renderPdf(request, { engine });
      const references = UPDATE ? [] : referencesOf(example);
      const pages = await drawPages(page, pdf, references, { scale: SCALE, threshold: THRESHOLD });
      if (UPDATE) {
        writeReferences(example, pages);
        return;
      }
      const failed = pages.flatMap((drawn, index) => {
        const ok = typeof drawn.differing === "number" && drawn.differing <= DIFFERING_PIXELS;
        if (!ok) keepFailure(example, index, drawn);
        return ok ? [] : [`page ${String(index + 1)}: ${String(drawn.differing)}`];
      });
      assert.deepEqual(failed, [], `${example} differs from its references`);
      assert.equal(pages.length, references.length, `${example}: pages printed vs references`);
    });
  }
});
