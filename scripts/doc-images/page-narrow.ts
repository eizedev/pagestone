// The page image for phones: the page of page.ts with a numbered mark on each part, and the
// callouts as a numbered list below it. 360 wide, like the narrow flow diagram, so its text stays
// above 12 px on a phone of 375 px. The numbers run from the top of the page to its bottom.
import { CALLOUTS } from "./page-callouts.ts";
import { anchor, label, labelDepth, PAGE, PAGE_TOP, pageImage } from "./page-parts.ts";
import type { Palette } from "./palette.ts";
import { circle, path, stroke, text } from "./svg.ts";

const WIDTH = 360;
const SHEET = { x: 80, y: PAGE_TOP, width: 200, height: (200 * PAGE.height) / PAGE.width };
// the marks sit this far outside the page, beside the part they name
const OUT = 22;
// the callouts in the order of their parts on the page, from the top
const ORDERED = [...CALLOUTS].sort((a, b) => anchor(a, SHEET)[1] - anchor(b, SHEET)[1]);
const LIST = { x: 14, y: SHEET.y + SHEET.height + 30, space: 22 };
// the top of each entry of the list, and below the last one the end of the list
const TOPS = ORDERED.reduce<number[]>(
  (tops, callout, i) => [...tops, (tops[i] ?? 0) + labelDepth(callout) + LIST.space],
  [LIST.y],
);

/** A round mark with a number, in the text colour for contrast in both themes. */
function mark(n: number, x: number, y: number, c: Palette): string[] {
  return [
    circle(x, y, 10, c.text),
    text(String(n), { x, y: y + 4, size: 12, weight: 700, fill: c.bg, anchor: "middle" }),
  ];
}

/** A mark beside each part of the page with a short line to it, and the list of the callouts. */
function callouts(c: Palette): string[] {
  return ORDERED.flatMap((callout, i) => {
    const [ax, ay] = anchor(callout, SHEET);
    const x = callout.side === "left" ? SHEET.x - OUT : SHEET.x + SHEET.width + OUT;
    const top = TOPS[i] ?? 0;
    return [
      stroke(path`M${x} ${ay} L${ax} ${ay}`, c.sub, 1.5),
      ...mark(i + 1, x, ay, c),
      ...mark(i + 1, LIST.x + 10, top + 10, c),
      ...label(callout, LIST.x + 30, top + 15, c),
    ];
  });
}

export const pageNarrow = pageImage({
  name: "page-narrow",
  width: WIDTH,
  sheet: SHEET,
  note: { x: 14, y: (TOPS[ORDERED.length] ?? 0) + 4, width: WIDTH - 28, height: 0 },
  callouts,
});
