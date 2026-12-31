// The problems of the uploaded reports, each with what the caller can do. None says more of a report
// than the caller may see: whose a taken name is, or that a report they do not see exists.
import {
  NewerFormatError,
  notJson,
  StoreFull,
  type InvalidRequest,
  type SchemaError,
  type Scope,
  type SyntaxFault,
} from "../../engine/index.ts";
import { HttpProblem, systemErrorOf } from "../problem.ts";

export const notFound = (): HttpProblem =>
  new HttpProblem({
    code: "report-not-found",
    detail: "There is no such uploaded report, or it is private and somebody else's.",
    hint: "The list of reports names those you may use.",
  });

const TAKEN = {
  create: "Choose another name.",
  share: "Upload a copy under another name and share that.",
  restore: "Read its file in the trash and upload it under another name.",
  restoreUnread:
    "With the scope render, its owner can read its file in the trash and upload it under another name.",
};

/** A name somebody has; `tried` says what the caller wanted where it is the operator's. */
export const nameTaken = (tried?: keyof typeof TAKEN): HttpProblem =>
  new HttpProblem({
    code: "report-name-taken",
    detail: tried
      ? "The operator has a report of this name in the server's folder."
      : "The name is taken, by a report or by one in the trash.",
    hint: tried
      ? TAKEN[tried]
      : "Choose another name. To change a report of your own, send its new version to its own address.",
  });

export const notYours = (whose: "operator" | "other"): HttpProblem =>
  new HttpProblem({
    code: "report-not-yours",
    detail:
      whose === "operator"
        ? "The report is the operator's: it changes only in the server's folder."
        : "The report is somebody else's. You may print it, but not do this.",
    hint: "Upload your own copy under another name.",
  });

/** Somebody was faster; `version` is the newest now, if the report still has one. */
export const changedMeanwhile = (version?: number): HttpProblem =>
  new HttpProblem({
    code: "report-changed",
    detail:
      version === undefined
        ? "The report was changed at the same moment. Nothing of yours was kept."
        : `The report was changed: its newest version is ${String(version)}. Nothing of yours was kept.`,
    hint: "Read the newest version, bring your change into it, and send it again based on that version.",
  });

export const noVersion = (newest: number): HttpProblem =>
  new HttpProblem({
    code: "report-version-unknown",
    detail: "The report has no such version, or has it no longer.",
    hint: `Its newest version is ${String(newest)}. The list of its versions names those it still has.`,
  });

export const uploadsOff = (): HttpProblem =>
  new HttpProblem({
    code: "report-uploads-off",
    detail: "The operator switched uploads off: reports still print, and nobody can change one.",
  });

export const unavailable = (detail: string, error?: unknown): HttpProblem =>
  new HttpProblem(
    {
      code: "report-uploads-unavailable",
      detail,
      hint: "Tell the operator: the log has the reason.",
    },
    {},
    { systemError: systemErrorOf(error) },
  );

/** The problem of a report whose stored state or content is damaged or no longer valid. */
export const broken = (name: string, errors: readonly SchemaError[]): HttpProblem =>
  new HttpProblem(
    { code: "request-invalid", detail: "The stored report cannot be used.", errors },
    {},
    { report: name },
  );

/** The problem of a parameter or a body of these routes. */
export const invalid = (detail: string, hint: string): HttpProblem =>
  new HttpProblem({ code: "request-invalid", detail, hint });

/** The problem of an upload over the limit of a report's file. */
export const fileTooLarge = (limit: number): HttpProblem =>
  new HttpProblem({
    code: "request-too-large",
    detail: `The report has more than ${String(limit)} bytes, the limit of an uploaded report.`,
    hint: "Use smaller pictures, or send the whole report with each request.",
  });

/** The problem of a call that needs one more scope than its route, for `what`. */
export const missingScope = (scope: Scope, what: string): HttpProblem =>
  new HttpProblem(
    {
      code: "insufficient-scope",
      detail: `The token does not have the scope ${scope}, which ${what} needs.`,
      scope,
    },
    { "www-authenticate": 'Bearer error="insufficient_scope"' },
  );

/** The problem of an upload that is no JSON. */
export function noJson(fault: SyntaxFault): HttpProblem {
  const { message, hint } = notJson("The report", fault);
  return new HttpProblem({ code: "request-syntax", detail: message, hint });
}

/** The problem of a description that is no report. */
export const invalidDescription = ({ errors }: Pick<InvalidRequest, "errors">): HttpProblem =>
  new HttpProblem({
    code: "request-invalid",
    detail: "The report is not valid, so nothing was kept.",
    errors,
  });

/** The system's errors of a volume without room. */
const NO_ROOM = new Set(["ENOSPC", "EDQUOT"]);

/** The problem of a change that failed with `error`; any other error is thrown on by the caller. */
export function writeProblem(error: unknown): unknown {
  if (error instanceof StoreFull) {
    const setting = error.limit === "bytes" ? "reports.maxStoredBytes" : "reports.maxStored";
    return new HttpProblem({
      code: "reports-store-full",
      detail: `The uploaded reports have reached the limit ${setting}. Nothing was changed.`,
      hint: "Delete reports nobody needs and remove them from the trash, or ask the operator to raise the limit.",
    });
  }
  const system = systemErrorOf(error);
  if (system === undefined) return error;
  if (NO_ROOM.has(system)) {
    return new HttpProblem(
      {
        code: "reports-store-full",
        detail: "The server's disk has no room for the change.",
        hint: "Tell the operator. Read the report before you send the change again.",
      },
      {},
      { systemError: system },
    );
  }
  // the disk may have taken the change and failed to say so
  return unavailable(
    "The server could not confirm the change. Read the report before you send it again.",
    error,
  );
}

/** What a caller learns when the store cannot be read. */
export function readProblem(error: unknown): unknown {
  if (error instanceof HttpProblem) return error;
  if (error instanceof NewerFormatError) {
    return unavailable(
      "A newer version of the server wrote the report, and this one cannot read it.",
    );
  }
  return unavailable("The server cannot read its uploaded reports now.", error);
}

/** What a problem says of `path`, where it is a route of the uploaded reports, on a server without. */
export const withoutUploads = (path: string) =>
  /^\/v1\/(trash\/)?reports(\/|$)/.test(path) && {
    detail: "This server takes no uploaded reports.",
    hint: "Tell the operator: uploads need sign-in and a folder in the setting storage.dir. If a token or a group already has the right to upload, the server's log names what is missing: look for the event uploads_off, written when the server starts.",
  };
