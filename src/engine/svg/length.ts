// How long the stroke of an element is, from its attributes, in its own user units, and in how
// many pieces: a dash array draws its dashes along it, and starts again in each subpath
// (dashes.ts). Where a curve's length is not exact, the bound is above it, never below: a Bézier
// curve is at most as long as the lines through its control points, an arc at most as long as its
// whole ellipse. A length the check cannot read is infinite.
import { lengthInPixels } from "./units.ts";

/** The elements whose own shape a stroke follows. Text strokes the outline of every glyph. */
const SHAPES = new Set(["path", "line", "polyline", "polygon", "rect", "circle", "ellipse"]);
const TEXT = new Set(["text", "tspan", "textPath"]);

const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
const NUMBER_AT = new RegExp(NUMBER.source, "iy");
const COMMAND = /[mlhvcsqtaz]/i;
/** The numbers each command of path data takes. */
const ARGUMENTS: Readonly<Record<string, number>> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
};

/** The tokens of path data: commands, numbers, and an arc's flags, which may be written without a space. */
function* pathTokens(data: string): Generator<string> {
  let command = "";
  let index = 0;
  for (let at = 0; at < data.length;) {
    const char = data[at] ?? "";
    if (/[\s,]/.test(char)) {
      at += 1;
    } else if (COMMAND.test(char)) {
      command = char.toLowerCase();
      index = 0;
      at += 1;
      yield char;
    } else if (command === "a" && (index % 7 === 3 || index % 7 === 4) && /[01]/.test(char)) {
      // a flag is one digit: "a1 1 0 01 1 1" holds the flags 0 and 1
      index += 1;
      at += 1;
      yield char;
    } else {
      NUMBER_AT.lastIndex = at;
      const match = NUMBER_AT.exec(data);
      if (match === null) throw new RangeError("path data the check cannot read");
      index += 1;
      at += match[0].length;
      yield match[0];
    }
  }
}

type Point = [number, number];

const distance = (x0: number, y0: number, x1: number, y1: number) => Math.hypot(x1 - x0, y1 - y0);

/** An arc's length at most: its whole ellipse, with its radii scaled up to reach its end, as SVG does. */
function arcBound(x0: number, y0: number, [rx, ry, angle]: number[], x: number, y: number): number {
  const [a, b] = [Math.abs(rx ?? 0), Math.abs(ry ?? 0)];
  if (a === 0 || b === 0) return distance(x0, y0, x, y);
  const phi = ((angle ?? 0) * Math.PI) / 180;
  const [dx, dy] = [(x0 - x) / 2, (y0 - y) / 2];
  const x1 = Math.cos(phi) * dx + Math.sin(phi) * dy;
  const y1 = -Math.sin(phi) * dx + Math.cos(phi) * dy;
  const scale = Math.sqrt(Math.max(1, (x1 * x1) / (a * a) + (y1 * y1) / (b * b)));
  return 2 * Math.PI * Math.max(a, b) * scale;
}

/** The points of one segment of path data, made absolute: its control points, its end last. */
function segmentPoints(
  lower: string,
  relative: boolean,
  values: number[],
  x: number,
  y: number,
): Point[] {
  const at = (i: number): Point => [
    (values[i] ?? 0) + (relative ? x : 0),
    (values[i + 1] ?? 0) + (relative ? y : 0),
  ];
  if (lower === "h") return [[(values[0] ?? 0) + (relative ? x : 0), y]];
  if (lower === "v") return [[x, (values[0] ?? 0) + (relative ? y : 0)]];
  if (lower === "a") return [at(5)];
  const points: Point[] = [];
  for (let i = 0; i < values.length; i += 2) points.push(at(i));
  return points;
}

/** The length through a segment's points from where it starts, or an arc's bound. */
function segmentLength(lower: string, values: number[], from: Point, points: Point[]): number {
  const [endX, endY] = points.at(-1) ?? from;
  if (lower === "a") return arcBound(from[0], from[1], values, endX, endY);
  let length = 0;
  let [px, py] = from;
  for (const [qx, qy] of points) {
    length += distance(px, py, qx, qy);
    [px, py] = [qx, qy];
  }
  return length;
}

/**
 * A smooth curve's first control point: the last one of the curve before, mirrored at the current
 * point, when that curve was of its kind (`c` or `s` before `s`, `q` or `t` before `t`), else the
 * current point itself.
 */
function mirrored(lower: string, from: Point, control: Point | undefined, before: string): Point {
  const kinds = lower === "s" ? "cs" : "qt";
  if (control === undefined || before === "" || !kinds.includes(before)) return from;
  return [2 * from[0] - control[0], 2 * from[1] - control[1]];
}

/**
 * The length of path data at most, each curve through its control points and each arc its
 * ellipse, and its subpaths at most: each move and each close may start one.
 */
function pathStroke(data: string): Stroke {
  const tokens = [...pathTokens(data)];
  let [at, length, subpaths, command, before] = [0, 0, 0, "", ""];
  let current: Point = [0, 0];
  let start: Point = [0, 0];
  // the last control point, which a smooth curve mirrors, drawn by the command in `before`
  let control: Point | undefined;
  while (at < tokens.length) {
    if (COMMAND.test(tokens[at] ?? "")) command = tokens[at++] ?? "";
    // a number may repeat any command but a close, which takes none
    else if (command.toLowerCase() === "z") throw new RangeError("a number after a close");
    const lower = command.toLowerCase();
    const count = ARGUMENTS[lower] ?? 0;
    const values = tokens.slice(at, at + count).map(Number);
    if (values.length < count || (count === 0 && lower !== "z")) {
      throw new RangeError("path data the check cannot read");
    }
    at += count;
    const points =
      lower === "z"
        ? [start]
        : segmentPoints(lower, command !== command.toUpperCase(), values, ...current);
    if (lower === "s" || lower === "t") points.unshift(mirrored(lower, current, control, before));
    if (lower === "m" || lower === "z") subpaths += 1;
    if (lower === "m") {
      start = points.at(-1) ?? current;
      // further pairs after a move draw lines
      command = command === "m" ? "l" : "L";
    } else {
      length += segmentLength(lower, values, current, points);
    }
    [control, before] = [points.at(-2), lower];
    current = points.at(-1) ?? current;
  }
  return { length, subpaths };
}

/** The length of a list of points, closed for a polygon. */
function pointsLength(text: string, closed: boolean): number {
  const numbers = (text.match(NUMBER) ?? []).map(Number);
  let length = 0;
  for (let i = 2; i + 1 < numbers.length; i += 2) {
    length += distance(
      numbers[i - 2] ?? 0,
      numbers[i - 1] ?? 0,
      numbers[i] ?? 0,
      numbers[i + 1] ?? 0,
    );
  }
  if (closed && numbers.length >= 4) {
    length += distance(numbers.at(-2) ?? 0, numbers.at(-1) ?? 0, numbers[0] ?? 0, numbers[1] ?? 0);
  }
  return length;
}

/** A coordinate of a shape in pixels, 0 when it is missing. Throws for one it cannot convert. */
function coordinate(element: Element, name: string): number {
  const text = element.getAttribute(name);
  if (text === null) return 0;
  const pixels = lengthInPixels(text);
  if (Number.isNaN(pixels)) throw new RangeError("a length the check cannot convert");
  return pixels;
}

/** The length of a shape's outline, from its attributes, and its subpaths. */
function shapeStroke(element: Element): Stroke {
  const at = (name: string) => coordinate(element, name);
  // a negative size draws nothing in Chromium: counting it as positive is on the safe side
  const size = (name: string) => Math.abs(at(name));
  const one = (length: number): Stroke => ({ length, subpaths: 1 });
  switch (element.localName) {
    case "path":
      return pathStroke(element.getAttribute("d") ?? "");
    case "line":
      return one(distance(at("x1"), at("y1"), at("x2"), at("y2")));
    case "polyline":
    case "polygon":
      return one(
        pointsLength(element.getAttribute("points") ?? "", element.localName === "polygon"),
      );
    case "rect":
      return one(2 * (size("width") + size("height")));
    case "circle":
      return one(2 * Math.PI * size("r"));
    default:
      return one(2 * Math.PI * Math.max(size("rx"), size("ry")));
  }
}

/** A stroke's length and the subpaths, in each of which a dash array starts again. */
export interface Stroke {
  length: number;
  subpaths: number;
}

const UNKNOWN: Stroke = Object.freeze({ length: Infinity, subpaths: 0 });

/**
 * The stroke `element` draws, its length at most in the units its dash array counts in: a
 * `pathLength` scales them. No stroke for an element that draws none of its own. An infinite
 * length for text, whose outlines the check cannot measure, for path data it cannot read, a length
 * it cannot convert or that overflows, and when `unknown`: CSS may set the shape, such as
 * `rect { width: 100000px }`, or a non-scaling stroke dashes it on the page, where a transform can
 * make it any length.
 */
export function strokeOf(element: Element, unknown: boolean): Stroke {
  if (TEXT.has(element.localName)) return UNKNOWN;
  if (!SHAPES.has(element.localName)) return { length: 0, subpaths: 0 };
  if (unknown) return UNKNOWN;
  let stroke: Stroke;
  try {
    stroke = shapeStroke(element);
  } catch {
    return UNKNOWN;
  }
  // a pathLength rescales the dashes: Chromium may also ignore it on a shape, so the longer counts
  const scaled = Math.abs(lengthInPixels(element.getAttribute("pathLength") ?? "0"));
  const length = Math.max(stroke.length, scaled);
  // a coordinate such as 1e999 overflows, and a difference of two of them is NaN
  return Number.isFinite(length) ? { length, subpaths: stroke.subpaths } : UNKNOWN;
}
