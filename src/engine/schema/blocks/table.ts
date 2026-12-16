// The table block: rows of a data set, with the columns, order and formats the block picks.
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { dataSetName } from "../data.ts";
import { columnName, dateFormat, label, numberFormat } from "./values.ts";

const column = object(
  "A column to show.",
  {
    column: columnName("The column's name in the data set."),
    label: text("The column's heading. Default: its name in the data set.", LIMITS.title),
    number: numberFormat,
    date: dateFormat,
  },
  ["column"],
);

const sortKey = object(
  "A column to sort by.",
  {
    column: columnName("The column's name in the data set."),
    order: {
      description: "`ascending` (the default) or `descending`. Empty values come last in both.",
      enum: ["ascending", "descending"],
    },
  },
  ["column"],
);

export const table = object(
  "Rows of a data set as a table. Pagestone selects, sorts, limits and formats them; it does not calculate.",
  {
    type: blockType("table"),
    data: dataSetName("The name of a data set of the request."),
    columns: {
      type: "array",
      description: `The columns, in order, at most ${String(LIMITS.columns)}. Default: every column of the data set.`,
      minItems: 1,
      maxItems: LIMITS.columns,
      items: column,
    },
    sort: {
      type: "array",
      description: `The columns to sort by, the first one first, at most ${String(LIMITS.sortKeys)}. Default: the order of the data.`,
      maxItems: LIMITS.sortKeys,
      items: sortKey,
    },
    limit: {
      type: "integer",
      description: "The most rows to show, after sorting. Default: every row.",
      minimum: 1,
    },
    total: object(
      "A last row with the sum of the rows shown, for the columns it names.",
      {
        label: label("The word in the first column of the total row, such as Total."),
        columns: {
          type: "array",
          description: "The columns to add up. Each holds numbers.",
          minItems: 1,
          maxItems: LIMITS.columns,
          items: columnName("The column's name in the data set."),
        },
      },
      ["label", "columns"],
    ),
  },
  ["type", "data"],
);
