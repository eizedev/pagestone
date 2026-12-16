// Printing a page to PDF as a stream, so the size limit holds before the PDF is in Node's memory.
// Playwright's page.pdf() reads Chromium's whole stream into one buffer before it returns; this
// sends the same print command over the page's own DevTools session and reads the stream in
// chunks, counting the bytes, and stops at the limit.
import type { CDPSession, Page } from "playwright-core";
import { pdfTooLarge } from "../pdf-size.ts";

/**
 * The print settings, as page.pdf() sends them with printBackground and preferCSSPageSize: the
 * document's `@page` rule sets the size and margins; without one, US Letter without margins.
 * Chromium's own defaults differ, so every setting is given.
 */
const PRINT_SETTINGS = Object.freeze({
  transferMode: "ReturnAsStream",
  landscape: false,
  displayHeaderFooter: false,
  headerTemplate: "",
  footerTemplate: "",
  printBackground: true,
  scale: 1,
  paperWidth: 8.5,
  paperHeight: 11,
  marginTop: 0,
  marginBottom: 0,
  marginLeft: 0,
  marginRight: 0,
  preferCSSPageSize: true,
  generateTaggedPDF: false,
  generateDocumentOutline: false,
} as const);

/** The most bytes one read asks for: small enough that a read past the limit costs little. */
const CHUNK_BYTES = 1024 * 1024;

/** Reads a stream of `session` to its end, and fails with "unreadable" past `maxBytes`. */
async function readStream(session: CDPSession, handle: string, maxBytes: number) {
  const chunks: Buffer[] = [];
  let total = 0;
  for (let eof = false; !eof;) {
    // one byte more than the limit allows tells a PDF of exactly the limit from a larger one
    const size = Math.min(CHUNK_BYTES, maxBytes - total + 1);
    const read = await session.send("IO.read", { handle, size });
    const chunk = Buffer.from(read.data, read.base64Encoded === true ? "base64" : "utf8");
    total += chunk.byteLength;
    if (total > maxBytes) throw pdfTooLarge(maxBytes);
    chunks.push(chunk);
    eof = read.eof;
  }
  return Buffer.concat(chunks, total);
}

/**
 * Rejects when `page` crashes. Chromium answers a print whose renderer ended with an error, but the
 * extra session gets no rejection of its own from Playwright on a crash: this keeps a job from
 * waiting for an answer that does not come.
 */
function crashOf(page: Page): Promise<never> {
  return new Promise((_resolve, reject) => {
    page.once("crash", () => {
      reject(new Error("The page crashed while printing."));
    });
  });
}

/** Prints `page` and reads the PDF; see printToPdf. */
async function print(session: CDPSession, pageRanges: string, maxBytes: number) {
  const { stream } = await session.send("Page.printToPDF", { ...PRINT_SETTINGS, pageRanges });
  if (stream === undefined) throw new Error("Chromium returned no stream for the PDF.");
  try {
    return await readStream(session, stream, maxBytes);
  } finally {
    void session.send("IO.close", { handle: stream }).catch(() => undefined);
  }
}

/**
 * Prints `page` to PDF, only the pages of `pageRanges` when it is not empty, and fails with
 * "unreadable" as soon as the PDF is larger than `maxBytes`, or when the page crashes. The stream
 * is closed in any case, without waiting: after a crash, Chromium answers no more commands of the
 * page. The session ends with the page's context, which the isolated page closes.
 */
export async function printToPdf(
  page: Page,
  pageRanges: string,
  maxBytes: number,
): Promise<Uint8Array> {
  const session = await page.context().newCDPSession(page);
  return Promise.race([print(session, pageRanges, maxBytes), crashOf(page)]);
}
