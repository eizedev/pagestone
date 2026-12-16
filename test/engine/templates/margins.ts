// The text in the top and bottom margins of each page of a PDF, read with pdf.js: what a reader
// sees as the page header and the page number.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";

const POINTS_PER_MM = 72 / 25.4;
const mm = (length: string) => Number.parseFloat(length) * POINTS_PER_MM;

/** The margins of the default design, in points. */
const MARGIN = { top: mm(tokens.page.margin.top), bottom: mm(tokens.page.margin.bottom) };

/** A gap wider than this, in points, is a space: Chromium may split a word into several runs. */
const SPACE = 1;

interface Run {
  text: string;
  x: number;
  y: number;
  width: number;
}

/** The text of runs on one line, as a reader sees it. */
function lineOf(runs: readonly Run[]): string {
  let line = "";
  let end = -Infinity;
  for (const run of [...runs].sort((a, b) => a.x - b.x)) {
    line += (run.x - end > SPACE ? " " : "") + run.text;
    end = run.x + run.width;
  }
  return line.replace(/\s+/gu, " ").trim();
}

/** What a page shows in its margins, and how far its text reaches to the right, in points. */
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
