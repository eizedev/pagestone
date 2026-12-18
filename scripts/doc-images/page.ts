// The page image of the README and the docs start page: one page of a PDF Pagestone printed, with
// a callout for each part that says where it comes from, and an excerpt of the report below it.
// Callouts on both sides of the page; page-narrow.ts numbers them for phones.
import { CALLOUTS } from "./page-callouts.ts";
import { anchor, label, labelDepth, PAGE, PAGE_TOP, pageImage } from "./page-parts.ts";
import type { Palette } from "./palette.ts";
import { circle, path, stroke } from "./svg.ts";

const WIDTH = 866;
const SHEET = { x: (WIDTH - PAGE.width) / 2, y: PAGE_TOP, width: PAGE.width, height: PAGE.height };
// the labels end this far left of the page, or start this far right of it
const GAP = 44;
// the room between one label and the next below it
const SPACE = 30;

/** Each callout: its label beside the page, at the height of its part or below the one above. */
function callouts(c: Palette): string[] {
  // the lowest point of the last label on each side
  const bottom = { left: 0, right: 0 };
  return CALLOUTS.flatMap((callout) => {
    const { side } = callout;
    const [ax, ay] = anchor(callout, SHEET);
    const y = Math.max(ay, bottom[side] + SPACE);
    bottom[side] = y + labelDepth(callout);
    const left = side === "left";
    const edge = left ? SHEET.x - GAP : SHEET.x + SHEET.width + GAP;
    const bend = left ? edge + 8 : edge - 8;
    return [
      ...label(callout, left ? edge - 6 : edge + 6, y + 5, c, left ? "end" : undefined),
      stroke(path`M${edge} ${y} H${bend} L${ax} ${ay}`, c.sub, 1.5),
      circle(ax, ay, 4, c.sub),
    ];
  });
}

export const pageWide = pageImage({
  name: "page",
  width: WIDTH,
  sheet: SHEET,
  note: { x: (WIDTH - 300) / 2, y: SHEET.y + SHEET.height + 20, width: 300, height: 0 },
  callouts,
});
