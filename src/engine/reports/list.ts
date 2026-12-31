// The list of the reports on the server (docs/concepts/reports.md#the-list), the same on every
// interface: what a caller has to send for each. Everything in it is the operator's.
import { COLUMN_TYPES } from "../data/table.ts";
import type { SchemaError } from "../schema/errors.ts";
import type { DataSet, NamedValue } from "../schema/types.ts";
import { sharedChoices } from "../values/check.ts";
import type { StoredReport, StoredReports } from "./stored.ts";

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

/** What the list adds to a report somebody uploaded. */
interface UploadedInList {
  readonly version: number;
  /** When its newest version came, as ISO 8601. */
  readonly updatedAt: string;
  readonly shared: boolean;
  readonly mine: boolean;
  /** Only for who manages reports: whose it is, a user name or the name of a token. */
  readonly owner?: string;
  /** Only for its owner and who manages reports: the first reason why it does not print. */
  readonly broken?: string;
}

/** An uploaded report in the list: only its name and these fields where the list has no room for more. */
export type ListedUpload = Pick<ListedReport, "name"> & Partial<ListedReport> & UploadedInList;

/** The most bytes of what a list shows of one uploaded report, as JSON: a usual one has one or two KiB. */
const LISTED_BYTES = 64 * 1024;

/** The error of a description whose values and columns fill more than a list shows of one report. */
export function listedError(listed: ListedReport): SchemaError | undefined {
  if (Buffer.byteLength(JSON.stringify(listed)) <= LISTED_BYTES) return undefined;
  return {
    path: "",
    schemaPath: "",
    code: "maxListed",
    message: `The description, the values and the columns take more than ${String(LISTED_BYTES / 1024)} KiB in the list of the reports.`,
    hint: "Shorten the description, or declare fewer values and columns in types.",
  };
}

/** A report whose content its reader may not see: its name, whose it is where anyone can tell, and whether it prints. */
export interface PrivateReport {
  readonly name: string;
  readonly owner?: string;
  /** That it does not print. */
  readonly broken?: string;
}

/** The answer of every interface. */
export interface ReportList {
  readonly reports: readonly (ListedReport | ListedUpload)[];
  /** Only for who manages reports: the private ones of others. */
  readonly private?: readonly PrivateReport[];
  /** Set when the uploaded reports could not be read: the list holds the operator's only. */
  readonly incomplete?: true;
}

/** A report as the list shows it. */
export function listedReport({ name, description: described }: StoredReport): ListedReport {
  const { description, report, data } = described;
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
}

/** The reports in the order of their names. */
export const listReports = (
  reports: StoredReports = {},
): { readonly reports: readonly ListedReport[] } => ({
  reports: Object.values(reports).map(listedReport),
});

const TEXT = { type: "string" } as const;

/** A list of objects with these fields, `required` always among them. */
const listOf = (properties: Readonly<Record<string, unknown>>, required: readonly string[]) => ({
  type: "array",
  items: { type: "object", additionalProperties: false, required, properties },
});

/** A report of the list, as a JSON Schema: ListedReport. */
const LISTED = {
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
};

/** What the list adds to an uploaded report, as a JSON Schema: UploadedInList. */
const UPLOADED = {
  version: { type: "integer", description: "The number of the newest version." },
  updatedAt: { ...TEXT, description: "When its newest version came, as ISO 8601." },
  shared: { type: "boolean", description: "Whether everyone who may print sees it." },
  mine: { type: "boolean", description: "Whether it is the caller's own." },
  owner: {
    ...TEXT,
    description:
      "Only for who manages reports: who uploaded it, a user name or the name of a token.",
  },
  broken: {
    ...TEXT,
    description:
      "Set when it does not print, with the reason; for its owner and who manages reports.",
  },
};

/** The reports whose content the reader may not see, as a JSON Schema: PrivateReport. */
export const PRIVATE_REPORTS_SCHEMA = listOf({ name: TEXT, owner: TEXT }, ["name"]);

/** What the list holds beside the reports on a server that takes uploads. */
const BESIDE = {
  private: {
    ...listOf({ name: TEXT, owner: TEXT, broken: TEXT }, ["name"]),
    description:
      "Only for who manages reports: the private reports of others: name, owner, and broken where one does not print.",
  },
  incomplete: {
    const: true,
    description: "Set when the uploaded reports could not be read: only the operator's are here.",
  },
};

/** The list as a JSON Schema: `uploads` adds what a server that takes uploads says of them. */
const listSchema = (uploads: boolean): Readonly<Record<string, unknown>> => ({
  type: "object",
  additionalProperties: false,
  required: ["reports"],
  properties: {
    ...(uploads ? BESIDE : {}),
    reports: listOf(
      {
        ...(uploads ? UPLOADED : {}),
        ...LISTED,
      },
      uploads ? ["name"] : ["name", "description", "values", "data"],
    ),
  },
});

/** The list for the OpenAPI document and the MCP tool's output schema. */
export const REPORT_LIST_SCHEMA = listSchema(false);

/** The list on a server that takes uploads. */
export const UPLOADS_LIST_SCHEMA = listSchema(true);
