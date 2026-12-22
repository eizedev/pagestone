// The golden tests (#24): each example request in examples/ is printed by the real engine, each of
// its pages drawn as an image and compared with its reference in test/golden/references/. A change
// to Chromium, a template, the design tokens or the fonts that moves anything on a page fails here.
// The finished PDF of each example, examples/<name>.pdf, must be the one it prints now, so the docs
// never offer an older one.
// CI runs them with `npm run golden`; `npm test` does not, so the local checks stay fast.
// `PAGESTONE_UPDATE_GOLDEN=1 npm run golden` writes the references instead: test/golden/README.md
// says when, and on which system. A failed page leaves its image and a diff in test-results/golden/.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { after, before, suite, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { renderPdf, type ChromiumEngine } from "../../src/engine/index.ts";
import { closeChromium, startChromium } from "../../src/engine/pdf/chromium/launch.ts";
import { examples } from "../engine/templates/examples.ts";
import { drawPages, openDrawingPage, type DrawnPage } from "./draw.ts";
import { testEngine } from "../engine/pdf/trap.ts";

const REFERENCES = new URL("references/", import.meta.url);
const EXAMPLES = new URL("../../examples/", import.meta.url);
const RESULTS = new URL("../../test-results/golden/", import.meta.url);
const UPDATE = process.env["PAGESTONE_UPDATE_GOLDEN"] === "1";

/** What a failure tells its reader: how to accept the new pages. */
const REDRAW =
  "When the change is intended, PAGESTONE_UPDATE_GOLDEN=1 npm run golden on Linux redraws all of them; without Linux, take them from the run's artifact golden-pages (test/golden/README.md).";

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

/**
 * The example and page a reference file belongs to: `report-landscape-1.png` is page 1 of
 * `report-landscape`. An example's name never ends in `-<digits>`, so the name is never read two ways.
 */
function ownerOf(file: string): { example: string; page: number } | undefined {
  const match = /^(.+)-(\d+)\.png$/u.exec(file);
  return match?.[1] === undefined ? undefined : { example: match[1], page: Number(match[2]) };
}

/** The reference files of an example, in page order. */
function referenceFiles(example: string): string[] {
  return readdirSync(REFERENCES)
    .map((file) => ({ file, owner: ownerOf(file) }))
    .filter(({ owner }) => owner?.example === example)
    .sort((a, b) => (a.owner?.page ?? 0) - (b.owner?.page ?? 0))
    .map(({ file }) => file);
}

/** Files that belong to no example, such as references of a removed one: any other file counts too. */
const strayReferences = (names: ReadonlySet<string>): string[] =>
  readdirSync(REFERENCES).filter((file) => !names.has(ownerOf(file)?.example ?? ""));

const referencesOf = (example: string): string[] =>
  referenceFiles(example).map((file) => readFileSync(new URL(file, REFERENCES)).toString("base64"));

function writeReferences(example: string, pages: readonly DrawnPage[]): void {
  for (const file of referenceFiles(example)) rmSync(new URL(file, REFERENCES));
  pages.forEach((page, index) => {
    writeFileSync(new URL(referenceName(example, index + 1), REFERENCES), page.png, "base64");
  });
}

/** Why a page fails, or nothing when it matches its reference. */
function failureOf(drawn: DrawnPage): string | undefined {
  if (drawn.differing === "none") return "no reference";
  if (drawn.differing === "size") return "another size than its reference";
  return drawn.differing > DIFFERING_PIXELS
    ? `${String(drawn.differing)} pixels differ`
    : undefined;
}

/** A PDF without the time of its print, the one thing two prints of the same example differ in. */
const undated = (pdf: Uint8Array): string =>
  Buffer.from(pdf)
    .toString("latin1")
    .replaceAll(/\(D:\d{14}Z\)/g, "()");

/**
 * Whether the committed PDF of an example is still the one it prints: byte for byte, so a link, a
 * bookmark or the text behind a page counts as much as what the page shows.
 */
function isCurrent(example: string, pdf: Uint8Array): boolean {
  const file = new URL(`${example}.pdf`, EXAMPLES);
  return existsSync(file) && undated(readFileSync(file)) === undated(pdf);
}

/** The PDFs in examples/ of no example. */
const strayPdfs = (names: ReadonlySet<string>): string[] =>
  readdirSync(EXAMPLES).filter(
    (file) => file.endsWith(".pdf") && !names.has(file.slice(0, -".pdf".length)),
  );

/** Leaves a failed page's image and diff where CI collects them. */
function keepFailure(example: string, index: number, page: DrawnPage): void {
  mkdirSync(RESULTS, { recursive: true });
  const name = referenceName(example, index + 1).slice(0, -".png".length);
  writeFileSync(new URL(`${name}-actual.png`, RESULTS), page.png, "base64");
  if (page.diff !== undefined)
    writeFileSync(new URL(`${name}-diff.png`, RESULTS), page.diff, "base64");
}

/** What differs between an example's print and its references and PDF; keeps what CI collects. */
function differences(example: string, pdf: Uint8Array, pages: readonly DrawnPage[]): string[] {
  const failed = pages.flatMap((drawn, index) => {
    const why = failureOf(drawn);
    if (why !== undefined) keepFailure(example, index, drawn);
    return why === undefined ? [] : [`page ${String(index + 1)}: ${why}`];
  });
  // pages it no longer prints, such as after a section moved: their references go
  const lost = referenceFiles(example)
    .slice(pages.length)
    .map((file) => `${file}: no page, delete it`);
  const stale = isCurrent(example, pdf) ? [] : [`examples/${example}.pdf: not what it prints now`];
  const all = [...failed, ...lost, ...stale];
  if (all.length > 0) {
    mkdirSync(RESULTS, { recursive: true });
    writeFileSync(new URL(`${example}.pdf`, RESULTS), pdf);
  }
  return all;
}

let engine: ChromiumEngine;
let browser: Browser;
let page: Page;
before(async () => {
  engine = testEngine();
  browser = await startChromium();
  page = await openDrawingPage(browser);
  rmSync(RESULTS, { recursive: true, force: true });
  mkdirSync(REFERENCES, { recursive: true });
});
after(async () => {
  await closeChromium(browser);
  await engine.close();
});

suite("the examples as images", () => {
  const all = examples();
  for (const [example, request] of all) {
    test(example, async () => {
      const pdf = await renderPdf(request, { engine });
      const references = UPDATE ? [] : referencesOf(example);
      const pages = await drawPages(page, pdf, references, { scale: SCALE, threshold: THRESHOLD });
      if (UPDATE) {
        writeReferences(example, pages);
        // a new date alone is no change
        if (!isCurrent(example, pdf)) writeFileSync(new URL(`${example}.pdf`, EXAMPLES), pdf);
        return;
      }
      const found = differences(example, pdf, pages);
      assert.deepEqual(found, [], `${example} differs from its references. ${REDRAW}`);
    });
  }

  test("every reference and PDF belongs to an example", () => {
    const names = new Set(all.keys());
    for (const name of names) assert.doesNotMatch(name, /-\d+$/u, `${name} ends in -<digits>`);
    const stray = strayReferences(names);
    const pdfs = strayPdfs(names);
    if (UPDATE) {
      for (const file of stray) rmSync(new URL(file, REFERENCES));
      for (const file of pdfs) rmSync(new URL(file, EXAMPLES));
    } else assert.deepEqual([...stray, ...pdfs], [], `files of no example. ${REDRAW}`);
    for (const name of names) {
      const pages = referenceFiles(name).map((file) => ownerOf(file)?.page);
      assert.deepEqual(
        pages,
        pages.map((_, index) => index + 1),
        `${name}: references numbered 1 to n`,
      );
    }
  });
});
