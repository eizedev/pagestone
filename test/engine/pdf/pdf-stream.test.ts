// The print step: Chromium's PDF read as a stream, up to the size limit, with the settings
// Playwright's page.pdf() sends. A fake DevTools session shows how far the stream is read.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { printToPdf } from "../../../src/engine/pdf/chromium/pdf-stream.ts";
import { printPage } from "../../../src/engine/pdf/chromium/print-page.ts";
import { launchInto, rejectsWith, startTrap, type Trap } from "./trap.ts";

const MIB = 1024 * 1024;

/**
 * A page whose DevTools session prints `pdf` as a stream: each read returns at most the bytes it
 * asks for. It records the size of each read and whether the stream was closed.
 */
function streamingPage(pdf: Buffer) {
  const seen = { sizes: [] as number[], closed: false };
  let position = 0;
  const session = {
    send: (method: string, params: { size?: number } = {}) => {
      if (method === "Page.printToPDF") return Promise.resolve({ stream: "pdf" });
      if (method === "IO.close") seen.closed = true;
      if (method !== "IO.read") return Promise.resolve({});
      const size = params.size ?? pdf.length;
      seen.sizes.push(size);
      const data = pdf.subarray(position, position + size);
      position += data.length;
      const eof = position >= pdf.length;
      return Promise.resolve({ data: data.toString("base64"), base64Encoded: true, eof });
    },
  };
  const page = {
    context: () => ({ newCDPSession: () => Promise.resolve(session) }),
    once: () => page,
  };
  return { page: page as unknown as Page, seen };
}

suite("the stream", () => {
  const pdf = Buffer.alloc(2.5 * MIB, 7);

  test("is read in chunks to its end when the PDF is exactly the limit, and closed", async () => {
    const { page, seen } = streamingPage(pdf);
    assert.ok(pdf.equals(await printToPdf(page, "", pdf.length)));
    assert.deepEqual(seen.sizes, [MIB, MIB, 0.5 * MIB + 1]);
    assert.equal(seen.closed, true);
  });

  test("stops at the first byte past the limit, and is closed", async () => {
    for (const [limit, sizes] of [
      [pdf.length - 1, [MIB, MIB, 0.5 * MIB]],
      [1.5 * MIB, [MIB, 0.5 * MIB + 1]],
    ] as const) {
      const { page, seen } = streamingPage(pdf);
      await rejectsWith(printToPdf(page, "", limit), "unreadable");
      assert.deepEqual(seen.sizes, sizes);
      assert.equal(seen.closed, true);
    }
  });
});

suite("in Chromium", () => {
  let trap: Trap;
  let browser: Browser;
  before(async () => {
    trap = await startTrap();
    browser = await launchInto(trap)({});
  });
  after(async () => {
    await browser.close();
    await trap.close();
  });

  const page = (head: string, body: string) =>
    `<!doctype html><html lang=en><title>T</title>${head}<body>${body}</body>`;

  test("a PDF over the size limit fails, one of exactly the limit prints", async () => {
    const report = page("", "<p>Report");
    const size = (await printPage(browser, report)).byteLength;
    await rejectsWith(printPage(browser, report, { maxBytes: size - 1 }), "unreadable");
    assert.equal((await printPage(browser, report, { maxBytes: size })).byteLength, size);
    assert.equal(browser.contexts().length, 0);
  });

  // Playwright's page.pdf() with the print page's options is the reference: a later Playwright or
  // Chromium that changes a default shows here
  test("prints what page.pdf() prints, apart from the dates", async () => {
    const dates = (pdf: Uint8Array) =>
      Buffer.from(pdf)
        .toString("latin1")
        .replace(/\/(CreationDate|ModDate) \(D:[^)]*\)/g, "");
    const plain = await browser.newPage();
    const documents = [
      page("", "<p>Without a page rule"),
      page("<style>@page { size: A5 landscape; margin: 5em }</style>", "<p>Page rule".repeat(800)),
    ];
    for (const document of documents) {
      await plain.setContent(document);
      for (const pageRanges of ["", "1-2"]) {
        const options = { printBackground: true, preferCSSPageSize: true, pageRanges };
        const reference = await plain.pdf(options);
        assert.equal(dates(await printToPdf(plain, pageRanges, 64 * MIB)), dates(reference));
      }
    }
    await plain.close();
  });
});
