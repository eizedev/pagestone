// Where jobs, their requests and their PDFs are kept (#32). JobStore is the interface a later
// storage connector implements (#54); FolderStore, the one the server starts with, keeps the jobs
// in memory, and each waiting job's request and each PDF as a file in a folder of its own, so 20
// waiting requests take no memory (#315). Nothing outlives the process: the server empties the
// folder at its start and its stop, as the jobs of another process are gone anyway, and their
// owners could not be checked. Without jobs.dir each process makes a folder of its own, so two
// servers on one machine never empty each other's, and removes the folders of servers that were
// killed (engine/util/process-folders.ts). The store knows no owners and no limits: jobs.ts checks
// both.
import { createReadStream } from "node:fs";
import { chmod, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { JobState, RenderRequest, RenderWarning } from "../../engine/index.ts";
import {
  createProcessFolder,
  removeFolder,
  removeLeftFolders,
} from "../../engine/util/process-folders.ts";
import type { Sent } from "../body.ts";
import type { Problem } from "../problem.ts";

/** Where a job is: waiting for a place, rendering, or finished in one of three ways (JOB_STATES). */
export type { JobState };

/**
 * Where a job's webhook is (#36): waiting to be sent, delivered, failed for good, or skipped,
 * as a cancelled job sends none.
 */
type WebhookState = "pending" | "delivered" | "failed" | "skipped";

/** The webhook of a job: where it goes, and how its delivery went. */
export interface JobWebhook {
  /** The address the caller gave; only the server reads it. */
  readonly url: string;
  /** What a receiver verifies the signature with (webhooks/keys.ts). */
  readonly endpointId: string;
  readonly state: WebhookState;
  /** The attempts made so far. */
  readonly attempts: number;
  /** Why the last attempt did not deliver it, in words; never the receiver's answer. */
  readonly reason?: string;
}

/** A job as the store keeps it. Times are milliseconds since the epoch. */
export interface JobRecord {
  /** 128 random bits, base64url: not to be guessed from another job's id. */
  readonly id: string;
  /** Who started it; only they see it. */
  readonly owner: string;
  readonly state: JobState;
  readonly createdAt: number;
  readonly startedAt?: number;
  readonly finishedAt?: number;
  /** When a finished job and its PDF are removed. */
  readonly expiresAt?: number;
  /** The bytes of the PDF of a job that succeeded. */
  readonly bytes?: number;
  /** The warnings of the report of a job that succeeded, when it has any. */
  readonly warnings?: readonly RenderWarning[];
  /** Why a job failed: the problem /v1/render would have answered with. */
  readonly problem?: Problem;
  /**
   * The system's error code, such as ENOSPC or EACCES, of a job whose PDF jobs.dir did not take:
   * for the operator's log only, never for its caller.
   */
  readonly systemError?: string;
  /**
   * A PDF of the MCP tool render_report, kept for its download link only: counted against
   * jobs.maxLinkedPerOwner, not jobs.maxPerOwner, and kept for the link's hour.
   */
  readonly linked?: true;
  /** The webhook the caller gave, if any. */
  readonly webhook?: JobWebhook;
  /** The report on the server its request named: for the log only. */
  readonly report?: string;
}

/** The PDF of a job, to be sent as it is read. */
export interface StoredResult {
  readonly stream: Readable;
  readonly bytes: number;
}

/** What a job's record may change after it was created: never its id, owner or creation time. */
export type JobChange = Partial<Omit<JobRecord, "id" | "owner" | "createdAt">>;

/** A job's request as the store keeps it: its settings are the server's, which stay in memory. */
export type StoredRequest = Omit<Sent, "settings">;

/** What keeps jobs and their PDFs. Every method may be slow, as a store may be remote. */
export interface JobStore {
  /** Adds a job, or replaces the one with its id. */
  put(record: JobRecord): Promise<void>;
  /**
   * Changes the job `id` by `change` in one step, so two changes never undo each other and none
   * brings back a job removed meanwhile; undefined when there is no such job.
   */
  update(id: string, change: JobChange): Promise<JobRecord | undefined>;
  get(id: string): Promise<JobRecord | undefined>;
  /** Every job, for the limits and the removal of expired ones. */
  all(): Promise<readonly JobRecord[]>;
  /** Keeps the request of a job until it renders. */
  putRequest(id: string, sent: StoredRequest): Promise<void>;
  /** The request of a job, removed from the store; undefined when there is none. */
  takeRequest(id: string): Promise<StoredRequest | undefined>;
  /** Keeps the PDF of a job; it is never served half written. */
  putResult(id: string, pdf: Uint8Array): Promise<void>;
  /** The PDF of a job, or undefined when there is none. */
  result(id: string): Promise<StoredResult | undefined>;
  /** Removes a job, its request and its PDF. */
  remove(id: string): Promise<void>;
  /** Removes every job and every PDF, at the stop of the server. */
  close(): Promise<void>;
}

/** A folder of jobs.dir that others than its owner may enter. */
export class FolderError extends Error {
  constructor() {
    super("The folder may be entered by others than its owner; give it mode 0700.");
    this.name = "FolderError";
  }
}

/**
 * A job's file: its id, and .pdf for its PDF or .request for its request; a file being written
 * ends in .part. Nothing else is touched.
 */
const FILE = /^[A-Za-z0-9_-]{22}\.(pdf|request)(\.part)?$/;

/** Jobs in memory, their PDFs as files in one folder, readable only by the server's user. */
export class FolderStore implements JobStore {
  /** The folder of the PDFs. */
  readonly dir: string;
  /** Whether the store made its folder itself, under the system's temporary folder. */
  readonly #own: boolean;
  readonly #records = new Map<string, JobRecord>();
  /** Whether claim() took the folder; until then the store removes no file of it. */
  #claimed = false;

  private constructor(dir: string, own: boolean) {
    this.dir = dir;
    this.#own = own;
  }

  /**
   * The store in `dir`, created with mode 0700 if it does not exist. A folder that exists keeps its
   * mode, as it may be shared with more than the server: one others may enter is refused, since a
   * listing of it would show the job ids. Without `dir`, a new folder under the system's temporary
   * folder, removed at the stop. Throws the file system's error, or a FolderError.
   */
  static async open(dir?: string): Promise<FolderStore> {
    if (dir === undefined) {
      // the folders of servers that were killed hold their PDFs and waiting requests
      await removeLeftFolders("report-jobs");
      return new FolderStore(await createProcessFolder("report-jobs"), true);
    }
    const made = await mkdir(dir, { recursive: true, mode: 0o700 });
    // the mode a umask may have narrowed or widened, on the folder it made only
    if (made !== undefined) await chmod(dir, 0o700);
    const { mode } = await stat(dir);
    if (process.platform !== "win32" && (mode & 0o077) !== 0) throw new FolderError();
    return new FolderStore(dir, false);
  }

  /**
   * Takes the folder for this server: removes the job files an earlier process left, and lets
   * close() remove them at the stop. Other files stay, as an operator may point jobs.dir at a
   * volume. Called once the server listens, so a second server on the same folder that cannot
   * listen never removes the PDFs of the one that does.
   */
  async claim(): Promise<void> {
    this.#claimed = true;
    // the files only: a job created since the server listens keeps its record
    if (!this.#own) await this.#removeFiles();
  }

  #file(id: string, kind: "pdf" | "request" = "pdf"): string {
    return join(this.dir, `${id}.${kind}`);
  }

  /**
   * Writes `bytes` to the file of `id`, renamed into place once whole, readable by the server's
   * user only. A write that fails removes what it wrote at once, as on a full disk that part holds
   * room that no limit counts.
   */
  async #write(id: string, kind: "pdf" | "request", bytes: Uint8Array | readonly Uint8Array[]) {
    const part = `${this.#file(id, kind)}.part`;
    try {
      await writeFile(part, bytes, { mode: 0o600 });
      await rename(part, this.#file(id, kind));
    } catch (error) {
      await rm(part, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  putRequest(id: string, sent: StoredRequest): Promise<void> {
    return this.#write(id, "request", requestFile(sent));
  }

  async takeRequest(id: string): Promise<StoredRequest | undefined> {
    let file: Buffer;
    try {
      file = await readFile(this.#file(id, "request"));
    } catch {
      return undefined;
    }
    await rm(this.#file(id, "request"), { force: true });
    return sentOf(file);
  }

  put(record: JobRecord): Promise<void> {
    this.#records.set(record.id, record);
    return Promise.resolve();
  }

  get(id: string): Promise<JobRecord | undefined> {
    return Promise.resolve(this.#records.get(id));
  }

  update(id: string, change: JobChange): Promise<JobRecord | undefined> {
    const record = this.#records.get(id);
    if (record === undefined) return Promise.resolve(undefined);
    const updated = { ...record, ...change, id };
    this.#records.set(id, updated);
    return Promise.resolve(updated);
  }

  all(): Promise<readonly JobRecord[]> {
    return Promise.resolve([...this.#records.values()]);
  }

  putResult(id: string, pdf: Uint8Array): Promise<void> {
    return this.#write(id, "pdf", pdf);
  }

  async result(id: string): Promise<StoredResult | undefined> {
    try {
      const { size } = await stat(this.#file(id));
      return { stream: createReadStream(this.#file(id)), bytes: size };
    } catch {
      return undefined;
    }
  }

  async remove(id: string): Promise<void> {
    this.#records.delete(id);
    for (const kind of ["pdf", "request"] as const) {
      await rm(this.#file(id, kind), { force: true });
      await rm(`${this.#file(id, kind)}.part`, { force: true });
    }
  }

  async close(): Promise<void> {
    if (this.#own) {
      this.#records.clear();
      await removeFolder(this.dir);
    } else if (this.#claimed) {
      await this.#clear();
    }
  }

  async #clear(): Promise<void> {
    this.#records.clear();
    await this.#removeFiles();
  }

  /** Removes every job file in the folder, and nothing else. */
  async #removeFiles(): Promise<void> {
    const names = await readdir(this.dir);
    await Promise.all(
      names
        .filter((name) => FILE.test(name))
        .map((name) => rm(join(this.dir, name), { force: true })),
    );
  }
}

/**
 * A request as a file: a line of JSON with the request, the report on the server it named and the name and size of each part, then
 * the parts' bytes. JSON.stringify writes no line break, so the first one ends the line.
 */
function requestFile({ request, contents, report }: StoredRequest): Uint8Array[] {
  const parts = [...contents].map(([name, bytes]) => [name, bytes.byteLength] as const);
  const head = Buffer.from(`${JSON.stringify({ request, parts, report })}\n`);
  return [head, ...contents.values()];
}

/** The request a file of requestFile holds. */
function sentOf(file: Buffer): StoredRequest {
  const end = file.indexOf(0x0a);
  if (end < 0) throw new Error("A job's request file has no head.");
  const { request, parts, report } = JSON.parse(file.subarray(0, end).toString()) as {
    request: RenderRequest;
    parts: [string, number][];
    report?: string;
  };
  const contents = new Map<string, Uint8Array>();
  let at = end + 1;
  for (const [name, bytes] of parts) {
    contents.set(name, file.subarray(at, at + bytes));
    at += bytes;
  }
  if (at !== file.length) throw new Error("A job's request file does not hold the parts it names.");
  return { request, contents, ...(report === undefined ? {} : { report }) };
}
