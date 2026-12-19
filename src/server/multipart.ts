// What a multipart body may be before the form reader reads it. The reader builds every part at
// once on the thread that serves every caller, and its cost grows with the number of parts, the
// lines of their headers and the length of the boundary: a body of a million tiny parts, of a
// million header lines or with a boundary of thousands of characters held the thread for seconds.
// So the boundary, the parts and the size of their headers are bounded first, on the bytes.
import { MIMEType } from "node:util";
import { SCHEMA_LIMITS } from "../engine/index.ts";
import { HttpProblem } from "./problem.ts";

/** The most parts a multipart body may have: the request and one for each data set it may hold. */
const MOST_PARTS = SCHEMA_LIMITS.dataSets + 1;

/** The longest boundary, as RFC 2046 allows it; clients use far less, curl 46 characters. */
const LONGEST_BOUNDARY = 70;

/** The most bytes of a part's headers, its blank line included. */
const MOST_HEADER_BYTES = 16 * 1024;

/** The problem of a multipart body that breaks one of the bounds, or cannot be read. */
function refused(detail: string, hint: string): HttpProblem {
  return new HttpProblem(400, { code: "request-syntax", detail, hint });
}

/** The problem of a multipart body the server cannot read. */
export const unreadableForm = () =>
  refused("The multipart body cannot be read.", "Check its boundary and its parts.");

/**
 * The boundary of the Content-Type `contentType`, read as a MIME type, quoted parameters and all,
 * at most LONGEST_BOUNDARY characters. The form reader then gets it alone in a Content-Type of the
 * server's own (body.ts), so it reads the same boundary whatever else the caller's header holds.
 */
export function boundaryOf(contentType: string): string {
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
 * Where the delimiters of `body` start, as far as `most`: one on its first line, after anything
 * else there, as the form reader takes it, and each line that starts with "--" and the boundary.
 */
function delimiters(body: Buffer, boundary: string, most: number): number[] {
  const delimiter = Buffer.from(`--${boundary}`);
  const firstLine = body.indexOf("\r\n");
  const first = body.subarray(0, firstLine === -1 ? body.length : firstLine).indexOf(delimiter);
  const found = first === -1 ? [] : [first];
  const line = Buffer.concat([Buffer.from("\r\n"), delimiter]);
  let at = body.indexOf(line, Math.max(firstLine, 0));
  for (; at !== -1 && found.length <= most; at = body.indexOf(line, at + 1)) found.push(at + 2);
  return found;
}

/**
 * Refuses the multipart body `bytes` with `boundary` when it has more than MOST_PARTS parts, or a
 * part whose headers take more than MOST_HEADER_BYTES. The closing delimiter has no headers.
 */
export function checkParts(bytes: Uint8Array, boundary: string): void {
  const body = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // one delimiter before each part and one after the last
  const starts = delimiters(body, boundary, MOST_PARTS + 1);
  if (starts.length > MOST_PARTS + 1) {
    throw refused(
      `The multipart body has more than ${String(MOST_PARTS)} parts.`,
      "Send the request and one part for each data set without content.",
    );
  }
  const length = boundary.length + 2;
  for (const start of starts) {
    if (body.subarray(start + length, start + length + 2).toString() === "--") continue;
    const headers = body.subarray(start + length, start + length + MOST_HEADER_BYTES);
    if (headers.indexOf("\r\n\r\n") === -1 && start + length + MOST_HEADER_BYTES < body.length) {
      throw refused(
        `A part's headers take more than ${String(MOST_HEADER_BYTES)} bytes.`,
        "Send each part with its name, and a file name and type if it has them.",
      );
    }
  }
}
