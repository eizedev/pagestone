// Small SVG builders for the doc images. Numbers are written with at most two decimals, so the
// output is the same on every machine and the drift test can compare it byte for byte.

/**
 * The fonts of the doc images. GitHub shows an SVG as an image, which loads no web fonts, so the
 * text uses the reader's system font, like the docs site.
 */
const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
/** The fonts of code, such as a JSON snippet: the reader's system monospace font. */
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

/** A number as SVG writes it: up to two decimals, no trailing zeros. */
function num(n: number): string {
  return String(Math.round(n * 100) / 100);
}

/** Text with `&`, `<`, `>` and `"` escaped, for content and attribute values. */
function escape(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** Attributes from an object; `undefined` leaves one out. */
function attrs(a: Record<string, string | number | undefined>): string {
  return Object.entries(a)
    .filter((e): e is [string, string | number] => e[1] !== undefined)
    .map(([k, v]) => ` ${k}="${typeof v === "number" ? num(v) : escape(v)}"`)
    .join("");
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  dash?: string;
}

/** A rectangle, rounded when `radius` is given. */
export function rect(b: Box): string {
  return `<rect${attrs({
    x: b.x,
    y: b.y,
    width: b.width,
    height: b.height,
    rx: b.radius,
    fill: b.fill ?? "none",
    stroke: b.stroke,
    "stroke-width": b.stroke === undefined ? undefined : (b.strokeWidth ?? 1.5),
    "stroke-dasharray": b.dash,
  })}/>`;
}

export interface Label {
  x: number;
  /** The baseline. */
  y: number;
  size: number;
  fill: string;
  weight?: number;
  anchor?: "start" | "middle" | "end";
  /** Set in the monospace font, as code. */
  mono?: boolean;
}

/** One line of text. */
export function text(s: string, l: Label): string {
  return `<text${attrs({
    x: l.x,
    y: l.y,
    "font-size": l.size,
    "font-weight": l.weight,
    "text-anchor": l.anchor,
    "font-family": l.mono === true ? MONO : undefined,
    fill: l.fill,
    // code keeps the spaces that indent it
    "xml:space": l.mono === true ? "preserve" : undefined,
  })}>${escape(s)}</text>`;
}

/** A filled circle around (x, y). */
export function circle(x: number, y: number, r: number, fill: string): string {
  return `<circle${attrs({ cx: x, cy: y, r, fill })}/>`;
}

/**
 * Another SVG document placed into the area, scaled to it: its own shapes and colours, without its
 * outer size. Used for the logo from assets/.
 */
export function embed(
  svg: string,
  area: { x: number; y: number; width: number; height: number },
): string {
  const match = /<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/.exec(svg);
  const viewBox = /viewBox="([^"]*)"/.exec(match?.[1] ?? "")?.[1];
  if (match === null || viewBox === undefined) throw new Error("embed: an SVG with a viewBox");
  return `<svg${attrs({ ...area, viewBox })}>${match[2] ?? ""}</svg>`;
}

/** SVG path data with its numbers written by `num`: path`M${x} ${y} H${x2}`. */
export function path(strings: TemplateStringsArray, ...values: number[]): string {
  return strings.reduce((d, s, i) => d + num(values[i - 1] ?? 0) + s);
}

/** Path data of a closed shape through the points. */
export function closed(points: readonly (readonly [number, number])[]): string {
  return `M${points.map(([x, y]) => `${num(x)} ${num(y)}`).join(" L")} Z`;
}

/** A filled closed shape. */
export function polygon(points: readonly (readonly [number, number])[], fill: string): string {
  return `<path${attrs({ d: closed(points), fill })}/>`;
}

/** A line along SVG path data, without a fill. */
export function stroke(d: string, colour: string, width = 2, dash?: string): string {
  return `<path${attrs({
    d,
    fill: "none",
    stroke: colour,
    "stroke-width": width,
    "stroke-dasharray": dash,
    "stroke-linecap": "round",
  })}/>`;
}

/** A solid arrow head whose tip is at (x, y), pointing right, down, left or up. */
export function head(
  x: number,
  y: number,
  direction: "right" | "down" | "left" | "up",
  colour: string,
): string {
  const length = 10;
  const half = 6;
  const points: Record<typeof direction, [number, number][]> = {
    right: [
      [x, y],
      [x - length, y - half],
      [x - length, y + half],
    ],
    down: [
      [x, y],
      [x - half, y - length],
      [x + half, y - length],
    ],
    left: [
      [x, y],
      [x + length, y - half],
      [x + length, y + half],
    ],
    up: [
      [x, y],
      [x - half, y + length],
      [x + half, y + length],
    ],
  };
  return polygon(points[direction], colour);
}

/**
 * A standalone SVG document of a fixed size, with a title for screen readers and a transparent
 * background, so it sits on the page of GitHub and of the docs site alike.
 */
export function document(width: number, height: number, title: string, body: string): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg"${attrs({
      width,
      height,
      viewBox: `0 0 ${num(width)} ${num(height)}`,
      role: "img",
      "font-family": FONT,
    })}>\n` +
    `<title>${escape(title)}</title>\n` +
    `${body}\n</svg>\n`
  );
}
