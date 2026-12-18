// The text of a printed PDF, line by line and page by page, for tests that check where a block
// broke across pages.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

/**
 * The lines of each page from top to bottom. The runs of a line are joined without spaces, since
 * Chromium on Linux splits words into runs of their own (templates/margins.ts).
 */
export async function linesOf(pdf: Uint8Array): Promise<string[][]> {
  const document = await getDocument({ data: pdf.slice(), useSystemFonts: false }).promise;
  const pages: string[][] = [];
  for (let number = 1; number <= document.numPages; number++) {
    const page = await document.getPage(number);
    const lines = new Map<number, { x: number; text: string }[]>();
    for (const item of (await page.getTextContent()).items) {
      if (!("str" in item)) continue;
      const y = Math.round(item.transform[5] as number);
      lines.set(y, [...(lines.get(y) ?? []), { x: item.transform[4] as number, text: item.str }]);
    }
    // PDF coordinates grow upwards: the highest line is the first
    pages.push(
      [...lines.entries()]
        .sort(([a], [b]) => b - a)
        .map(([, runs]) =>
          runs
            .sort((a, b) => a.x - b.x)
            .map(({ text }) => text)
            .join("")
            .replace(/\s+/gu, ""),
        ),
    );
  }
  return pages;
}

/** The page each label first shows on, counted from 1, by the start of a line. */
export function pagesOf(pages: string[][], labels: string[]): Map<string, number> {
  const found = new Map<string, number>();
  pages.forEach((lines, index) => {
    for (const line of lines) {
      const label = labels.find((each) => line.startsWith(each));
      if (label !== undefined && !found.has(label)) found.set(label, index + 1);
    }
  });
  return found;
}
