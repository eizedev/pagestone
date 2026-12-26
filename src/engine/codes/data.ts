// The codes of a request's data sets (entry.ts): their limits, how they are read, and what the
// request asks of them.
import { ENGINE_ANSWERS, entry, inArea, overLimit } from "./entry.ts";

export const DATA_CODES = inArea(
  "data",
  "concepts/data.md#errors",
  {
    "data-too-large": overLimit(
      "A data set is over its byte limit, or all data sets of the request together are over theirs.",
      ["Send less data, such as one row per month instead of one per day"],
      "limits.data.bytes",
      {
        note: "For all data sets together, it is limits.data.totalBytes.",
        see: "concepts/data.md#limits",
      },
    ),
    "data-too-many-rows": overLimit(
      "A data set has more rows than its limit.",
      ["Send fewer rows, such as one per month instead of one per day"],
      "limits.data.rows",
      { see: "concepts/data.md#limits" },
    ),
    "data-too-many-columns": overLimit(
      "A data set has more columns than its limit.",
      ["Send only the columns the report shows"],
      "limits.data.columns",
      { see: "concepts/data.md#limits" },
    ),
    "data-too-many-cells": overLimit(
      "A data set has more cells, rows times columns, than its limit, or all data sets of the request together have more than theirs.",
      ["Send fewer rows or columns"],
      "limits.data.cells",
      {
        note: "For all data sets together, it is limits.data.totalCells.",
        see: "concepts/data.md#limits",
      },
    ),
    "data-encoding": entry(
      "critical",
      "The bytes of a data set are not UTF-8.",
      "Save the data as UTF-8.",
    ),
    "data-syntax": entry(
      "critical",
      "A data set is no valid JSON, or its CSV has a quote not closed or text after a closing quote.",
      "Check the data with a JSON or CSV tool; the message names the line.",
    ),
    "data-shape": entry(
      "critical",
      "A data set is not a table: JSON that is no array of objects, a nested value, or a CSV row of another width.",
      "Send one object per row with plain values, or CSV rows of one width. For CSV, check the data set's `delimiter`: the message says when the first row holds another one.",
    ),
    "data-header": entry(
      "critical",
      "A CSV column without a name, or two columns with the same name.",
      "Give each column a name of its own.",
      { see: "concepts/data.md#csv" },
    ),
    "data-value": entry(
      "critical",
      "A value does not have the form of its column's type, such as text in a number column.",
      "Fix the value at the row and column the message names, or change the column's type.",
      { see: "concepts/data.md#types" },
    ),
    "data-value-missing": entry(
      "critical",
      "A value is blank in a column the data set declares as `required`.",
      "Send the value at the row and column the message names, or take `required` off the column's entry in `types` if a blank value is right.",
      { see: "concepts/data.md#checks" },
    ),
    "data-too-few-rows": entry(
      "critical",
      "A data set has fewer rows than its `minRows`.",
      "Check that the data is complete, such as an export that stopped early, or lower `minRows` if so few rows are right.",
      { see: "concepts/data.md#checks" },
    ),
    "data-option": entry(
      "critical",
      "An option the reader cannot use, such as an unknown delimiter, column type or time zone, or a declared column the data does not have.",
      "Fix the option the message names.",
    ),
    "data-content": entry(
      "critical",
      "A data set without content, with content both inline and as an upload or a file, or an upload or a file for a name the request does not have.",
      "Give each data set its content once, by its name: inline as `content`, or as a file or an upload of that name.",
      { see: "concepts/data.md#data-sets-in-a-request" },
    ),
  },
  ENGINE_ANSWERS,
);
