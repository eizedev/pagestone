// What the store knows of an uploaded report at one moment, and the file that holds it. Every change
// writes a whole new state with the next number and overwrites none (store.ts). The file carries the
// checksum of its state, so a damaged one is noticed instead of read as something else, such as
// a private report as shared.
import { createHash, randomBytes } from "node:crypto";
import { isPlainObject } from "../../util/plain-object.ts";

/** One stored version: its content is a file of its own, which is never written again. */
export interface StoredVersion {
  /** Counts up from 1 with each new content, a version taken over again included. */
  readonly version: number;
  /** The name of the content's file; a version taken over again shares the file of the old one. */
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  /** When it became the newest, as ISO 8601. */
  readonly at: string;
  /** The older version it took over, if it did. */
  readonly restored?: number;
}

/** Who a report belongs to. */
interface ReportOwner {
  /** The caller, as the owner of a job is named. */
  readonly key: string;
  /** What to show of them to those who manage reports, where the sign-in gives a name. */
  readonly name?: string;
}

/** An uploaded report: whose it is, who sees it, and its versions, the newest last. */
export interface ReportState {
  readonly owner: ReportOwner;
  readonly shared: boolean;
  /** While shared: the newest version when it was shared. Who only sees it because of that sees none before. */
  readonly sharedFrom?: number;
  /** Since when it is in the trash, as ISO 8601. */
  readonly trashedAt?: string;
  readonly versions: readonly StoredVersion[];
  /**
   * How many states after the one with these versions could not be read when the report was moved to
   * the trash or back: a newer version may be lost, so it is damaged until somebody repairs it.
   */
  readonly unread?: number;
  /** What the list shows of the newest version, so that a list reads no content; an overview may lack it. */
  readonly listed?: unknown;
}

/** A content that is not stored yet: its bytes, and what a version says of them. */
export interface NewContent extends Pick<StoredVersion, "file" | "bytes" | "sha256"> {
  readonly body: Uint8Array;
}

/** A state as its file holds it: `report` is missing once the report was removed for good. */
export interface StateRecord {
  /** Different for every state ever written. */
  readonly id: string;
  /** The id of the state before it, "" for none or a damaged one: it tells a late writer apart. */
  readonly after: string;
  /** When it was written, as ISO 8601. */
  readonly at: string;
  readonly report?: ReportState;
}

/** The layout of the files; a server that finds a newer one leaves the report alone. */
const FORMAT = 1;

/** A state's file written by a newer release, which this one must not change. */
export class NewerFormatError extends Error {
  constructor() {
    super("The report was stored by a newer release.");
    this.name = "NewerFormatError";
  }
}

/** The SHA-256 of `bytes`, in hex. */
export const checksum = (bytes: Uint8Array | string): string =>
  createHash("sha256").update(bytes).digest("hex");

/** A name nobody used before: for a file, or the id of a state. */
export const unusedName = (): string => randomBytes(16).toString("hex");

/** `body` as the content of a version to come. */
export const newContent = (body: Uint8Array): NewContent => ({
  file: `c-${unusedName()}.json`,
  bytes: body.byteLength,
  sha256: checksum(body),
  body,
});

/** The file of a state. */
export function encodeState(state: StateRecord): string {
  const text = JSON.stringify(state);
  return `${JSON.stringify({ format: FORMAT, sha256: checksum(text), state })}\n`;
}

/** The state in a file, or undefined for a damaged one. Throws a NewerFormatError. */
export function decodeState(text: string): StateRecord | undefined {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isPlainObject(file)) return undefined;
  if (typeof file.format === "number" && file.format > FORMAT) throw new NewerFormatError();
  if (!isPlainObject(file.state) || file.sha256 !== checksum(JSON.stringify(file.state))) {
    return undefined;
  }
  return file.state as unknown as StateRecord;
}
