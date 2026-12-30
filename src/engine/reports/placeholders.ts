// The placeholders of a description that declares no list of values. In a whole request, `{{name}}`
// is then text, which its author sees in the PDF. A description prints for callers who do not know
// it, so there it is an error, unless an empty list says that the braces are meant.
import type { SchemaError } from "../schema/errors.ts";
import type { Report } from "../schema/types.ts";
import { valueSuffix } from "../problem-names.ts";
import { placeholderNames } from "../values/placeholders.ts";
import { inReport } from "../values/texts.ts";

/** One error per placeholder in the texts of a report without `values`, with paths into the report. */
export function undeclaredPlaceholders(report: Report): SchemaError[] {
  if (report.values !== undefined) return [];
  const errors: SchemaError[] = [];
  const text = <T extends string>(content: T, at: string): T => {
    for (const name of placeholderNames(content)) {
      errors.push({
        path: at,
        schemaPath: "",
        code: "value-undeclared",
        message: `Uses a value, and the report has no list of \`values\`.${valueSuffix(true, name)}`,
        hint: 'Declare the value in the report\'s `values`. If the braces are to print as they are, give the report an empty list: `"values": []`.',
      });
    }
    return content;
  };
  inReport(report, {
    text,
    formatted: text,
    // a content that picks a text, and a key figure's placeholder, need a value in any report
    content: (content, at) => (typeof content === "string" ? text(content, at) : content),
    figure: (value) => ({ value }),
  });
  return errors;
}
