// Draws the pages of a PDF as images and compares each with its reference, inside Chromium:
// pdf.js draws a page on a canvas, pixelmatch compares it with the reference image. Both run in the
// page, so the pinned Chromium of playwright-core draws and decodes every image, and the tests need
// no image library of their own.
import { readFileSync } from "node:fs";
import type { Browser, Page } from "playwright-core";

/** The page's address. `.invalid` is never a real host: every request to it is answered below. */
const ORIGIN = "http://golden.invalid";

/** What the page may load: an empty document, pdf.js with its worker, and pixelmatch. */
const FILES: Readonly<Record<string, { type: string; file?: URL }>> = {
  "/": { type: "text/html" },
  "/pdf.mjs": { type: "text/javascript", file: moduleFile("pdfjs-dist/build/pdf.min.mjs") },
  "/pdf.worker.mjs": {
    type: "text/javascript",
    file: moduleFile("pdfjs-dist/build/pdf.worker.min.mjs"),
  },
  "/pixelmatch.mjs": { type: "text/javascript", file: moduleFile("pixelmatch/index.js") },
};

function moduleFile(path: string): URL {
  return new URL(import.meta.resolve(path));
}

/** One page of a PDF as drawn, and how far it is from its reference. */
export interface DrawnPage {
  /** The page as a PNG image, base64. */
  png: string;
  /** The pixels that differ from the reference, or "size" when the sizes differ, or "none" without a reference. */
  differing: number | "size" | "none";
  /** The reference with the differing pixels in red, as a PNG image, base64, when any differ. */
  diff?: string;
}

/**
 * A page that draws PDFs. Its requests never leave the test: the context answers each from FILES,
 * also those of pdf.js's worker, and aborts every other one.
 */
export async function openDrawingPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const served = url.origin === ORIGIN ? FILES[url.pathname] : undefined;
    if (served === undefined) return route.abort();
    const body = served.file === undefined ? "<!doctype html>" : readFileSync(served.file);
    return route.fulfill({ contentType: served.type, body });
  });
  const page = await context.newPage();
  await page.goto(`${ORIGIN}/`);
  return page;
}

/** Options of the drawing and the comparison. */
export interface DrawOptions {
  /** Pixels per PDF point. */
  scale: number;
  /** pixelmatch's threshold: how far a pixel's colour may move before it differs, 0 to 1. */
  threshold: number;
}

/**
 * Draws each page of `pdf` and compares it with the reference of the same index (PNG, base64).
 * Pixels pixelmatch takes for anti-aliasing do not count.
 */
export async function drawPages(
  page: Page,
  pdf: Uint8Array,
  references: readonly (string | undefined)[],
  options: DrawOptions,
): Promise<DrawnPage[]> {
  const pngs = await page.evaluate(drawInPage, {
    pdf: Buffer.from(pdf).toString("base64"),
    scale: options.scale,
  });
  const drawn: DrawnPage[] = [];
  for (const [index, png] of pngs.entries()) {
    const reference = references[index];
    const compared =
      reference === undefined
        ? { differing: "none" as const }
        : await page.evaluate(compareInPage, { png, reference, threshold: options.threshold });
    drawn.push({ png, ...compared });
  }
  return drawn;
}

/** Runs in the page: each page of a PDF drawn on a canvas, as a PNG image, base64. */
async function drawInPage(input: { pdf: string; scale: number }): Promise<string[]> {
  // the address in the page, typed as plain text: TypeScript would look for it on disk. Constants
  // stay inside: only the function itself reaches the page.
  const file: string = "/pdf.mjs";
  const pdfjs = (await import(file)) as typeof import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
  const data = Uint8Array.from(atob(input.pdf), (c) => c.charCodeAt(0));
  // the PDF embeds every font it uses: no font of the machine may stand in for one
  const task = pdfjs.getDocument({ data, useSystemFonts: false });
  const pdf = await task.promise;
  const pngs: string[] = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const pdfPage = await pdf.getPage(number);
    const viewport = pdfPage.getViewport({ scale: input.scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await pdfPage.render({ canvas, viewport }).promise;
    pngs.push(canvas.toDataURL("image/png").split(",")[1] ?? "");
  }
  await task.destroy();
  return pngs;
}

/** Runs in the page: how many pixels of a drawn page differ from its reference, with a diff image. */
async function compareInPage(input: {
  png: string;
  reference: string;
  threshold: number;
}): Promise<Pick<DrawnPage, "differing" | "diff">> {
  const file: string = "/pixelmatch.mjs";
  const { default: pixelmatch } = (await import(file)) as typeof import("pixelmatch");
  const pixels = async (base64: string) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    if (context === null) throw new Error("no 2d canvas");
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  };
  const [drawn, expected] = await Promise.all([pixels(input.png), pixels(input.reference)]);
  const { width, height } = drawn;
  if (expected.width !== width || expected.height !== height) return { differing: "size" };
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d canvas");
  const diff = context.createImageData(width, height);
  const differing = pixelmatch(expected.data, drawn.data, diff.data, width, height, {
    threshold: input.threshold,
    includeAA: false,
  });
  if (differing === 0) return { differing };
  context.putImageData(diff, 0, 0);
  return { differing, diff: canvas.toDataURL("image/png").split(",")[1] ?? "" };
}
