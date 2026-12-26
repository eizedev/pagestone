// The data sets of a render request: each with a name, its format, how to read it and, optionally,
// its content inline. Content that is not inline comes from an upload or a file the interface
// receives under the data set's name (data/sets.ts). The content's size counts against the data
// limits the operator sets (data/limits.ts), not against the limits of this schema.
import { CSV_DELIMITERS } from "../data/csv.ts";
import { COLUMN_TYPES } from "../data/table.ts";
import { CEILINGS } from "../settings/ceilings.ts";
import { object } from "./build.ts";
import { columnName } from "./blocks/values.ts";
import { LIMITS } from "./limits.ts";

/**
 * A data set's name: letters, digits, `_` and `-`, starting with a letter or a digit, so it also
 * works as an upload's field name and in a command line argument without looking like a flag.
 */
const DATA_NAME_PATTERN = "^[A-Za-z0-9][A-Za-z0-9_-]*$";

/** The name of a data set, as a request declares it and a block names it. */
export function dataSetName<const D extends string>(description: D) {
  return {
    type: "string",
    description,
    minLength: 1,
    maxLength: LIMITS.name,
    pattern: DATA_NAME_PATTERN,
  } as const;
}

const ONLY_CSV = "Only for CSV data.";

const TYPE =
  "`text`, `number`, `date` or `datetime`. Only a `required` column may leave it out; its values then stay as the format gives them.";

const COLUMN = {
  ...object(
    "A column, the type its values are read as, and whether each must be there.",
    {
      column: columnName("The column's name in the data."),
      type: { description: TYPE, enum: COLUMN_TYPES },
      required: {
        type: "boolean",
        description:
          "Whether every row must have a value in this column. Default false. With true, a blank value, a JSON null or a missing key fails the request, and nothing prints.",
      },
    },
    ["column"],
  ),
  // an entry with neither would ask for nothing: more likely, its type was forgotten
  if: { required: ["required"], properties: { required: { const: true } } },
  else: { required: ["type"], properties: { type: { description: TYPE } } },
} as const;

const DATA_SET = {
  ...object(
    "A data set: its name, its format, how to read it and, optionally, its content.",
    {
      name: dataSetName(
        `The name blocks use for the data set: letters, digits, _ and -, starting with a letter or a digit, at most ${String(LIMITS.name)} characters.`,
      ),
      format: { description: "`json` or `csv`.", enum: ["json", "csv"] },
      content: {
        type: "string",
        description:
          "The data as text: JSON text or CSV text. Without it, the data comes as an upload or a file under the data set's name. Its size counts against the data limits of the server, not of this schema.",
      },
      decimal: {
        description: 'The decimal mark of numbers in text: "." (the default) or ",".',
        enum: [".", ","],
      },
      minRows: {
        type: "integer",
        description:
          "The fewest rows the data may have. With fewer, such as from half a file, the request fails and nothing prints. Without it, any number of rows is right, none included.",
        minimum: 1,
        maximum: CEILINGS["limits.data.rows"].max,
      },
      types: {
        type: "array",
        description: `How single columns are read, at most ${String(LIMITS.columns)}: the type of each one that is not to stay as the format gives it, and whether every row must have a value there. A column named here must be in the data.`,
        maxItems: LIMITS.columns,
        items: COLUMN,
      },
      delimiter: {
        description: 'The character between values: ",", ";", a tab or "|". Default ",". CSV only.',
        enum: CSV_DELIMITERS,
      },
      header: {
        type: "boolean",
        description:
          "Whether the first row names the columns. Default true; without one they are column1, column2 and so on. CSV only.",
      },
    },
    ["name", "format"],
  ),
  // the CSV settings on JSON data would be ignored without a word
  if: { required: ["format"], properties: { format: { const: "json" } } },
  then: {
    properties: {
      delimiter: { not: {}, description: ONLY_CSV },
      header: { not: {}, description: ONLY_CSV },
    },
  },
} as const;

// an interface, so the package's type declarations name it instead of spelling the schema out again
// in the request's (a type alias of an object type is spelt out wherever it is used)
type DataSetShape = typeof DATA_SET;
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the name is the point
export interface DataSetSchema extends DataSetShape {}
export const dataSet: DataSetSchema = DATA_SET;
