// The TypeScript types of src/engine/schema/types.ts and src/engine/tokens/values.ts against the
// types json-schema-to-ts derives from the schemas, their one source. The checks are types:
// `npm run types` fails while a hand-written type and its schema differ. json-schema-to-ts is a
// devDependency, so the package's type declarations never need it.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FromSchema } from "json-schema-to-ts";
import { type REPORT_FILE, reportSchema } from "../../src/engine/schema/report.ts";
import { requestSchema } from "../../src/engine/schema/request.ts";
import type { RenderRequest, Report } from "../../src/engine/schema/types.ts";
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
// the report picks the schema of a block by its type with if and then (schema/report.ts)
type DerivedReport = FromSchema<typeof reportSchema, { parseIfThenElseKeywords: true }>;

test("the document types are the types their schemas describe", () => {
  const report: Same<Report, DerivedReport> = true;
  // the request's tokens are a TokenGroup: a token tree written out level by level has no
  // derivable type, so the request is compared without them, and without its report, which is
  // the report compared above
  const request: Same<
    Omit<RenderRequest, "tokens" | "report">,
    Omit<DerivedRequest, "tokens" | "report">
  > = true;
  // the request requires its report, which is a Report
  const reportRequired: Same<
    "report" extends RequiredKeys<DerivedRequest> ? true : false,
    true
  > = true;
  const reportType: Same<RenderRequest["report"], Report> = true;
  const dimension: Same<DimensionValue, FromSchema<typeof TYPED_VALUES.dimension>> = true;
  const family: Same<Writable<FontFamilyValue>, FromSchema<typeof TYPED_VALUES.fontFamily>> = true;
  // json-schema-to-ts reads `components` as number[]; the schema allows exactly three
  const color: Same<
    Omit<ColorValue, "components">,
    Omit<FromSchema<typeof TYPED_VALUES.color>, "components">
  > = true;
  assert.deepEqual(
    [report, request, reportRequired, reportType, dimension, family, color],
    [true, true, true, true, true, true, true],
  );
});

test("a report typed in TypeScript is one the schema accepts", () => {
  const report: Report = {
    schemaVersion: 1,
    sections: [{ blocks: [{ type: "heading", text: "Overview", level: 2 }] }],
  };
  // @ts-expect-error a block type the schema does not have is no Report either
  const unknown: Report = { schemaVersion: 1, sections: [{ blocks: [{ type: "chart" }] }] };
  assert.equal(validateReport(report).valid, true);
  assert.equal(validateReport(unknown).valid, false);
});
