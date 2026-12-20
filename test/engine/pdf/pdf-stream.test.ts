// The print step: Chromium's PDF read as a stream, up to the size limit, with the settings
// Playwright's page.pdf() sends. A fake DevTools session shows how far the stream is read.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import type { Browser, Page } from "playwright-core";
import { printToPdf } from "../../../src/engine/pdf/chromium/pdf-stream.ts";
import { printPage } from "../../../src/engine/pdf/chromium/print-page.ts";
import { rejectsWith, startTrap, trappedBrowser, type Trap } from "./trap.ts";

const MIB = 1024 * 1024;

/** How the fake page behaves beyond the plain stream. */
interface Fake {
  /** The most bytes one read returns, as a stream that answers short reads. */
  perRead?: number;
  /** The page crashes while the print's session is made, and Chromium never answers the print. */
  crashes?: boolean;
  /** Reading fails, as when the session goes away. */
  readFails?: boolean;
}

/**
 * A page whose DevTools session prints `pdf` as a stream: each read returns at most the bytes it
 * asks for. It records the size of each read, whether the stream was closed and the crash
 * listeners left on the page.
 */
function streamingPage(pdf: Buffer, fake: Fake = {}) {
  const seen = { sizes: [] as number[], closed: false, listeners: 0 };
  let onCrash: (() => void) | undefined;
  let position = 0;
  const read = (size: number) => {
    seen.sizes.push(size);
    if (fake.readFails === true) return Promise.reject(new Error("Target closed"));
    const data = pdf.subarray(position, position + Math.min(size, fake.perRead ?? size));
    position += data.length;
    const eof = position >= pdf.length;
    return Promise.resolve({ data: data.toString("base64"), base64Encoded: true, eof });
  };
  const session = {
    send: (method: string, params: { size?: number } = {}) => {
      if (method === "Page.printToPDF" && fake.crashes === true)
        return new Promise(() => undefined);
      if (method === "Page.printToPDF") return Promise.resolve({ stream: "pdf" });
      if (method === "IO.close") seen.closed = true;
      return method === "IO.read" ? read(params.size ?? pdf.length) : Promise.resolve({});
    },
  };
  const page = {
    context: () => ({
      newCDPSession: () => {
        if (fake.crashes === true) onCrash?.();
        return Promise.resolve(session);
      },
    }),
    once: (_event: string, listener: () => void) => {
      seen.listeners += 1;
      onCrash = listener;
      return page;
    },
    off: () => {
      seen.listeners -= 1;
      return page;
    },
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
      await rejectsWith(printToPdf(page, "", limit), "pdf-unreadable");
      assert.deepEqual(seen.sizes, sizes);
      assert.equal(seen.closed, true);
    }
  });

  test("counts the bytes it got when reads come back short", async () => {
    const { page, seen } = streamingPage(pdf, { perRead: 300 * 1024 });
    assert.ok(pdf.equals(await printToPdf(page, "", pdf.length)));
    await rejectsWith(
      printToPdf(streamingPage(pdf, { perRead: 300 * 1024 }).page, "", MIB),
      "pdf-unreadable",
    );
    assert.equal(seen.closed, true);
  });

  test("is closed when a read fails", async () => {
    const { page, seen } = streamingPage(pdf, { readFails: true });
    await assert.rejects(printToPdf(page, "", pdf.length), /Target closed/);
    assert.equal(seen.closed, true);
    assert.equal(seen.listeners, 0);
  });

  test("a crash before the print ends the print Chromium does not answer, and no listener stays", async () => {
    const { page, seen } = streamingPage(pdf, { crashes: true });
    await assert.rejects(printToPdf(page, "", pdf.length), /crashed/);
    assert.equal(seen.listeners, 0);
  });
});

suite("in Chromium", () => {
  let trap: Trap;
  let browser: Browser;
  before(async () => {
    trap = await startTrap();
    browser = await trappedBrowser(trap);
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
    await rejectsWith(printPage(browser, report, { maxBytes: size - 1 }), "pdf-unreadable");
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
