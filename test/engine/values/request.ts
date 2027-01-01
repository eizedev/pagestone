// Requests with named values for the tests: one that uses a value in most places, and small ones.
import type { Block, NamedValue, RenderRequest } from "../../../src/engine/schema/types.ts";
import { validateRequest } from "../../../src/engine/schema/validate.ts";

export const PERCENT = { style: "percent", digits: 2 } as const;

/** A request of one section with these blocks, the values it declares and those it gives. */
export const withValues = (
  declared: NamedValue[] | undefined,
  values: Record<string, unknown> | undefined,
  blocks: unknown[],
  report: object = {},
) => ({
  schemaVersion: 1,
  ...(values && { values }),
  report: {
    schemaVersion: 1,
    ...(declared && { values: declared }),
    ...report,
    sections: [{ blocks }],
  },
});

/** The code and the path of each error of a request, or its value when it is valid. */
export function checked(request: unknown, options = {}): RenderRequest | string[] {
  const result = validateRequest(request, options);
  return result.valid ? result.value : result.errors.map(({ code, path }) => `${code} ${path}`);
}

/** The blocks of a filled request's first section. */
export const blocksOf = (request: RenderRequest): Block[] =>
  request.report.sections[0]?.blocks ?? [];

const png = { mediaType: "image/png", content: "aaaa" };
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>{{x}}</text></svg>';
const LINE_ITEM_LABELS = [
  ...["description", "quantity", "unitPrice", "taxRate"],
  ...["amount", "net", "tax", "total"],
];

const chartBlocks = (T: string) => [
  {
    type: "chart",
    chart: "line",
    data: "d",
    title: T,
    category: "{{x}}",
    series: [{ column: "{{x}}", label: T }],
    target: { value: 2, label: T },
    valueAxis: { title: T },
    categoryAxis: { title: T },
  },
  { type: "chart", chart: "gauge", data: "d", value: "{{x}}", label: T },
];

/** A block of every type, with `T` in each text it prints and `{{x}}` in what is no text. */
export const textBlocks = (T: string) => [
  { type: "heading", text: T },
  { type: "kpi", label: T, value: 1, target: { value: 2, label: T } },
  {
    type: "table",
    data: "d",
    columns: [{ column: "{{x}}", label: T }],
    total: { label: T, columns: ["{{x}}"] },
  },
  {
    type: "pivot",
    data: "d",
    view: {
      rows: ["{{x}}"],
      values: [{ field: "{{x}}", label: T }],
      fieldLabels: { "{{x}}": T },
    },
    labels: { total: T, blank: T, grandTotal: T, values: T, true: T, false: T },
  },
  { type: "text", format: "markdown", content: "{{x}}" },
  { type: "image", ...png, alt: T },
  { type: "svg", content: svg, alt: T },
  { type: "address", label: T, lines: [T, ""] },
  { type: "keyvalue", items: [{ label: T, value: T }] },
  {
    type: "lineitems",
    currency: "EUR",
    labels: Object.fromEntries(LINE_ITEM_LABELS.map((label) => [label, T])),
    items: [{ description: T, unit: T, quantity: 1, unitPrice: 1 }],
  },
  { type: "diagram", format: "mermaid", content: "flowchart LR\n a{{x}}" },
  ...chartBlocks(T),
  { type: "columns", columns: [{ blocks: [{ type: "heading", text: T }] }, { blocks: [] }] },
  { type: "pagebreak" },
  {
    type: "cover",
    title: T,
    subtitle: T,
    details: [{ label: T, value: T }],
    logo: { ...png, alt: T },
  },
];
