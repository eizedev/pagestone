// The routes of the uploaded reports (docs/reference/rest-api.md#uploaded-reports), on a server that
// has a folder for them and sign-in. A body is the description itself, the file one tried on the command
// line, and reading a report gives back the same bytes. What each may do is decided in changes.ts.
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  isReportName,
  REPORT_FOLDER_LIMITS,
  REPORT_NAME_RULE,
  type BroughtBack,
} from "../../engine/index.ts";
import { COMMON_HEADERS, json, send } from "../answer.ts";
import { publicPathOf } from "../auth/resource.ts";
import { readBody } from "../body.ts";
import { onClose, onOver } from "../closed.ts";
import { HttpProblem } from "../problem.ts";
import type { Said } from "../requests.ts";
import type { Handler, Method, Route, Routes } from "../routes.ts";
import { warningCodes } from "../warnings.ts";
import type { ReportCaller } from "./access.ts";
import type { ReportChanges } from "./changes.ts";
import type { UploadPlaces } from "./places.ts";
import { fileTooLarge, invalid, notFound } from "./problems.ts";
import type { ReportWatch } from "./watch.ts";

/** What the routes and tools of the uploaded reports share. */
export interface Uploads {
  readonly changes: ReportChanges;
  /** The places of the uploads: a route takes one before it reads the body. */
  readonly places: UploadPlaces;
  /** What the server does with them beside its requests. */
  readonly watch: ReportWatch;
}

/** The caller of a request, as the rules of the reports know them, from what the sign-in noted. */
export const reportCallerOf = (
  routes: Pick<Routes, "ownerOf">,
  said: Said,
  response: ServerResponse,
): ReportCaller => ({
  owner: routes.ownerOf(said),
  name: said.username ?? said.owner ?? said.caller,
  // without sign-in, everyone may render and nothing else
  scopes: said.scopes ?? new Set(["render"]),
  byToken: said.caller !== undefined,
  onLeft: (step) => {
    onClose(response, step);
  },
  onOver: (step) => {
    onOver(response, step);
  },
});

/** The header that says which version a file is. */
const VERSION = "report-version";

const queryOf = (message: IncomingMessage): URLSearchParams =>
  new URL(message.url ?? "/", "http://server").searchParams;

const WHOLE = /^[1-9]\d{0,14}$/;

/** The version `text` is the number of, or a problem that names the parameter. */
function numberOf(text: string | null, parameter: string): number | undefined {
  if (text === null) return undefined;
  if (WHOLE.test(text)) return Number(text);
  throw invalid(
    `The parameter ${parameter} is no version.`,
    "Give the number of a version, such as 3.",
  );
}

/** The report a path names; `/` in it may be written as `%2F`. */
function nameIn(id: string): string {
  let name: string;
  try {
    name = decodeURIComponent(id);
  } catch {
    throw notFound();
  }
  // no report ever had such a name
  if (!isReportName(name)) throw notFound();
  return name;
}

/** The JSON body of a request, read within `limit` bytes. */
async function bodyOf(
  message: IncomingMessage,
  limit: number,
  refusal: (limit: number) => HttpProblem = fileTooLarge,
  admitted: () => void = () => undefined,
): Promise<Uint8Array> {
  const type = message.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") {
    throw new HttpProblem({
      code: "request-media-type",
      detail: "The body is not application/json.",
      hint: "Send the file with the header Content-Type: application/json, as curl does with --json.",
    });
  }
  admitted();
  return readBody(message, limit, refusal);
}

function uploadsOf({ uploads }: Routes): Uploads {
  if (uploads === undefined) throw new Error("The server takes no uploads.");
  return uploads;
}

/** What a handler of these routes works with. */
interface Call {
  readonly message: IncomingMessage;
  readonly response: ServerResponse;
  readonly routes: Routes;
  readonly said: Said;
  readonly caller: ReportCaller;
  readonly changes: ReportChanges;
  /** The report the path names, "" where it names none, and the version. */
  readonly name: string;
  readonly version: number | undefined;
}

/**
 * The handler of `work`. The log line names the report only once `work` succeeded: a name the caller
 * may not know of is their text.
 */
const handler =
  (work: (call: Call) => Promise<string | undefined>): Handler =>
  async (message, response, routes, { id, version, said }) => {
    const caller = reportCallerOf(routes, said, response);
    const { changes } = uploadsOf(routes);
    const name = id === "" ? "" : nameIn(id);
    const call = { message, response, routes, said, caller, changes, name, version };
    said.report = await work(call);
  };

/** The handler of a route that answers with the file `read` finds. */
const fileOf = (read: (call: Call) => Promise<{ body: Uint8Array; version: number }>): Handler =>
  handler(async (call) => answerFile(call, await read(call)));

/** Answers with what a change made of a report. */
function answer({ response, said }: Call, summary: BroughtBack, status = 200, headers = {}) {
  said.warnings = warningCodes(summary.warnings);
  json(response, status, summary, { headers });
  return summary.name;
}

/** Answers with the file of a report, byte for byte. */
function answerFile({ response, name }: Call, file: { body: Uint8Array; version: number }) {
  response.writeHead(200, {
    ...COMMON_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "content-length": file.body.byteLength,
    [VERSION]: String(file.version),
  });
  send(response, file.body);
  return name;
}

function answerEmpty({ response, name }: Call) {
  response.writeHead(204, COMMON_HEADERS);
  response.end();
  return name;
}

const uploadBody = ({ message, routes, caller }: Call) =>
  bodyOf(message, REPORT_FOLDER_LIMITS.reportBytes, fileTooLarge, () => {
    uploadsOf(routes).places.take(caller);
  });

const create = handler(async (call) => {
  const { message, routes, caller, changes } = call;
  const query = queryOf(message);
  const name = query.get("name") ?? "";
  if (!isReportName(name)) {
    throw invalid(
      "The parameter name is missing or cannot be the name of a report.",
      `A name, and the area before a "/", ${REPORT_NAME_RULE}.`,
    );
  }
  const shared = query.get("shared") ?? "false";
  if (shared !== "true" && shared !== "false") {
    throw invalid(
      "The parameter shared is neither true nor false.",
      "Leave it out for a private report.",
    );
  }
  const summary = await changes.create(caller, name, await uploadBody(call), shared === "true");
  const location = `${publicPathOf(routes.settings.server)}/v1/reports/${name}`;
  return answer(call, summary, 201, { location });
});

const replace = handler(async (call) => {
  const basedOn = numberOf(queryOf(call.message).get("basedOn"), "basedOn");
  const body = await uploadBody(call);
  return answer(call, await call.changes.replace(call.caller, call.name, body, basedOn));
});

/** The most bytes of a body that only says whether a report is shared. */
const SHARE_BYTES = 1024;

const unclear = (): HttpProblem =>
  invalid(
    "The body does not say whether the report is shared.",
    'Send {"shared": true} or {"shared": false}. A new version goes with PUT.',
  );

const share = handler(async (call) => {
  const { message, caller, changes, name } = call;
  // so small that it waits for no upload: making a report private has to work at any time
  const bytes = await bodyOf(message, SHARE_BYTES, unclear);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    body = undefined;
  }
  const keys = typeof body === "object" && body !== null ? Object.keys(body) : [];
  const { shared } = (body ?? {}) as { shared?: unknown };
  if (keys.length !== 1 || typeof shared !== "boolean") {
    throw unclear();
  }
  return answer(call, await changes.share(caller, name, shared));
});

const list: Handler = async (message, response, routes, { said }) => {
  const area = queryOf(message).get("area") ?? undefined;
  json(response, 200, await routes.reports.list(reportCallerOf(routes, said, response), area));
};

const READ = ["render", "reports:manage"] as const;
const CHANGE = ["reports:change", "reports:manage"] as const;
const DELETE = ["reports:delete", "reports:manage"] as const;

/**
 * A route by the pattern of its path: its first group is the name, its second the version. A name has
 * an area at most, and so one `/`, which may be written as `%2F`.
 */
interface UploadRoute {
  readonly pattern: RegExp;
  readonly path: string;
  readonly route: Route;
}

const at = (pattern: RegExp, path: string, route: Route): UploadRoute => ({ pattern, path, route });

const UPLOAD_ROUTES: readonly UploadRoute[] = [
  at(/^\/v1\/reports$/, "/v1/reports", {
    scope: READ,
    scopes: { POST: "reports:create" },
    methods: { GET: list, POST: create },
  }),
  at(
    /^\/v1\/reports\/([^/]+(?:\/[^/]+)?)\/versions\/(\d+)\/restore$/,
    "/v1/reports/{name}/versions/{version}/restore",
    {
      scope: CHANGE,
      methods: {
        POST: handler(async (call) => {
          const basedOn = numberOf(queryOf(call.message).get("basedOn"), "basedOn");
          const { caller, changes, name, version = 0 } = call;
          return answer(call, await changes.takeOver(caller, name, version, basedOn));
        }),
      },
    },
  ),
  at(
    /^\/v1\/reports\/([^/]+(?:\/[^/]+)?)\/versions\/(\d+)$/,
    "/v1/reports/{name}/versions/{version}",
    {
      scope: READ,
      methods: {
        GET: fileOf(({ changes, caller, name, version }) => changes.read(caller, name, version)),
      },
    },
  ),
  at(/^\/v1\/reports\/([^/]+(?:\/[^/]+)?)\/versions$/, "/v1/reports/{name}/versions", {
    scope: READ,
    methods: {
      GET: handler(async ({ response, changes, caller, name }) => {
        json(response, 200, { name, versions: await changes.versions(caller, name) });
        return name;
      }),
    },
  }),
  at(/^\/v1\/reports\/([^/]+(?:\/[^/]+)?)$/, "/v1/reports/{name}", {
    scope: READ,
    scopes: { PUT: CHANGE, PATCH: CHANGE, DELETE },
    methods: {
      GET: fileOf(({ changes, caller, name }) => changes.read(caller, name)),
      PUT: replace,
      PATCH: share,
      DELETE: handler(async (call) => {
        await call.changes.remove(call.caller, call.name);
        return answerEmpty(call);
      }),
    },
  }),
  at(/^\/v1\/trash\/reports$/, "/v1/trash/reports", {
    scope: DELETE,
    methods: {
      GET: handler(async ({ response, changes, caller }) => {
        json(response, 200, { reports: await changes.trash(caller) });
        return undefined;
      }),
    },
  }),
  at(/^\/v1\/trash\/reports\/([^/]+(?:\/[^/]+)?)\/restore$/, "/v1/trash/reports/{name}/restore", {
    scope: DELETE,
    methods: {
      POST: handler(async (call) =>
        answer(call, await call.changes.bringBack(call.caller, call.name)),
      ),
    },
  }),
  at(/^\/v1\/trash\/reports\/([^/]+(?:\/[^/]+)?)$/, "/v1/trash/reports/{name}", {
    scope: DELETE,
    methods: {
      GET: fileOf(({ changes, caller, name }) => changes.readTrashed(caller, name)),
      DELETE: handler(async (call) => {
        await call.changes.purge(call.caller, call.name);
        return answerEmpty(call);
      }),
    },
  }),
];

/**
 * The route of `path`, if it is one of these. Two may fit, since a report may be called `restore`:
 * the one that takes `method` counts.
 */
export function uploadRoute(path: string, method: string) {
  const fitting = UPLOAD_ROUTES.filter(({ pattern }) => pattern.test(path));
  const chosen = fitting.find(({ route }) => Object.hasOwn(route.methods, method)) ?? fitting[0];
  if (chosen === undefined) return undefined;
  const [, id = "", version] = chosen.pattern.exec(path) ?? [];
  const at = { id, version: version === undefined ? undefined : Number(version) };
  return { route: chosen.route, named: chosen.path, ...at };
}

/** The scopes that open `method` on the route the OpenAPI document calls `path`; any one does. */
export function uploadScopes(path: string, method: string): readonly string[] | undefined {
  const route = UPLOAD_ROUTES.find((each) => each.path === path)?.route;
  if (route === undefined) return undefined;
  const needed = route.scopes?.[method.toUpperCase() as Method] ?? route.scope;
  return typeof needed === "string" ? [needed] : needed;
}
