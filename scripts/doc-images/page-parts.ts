// The illustrated PDF page of the page images (page.ts, wide, and page-narrow.ts, for phones), the
// labels of its callouts and the box with the excerpt of a report. The page is laid out in units of
// a page 240 wide and 320 high and scaled to the area it is given, so both layouts show the same
// page. Each part has one box in PARTS: its drawing fills it, and its callout touches its edge.
import { box, lines, LINE, sheet, SUB, type Area } from "./parts.ts";
import type { DocImage } from "../doc-images.ts";
import {
  DESIGN,
  EXCERPT,
  EXCERPT_LABEL,
  PAGE_TITLE,
  type Callout,
  type Part,
} from "./page-callouts.ts";
import type { Palette } from "./palette.ts";
import { circle, closed, path, polygon, rect, stroke, text } from "./svg.ts";

/** The size of the page in its own units. */
export const PAGE = { width: 240, height: 320 };
const FOLD = 30;

type Point = readonly [number, number];

/** Where each part of the page sits, in page units; `touch` is where its callout meets it, from its top. */
const PARTS: Readonly<Record<Part, Area & { touch?: number }>> = {
  design: { x: 18, y: 22, width: 120, height: 10 },
  text: { x: 18, y: 38, width: 112, height: 44 },
  pictures: { x: 150, y: 50, width: 72, height: 44 },
  figures: { x: 18, y: 108, width: 200, height: 34 },
  tables: { x: 18, y: 156, width: 204, height: 52 },
  charts: { x: 18, y: 236, width: 84, height: 60 },
  diagrams: { x: 130, y: 236, width: 92, height: 54, touch: 9 },
};

/** Turns boxes in page units, relative to a part, into the units of the area. */
function scale(area: Area, part: Area = { x: 0, y: 0, width: 0, height: 0 }) {
  const k = area.width / PAGE.width;
  const at = (x: number, y: number): Point => [
    area.x + (part.x + x) * k,
    area.y + (part.y + y) * k,
  ];
  return {
    k,
    at,
    box: (x: number, y: number, width: number, height: number): Area => {
      const [left, top] = at(x, y);
      return { x: left, y: top, width: width * k, height: height * k };
    },
  };
}

/** Where a callout touches the page drawn in `area`: its part's edge on its side, in the middle. */
export function anchor({ part, side }: Callout, area: Area): Point {
  const { width, height, touch } = PARTS[part];
  return scale(area, PARTS[part]).at(side === "left" ? 0 : width, touch ?? height / 2);
}

/** A shape of the page, filled or outlined: square, as small as it is drawn. */
function shape(area: Area, style: { fill?: string; stroke?: string }): string {
  return rect({ ...area, ...style });
}

/** The sheet with its folded corner, in the style of the Pagestone icon. */
function paper(area: Area, c: Palette): string[] {
  const { outline, corner } = sheet({ ...area, fold: FOLD * (area.width / PAGE.width) });
  return [polygon(outline, c.bg), stroke(closed(outline), c.text), polygon(corner, c.text)];
}

/** The heading in the design's colour, the colour of the design tokens in the flow diagram. */
function headingBar(area: Area, c: Palette): string[] {
  const { box } = scale(area, PARTS.design);
  return [shape(box(0, 0, PARTS.design.width, PARTS.design.height), { fill: c.yellow })];
}

/** A subtitle and three lines of text. */
function textLines(area: Area, c: Palette): string[] {
  const { box } = scale(area, PARTS.text);
  return [
    shape(box(0, 0, 64, 5), { fill: c.line }),
    ...[112, 104, 88].map((width, i) => shape(box(0, 20 + i * 10, width, 4), { fill: c.line })),
  ];
}

/** A picture: a frame with a hill and a sun. */
function picture(area: Area, c: Palette): string[] {
  const { at, box, k } = scale(area, PARTS.pictures);
  const hill: Point[] = [at(2, 42), at(26, 20), at(40, 32), at(52, 24), at(70, 42)];
  const [sx, sy] = at(56, 12);
  return [
    shape(box(0, 0, PARTS.pictures.width, PARTS.pictures.height), { stroke: c.sub }),
    polygon(hill, c.sub),
    circle(sx, sy, 5 * k, c.yellow),
  ];
}

/** Three key figures side by side; the first one meets its target. */
function figures(area: Area, c: Palette): string[] {
  const { box } = scale(area, PARTS.figures);
  return [0, 1, 2].flatMap((i) => {
    const x = i * 69;
    return [
      shape(box(x, 0, 62, PARTS.figures.height), { stroke: c.line }),
      shape(box(x + 8, 9, 30, 7), { fill: i === 0 ? c.green : c.text }),
      shape(box(x + 8, 22, 40, 3), { fill: c.line }),
    ];
  });
}

/** A table: a header row and four rows. */
function table(area: Area, c: Palette): string[] {
  const { box, at } = scale(area, PARTS.tables);
  const { width } = PARTS.tables;
  return [
    shape(box(0, 0, width, 8), { fill: c.sub }),
    ...[0, 1, 2, 3].flatMap((i) => {
      const y = 16 + i * 12;
      const [x1, ly] = at(0, y + 6);
      const [x2] = at(width, y + 6);
      return [
        shape(box(0, y, 60, 3), { fill: c.line }),
        shape(box(width - 40, y, 40, 3), { fill: c.line }),
        stroke(path`M${x1} ${ly} H${x2}`, c.line, 1),
      ];
    }),
  ];
}

/** A bar chart on its axis. */
function chart(area: Area, c: Palette): string[] {
  const { box, at } = scale(area, PARTS.charts);
  const { width, height } = PARTS.charts;
  const [x1, y] = at(-4, height + 2);
  const [x2] = at(width + 10, height + 2);
  return [
    ...[30, 46, 38, 58, 50].map((h, i) => shape(box(i * 18, height - h, 12, h), { fill: c.green })),
    stroke(path`M${x1} ${y} H${x2}`, c.sub, 1.5),
  ];
}

/** A diagram: three boxes and the lines between them. */
function diagram(area: Area, c: Palette): string[] {
  const { box, at } = scale(area, PARTS.diagrams);
  const line = (a: Point, b: Point) => stroke(path`M${a[0]} ${a[1]} L${b[0]} ${b[1]}`, c.blue, 1.5);
  return [
    ...[box(0, 0, 40, 18), box(52, 0, 40, 18), box(26, 36, 40, 18)].map((b) =>
      shape(b, { stroke: c.blue }),
    ),
    line(at(40, 9), at(52, 9)),
    line(at(20, 18), at(36, 36)),
    line(at(72, 18), at(56, 36)),
  ];
}

/** The illustrated page, scaled to the width of `area`; its height follows the page's proportions. */
export function page(area: Area, c: Palette): string[] {
  const full = { ...area, height: area.width * (PAGE.height / PAGE.width) };
  const [nx, ny] = scale(full).at(120, 314);
  return [
    ...paper(full, c),
    ...headingBar(full, c),
    ...textLines(full, c),
    ...picture(full, c),
    ...figures(full, c),
    ...table(full, c),
    ...chart(full, c),
    ...diagram(full, c),
    text("1 / 4", {
      x: nx,
      y: ny,
      size: 9 * (full.width / PAGE.width),
      fill: c.sub,
      anchor: "middle",
    }),
  ];
}

/** How far a callout's label reaches below the baseline of its title. */
export const labelDepth = (callout: Callout): number => 21 + (callout.sub.length - 1) * LINE;

/** A callout's label: its title and below it where the part comes from; `anchor` aligns them. */
export function label(
  callout: Callout,
  x: number,
  y: number,
  c: Palette,
  anchor?: "end",
): string[] {
  return lines(callout.title, callout.sub, x, y, c, anchor);
}

/** How much room the design's label and bracket take above the page. */
const DESIGN_HEIGHT = 64;

/**
 * The design's label above the page, with a bracket over the page's whole width: the colours and
 * the layout belong to every part of every page, not to one part.
 */
function design(sheetArea: Area, c: Palette): string[] {
  const { x, width } = sheetArea;
  const top = sheetArea.y - DESIGN_HEIGHT;
  const middle = x + width / 2;
  const bracket = top + 50;
  return [
    ...lines(DESIGN.title, [DESIGN.sub], middle, top + 16, c, "middle"),
    stroke(path`M${x} ${bracket + 8} V${bracket} H${x + width} V${bracket + 8}`, c.sub, 1.5),
  ];
}

/** The height of the excerpt's box. */
const EXCERPT_HEIGHT = 40 + EXCERPT.length * 17;

/** The excerpt of the report in its box: a quiet label, then the blocks as code. */
function excerpt(area: Area, c: Palette): string[] {
  const x = area.x + 14;
  return [
    box({ ...area, height: EXCERPT_HEIGHT }, c),
    text(EXCERPT_LABEL, { x, y: area.y + 24, size: SUB, fill: c.sub }),
    ...EXCERPT.map((row, i) =>
      text(row, { x, y: area.y + 48 + i * 17, size: 12.5, fill: c.text, mono: true }),
    ),
  ];
}

/** The top of the page in a page image: below the design's label. */
export const PAGE_TOP = DESIGN_HEIGHT + 8;

/** How a layout of the page image places its parts around the page. */
interface PageLayout {
  name: string;
  width: number;
  /** Where the page goes; its top is PAGE_TOP. */
  sheet: Area;
  /** The excerpt's box: left edge, top and width. */
  note: Area;
  /** The callouts, drawn around the page. */
  callouts: (c: Palette) => string[];
}

/** A page image: the design's label, the page, the layout's callouts and the excerpt. */
export function pageImage(layout: PageLayout): DocImage {
  return {
    name: layout.name,
    width: layout.width,
    height: Math.ceil(layout.note.y + EXCERPT_HEIGHT + 4),
    title: PAGE_TITLE,
    draw: (c) =>
      [
        ...design(layout.sheet, c),
        ...page(layout.sheet, c),
        ...layout.callouts(c),
        ...excerpt(layout.note, c),
      ].join("\n"),
  };
}
