// The list of the reports on the server (docs/concepts/reports.md#the-list), the same on every
// interface: what a caller has to send for each. Everything in it is the operator's.
import { COLUMN_TYPES } from "../data/table.ts";
import type { DataSet, NamedValue } from "../schema/types.ts";
import { sharedChoices } from "../values/check.ts";
import type { StoredReports } from "./stored.ts";

/** A report as the list shows it. */
export interface ListedReport {
  readonly name: string;
  readonly description: string;
  /** The values each request gives, as the report declares them. */
  readonly values: readonly (NamedValue & {
    /** For a value that picks a text: what it may be. */
    readonly oneOf?: readonly string[];
  })[];
  /** The data sets: how each is read unless a request says otherwise, and its checked columns. */
  readonly data: readonly (Omit<DataSet, "content" | "types"> & {
    readonly columns: NonNullable<DataSet["types"]>;
  })[];
}

/** The answer of every interface. */
export interface ReportList {
  readonly reports: readonly ListedReport[];
}

/** The reports in the order of their names. */
export function listReports(reports: StoredReports = {}): ReportList {
  return {
    reports: Object.values(reports).map(({ name, description: { description, report, data } }) => {
      const choices = sharedChoices(report);
      return {
        name,
        description,
        values: (report.values ?? []).map((value) => {
          const oneOf = choices.get(value.name);
          return oneOf === undefined ? value : { ...value, oneOf };
        }),
        data: (data ?? []).map(({ types = [], ...set }) => ({ ...set, columns: types })),
      };
    }),
  };
}

const TEXT = { type: "string" } as const;

/** A list of objects with these fields, `required` always among them. */
const listOf = (properties: Readonly<Record<string, unknown>>, required: readonly string[]) => ({
  type: "array",
  items: { type: "object", additionalProperties: false, required, properties },
});

/** The list as a JSON Schema, for the OpenAPI document and the MCP tool's output schema. */
export const REPORT_LIST_SCHEMA: Readonly<Record<string, unknown>> = {
  type: "object",
  additionalProperties: false,
  required: ["reports"],
  properties: {
    reports: listOf(
      {
        name: { ...TEXT, description: "What a request gives as its report." },
        description: TEXT,
        values: {
          ...listOf(
            {
              name: TEXT,
              type: { enum: ["text", "number", "date"] },
              description: TEXT,
              number: { type: "object" },
              date: { type: "object" },
              oneOf: {
                type: "array",
                items: TEXT,
                description: "What a value that picks a text may be, written the same.",
              },
            },
            ["name", "type"],
          ),
          description: "The values a request gives under `values`, each by its name.",
        },
        data: {
          ...listOf(
            {
              name: TEXT,
              format: { enum: ["csv", "json"] },
              delimiter: TEXT,
              decimal: TEXT,
              header: { type: "boolean" },
              minRows: { type: "integer" },
              columns: listOf(
                {
                  column: TEXT,
                  type: { enum: COLUMN_TYPES },
                  required: { type: "boolean" },
                },
                ["column"],
              ),
            },
            ["name", "format", "columns"],
          ),
          description: "The data sets a request gives the content of, and their checked columns.",
        },
      },
      ["name", "description", "values", "data"],
    ),
  },
};
