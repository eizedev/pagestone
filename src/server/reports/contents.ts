// The versions of uploaded reports as reports to print: read from the store, checked, and kept in
// memory for the next request. A version's content never changes, so what is kept stays right; who may
// see it is asked of the store each time (access.ts), never of what is kept.
import {
  parseDocument,
  ReportDamaged,
  reportFrom,
  type InvalidReport,
  type SchemaError,
  type StoredReport,
  type StoredVersion,
  type SyntaxFault,
  type UploadStore,
} from "../../engine/index.ts";

/** The bytes of all contents kept, as they are on the disk: as many as reports.dir may hold. */
const KEPT_BYTES = 64 * 1024 * 1024;

/** A version as a report, or what is wrong with it. */
export type Content = StoredReport | InvalidReport;

const fault = (code: string, message: string, hint: string): SchemaError => ({
  path: "",
  schemaPath: "",
  code,
  message,
  hint,
});

/** The error of a stored file that is not what was uploaded. */
export const damaged = (): SchemaError =>
  fault(
    "report-broken",
    "The stored file of the report is damaged.",
    "Upload the report again as a new version, or restore an older one.",
  );

/** The error of a report none of whose states can be read. */
export const ownerless = (): SchemaError =>
  fault(
    "report-broken",
    "The report is damaged, and nobody can tell any more whose it is.",
    "Who manages reports can remove it for good over REST, with DELETE /v1/reports/{name}.",
  );

/** The report `name` in the bytes somebody sent, or what is wrong with them: also why they are no JSON. */
export function sentContent(
  name: string,
  bytes: Uint8Array,
): Content | { readonly fault: SyntaxFault } {
  const parsed = parseDocument(bytes);
  if ("document" in parsed) return reportFrom(name, parsed.document);
  return parsed.code === "request-invalid" ? { errors: parsed.errors } : { fault: parsed.fault };
}

/** The report `name` in the bytes of a stored file, which was JSON when it was kept. */
function storedContent(name: string, bytes: Uint8Array): Content {
  const content = sentContent(name, bytes);
  return "fault" in content ? { errors: [damaged()] } : content;
}

export class Contents {
  readonly #kept = new Map<string, { readonly content: Content; readonly bytes: number }>();
  #bytes = 0;

  /** The version of the report `name` in `store`, or undefined when the store no longer has it. */
  async read(
    store: UploadStore,
    name: string,
    version: StoredVersion,
    keep = true,
  ): Promise<Content | undefined> {
    const kept = this.#kept.get(version.file);
    if (kept !== undefined) {
      // the newest use last, so the first is the one to let go
      this.#kept.delete(version.file);
      this.#kept.set(version.file, kept);
      return withVersion(kept.content, version);
    }
    let bytes: Uint8Array | undefined;
    try {
      bytes = await store.content(name, version);
    } catch (error) {
      // not kept: somebody may put the file back
      if (error instanceof ReportDamaged) return { errors: [damaged()] };
      throw error;
    }
    if (bytes === undefined) return undefined;
    const content = storedContent(name, bytes);
    if (keep) this.#keep(version.file, content, bytes.byteLength);
    return withVersion(content, version);
  }

  #keep(file: string, content: Content, bytes: number): void {
    // two requests at once may have read the same file
    if (this.#kept.has(file)) return;
    this.#kept.set(file, { content, bytes });
    this.#bytes += bytes;
    for (const [oldest, { bytes: freed }] of this.#kept) {
      if (this.#bytes <= KEPT_BYTES) break;
      this.#kept.delete(oldest);
      this.#bytes -= freed;
    }
  }
}

/** `content` with its number: a version taken over again shares the file of the old one. */
const withVersion = (content: Content, { version }: StoredVersion): Content =>
  "errors" in content ? content : Object.freeze({ ...content, version });
