// The TypeScript types of the documents the schemas describe, for the code that reads them after
// validation. The schemas are the one source: test/engine/schema-types.test.ts derives a type from
// each schema (json-schema-to-ts, which the package does not ship) and fails while these differ.
import type { CsvDelimiter } from "../data/csv.ts";
import type { ColumnType } from "../data/table.ts";
import type { DateFormatSpec, NumberFormatSpec } from "../locale/format.ts";
import type { LocaleSettings } from "../locale/resolve.ts";
import type { TextFormat } from "../text/text-block.ts";
import type { TokenGroup } from "../tokens/dtcg.ts";
import type { FailOn } from "../warnings.ts";

/** A heading block. */
export interface HeadingBlock {
  type: "heading";
  text: string;
  level?: number;
}

/** Finished texts of a text block, one of which prints: the one the named value `value` picks. */
export interface TextChoice {
  value: string;
  texts: Record<string, string>;
}

/** A text block. values/fill.ts puts the text that prints in place of a choice. */
export interface TextBlock {
  type: "text";
  format: TextFormat;
  content: string | TextChoice;
}

/** A number, or an exact decimal as text such as "1234.50" (DECIMAL_PATTERN). */
export type DecimalValue = number | string;

/**
 * A key figure block. Its value and its target may be the placeholder of a named value, which
 * values/fill.ts fills before the block renders.
 */
export interface KpiBlock {
  type: "kpi";
  label: string;
  value: DecimalValue;
  number?: NumberFormatSpec;
  target?: { value: DecimalValue; label: string; better?: "higher" | "lower" };
}

/** A column of a table block. */
export interface TableColumn {
  column: string;
  label?: string;
  number?: NumberFormatSpec;
  date?: DateFormatSpec;
}

/** A table block. */
export interface TableBlock {
  type: "table";
  data: string;
  columns?: TableColumn[];
  sort?: { column: string; order?: "ascending" | "descending" }[];
  limit?: number;
  total?: { label: string; columns: string[] };
}

/** A pivot block: a pivotkit view, checked by pivotkit-core's normalize() when it is rendered. */
export interface PivotBlock {
  type: "pivot";
  data: string;
  view: Record<string, unknown>;
  labels?: {
    total?: string;
    grandTotal?: string;
    blank?: string;
    values?: string;
    true?: string;
    false?: string;
  };
}

/** A picture in PNG or JPEG as base64, as an image block holds it. */
export interface Picture {
  mediaType: "image/png" | "image/jpeg";
  content: string;
  alt: string;
}

/** A cover's logo as base64: a picture, or a drawing in SVG. */
export interface Logo extends Omit<Picture, "mediaType"> {
  mediaType: Picture["mediaType"] | "image/svg+xml";
}

/** An image block: a picture, placed at a width of its own. */
export interface ImageBlock extends Picture {
  type: "image";
  width?: number;
}

/** An SVG block: a drawing as SVG text. */
export interface SvgBlock {
  type: "svg";
  content: string;
  alt: string;
  width?: number;
}

/** An address block: a postal address, line by line. */
export interface AddressBlock {
  type: "address";
  label?: string;
  lines: string[];
}

/** A label and its value, in a key-value block or on a cover. */
export interface KeyValuePair {
  label: string;
  value: string | number;
  number?: NumberFormatSpec;
  date?: DateFormatSpec;
}

/** A key-value block. */
export interface KeyValueBlock {
  type: "keyvalue";
  items: KeyValuePair[];
}

/** One line of a line items block. */
export interface LineItem {
  description: string;
  quantity: DecimalValue;
  unit?: string;
  unitPrice: DecimalValue;
  taxRate?: DecimalValue;
}

/** A line items block: the lines of an invoice, with every word the block prints. */
export interface LineItemsBlock {
  type: "lineitems";
  currency: string;
  labels: {
    description: string;
    quantity: string;
    unitPrice: string;
    taxRate?: string;
    amount: string;
    net?: string;
    tax?: string;
    total: string;
  };
  items: LineItem[];
}

/** A diagram block: Mermaid source, drawn and placed as an image. */
export interface DiagramBlock {
  type: "diagram";
  format: "mermaid";
  content: string;
}

/** A chart block: a chart of columns of a data set. blocks/chart.ts checks the fields per chart. */
export interface ChartBlock {
  type: "chart";
  chart: "line" | "bar" | "pie" | "gauge" | "heatmap";
  data: string;
  title?: string;
  category?: string;
  series?: { column: string; label?: string }[];
  value?: string;
  x?: string;
  y?: string;
  min?: number;
  max?: number;
  label?: string;
  area?: boolean;
  stacked?: boolean;
  horizontal?: boolean;
  donut?: boolean;
  share?: boolean;
  labels?: boolean;
  target?: { value: DecimalValue; label: string };
  valueAxis?: { title?: string; min?: number; max?: number };
  categoryAxis?: { title?: string };
  number?: NumberFormatSpec;
  date?: DateFormatSpec;
}

/** A block that stands in a section or in a column of a columns block. */
export type ContentBlock =
  | HeadingBlock
  | TextBlock
  | KpiBlock
  | TableBlock
  | PivotBlock
  | ImageBlock
  | SvgBlock
  | AddressBlock
  | KeyValueBlock
  | LineItemsBlock
  | DiagramBlock
  | ChartBlock;

/** A columns block: content blocks side by side. */
export interface ColumnsBlock {
  type: "columns";
  columns: { width?: number; blocks: ContentBlock[] }[];
}

/** A page break. */
export interface PagebreakBlock {
  type: "pagebreak";
}

/** A cover page. */
export interface CoverBlock {
  type: "cover";
  title: string;
  subtitle?: string;
  details?: KeyValuePair[];
  logo?: Logo;
}

export type Block = ContentBlock | ColumnsBlock | PagebreakBlock | CoverBlock;

export interface Section {
  title?: string;
  orientation?: "portrait" | "landscape";
  blocks: Block[];
}

/** A value a report declares, which each request for it gives under its name. */
export interface NamedValue {
  name: string;
  type: "text" | "number" | "date";
  number?: NumberFormatSpec;
  date?: DateFormatSpec;
  description?: string;
}

/** A named value as a request gives it: a date and an exact decimal are texts. */
export type GivenValue = string | number;

/** A report: report-1.json. */
export interface Report {
  $schema?: string;
  schemaVersion: 1;
  title?: string;
  values?: NamedValue[];
  newPagePerSection?: boolean;
  sections: Section[];
}

/** A design token document: tokens-1.json. */
export interface TokenDocument {
  $schema?: string;
  schemaVersion: 1;
  tokens: TokenGroup;
}

/** A data set of a render request. `delimiter` and `header` are for CSV only. */
export interface DataSet {
  name: string;
  format: "json" | "csv";
  content?: string;
  decimal?: "." | ",";
  minRows?: number;
  types?: { column: string; type?: ColumnType; required?: boolean }[];
  delimiter?: CsvDelimiter;
  header?: boolean;
}

/** A template sent with a request, for this print alone: what it holds over the one it extends. */
export interface SentTemplate {
  extends?: string;
  design?: TokenDocument;
}

/** A render request with its whole report. SentRequest is what request-1.json describes. */
export interface RenderRequest {
  $schema?: string;
  schemaVersion: 1;
  report: Report;
  values?: Record<string, GivenValue>;
  template?: string | SentTemplate;
  data?: DataSet[];
  locale?: LocaleSettings;
  failOn?: FailOn;
}

/** A request as a caller sends it, whose report may be the name of one the server has. */
export type SentRequest = Omit<RenderRequest, "report"> & {
  report: Report | string;
  reportVersion?: number;
};

/** A report the operator keeps on the server: description-1.json. */
export interface ReportDescription extends Omit<
  RenderRequest,
  "values" | "failOn" | "data" | "template"
> {
  description: string;
  template?: string;
  data?: Omit<DataSet, "content">[];
}
