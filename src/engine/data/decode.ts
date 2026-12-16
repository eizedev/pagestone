// Input to text: UTF-8, with or without a byte order mark. The size is checked before decoding.
// Other encodings are refused rather than guessed, so a value is never read with the wrong letters.
import { dataError } from "./errors.ts";
import { checkBytes, type DataLimits } from "./limits.ts";

// fatal: invalid UTF-8 throws instead of becoming U+FFFD; the BOM is removed by default
const UTF8 = new TextDecoder("utf-8", { fatal: true });
const BOM = "﻿";

function startsWithUtf16Bom(bytes: Uint8Array): boolean {
  const [first, second] = bytes;
  return (first === 0xff && second === 0xfe) || (first === 0xfe && second === 0xff);
}

/** The number of line breaks in text: CRLF, LF and CR each count once. */
export function countLineBreaks(text: string): number {
  return (text.match(/\r\n|\r|\n/g) ?? []).length;
}

/** The text of the input, checked against the byte limit first. A string loses a leading BOM. */
export function decode(input: Uint8Array | string, limits: DataLimits): string {
  // the types say so, but a caller in JavaScript can pass anything
  if (typeof input !== "string" && !((input as unknown) instanceof Uint8Array)) {
    throw dataError("shape", "The data must be text or bytes.");
  }
  if (typeof input === "string") {
    checkBytes(Buffer.byteLength(input, "utf8"), limits);
    return input.startsWith(BOM) ? input.slice(1) : input;
  }
  checkBytes(input.byteLength, limits);
  if (startsWithUtf16Bom(input)) {
    throw dataError("encoding", "The data is UTF-16; save it as UTF-8.");
  }
  try {
    return UTF8.decode(input);
  } catch {
    throw dataError("encoding", "The data is not valid UTF-8; save it as UTF-8.");
  }
}
