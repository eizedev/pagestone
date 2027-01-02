// The JSON Schema of a report description: a report kept on the server, in a file of reports.dir
// (reports/folder.ts) or uploaded by a caller (reports/uploads/), which a request then names. It is a render request without what
// each caller sends, its values and the content of its data sets, and with a text for the list of
// reports. So a request becomes one by leaving those out.
import { DRAFT, object, schemaAddress, schemaVersion, text } from "./build.ts";
import { describedDataSet } from "./data.ts";
import { LIMITS } from "./limits.ts";
import { requestSchema } from "./request.ts";
import { REPORT_FILE } from "./report.ts";

const DESCRIPTION_VERSION = 1;
export const DESCRIPTION_FILE = "description-1.json";

const { template, tokens, locale } = requestSchema.properties;

/** The schema of a report description, without its absolute `$id`. */
export const descriptionSchema = {
  $schema: DRAFT,
  $id: DESCRIPTION_FILE,
  title: `Report description, schema version ${String(DESCRIPTION_VERSION)}`,
  ...object(
    "A report kept on the server: everything of a render request but the values and the data, which each request for it sends. The field names are public interface.",
    {
      $schema: schemaAddress(LIMITS.address),
      schemaVersion: schemaVersion(DESCRIPTION_VERSION),
      description: {
        ...text(
          "What the report shows, for whoever picks it from the list of reports.",
          LIMITS.description,
        ),
        minLength: 1,
      },
      report: { description: "The report, as the report schema describes it.", $ref: REPORT_FILE },
      template: {
        ...template,
        description:
          "The name of one of the operator's templates. Without it, the operator's default template prints.",
      },
      tokens: { ...tokens, description: "The design tokens of the report." },
      data: {
        type: "array",
        description: `The data sets the report's blocks show, without their content, at most ${String(LIMITS.dataSets)}. Their checks hold for every request.`,
        maxItems: LIMITS.dataSets,
        items: describedDataSet,
      },
      locale: { ...locale, description: "The locale of the report, per aspect." },
    },
    ["schemaVersion", "description", "report"],
  ),
} as const;
