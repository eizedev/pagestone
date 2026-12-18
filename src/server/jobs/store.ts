// Where jobs and their PDFs are kept (#32). JobStore is the interface a later storage connector
// implements (#54); FolderStore, the one the server starts with, keeps the jobs in memory and each
// PDF as a file in a folder of its own. Nothing outlives the process: the server empties the
// folder at its start and its stop, as the jobs of another process are gone anyway, and their
// owners could not be checked. Without jobs.dir each process makes a folder of its own, so two
// servers on one machine never empty each other's. The store knows no owners and no limits:
// jobs.ts checks both.
import { createReadStream } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable } from "node:stream";
import type { Problem } from "../problem.ts";

/** Where a job is: waiting for a place, rendering, or finished in one of three ways. */
export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelled";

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
  /** Why a job failed: the problem /v1/render would have answered with. */
  readonly problem?: Problem;
  /** The webhook the caller gave, if any. */
  readonly webhook?: JobWebhook;
}

/** The PDF of a job, to be sent as it is read. */
export interface StoredResult {
  readonly stream: Readable;
  readonly bytes: number;
}

/** What keeps jobs and their PDFs. Every method may be slow, as a store may be remote. */
export interface JobStore {
  /** Adds a job, or replaces the one with its id. */
  put(record: JobRecord): Promise<void>;
  get(id: string): Promise<JobRecord | undefined>;
  /** Every job, for the limits and the removal of expired ones. */
  all(): Promise<readonly JobRecord[]>;
  /** Keeps the PDF of a job; it is never served half written. */
  putResult(id: string, pdf: Uint8Array): Promise<void>;
  /** The PDF of a job, or undefined when there is none. */
  result(id: string): Promise<StoredResult | undefined>;
  /** Removes a job and its PDF. */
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

/** A job's file: its id and .pdf; a file being written ends in .part. Nothing else is touched. */
const FILE = /^[A-Za-z0-9_-]{22}\.pdf(\.part)?$/;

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
      // mkdtemp makes the folder with mode 0700
      return new FolderStore(await mkdtemp(join(tmpdir(), "report-jobs-")), true);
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

  #file(id: string): string {
    return join(this.dir, `${id}.pdf`);
  }

  put(record: JobRecord): Promise<void> {
    this.#records.set(record.id, record);
    return Promise.resolve();
  }

  get(id: string): Promise<JobRecord | undefined> {
    return Promise.resolve(this.#records.get(id));
  }

  all(): Promise<readonly JobRecord[]> {
    return Promise.resolve([...this.#records.values()]);
  }

  async putResult(id: string, pdf: Uint8Array): Promise<void> {
    const part = `${this.#file(id)}.part`;
    await writeFile(part, pdf, { mode: 0o600 });
    await rename(part, this.#file(id));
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
    await rm(this.#file(id), { force: true });
    await rm(`${this.#file(id)}.part`, { force: true });
  }

  async close(): Promise<void> {
    if (this.#own) {
      this.#records.clear();
      await rm(this.dir, { recursive: true, force: true });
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
