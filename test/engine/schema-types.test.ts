// The TypeScript types of src/engine/schema/types.ts and src/engine/tokens/values.ts against the
// types json-schema-to-ts derives from the schemas, their one source. The checks are types:
// `npm run types` fails while a hand-written type and its schema differ. json-schema-to-ts is a
// devDependency, so the package's type declarations never need it.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FromSchema } from "json-schema-to-ts";
import { chart, type ChartField } from "../../src/engine/schema/blocks/chart.ts";
import { columns } from "../../src/engine/schema/blocks/columns.ts";
import type { Rule } from "../../src/engine/schema/blocks/content.ts";
import { cover, pagebreak } from "../../src/engine/schema/blocks/page.ts";
import { type REPORT_FILE, reportSchema } from "../../src/engine/schema/report.ts";
import { requestSchema } from "../../src/engine/schema/request.ts";
import type {
  Block,
  ChartBlock,
  ColumnsBlock,
  ContentBlock,
  CoverBlock,
  PagebreakBlock,
  RenderRequest,
  Report,
  SentRequest,
  SentTemplate,
} from "../../src/engine/schema/types.ts";
import { validateReport } from "../../src/engine/schema/validate.ts";
import type {
  ColorValue,
  DimensionValue,
  FontFamilyValue,
} from "../../src/engine/tokens/values.ts";
import { TYPED_VALUES } from "../../src/engine/tokens/values.ts";

/** `true` when each type is assignable to the other, else `false`. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** The keys an object type requires. */
type RequiredKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? never : K }[keyof T];

/** An array type without `readonly`: the derived value types have mutable arrays. */
type Writable<T> = T extends readonly (infer U)[] ? U[] : T;

// the request references the report by its $id; the report is compared on its own above, and
// deriving it again inside the request goes deeper than TypeScript instantiates
interface ReportReference {
  readonly $id: typeof REPORT_FILE;
}
type DerivedRequest = FromSchema<
  typeof requestSchema,
  { references: [ReportReference]; parseIfThenElseKeywords: true }
>;
// The report picks the schema of a block by its type with if and then (schema/report.ts). Derived
// whole, the report goes deeper than TypeScript instantiates, so it is compared in three parts:
// the report around its blocks, with a stub for a block; the content blocks, from the report's
// `$defs`; and the layout blocks, with a column's blocks, a reference into `$defs`, left out.
type Options = { parseIfThenElseKeywords: true };
type Schema = typeof reportSchema;
type Sections = Schema["properties"]["sections"];
type Blocks = Sections["items"]["properties"]["blocks"];
/** The report schema with `items` as the schema of each block. */
type ReportWith<Item> = Omit<Schema, "properties"> & {
  readonly properties: Omit<Schema["properties"], "sections"> & {
    readonly sections: Omit<Sections, "items"> & {
      readonly items: Omit<Sections["items"], "properties"> & {
        readonly properties: Omit<Sections["items"]["properties"], "blocks"> & {
          readonly blocks: Omit<Blocks, "items"> & { readonly items: Item };
        };
      };
    };
  };
};
interface StubSchema {
  readonly type: "object";
  readonly properties: { readonly type: { readonly const: "stub" } };
  readonly required: readonly ["type"];
  readonly additionalProperties: false;
}
type ReportOfStubs = Omit<Report, "sections"> & {
  sections: (Omit<Report["sections"][number], "blocks"> & { blocks: { type: "stub" }[] })[];
};
// A chart picks the fields of its chart type with if and then too (schema/blocks/chart.ts), which
// json-schema-to-ts reads as every rule at once. The content blocks are derived with the chart's
// own fields and without those rules; test/engine/blocks/chart-fields.test.ts checks what the rules refuse.
type Content = Schema["$defs"]["contentBlock"];
type WithoutChartRules<R> = R extends Rule<typeof chart> ? Rule<Omit<typeof chart, "allOf">> : R;
type FlatCharts<R> = R extends readonly [infer First, ...infer Rest]
  ? readonly [WithoutChartRules<First>, ...FlatCharts<Rest>]
  : readonly [];
type ContentOfFlatCharts = Omit<Content, "allOf"> & {
  readonly allOf: FlatCharts<Content["allOf"]>;
};
type DerivedContent = FromSchema<ContentOfFlatCharts, Options>;
type Column = ColumnsBlock["columns"][number];
type DerivedColumn = FromSchema<typeof columns>["columns"][number];

test("the document types are the types their schemas describe", () => {
  const report: Same<ReportOfStubs, FromSchema<ReportWith<StubSchema>, Options>> = true;
  const content: Same<ContentBlock, DerivedContent> = true;
  const layout: Same<
    [Omit<Column, "blocks">, PagebreakBlock, CoverBlock],
    [Omit<DerivedColumn, "blocks">, FromSchema<typeof pagebreak>, FromSchema<typeof cover>]
  > = true;
  // a column holds content blocks, and every block is a content block or one of the layout blocks
  const blocks: Same<
    [Column["blocks"], Block],
    [ContentBlock[], ContentBlock | ColumnsBlock | PagebreakBlock | CoverBlock]
  > = true;
  // the request requires its report, which is a Report
  const reportRequired: Same<
    "report" extends RequiredKeys<DerivedRequest> ? true : false,
    true
  > = true;
  const reportType: Same<SentRequest["report"], Report | string> = true;
  const dimension: Same<DimensionValue, FromSchema<typeof TYPED_VALUES.dimension>> = true;
  const family: Same<Writable<FontFamilyValue>, FromSchema<typeof TYPED_VALUES.fontFamily>> = true;
  // json-schema-to-ts reads `components` as number[]; the schema allows exactly three
  const color: Same<
    Omit<ColorValue, "components">,
    Omit<FromSchema<typeof TYPED_VALUES.color>, "components">
  > = true;
  // every field that only some chart types take has its place in the table of chart fields
  const chartFields: Same<
    ChartField,
    Exclude<keyof ChartBlock, "type" | "chart" | "data" | "title" | "number" | "date">
  > = true;
  assert.deepEqual(
    [
      report,
      content,
      layout,
      blocks,
      reportRequired,
      reportType,
      dimension,
      family,
      color,
      chartFields,
    ],
    [true, true, true, true, true, true, true, true, true, true],
  );
});

test("the types of the request and of a template it sends say the same too", () => {
  // the request is compared without its report, which is the report compared above, and its template
  // apart, without the design: a token tree written out level by level has no derivable type
  type Without = "template" | "report";
  const request: Same<Omit<RenderRequest, Without>, Omit<DerivedRequest, Without>> = true;
  type DerivedTemplate = NonNullable<DerivedRequest["template"]>;
  const template: Same<
    [string, Omit<SentTemplate, "design">],
    [Extract<DerivedTemplate, string>, Omit<Exclude<DerivedTemplate, string>, "design">]
  > = true;
  assert.deepEqual([request, template], [true, true]);
});

test("a report typed in TypeScript is one the schema accepts", () => {
  const report: Report = {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "heading", text: "Overview", level: 2 }] }],
  };
  // @ts-expect-error a block type the schema does not have is no Report either
  const unknown: Report = { schemaVersion: 1, sections: [{ blocks: [{ type: "map" }] }] };
  assert.equal(validateReport(report).valid, true);
  assert.equal(validateReport(unknown).valid, false);
});
