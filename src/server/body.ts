// The body of a request, read within limits.requestBytes before anything parses it, and the render
// request in it: JSON, or multipart with the request in the part `request` and the content of each
// data set without content in a part of its name (docs/reference/rest-api.md). A Content-Length
// over the limit is refused unread; a body without one is counted as it arrives. Images stay
// inline in the request as base64: the server reads no path and fetches no address.
import type { IncomingMessage } from "node:http";
import { validateRequest, type RenderRequest } from "../engine/index.ts";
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

/** The bytes of the body, at most `limit`; refused unread when its Content-Length says more. */
export async function readBody(
  message: IncomingMessage,
  limit: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const declared = Number(message.headers["content-length"] ?? Number.NaN);
  if (declared > limit) throw tooLarge(limit);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of message as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw tooLarge(limit);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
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

/** The media type of a Content-Type, in lower case, without its parameters. */
const mediaType = (header: string | undefined) => header?.split(";")[0]?.trim().toLowerCase();

/** The render request in `text`, parsed and checked against the schemas. */
function parsedRequest(text: string): RenderRequest {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch {
    // the parser's message quotes the text near the error, which may be data: it is not shown
    throw notJson();
  }
  const checked = validateRequest(document);
  if (!checked.valid) {
    throw new HttpProblem(422, {
      code: "request-invalid",
      detail: "The request is not a valid render request.",
      errors: checked.errors,
    });
  }
  return checked.value;
}

/** UTF-8 text of `bytes`, or the problem of a body that is not. */
function utf8(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw notJson();
  }
}

/** The parts of a multipart body, by name; a name given twice is refused. */
async function partsOf(
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string,
): Promise<Map<string, Uint8Array>> {
  let form: FormData;
  try {
    form = await new Request("http://localhost/", {
      method: "POST",
      headers: { "content-type": contentType },
      body: bytes,
    }).formData();
  } catch {
    throw syntax("The multipart body cannot be read.", "Check its boundary and its parts.");
  }
  const parts = new Map<string, Uint8Array>();
  for (const [name, value] of form) {
    if (parts.has(name)) throw syntax(`The part ${JSON.stringify(name)} is sent twice.`);
    const content = typeof value === "string" ? value : await value.bytes();
    parts.set(name, typeof content === "string" ? new TextEncoder().encode(content) : content);
  }
  return parts;
}

/**
 * The render request of a body with the Content-Type `contentType`: JSON, or multipart with the
 * request in the part `request`. Every other part is the content of the data set of its name; the
 * engine refuses a part no data set names, as it refuses an unknown upload.
 */
export async function sentRequest(
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string | undefined,
): Promise<Sent> {
  const type = mediaType(contentType);
  if (type === "application/json") {
    return { request: parsedRequest(utf8(bytes)), contents: new Map() };
  }
  if (type === "multipart/form-data" && contentType !== undefined) {
    const parts = await partsOf(bytes, contentType);
    const request = parts.get("request");
    if (request === undefined) {
      throw syntax(
        "The multipart body has no part named request.",
        "Send the render request as JSON in a part named request.",
      );
    }
    parts.delete("request");
    return { request: parsedRequest(utf8(request)), contents: parts };
  }
  throw new HttpProblem(415, {
    code: "request-media-type",
    detail: "The body is neither application/json nor multipart/form-data.",
    hint: "Send the request as JSON, or as multipart with the request in a part named request.",
  });
}
