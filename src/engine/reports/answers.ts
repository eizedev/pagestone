// What REST and the MCP tools answer about uploaded reports, each as a type and as a JSON Schema for
// the OpenAPI document and the tools' output. The list of the reports is list.ts.
import { WARNINGS_SCHEMA, type RenderWarning } from "../warnings.ts";
import { PRIVATE_REPORTS_SCHEMA } from "./list.ts";

/** An uploaded report as the answer to a change names it. */
export interface ReportSummary {
  readonly name: string;
  readonly version: number;
  readonly updatedAt: string;
  readonly shared: boolean;
  readonly warnings?: readonly RenderWarning[];
}

/** The answer to who brought a report back from the trash: its name alone where they may not see it. */
export type BroughtBack = Pick<ReportSummary, "name"> & Partial<ReportSummary>;

/** One version of a report, as the list of its versions shows it. */
export interface ListedVersion {
  readonly version: number;
  readonly at: string;
  readonly bytes: number;
  /** The older version it took over. */
  readonly restored?: number;
}

/** A report in the trash: of another, its name and owner only. */
export interface TrashedReport {
  readonly name: string;
  readonly owner?: string;
  readonly mine: boolean;
  /** For the caller's own: when it was deleted, and when it is removed for good. */
  readonly deletedAt?: string;
  readonly removedAt?: string;
}

/** An uploaded report after a change: ReportSummary. */
export const REPORT_SUMMARY_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name", "version", "updatedAt", "shared"],
  properties: {
    name: { type: "string" },
    version: { type: "integer", minimum: 1, description: "Its newest version." },
    updatedAt: { type: "string", description: "When that version came, as ISO 8601." },
    shared: { type: "boolean", description: "Whether everyone who may print sees it." },
    warnings: { ...WARNINGS_SCHEMA, description: "What the caller should know of the upload." },
  },
} as const;

/** A report brought back from the trash: BroughtBack. */
export const BROUGHT_BACK_SCHEMA = {
  ...REPORT_SUMMARY_SCHEMA,
  required: ["name"],
  description: "For another person's private report, only its name.",
} as const;

/** The versions of a report: ListedVersion. */
export const REPORT_VERSIONS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name", "versions"],
  properties: {
    name: { type: "string" },
    versions: {
      type: "array",
      description: "The newest first.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["version", "at", "bytes"],
        properties: {
          version: { type: "integer", minimum: 1 },
          at: { type: "string", description: "When it came, as ISO 8601." },
          bytes: { type: "integer", minimum: 0 },
          restored: { type: "integer", description: "The older version it took over." },
        },
      },
    },
  },
} as const;

/** The reports in the trash: TrashedReport. */
export const REPORT_TRASH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reports"],
  properties: {
    reports: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "mine"],
        properties: {
          ...PRIVATE_REPORTS_SCHEMA.items.properties,
          mine: { type: "boolean", description: "Whether it is the caller's own." },
          deletedAt: { type: "string", description: "When it was deleted; for the caller's own." },
          removedAt: { type: "string", description: "When it is removed for good; likewise." },
        },
      },
    },
  },
} as const;
