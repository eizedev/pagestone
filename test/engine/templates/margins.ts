// The text in the top and bottom margins of each page of a PDF, read with pdf.js: what a reader
// sees as the page header and the page number.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";

const POINTS_PER_MM = 72 / 25.4;
const mm = (length: string) => Number.parseFloat(length) * POINTS_PER_MM;

/** The margins of the default design, in points: the examples print in it. */
const MARGIN = { top: mm(tokens.page.margin.top), bottom: mm(tokens.page.margin.bottom) };

interface Run {
  text: string;
  x: number;
  y: number;
  width: number;
}

/**
 * The letters of runs on one line, in their order, without spaces. Chromium on Linux splits words
 * into runs that pdf.js places with gaps of their own, so spaces cannot be told apart reliably.
 */
export const lettersOf = (text: string): string => text.replace(/\s+/gu, "");

const lineOf = (runs: readonly Run[]): string =>
  lettersOf(
    [...runs]
      .sort((a, b) => a.x - b.x)
      .map(({ text }) => text)
      .join(""),
  );

/** What a page shows in its margins, in letters without spaces, and how far its header reaches, in points. */
export interface Margins {
  header: string;
  footer: string;
  /** The right end of the furthest text of the header. */
  headerEnd: number;
  width: number;
}

/** The margins of each page, in page order. */
export async function marginsOf(pdf: Uint8Array): Promise<Margins[]> {
  // pdf.js takes the bytes over: it gets a copy
  const task = getDocument({ data: pdf.slice(), useSystemFonts: false });
  const document = await task.promise;
  const pages: Margins[] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const [, , width = 0, height = 0] = page.view;
    const items = (await page.getTextContent()).items.flatMap((item): Run[] =>
      "str" in item && item.str.trim() !== ""
        ? [
            {
              text: item.str,
              x: item.transform[4] as number,
              y: item.transform[5] as number,
              width: item.width,
            },
          ]
        : [],
    );
    const inBand = (top: boolean) =>
      items.filter(({ y }) => (top ? y > height - MARGIN.top : y < MARGIN.bottom));
    const header = inBand(true);
    pages.push({
      header: lineOf(header),
      footer: lineOf(inBand(false)),
      headerEnd: Math.max(0, ...header.map(({ x, width: w }) => x + w)),
      width,
    });
  }
  await task.destroy();
  return pages;
}
