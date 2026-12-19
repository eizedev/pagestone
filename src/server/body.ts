// The body of a request, read within limits.requestBytes before anything parses it, and the render
// request in it: JSON, or multipart with the request in the part `request` and the content of each
// data set without content in a part of its name (docs/reference/rest-api.md). A Content-Length
// over the limit is refused unread; a body without one is counted as it arrives. Images stay
// inline in the request as base64: the server reads no path and fetches no address.
import type { IncomingMessage } from "node:http";
import { MIMEType } from "node:util";
import { parseRequest, SCHEMA_LIMITS, type RenderRequest } from "../engine/index.ts";
import { HttpProblem } from "./problem.ts";

/** A render request as a body brings it, with the content of its data sets sent as parts. */
export interface Sent {
  readonly request: RenderRequest;
  readonly contents: ReadonlyMap<string, Uint8Array>;
}

/** The problem of a body over `limit` bytes. */
function tooLarge(limit: number): HttpProblem {
  return new HttpProblem(413, {
    code: "request-too-large",
    detail: `The body has more than ${String(limit)} bytes, the limit.`,
    hint: "Send less data, or ask the operator to raise limits.requestBytes.",
  });
}

/**
 * The bytes of the body, at most `limit`; refused unread when its Content-Length says more. A body
 * that grows past the limit is refused at once, and the rest of it flows on unread: stopping it
 * would reset the connection, and the caller would never see the answer (drain ends it).
 */
export function readBody(
  message: IncomingMessage,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(message.headers["content-length"] ?? Number.NaN);
  if (declared > limit) return Promise.reject(tooLarge(limit));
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
      reject(tooLarge(limit));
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
  return new HttpProblem(400, {
    code: "request-syntax",
    detail,
    ...(hint === undefined ? {} : { hint }),
  });
}

/** The problem of a request that is not JSON in UTF-8, as the command line words it. */
const notJson = () =>
  syntax("The request is not JSON in UTF-8.", "Check it with a JSON tool, such as jq.");

/** The render request in `bytes`, parsed and checked against the schemas. */
function parsedRequest(bytes: Uint8Array): RenderRequest {
  const parsed = parseRequest(bytes);
  if ("request" in parsed) return parsed.request;
  if (parsed.code === "request-syntax") throw notJson();
  throw new HttpProblem(422, {
    code: parsed.code,
    detail: "The request is not a valid render request.",
    errors: parsed.errors,
  });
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
  throw new HttpProblem(415, {
    code: "request-media-type",
    detail: "The body is neither application/json nor multipart/form-data.",
    hint: "Send the request as JSON, or as multipart with the request in a part named request.",
  });
}

/** The most parts a multipart body may have: the request and one for each data set it may hold. */
const MOST_PARTS = SCHEMA_LIMITS.dataSets + 1;

/**
 * The longest boundary, as RFC 2046 allows it. Finding a delimiter in the body costs up to its
 * length at every byte, in the count and in the form reader: a boundary of thousands of characters
 * held the thread for seconds. Clients use far less, curl 46 characters.
 */
const LONGEST_BOUNDARY = 70;

/** The problem of a multipart body the server cannot read. */
const unreadableForm = () =>
  syntax("The multipart body cannot be read.", "Check its boundary and its parts.");

/**
 * The boundary of the Content-Type `contentType`, read as a MIME type, quoted parameters and all,
 * at most LONGEST_BOUNDARY characters.
 * The form reader then gets it alone in a Content-Type of the server's own (partsOf), so it reads
 * the same boundary whatever else the caller's header holds.
 */
function boundaryOf(contentType: string): string {
  let boundary: string | null;
  try {
    boundary = new MIMEType(contentType).params.get("boundary");
  } catch {
    throw unreadableForm();
  }
  if (boundary === null || boundary === "" || boundary.length > LONGEST_BOUNDARY) {
    throw unreadableForm();
  }
  return boundary;
}

/**
 * The delimiters of a multipart body with `boundary`, counted as far as `most`: the body's start
 * if it starts with "--" and the boundary, and each line that does. A delimiter after other bytes
 * on the body's first line is not counted, so a body may have one part more than counted.
 */
function delimiters(bytes: Uint8Array, boundary: string, most: number): number {
  const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const line = Buffer.from(`\r\n--${boundary}`);
  let count = body.subarray(0, line.length - 2).equals(line.subarray(2)) ? 1 : 0;
  for (let at = body.indexOf(line); at !== -1 && count <= most; at = body.indexOf(line, at + 1)) {
    count += 1;
  }
  return count;
}

/**
 * The parts of a multipart body, by name; a name given twice is refused. Their number is counted
 * first: reading a form builds every part at once on the thread that serves every caller, and a
 * body of a million tiny parts takes seconds.
 */
async function partsOf(
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string,
): Promise<Map<string, Uint8Array>> {
  const boundary = boundaryOf(contentType);
  // one delimiter before each part and one after the last
  if (delimiters(bytes, boundary, MOST_PARTS + 1) > MOST_PARTS + 1) {
    throw syntax(
      `The multipart body has more than ${String(MOST_PARTS)} parts.`,
      "Send the request and one part for each data set without content.",
    );
  }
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
    if (parts.has(name)) throw syntax("A part is sent twice.", "Send each data set in one part.");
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
): Promise<Sent> {
  if (form === "json") return { request: parsedRequest(bytes), contents: new Map() };
  const parts = await partsOf(bytes, contentType);
  const request = parts.get("request");
  if (request === undefined) {
    throw syntax(
      "The multipart body has no part named request.",
      "Send the render request as JSON in a part named request.",
    );
  }
  parts.delete("request");
  return { request: parsedRequest(request), contents: parts };
}

/** The render request of `message`'s body: its type checked first, then read within `limit`. */
export async function readSent(message: IncomingMessage, limit: number): Promise<Sent> {
  const contentType = message.headers["content-type"] ?? "";
  const form = formOf(contentType);
  const bytes = await readBody(message, limit);
  return sentRequest(bytes, form, contentType);
}
