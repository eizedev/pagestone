// The OpenAPI document's part for the uploaded reports (docs/reference/rest-api.md#uploaded-reports),
// on a server that takes uploads, as routes.ts answers them.
import {
  BROUGHT_BACK_SCHEMA,
  buildDescriptionSchema,
  REPORT_SUMMARY_SCHEMA,
  REPORT_TRASH_SCHEMA,
  REPORT_VERSIONS_SCHEMA,
  UPLOADS_LIST_SCHEMA,
} from "../../engine/index.ts";
import {
  busyProblem,
  inPath,
  jsonAnswer,
  jsonBody,
  operation,
  problem,
  type Operation,
  type Paths,
} from "../openapi-answers.ts";

const NAME = {
  ...inPath("name"),
  description: "The report's name. A / in it is written as it is, or as %2F.",
};

const VERSION = {
  ...inPath("version"),
  description: "The number of a version, from the list of versions.",
  schema: { type: "integer", minimum: 1 },
};

const BASED_ON = {
  name: "basedOn",
  in: "query",
  description:
    "The version the change is based on. If it is not the newest any more, nothing changes.",
  schema: { type: "integer", minimum: 1 },
};

const NOT_FOUND = problem("No such report the caller may see: report-not-found.");
const STORE = problem(
  "The server cannot use its folder of uploaded reports: report-uploads-unavailable. A change it has no room for: reports-store-full.",
);
const INVALID = problem(
  "A parameter or the body is not valid, or the stored report is damaged: request-invalid, with errors.",
);
const NO_VERSION = problem(
  "The report does not have the version: report-version-unknown. A parameter is not valid, or the stored report is damaged: request-invalid, with errors.",
);
const REFUSED = problem(
  "The report is somebody else's or the operator's: report-not-yours. Uploads are switched off: report-uploads-off.",
);

const READ_BUSY = {
  "429": busyProblem(
    "The server sends as many lists and files as it can: server-busy, with Retry-After.",
  ),
};
const READING = { "404": NOT_FOUND, "422": INVALID, "503": STORE };
const CHANGING = {
  ...READING,
  "403": REFUSED,
  "409": problem(
    "Somebody changed the report meanwhile, or basedOn is not its newest version: report-changed. The operator has a report of the name: report-name-taken.",
  ),
};
const SENDING_JSON = {
  "415": problem("The body is not JSON: request-media-type."),
  "429": busyProblem("The server reads as many uploads as it can: server-busy, with Retry-After."),
};

const SENDING = {
  ...SENDING_JSON,
  "400": problem("The body is not JSON in UTF-8: request-syntax."),
  "413": problem("The body is over the limit of an uploaded report: request-too-large."),
};

const file = (description: string) => ({
  description,
  headers: {
    "Report-Version": {
      description: "The version the file is.",
      required: true,
      schema: { type: "integer", minimum: 1 },
    },
  },
  content: { "application/json": { schema: { type: "object" } } },
});

const kept = (description: string) => jsonAnswer(description, REPORT_SUMMARY_SCHEMA);

/** The routes of a report's versions. */
const VERSION_PATHS: Paths = {
  "/v1/reports/{name}/versions": {
    get: operation("listReportVersions", "The versions the server still has of a report.", [NAME], {
      "200": jsonAnswer("The versions.", REPORT_VERSIONS_SCHEMA),
      ...READING,
      "403": REFUSED,
    }),
  },
  "/v1/reports/{name}/versions/{version}": {
    get: operation(
      "getReportVersion",
      "The file of one version of a report, byte for byte.",
      [NAME, VERSION],
      {
        "200": file("The file as it was uploaded."),
        ...READING,
        "422": NO_VERSION,
        ...READ_BUSY,
        "403": REFUSED,
      },
    ),
  },
  "/v1/reports/{name}/versions/{version}/restore": {
    post: operation(
      "restoreReportVersion",
      "Restore an older version as the newest one.",
      [NAME, VERSION, BASED_ON],
      {
        "200": kept("The report has a new version like the old one."),
        ...CHANGING,
        "422": NO_VERSION,
        ...READ_BUSY,
      },
    ),
  },
};

/** The routes of the trash. */
const TRASH_PATHS: Paths = {
  "/v1/trash/reports": {
    get: operation(
      "listDeletedReports",
      "The caller's reports in the trash; for who manages reports, the names of all.",
      [],
      {
        "200": jsonAnswer("The reports, by name.", REPORT_TRASH_SCHEMA),
        "503": STORE,
        ...READ_BUSY,
      },
    ),
  },
  "/v1/trash/reports/{name}": {
    get: operation(
      "getDeletedReport",
      "The file of a report of the caller's own in the trash.",
      [NAME],
      { "200": file("The file of its newest version."), ...READING, ...READ_BUSY },
    ),
    delete: operation(
      "purgeReport",
      "Remove a report in the trash for good, which frees its name.",
      [NAME],
      { "204": { description: "It is removed for good." }, ...CHANGING },
    ),
  },
  "/v1/trash/reports/{name}/restore": {
    post: operation(
      "restoreReport",
      "Bring a report back from the trash, private or shared as it was.",
      [NAME],
      { "200": jsonAnswer("The report is back.", BROUGHT_BACK_SCHEMA), ...CHANGING },
    ),
  },
};

/** The operation that uploads a new report. */
const createPath = (description: object): Operation => ({
  operationId: "createReport",
  summary: "Upload a report under a new name. It is private unless shared says otherwise.",
  parameters: [
    {
      name: "name",
      in: "query",
      required: true,
      description: "The report's name, with an area before a / if wanted.",
      schema: { type: "string" },
    },
    {
      name: "shared",
      in: "query",
      description: "Whether everyone who may print sees and prints it.",
      schema: { type: "boolean", default: false },
    },
  ],
  requestBody: jsonBody(description),
  responses: {
    "201": {
      ...kept("The report is kept."),
      headers: {
        Location: {
          description: "The address of the report.",
          required: true,
          schema: { type: "string" },
        },
      },
    },
    ...SENDING,
    "403": problem("Uploads are switched off: report-uploads-off."),
    "409": problem("The name is taken: report-name-taken."),
    "422": INVALID,
    "503": STORE,
  },
});

/** The operations on one report; `description` is the schema of a body. */
const reportPaths = (description: object): Paths[string] => ({
  get: operation(
    "getReport",
    "The file of an uploaded report, byte for byte, in its newest version.",
    [NAME],
    {
      "200": file("The file as it was uploaded."),
      ...READING,
      ...READ_BUSY,
      "403": REFUSED,
    },
  ),
  put: {
    operationId: "updateReport",
    summary: "Upload a new version of a report.",
    parameters: [NAME, BASED_ON],
    requestBody: jsonBody(description),
    responses: { "200": kept("The new version is kept."), ...SENDING, ...CHANGING },
  },
  patch: {
    operationId: "shareReport",
    summary: "Share a report with everyone who may print, or make it private again.",
    parameters: [NAME],
    requestBody: jsonBody({
      type: "object",
      additionalProperties: false,
      required: ["shared"],
      properties: { shared: { type: "boolean" } },
    }),
    responses: {
      "200": kept("The report is shared or private."),
      ...SENDING_JSON,
      ...CHANGING,
    },
  },
  delete: operation(
    "deleteReport",
    "Move a report to the trash, from where it can be brought back for a while.",
    [NAME],
    { "204": { description: "It is in the trash." }, ...CHANGING },
  ),
});

/** The routes of the uploaded reports; a body refers to the description's schema at `schemaBaseUrl`. */
export function uploadPaths(schemaBaseUrl: string): Paths {
  const description = { $ref: buildDescriptionSchema(schemaBaseUrl)["description-1.json"].$id };
  return {
    "/v1/reports": {
      get: {
        operationId: "listReports",
        summary:
          "The reports a render request may name as its report: the operator's, the caller's own and those shared with everyone, each with its values and data sets.",
        parameters: [
          {
            name: "area",
            in: "query",
            description: "Only the reports of this area, the part of a name before the /.",
            schema: { type: "string" },
          },
        ],
        responses: {
          "200": jsonAnswer("The reports, by name.", UPLOADS_LIST_SCHEMA),
          ...READ_BUSY,
        },
      },
      post: createPath(description),
    },
    "/v1/reports/{name}": reportPaths(description),
    ...VERSION_PATHS,
    ...TRASH_PATHS,
  };
}
