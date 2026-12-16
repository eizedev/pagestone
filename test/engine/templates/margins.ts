// The text in the top and bottom margins of each page of a PDF, read with pdf.js: what a reader
// sees as the page header and the page number.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { tokens } from "../../../src/engine/tokens/generated/default.ts";

const POINTS_PER_MM = 72 / 25.4;
const mm = (length: string) => Number.parseFloat(length) * POINTS_PER_MM;

/** The margins of the default design, in points. */
const MARGIN = { top: mm(tokens.page.margin.top), bottom: mm(tokens.page.margin.bottom) };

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
    const items = (await page.getTextContent()).items.flatMap((item) =>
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
      items
        .filter(({ y }) => (top ? y > height - MARGIN.top : y < MARGIN.bottom))
        .sort((a, b) => a.x - b.x);
    const header = inBand(true);
    pages.push({
      header: header.map(({ text }) => text).join(" "),
      footer: inBand(false)
        .map(({ text }) => text)
        .join(" "),
      headerEnd: Math.max(0, ...header.map(({ x, width: w }) => x + w)),
      width,
    });
  }
  await task.destroy();
  return pages;
}
