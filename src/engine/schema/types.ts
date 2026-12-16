// The TypeScript types of the documents the schemas describe, for the code that reads them after
// validation. The schemas are the one source: test/engine/schema-types.test.ts derives a type from
// each schema (json-schema-to-ts, which the package does not ship) and fails while these differ.
import type { CsvDelimiter } from "../data/csv.ts";
import type { ColumnType } from "../data/table.ts";
import type { DateFormatSpec, NumberFormatSpec } from "../locale/format.ts";
import type { LocaleSettings } from "../locale/resolve.ts";
import type { TextBlock } from "../text/text-block.ts";
import type { TokenGroup } from "../tokens/dtcg.ts";

/** A heading block. */
export interface HeadingBlock {
  type: "heading";
  text: string;
  level?: number;
}

/** A number, or an exact decimal as text such as "1234.50" (DECIMAL_PATTERN). */
export type DecimalValue = number | string;

/** A key figure block. */
export interface KpiBlock {
  type: "kpi";
  label: string;
  value: DecimalValue;
  format?: NumberFormatSpec;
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

/** An image block: a PNG or JPEG file as base64. */
export interface ImageBlock {
  type: "image";
  mediaType: "image/png" | "image/jpeg";
  content: string;
  alt: string;
  width?: number;
}

/** An SVG block: a drawing as SVG text. */
export interface SvgBlock {
  type: "svg";
  content: string;
  alt: string;
  width?: number;
}

export type Block =
  HeadingBlock | TextBlock | KpiBlock | TableBlock | PivotBlock | ImageBlock | SvgBlock;

export interface Section {
  title?: string;
  blocks: Block[];
}

/** A report: report-1.json. */
export interface Report {
  $schema?: string;
  schemaVersion: 1;
  title?: string;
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
  types?: { column: string; type: ColumnType }[];
  delimiter?: CsvDelimiter;
  header?: boolean;
}

/** A render request: request-1.json. */
export interface RenderRequest {
  $schema?: string;
  schemaVersion: 1;
  report: Report;
  template?: string;
  tokens?: TokenDocument;
  data?: DataSet[];
  locale?: LocaleSettings;
}
