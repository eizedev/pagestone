// The MCP tools (docs/reference/mcp.md) as a client lists them: their names, descriptions, schemas
// and annotations. The names are public interface and chosen once (decision on #40). The
// descriptions are fixed text: no operator setting and no value of a request goes into them.
// tools.ts offers them and runs them.
import {
  JOB_STATES,
  REPORT_LIST_SCHEMA,
  TEMPLATE_LIST_SCHEMA,
  TEMPLATE_LIST_SCOPES,
  WARNINGS_SCHEMA,
  type Scope,
} from "../engine/index.ts";
import { SCHEMA_DOCUMENTS } from "./schema.ts";

export type Json = Record<string, unknown>;

/** The input `request`: described briefly; get_schema returns the whole schema. */
const REQUEST: Json = {
  type: "object",
  description:
    "The render request, as POST /v1/render takes it: report, values, data and template; report may be a name list_reports gives. template is a name list_templates gives, or for colours, fonts, sizes and margins of your own in this print alone an object with design and, to build on another template than the usual one, extends, such a name; design is the document get_schema returns for tokens. get_schema with document request returns its schema.",
};

const JOB_ID: Json = {
  type: "string",
  minLength: 1,
  maxLength: 64,
  description: "The job's id: the jobId of start_job's or render_report's result.",
};

const PDF: Json = {
  type: "object",
  properties: {
    uri: { type: "string" },
    name: { type: "string" },
    bytes: { type: "integer" },
    expiresAt: { type: "string" },
    jobId: { type: "string" },
    warnings: WARNINGS_SCHEMA,
  },
  required: ["uri", "name", "bytes"],
};

const JOB: Json = {
  type: "object",
  properties: {
    jobId: { type: "string" },
    state: { enum: JOB_STATES },
    createdAt: { type: "string" },
    startedAt: { type: "string" },
    finishedAt: { type: "string" },
    expiresAt: { type: "string" },
    problem: { type: "object" },
    result: PDF,
    warnings: WARNINGS_SCHEMA,
  },
  required: ["jobId", "state", "createdAt"],
};

export const object = (properties: Json, required: string[]): Json => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

/** One tool: what a client lists, which scopes open it, and whether it needs the host's jobs. */
export interface ToolDefinition {
  readonly title: string;
  readonly description: string;
  readonly input: Json;
  readonly output: Json;
  readonly readOnly: boolean;
  readonly destructive: boolean;
  readonly idempotent: boolean;
  readonly jobs: boolean;
  /** Any of these opens it; `render` where it names none. */
  readonly scopes?: readonly Scope[];
}

/** Every tool by its name. */
export const TOOLS: Readonly<Record<string, ToolDefinition>> = {
  validate_report: {
    title: "Check a render request",
    description:
      "Checks a render request against the schemas, then reads its data and renders its blocks as render_report would, without printing. It does not draw diagrams or run the template; render_report does. Returns valid, or the errors with the path and a hint for each. A valid request may come with warnings: the PDF would print, but may mislead. Fix the request, or tell the user each warning before they render it.",
    input: object({ request: REQUEST }, ["request"]),
    output: object({ valid: { const: true }, warnings: WARNINGS_SCHEMA }, ["valid"]),
    readOnly: true,
    destructive: false,
    idempotent: true,
    jobs: false,
  },
  render_report: {
    title: "Render a report to PDF",
    description:
      "Renders a render request to a PDF within the time limit of a synchronous render, and returns a link to the PDF with its size. A result with warnings printed a PDF that may mislead: tell the user each warning before they use the PDF, or fix the request and render it again. A report too large for the limit fails with job-timeout; its hint says what to do. Where the server has jobs, the PDF is kept for its link for an hour as a finished job, and counts against the PDFs you may hold until then: its jobId is in the result. cancel_job removes it, and its link with it: call it only once the user says they have the PDF.",
    input: object({ request: REQUEST }, ["request"]),
    output: PDF,
    readOnly: false,
    destructive: false,
    idempotent: false,
    jobs: false,
  },
  start_job: {
    title: "Start a render job",
    description:
      "Starts a render request as a job, for a large report: it renders without a waiting call. Returns the job's status with its jobId; pass that jobId to get_job every few seconds until the job has finished.",
    input: object({ request: REQUEST }, ["request"]),
    output: JOB,
    readOnly: false,
    destructive: false,
    idempotent: false,
    jobs: true,
  },
  get_job: {
    title: "Ask for a job",
    description:
      "Returns the status of a job you started, and a link to its PDF once it succeeded, with the warnings it printed with: tell the user each before they use the PDF. Each call makes a new link, and a job keeps only its three newest: give the user the newest.",
    input: object({ jobId: JOB_ID }, ["jobId"]),
    output: JOB,
    readOnly: true,
    destructive: false,
    idempotent: true,
    jobs: true,
  },
  cancel_job: {
    title: "Cancel a job",
    description:
      "Cancels a job that waits or renders, or removes a finished job with its PDF. Returns which of the two it did. A cancelled job still counts against your jobs until it expires or a second cancel_job removes it.",
    input: object({ jobId: JOB_ID }, ["jobId"]),
    output: object({ jobId: { type: "string" }, done: { enum: ["cancelled", "removed"] } }, [
      "jobId",
      "done",
    ]),
    readOnly: false,
    destructive: true,
    idempotent: true,
    jobs: true,
  },
  list_reports: {
    title: "List the reports on the server",
    description:
      "Lists the reports the server has, each with its name, what it shows, the values it takes and its data sets with their checked columns. To print one, give its name as the report of the request, its values under values, and each data set under data with name, format and content. Say with delimiter, decimal or header where your data is written in another way than the list says. A value with oneOf takes one of those words only. Ask the user for what you do not have; never make up a value or data. An empty list means the server has none: write the report yourself.",
    input: object({}, []),
    output: REPORT_LIST_SCHEMA,
    readOnly: true,
    destructive: false,
    idempotent: true,
    jobs: false,
  },
  list_templates: {
    title: "List the templates",
    description:
      "Lists the templates a request may name as its template, each with what it looks like: a template is the layout, the colours, the fonts and the logo a report prints in. default marks the one that prints a request that names none. Name another only when the user asks for it, or when the report needs its layout, such as a landscape page.",
    input: object({}, []),
    output: TEMPLATE_LIST_SCHEMA,
    readOnly: true,
    destructive: false,
    idempotent: true,
    jobs: false,
    scopes: TEMPLATE_LIST_SCOPES,
  },
  get_schema: {
    title: "Get a schema",
    description:
      "Returns the JSON Schema of the render request, the report or the design tokens of a template, as document says. For one block type only, such as table or chart, set document to report and block to the type. The request schema refers to the report schema: ask for each document by name.",
    input: object(
      {
        document: {
          enum: Object.keys(SCHEMA_DOCUMENTS),
          description: `The schema to return: ${Object.keys(SCHEMA_DOCUMENTS).join(", ")}. With block, it must be report.`,
        },
        block: { type: "string", minLength: 1, maxLength: 64 },
      },
      ["document"],
    ),
    output: object(
      { document: { type: "string" }, block: { type: "string" }, schema: { type: "object" } },
      ["document", "schema"],
    ),
    readOnly: true,
    destructive: false,
    idempotent: true,
    jobs: false,
  },
};
