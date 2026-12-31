// The body of a request, read within limits.requestBytes before anything parses it, and the render
// request in it: JSON, or multipart with the request in the part `request` and the content of each
// data set without content in a part of its name (docs/reference/rest-api.md). A Content-Length
// over the limit is refused unread; a body without one is counted as it arrives. Images stay
// inline in the request as base64: the server reads no path and fetches no address.
import type { IncomingMessage } from "node:http";
import {
  limitHint,
  namesSuffix,
  notJson,
  checkedRequest,
  parseDocument,
  reportNamed,
  validateOptionsOf,
  versionNamed,
  type InvalidRequest,
  type RenderRequest,
  type Settings,
} from "../engine/index.ts";
import { boundaryOf, checkParts, unreadableForm } from "./multipart.ts";
import { HttpProblem } from "./problem.ts";
import type { ReportCaller, Reports } from "./reports/reports.ts";

/** A render request as a body brings it, with the content of its data sets sent as parts. */
export interface Sent {
  readonly request: RenderRequest;
  readonly contents: ReadonlyMap<string, Uint8Array>;
  /** The report on the server the request named; `request` holds the whole one it stands for. */
  readonly report?: string;
  /**
   * The settings it was checked with, whose templates and reports it renders with: the operator's
   * folders may change before it does (folders.ts).
   */
  readonly settings: Settings;
}

/** The problem of a body over `limit` bytes. */
function tooLarge(limit: number): HttpProblem {
  return new HttpProblem({
    code: "request-too-large",
    detail: `The body has more than ${String(limit)} bytes, the limit.`,
    hint: limitHint({ ways: ["Send less data"], setting: "limits.requestBytes" }, limit),
  });
}

/**
 * The bytes of the body, at most `limit`; refused unread when its Content-Length says more. A body
 * that grows past the limit is refused at once, and the rest of it flows on unread: stopping it
 * would reset the connection, and the caller would never see the answer (drain ends it). A caller
 * that left before, such as while it was signed in, ends the reading at once: its request sends no
 * event any more, so what waits for the body would wait for ever. `refusal` makes the problem of a
 * body over the limit.
 */
export function readBody(
  message: IncomingMessage,
  limit: number,
  refusal: (limit: number) => HttpProblem = tooLarge,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(message.headers["content-length"] ?? Number.NaN);
  if (declared > limit) return Promise.reject(refusal(limit));
  if (message.destroyed) return Promise.reject(new Error("The caller went away."));
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const collect = (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) {
        chunks.push(chunk);
        return;
      }
      message.off("data", collect);
      message.resume();
      chunks.length = 0;
      reject(refusal(limit));
    };
    message.on("data", collect);
    message.once("end", () => {
      if (size <= limit) resolve(Buffer.concat(chunks));
    });
    message.once("error", reject);
  });
}

/** How long the rest of a refused body may flow on before its connection ends. */
const DRAIN_MS = 2000;

/**
 * Lets the rest of a body the server refused, such as one over the limit, flow on unread for a
 * moment after the answer, then ends the connection. Ending it at once would reset it while the
 * caller still sends, and the caller would see the reset instead of the answer; letting it flow
 * without an end would let a caller send without a bound.
 */
export function drain(message: IncomingMessage): void {
  const timer = setTimeout(() => message.socket.destroy(), DRAIN_MS);
  // a timer that keeps nothing alive, gone once the body ends or the caller leaves
  timer.unref();
  const done = () => {
    clearTimeout(timer);
  };
  message.once("end", done);
  message.once("close", done);
  message.resume();
}

/** The problem of a body that is not what its content type says. */
function syntax(detail: string, hint?: string): HttpProblem {
  return new HttpProblem({
    code: "request-syntax",
    detail,
    ...(hint === undefined ? {} : { hint }),
  });
}

/** The settings a request is checked and rendered with, by the report it names (Reports). */
type SettingsFor = (report: string | undefined, version: number | undefined) => Promise<Settings>;

/** The render request in `bytes`, parsed and checked against the schemas, with `contents`. */
async function parsedRequest(
  bytes: Uint8Array,
  contents: Sent["contents"],
  settingsFor: SettingsFor,
): Promise<Sent> {
  const parsed = parseDocument(bytes);
  if ("code" in parsed && parsed.code === "request-syntax") {
    const { message, hint } = notJson("The request", parsed.fault);
    throw syntax(message, hint);
  }
  if ("document" in parsed) {
    const { document } = parsed;
    const settings = await settingsFor(reportNamed(document), versionNamed(document));
    const checked = checkedRequest(document, validateOptionsOf(settings));
    if ("request" in checked) return { ...checked, contents, settings };
    throw invalid(checked);
  }
  throw invalid(parsed);
}

/** The problem of a request that does not match the schemas. */
function invalid({ code, errors, report }: InvalidRequest): HttpProblem {
  const detail = "The request is not a valid render request.";
  return new HttpProblem({ code, detail, errors }, {}, { report });
}

/** The forms of a body the server reads, by their media type. */
type Form = "json" | "multipart";

/**
 * The form of a body with the Content-Type `contentType`, or the problem of one the server does
 * not read: checked before the body is read, so such a body is never read at all.
 */
function formOf(contentType: string | undefined): Form {
  const type = contentType?.split(";")[0]?.trim().toLowerCase();
  if (type === "application/json") return "json";
  if (type === "multipart/form-data") return "multipart";
  throw new HttpProblem({
    code: "request-media-type",
    detail: "The body is neither application/json nor multipart/form-data.",
    hint: "Send the request as JSON, or as multipart with the request in a part named request.",
  });
}

/**
 * The parts of a multipart body, by name; a name given twice is refused, and named where
 * `namesInProblems` says so: a part's name is a data set's. Their number and the size of their headers are
 * checked first (multipart.ts).
 */
async function partsOf(
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string,
  namesInProblems: boolean,
): Promise<Map<string, Uint8Array>> {
  const boundary = boundaryOf(contentType);
  checkParts(bytes, boundary);
  let form: FormData;
  try {
    form = await new Request("http://localhost/", {
      method: "POST",
      // the boundary counted, quoted, and nothing else of the caller's header
      headers: {
        "content-type": `multipart/form-data; boundary="${boundary.replace(/["\\]/gu, "\\$&")}"`,
      },
      body: bytes,
    }).formData();
  } catch {
    throw unreadableForm();
  }
  const parts = new Map<string, Uint8Array>();
  for (const [name, value] of form) {
    if (parts.has(name)) {
      const named = namesSuffix(namesInProblems, [], name);
      throw syntax(`A part is sent twice.${named}`, "Send each data set in one part.");
    }
    // a part without a file name arrives as text, its bytes decoded as UTF-8 with a replacement
    // character for each that is not: refused, so no value is read with the wrong letters
    if (typeof value === "string" && value.includes("\uFFFD")) {
      throw syntax(
        "A part sent as text is not UTF-8.",
        "Send every part as UTF-8, or a data set as a file part, such as curl's --form name=@file.",
      );
    }
    const content = typeof value === "string" ? value : await value.bytes();
    parts.set(name, typeof content === "string" ? new TextEncoder().encode(content) : content);
  }
  return parts;
}

/**
 * The render request of a body of `form` with the Content-Type `contentType`: JSON, or multipart
 * with the request in the part `request`. Every other part is the content of the data set of its
 * name; the engine refuses a part no data set names when it renders, as it refuses an unknown
 * upload.
 */
async function sentRequest(
  bytes: Uint8Array<ArrayBuffer>,
  form: Form,
  contentType: string,
  namesInProblems: boolean,
  settingsFor: SettingsFor,
): Promise<Sent> {
  if (form === "json") return parsedRequest(bytes, new Map(), settingsFor);
  const parts = await partsOf(bytes, contentType, namesInProblems);
  const request = parts.get("request");
  if (request === undefined) {
    throw syntax(
      "The multipart body has no part named request.",
      "Send the render request as JSON in a part named request.",
    );
  }
  parts.delete("request");
  return parsedRequest(request, parts, settingsFor);
}

/**
 * The render request of `message`'s body: its type checked first, then read within the setting
 * limits.requestBytes, and checked as render.namesInProblems says, with the
 * report it names as `caller` may print it.
 */
export async function readSent(
  message: IncomingMessage,
  { settings, reports }: { settings: Settings; reports: Reports },
  caller: ReportCaller,
): Promise<Sent> {
  const contentType = message.headers["content-type"] ?? "";
  const form = formOf(contentType);
  const bytes = await readBody(message, settings.requestBytes);
  const { namesInProblems } = settings.render;
  return sentRequest(bytes, form, contentType, namesInProblems, (report, version) =>
    reports.settingsFor(caller, report, version),
  );
}
