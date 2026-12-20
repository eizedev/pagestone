// The requests the ceiling measurement sends (scripts/capacity-ceilings.ts, #237): a request of a
// given size, data sets of a given number of cells or columns summed up by a pivot, text blocks of
// long paragraphs, of short ones or of deep nesting, Mermaid flowcharts of a given number of
// edges, charts of many series or long labels, SVG drawings of many elements and many small
// pictures. Each grows one setting's count while the others stay small.
import { noisePicture, picturesRequest, rampPicture } from "./capacity-images.ts";

const MIB = 1024 * 1024;

/** A render request of one section of `blocks`, with `data` beside it. */
function reportOf(blocks: readonly object[], data: readonly object[] = []): object {
  return {
    schemaVersion: 1,
    report: { schemaVersion: 1, title: "Ceiling measurement", sections: [{ blocks }] },
    ...(data.length > 0 && { data }),
  };
}

/**
 * A request document of `mib` MiB and a few hundred bytes: one CSV data set larger than a data set
 * may be, so the server reads and parses the whole document and then refuses it with `data-too-large`.
 */
export function requestOfSize(mib: number): string {
  const table = { type: "table", data: "rows" };
  const content = "x".repeat(mib * MIB);
  return JSON.stringify(reportOf([table], [{ name: "rows", format: "csv", content }]));
}

/** CSV is text until a column is declared: the pivots sum `requests`. */
const NUMBER = [{ column: "requests", type: "number" }];

/**
 * The columns of the data sets, `width` of them: four the pivot reads and the rest it does not, as
 * in an export of which a report uses a few columns. 40 columns, the default, keep 32 million
 * cells under the million rows a pivot reads (pivotkit-core's `rows` limit).
 */
const columnsOf = (width: number) => [
  ...["region", "month", "service", "requests"],
  ...Array.from({ length: width - 4 }, (_, column) => `c${String(column)}`),
];

/** One row of the data sets of `width` columns, about 6 bytes per cell as CSV. */
function rowOf(row: number, width: number): (string | number)[] {
  const month = `2026-${String((row % 12) + 1).padStart(2, "0")}`;
  const values = Array.from(
    { length: width - 3 },
    (_, column) => (row * (column * 2 + 101)) % 100_000,
  );
  return [`Region ${String(row % 7)}`, month, `Service ${String(row % 97)}`, ...values];
}

/**
 * A request of `sets` data sets of `cells` cells each, of `width` columns, in CSV or JSON, each
 * summed up by a pivot of 7 regions by 12 months: the pivot prints 104 cells, so the data's
 * reading costs and not its printing.
 */
export function dataRequest(cells: number, format: "csv" | "json", sets = 1, width = 40): string {
  const columns = columnsOf(width);
  const rows = Math.floor(cells / columns.length);
  const content =
    format === "csv"
      ? [
          columns.join(","),
          ...Array.from({ length: rows }, (_, row) => rowOf(row, width).join(",")),
        ].join("\n")
      : JSON.stringify(
          Array.from({ length: rows }, (_, row) =>
            Object.fromEntries(
              rowOf(row, width).map((value, column): [string, string | number] => [
                columns[column] ?? "",
                value,
              ]),
            ),
          ),
        );
  const names = Array.from({ length: sets }, (_, set) => `rows${String(set)}`);
  const view = {
    rows: ["region"],
    cols: ["month"],
    values: [{ field: "requests", agg: "sum", label: "Requests" }],
  };
  return JSON.stringify(
    reportOf(
      names.map((data) => ({ type: "pivot", data, view })),
      names.map((name) => ({ name, format, content, ...(format === "csv" && { types: NUMBER }) })),
    ),
  );
}

/**
 * A request of one pivot that prints `rows` rows of services by `columns` columns of periods, with
 * their totals: one data row for each pair, so the pivot prints about rows times columns cells.
 */
export function pivotRequest(rows: number, columns: number): string {
  const lines = ["service,period,requests"];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      lines.push(
        `S${String(row)},P${String(column).padStart(3, "0")},${String((row * column) % 997)}`,
      );
    }
  }
  const view = {
    rows: ["service"],
    cols: ["period"],
    values: [{ field: "requests", agg: "sum", label: "Requests" }],
  };
  return JSON.stringify(
    reportOf(
      [{ type: "pivot", data: "rows", view }],
      [{ name: "rows", format: "csv", content: lines.join("\n"), types: NUMBER }],
    ),
  );
}

/** A paragraph of prose of about 600 bytes, numbered so no two are the same. */
function paragraph(index: number): string {
  const words = "The service answered every request within its target during the period".split(" ");
  const text = Array.from({ length: 90 }, (_, word) => words[(word + index) % words.length]);
  return `Paragraph ${String(index)}. ${text.join(" ")}.`;
}

/**
 * A request of `blocks` Markdown text blocks of about `bytes` bytes each: long paragraphs of prose
 * (few elements, many bytes) or short numbered lines (many elements, few bytes).
 */
export function textRequest(blocks: number, bytes: number, kind: "prose" | "short"): string {
  let index = 0;
  const block = () => {
    const parts: string[] = [];
    let size = 0;
    while (size < bytes) {
      const part = kind === "prose" ? paragraph(index) : `Line ${String(index)}.`;
      index += 1;
      parts.push(part);
      size += part.length + 2;
    }
    return { type: "text", format: "markdown", content: parts.join("\n\n") };
  };
  return JSON.stringify(reportOf(Array.from({ length: blocks }, block)));
}

/** A request of one HTML text block of a word in `depth` nested `span` elements. */
export function nestedTextRequest(depth: number): string {
  const content = `${"<span>".repeat(depth)}Deep${"</span>".repeat(depth)}`;
  return JSON.stringify(reportOf([{ type: "text", format: "html", content }]));
}

/**
 * A request of one line chart of `series` series over `categories` categories, each category's
 * label `label` characters long, numbered so no two are the same. The data is JSON, whose numbers
 * need no declared types, of which a data set may declare 200.
 */
export function lineChartRequest(series: number, categories: number, label = 8): string {
  const names = Array.from({ length: series }, (_, index) => `s${String(index)}`);
  const rows = Array.from({ length: categories }, (_, row) => ({
    category: `C${String(row)}`.padEnd(label, "x"),
    ...Object.fromEntries(names.map((name, index) => [name, (row * (index + 7)) % 1000])),
  }));
  const chart = {
    type: "chart",
    chart: "line",
    data: "lines",
    category: "category",
    series: names.map((column) => ({ column })),
  };
  return JSON.stringify(
    reportOf([chart], [{ name: "lines", format: "json", content: JSON.stringify(rows) }]),
  );
}

/**
 * Mermaid source of a flowchart of `edges` edges: chains of ten nodes, each tenth node branching
 * back to the start of its chain, as a process with loops would.
 */
function flowchart(edges: number, seed: number): string {
  const lines = ["flowchart TD", `  accTitle: Flow ${String(seed)}`];
  for (let edge = 0; edge < edges; edge += 1) {
    const from = edge % 10 === 9 ? edge - 9 : edge;
    lines.push(`  n${String(from)}[Step ${String(from)}] --> n${String(edge + 1)}`);
  }
  return lines.join("\n");
}

/** A request of `count` diagrams of `edges` edges each. */
export function diagramRequest(count: number, edges: number): string {
  const blocks = Array.from({ length: count }, (_, index) => ({
    type: "diagram",
    format: "mermaid",
    content: flowchart(edges, index),
  }));
  return JSON.stringify(reportOf(blocks));
}

/**
 * A request of `count` SVG drawings of `elements` rectangles each, each rectangle with two
 * attributes, the most the attribute limit allows at 50,000 elements.
 */
export function svgRequest(count: number, elements: number): string {
  const drawing = (index: number) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${String(100 + index)} 100">` +
    '<rect width="1" height="1"/>'.repeat(elements) +
    "</svg>";
  const blocks = Array.from({ length: count }, (_, index) => ({
    type: "svg",
    content: drawing(index),
    alt: `Drawing ${String(index + 1)}`,
  }));
  return JSON.stringify(reportOf(blocks));
}

/**
 * A request of one SVG drawing of just under `mib` MiB: 40,000 paths, stroked as their group
 * says, under the limits of elements and attributes of one SVG, each with as many relative line
 * segments as the size needs. A path counts one element of drawing cost up to 500 numbers, so the
 * drawing's cost stays at 40,000 while its bytes grow, and only the byte limit can bind.
 */
export function largeSvgRequest(mib: number): string {
  const paths = 40_000;
  const path = (index: number, segments: number) =>
    `<path d="M${String(index % 1000)} ${String(index % 997)}${"l1 1".repeat(segments)}"/>`;
  const segments = Math.floor(((mib * 0.99 * MIB) / paths - path(999, 0).length) / 4);
  const drawing =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><g fill="none" stroke="black">' +
    Array.from({ length: paths }, (_, index) => path(index, segments)).join("") +
    "</g></svg>";
  return JSON.stringify(reportOf([{ type: "svg", content: drawing, alt: "Drawing" }]));
}

/**
 * A request of one SVG drawing of just under `mib` MiB, most of it a style sheet: a rule for each
 * class, of which 1,000 rectangles use the first 1,000. The SVG check reads every rule, and per
 * byte that takes it longer than the paths of largeSvgRequest.
 */
export function styledSvgRequest(mib: number): string {
  const rects = Array.from(
    { length: 1000 },
    (_, index) => `<rect class="c${String(index)}" width="1" height="1"/>`,
  ).join("");
  const rules: string[] = [];
  let size = rects.length;
  while (size < mib * 0.99 * MIB) {
    const rule = `.c${String(rules.length)}{fill:red}`;
    rules.push(rule);
    size += rule.length;
  }
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>${rules.join("")}</style>${rects}</svg>`;
  return JSON.stringify(reportOf([{ type: "svg", content: drawing, alt: "Drawing" }]));
}

/** A request of `count` small pictures of noise, 64 by 64 pixels each. */
export function smallPicturesRequest(count: number): string {
  return JSON.stringify(
    picturesRequest(Array.from({ length: count }, (_, index) => noisePicture(64, index))),
  );
}

/** A request of one picture of `side` by `side` pixels, a colour ramp. */
export function largePictureRequest(side: number): string {
  return JSON.stringify(picturesRequest([rampPicture(side, 0)]));
}

/** A request of one picture of noise of `side` by `side` pixels, about 3 bytes per pixel. */
export function noisyPictureRequest(side: number): string {
  return JSON.stringify(picturesRequest([noisePicture(side, 0)]));
}
