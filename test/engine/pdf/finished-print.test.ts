// The check and the metadata on PDFs the real engine prints: writing a PDF anew keeps its links,
// places and fonts, and a PDF printed in a hostile environment names no user, host or path of it.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, suite, test } from "node:test";
import { inflateSync } from "node:zlib";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFRef,
  type PDFObject,
} from "@cantoo/pdf-lib";
import type { Browser, LaunchOptions } from "playwright-core";
import { createChromiumEngine } from "../../../src/engine/index.ts";
import { closeChromium, startChromium } from "../../../src/engine/pdf/chromium/launch.ts";
import { printPage } from "../../../src/engine/pdf/chromium/print-page.ts";
import { finishPdf } from "../../../src/engine/pdf/finish/finish.ts";
import { allText, utf16 } from "./fixtures.ts";
import { launchInto, PNG, pdfFacts, startTrap, type Trap } from "./trap.ts";

const DATE = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
const METADATA = { title: "Report", producer: "Pagestone", date: DATE };

/** Two pages with every kind of link a report has, an image, SVG and two fonts. */
const REPORT = `<!doctype html><html lang=en><title>The document's title</title>
<style>h1 { font-family: serif } p { font-family: sans-serif }</style>
<h1 id=top>Report</h1>
<p><a href="https://example.com/a?b=c">web</a> <a href="mailto:someone@example.com">mail</a>
<a href="#end">to the end</a> <img alt="" src="data:image/png;base64,${PNG.toString("base64")}">
<svg width=20 height=20><a href="https://example.org/"><rect width=20 height=20 /></a></svg>
<p style="break-before: page" id=end>End. <a href="#top">Back to the top</a>`;

let trap: Trap;
before(async () => {
  trap = await startTrap();
});
after(async () => {
  await trap.close();
});

/** An object with references replaced by what they name, as plain data to compare. */
function plain(document: PDFDocument, value: PDFObject | undefined, depth = 0): unknown {
  const resolved = value instanceof PDFRef ? document.context.lookup(value) : value;
  // a page refers back to its parent: compare a reference below the top by what it is, not inside
  if (value instanceof PDFRef && depth > 0) return `ref ${String(resolved?.constructor.name)}`;
  if (resolved instanceof PDFArray)
    return resolved.asArray().map((v) => plain(document, v, depth + 1));
  if (resolved instanceof PDFDict) {
    return Object.fromEntries(
      resolved.entries().map(([key, v]) => [key.decodeText(), plain(document, v, depth + 1)]),
    );
  }
  if (resolved instanceof PDFRawStream) return Buffer.from(resolved.contents).toString("base64");
  return resolved?.toString();
}

/** What the reader of a report sees: pages, their content, links, places and font programs. */
async function visible(pdf: Uint8Array) {
  const document = await PDFDocument.load(pdf, { updateMetadata: false });
  const catalog = document.catalog;
  const pages = document.getPages().map((page) => ({
    annotations: plain(document, page.node.get(PDFName.of("Annots")), 0),
    contents: plain(document, page.node.get(PDFName.of("Contents")), 0),
  }));
  const fonts = document.context
    .enumerateIndirectObjects()
    .flatMap(([, value]) =>
      value instanceof PDFRawStream && value.dict.has(PDFName.of("Length1"))
        ? [inflateSync(value.contents).toString("base64")]
        : [],
    )
    .sort();
  return { pages, dests: plain(document, catalog.get(PDFName.of("Dests")), 0), fonts };
}

suite("writing anew keeps what the reader sees", () => {
  test("links, places in the document, the image and the fonts", async () => {
    const browser: Browser = await startChromium(launchInto(trap));
    try {
      const printed = await printPage(browser, REPORT);
      const finished = await finishPdf(printed, METADATA);
      const [before, after] = await Promise.all([visible(printed), visible(finished)]);
      assert.equal(before.pages.length, 2);
      assert.ok(before.fonts.length >= 2);
      assert.deepEqual(after, before);
      assert.deepEqual(pdfFacts(finished), pdfFacts(printed));
      assert.deepEqual(pdfFacts(finished).links.sort(), [
        "https://example.com/a?b=c",
        "https://example.org/",
        "mailto:someone@example.com",
      ]);
    } finally {
      await closeChromium(browser);
    }
  });
});

test("a tagged PDF with an outline of several items, which the print page does not ask for yet, passes", async () => {
  const browser = await startChromium(launchInto(trap));
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route("**/*", (route) => route.abort());
    const page = await context.newPage();
    await page.setContent(
      `${REPORT}<h2>One</h2><table><tr><th scope=col>Head<td>Cell</table><h2>Two</h2><ol start=3><li>One<li>Two</ol>`,
    );
    const tagged = await page.pdf({ tagged: true, outline: true });
    assert.ok(Buffer.from(tagged).includes("/StructTreeRoot"));
    // outline items that follow each other, whose /Next is no action
    assert.ok(Buffer.from(tagged).includes("/Next"));
    await finishPdf(tagged, METADATA);
  } finally {
    await closeChromium(browser);
  }
});

test("the engine's PDFs carry the job's metadata, and name no browser", async () => {
  const engine = createChromiumEngine({ launch: launchInto(trap) });
  try {
    const pdf = await engine.print(REPORT, { title: "Quarterly report", date: DATE });
    const document = await PDFDocument.load(pdf, { updateMetadata: false });
    assert.equal(document.getTitle(), "Quarterly report");
    assert.equal(document.getProducer(), "Pagestone");
    assert.equal(document.getCreator(), undefined);
    assert.equal(document.getCreationDate()?.getTime(), DATE.getTime());
    assert.equal(document.getModificationDate()?.getTime(), DATE.getTime());
    assert.equal(document.catalog.get(PDFName.of("Metadata")), undefined);
    const text = await allText(pdf);
    for (const name of ["Chromium", "Skia", "HeadlessChrome"])
      assert.ok(!text.includes(name), name);
    // without a title of the job, the document's title stays
    const untitled = await PDFDocument.load(await engine.print(REPORT), {
      updateMetadata: false,
    });
    assert.equal(untitled.getTitle(), "The document's title");
  } finally {
    await engine.close();
  }
});

/**
 * Chromium's environment with a home, a temporary folder, a user name and a host name that each
 * hold a marker. The engine puts Chromium's profile into Node.js's temporary folder, so that folder
 * moves too until `restore`. Chromium's own temporary folder stays the one the engine gives it, a
 * folder in there, so the test prints as the engine does.
 */
function hostileEnvironment() {
  const user = "markeruser";
  const host = "markerhost";
  const home = mkdtempSync(join(tmpdir(), `pagestone-${user}-${host}-`));
  const temp = join(home, "tmp");
  mkdirSync(temp);
  const markers = [user, host, home, homedir(), tmpdir()];
  const env = { HOME: home, TMPDIR: temp, USER: user, LOGNAME: user, HOSTNAME: host };
  const outerTemp = process.env.TMPDIR;
  process.env.TMPDIR = temp;
  return {
    user,
    markers,
    launch: (profile: string, options: LaunchOptions) =>
      launchInto(trap)(profile, {
        ...options,
        env: { ...process.env, ...env, TMPDIR: options.env?.TMPDIR ?? temp },
      }),
    restore: () => {
      if (outerTemp === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = outerTemp;
      rmSync(home, { recursive: true, force: true });
    },
  };
}

test("the engine's PDFs name no user, host or path of the machine that printed them", async () => {
  const hostile = hostileEnvironment();
  const engine = createChromiumEngine({ launch: hostile.launch });
  try {
    // the control: a marker in the job's title is found, although it is written as a hex string
    const titled = await engine.print(REPORT, { title: hostile.user });
    assert.ok(!Buffer.from(titled).includes(hostile.user));
    assert.ok((await allText(titled)).includes(hostile.user));
    const text = await allText(await engine.print(REPORT));
    for (const marker of hostile.markers) {
      assert.ok(!text.includes(marker), marker);
      assert.ok(!text.includes(utf16(marker)), marker);
    }
  } finally {
    await engine.close();
    hostile.restore();
  }
});
