// The uploaded reports of a running server: its store with whether it can be used now, and how a
// report is found and changed in it. Who may do it is decided above (changes.ts, with access.ts).
import { stat } from "node:fs/promises";
import {
  errorsOf,
  ReportConflict,
  ReportDamaged,
  UploadStore,
  type Found,
  type NewContent,
  type InvalidReport,
  type ReportState,
  type SchemaError,
  type Settings,
  type StoredVersion,
} from "../../engine/index.ts";
import { Contents, damaged, type Content } from "./contents.ts";
import {
  changedMeanwhile,
  readProblem,
  unavailable,
  uploadsOff,
  writeProblem,
} from "./problems.ts";

/** What a change makes of the report it found: its next state, and the content that is new in it. */
export interface Change {
  /** Without one, the report is removed for good. */
  readonly next: ReportState | undefined;
  readonly content?: NewContent;
  /** The newest version as a report, where the change read it. */
  readonly report?: Content;
}

/** How often a change is tried again when somebody else changed the report at the same moment. */
const TRIES = 5;

export class Uploaded {
  readonly settings: Settings["reports"];
  readonly #dir: string;
  readonly #contents = new Contents();
  /** What the newest version of each report was when the server last read it, without its content. */
  readonly #seen = new Map<
    string,
    Pick<InvalidReport, "description"> & { readonly file: string }
  >();
  #store: UploadStore | undefined;
  /** Why the server takes no change now, as the log says it; undefined when it does. */
  #trouble: string | undefined = "It is not open yet.";

  constructor({ storage, reports }: Settings) {
    this.settings = reports;
    this.#dir = storage.dir;
  }

  /** Called when the store could not be read, for the log to say why. */
  onTrouble: () => void = () => undefined;

  /** Whether the operator switched uploads off: what is there is read only. */
  get off(): boolean {
    return this.settings.uploads === "off";
  }

  /** Refuses a change while uploads are off. */
  assertOn(): void {
    if (this.off) throw uploadsOff();
  }

  /** The store, to read from; a problem while it cannot be. */
  get store(): UploadStore {
    if (this.#store === undefined) {
      throw unavailable("The server cannot use its folder of uploaded reports now.");
    }
    return this.#store;
  }

  /**
   * Looks whether the folder can be used and written to, and opens it if it was not open yet; returns
   * why it cannot take a change, in words for the operator, or undefined.
   */
  async look(): Promise<string | undefined> {
    this.#trouble = await this.#look();
    return this.#trouble;
  }

  async #look(): Promise<string | undefined> {
    try {
      await stat(this.#dir);
      const { maxStoredBytes: bytes, maxStored: reports } = this.settings;
      this.#store ??= await UploadStore.open(this.#dir, { bytes, reports });
      return await this.#store.problem();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "an error";
      return code === "ENOENT" ? "It does not exist." : `It cannot be opened: ${code}.`;
    }
  }

  /** What the store has under `name` now. */
  async find(name: string): Promise<Found> {
    const { store } = this;
    return store.find(name).catch((error: unknown) => this.#fail(error));
  }

  /** What the store has under every name in use, as UploadStore.all keeps it. */
  async all(): Promise<readonly Found[]> {
    const { store } = this;
    return store.all().catch((error: unknown) => this.#fail(error));
  }

  /** A version of the report `name` as a report to print, or undefined when it is gone. */
  async content(name: string, version: StoredVersion, keep = true): Promise<Content | undefined> {
    const { store } = this;
    return this.#contents
      .read(store, name, version, keep)
      .catch((error: unknown) => this.#fail(error));
  }

  /** Notes what the newest version of the report `name` is, for problemsOf(). */
  saw(name: string, { file }: StoredVersion, content: Content): void {
    const { template } = content.description ?? {};
    const description = template === undefined ? {} : { template };
    this.#seen.set(name, {
      file,
      description,
      ...("errors" in content && { errors: content.errors }),
    });
  }

  /** Drops that note of a report removed for good. */
  forget(name: string): void {
    this.#seen.delete(name);
  }

  /**
   * Why the report of `found` cannot print with `templates`, without reading its file: as far as the
   * server knows from its round after the start, from an upload or from a print.
   */
  problemsOf(
    { name, report, unread }: Found,
    templates: Settings["templates"],
  ): readonly SchemaError[] {
    const newest = report?.versions.at(-1);
    if (unread !== undefined || newest === undefined) return [damaged()];
    const seen = this.#seen.get(name);
    return seen?.file === newest.file ? errorsOf(seen, templates) : [];
  }

  /** The file of a version, byte for byte; undefined when it is gone. */
  async file(name: string, version: StoredVersion): Promise<Uint8Array | "damaged" | undefined> {
    const { store } = this;
    return store.content(name, version).catch((error: unknown) => {
      if (error instanceof ReportDamaged) return "damaged" as const;
      return this.#fail(error);
    });
  }

  #fail(error: unknown): never {
    this.onTrouble();
    throw readProblem(error);
  }

  /**
   * Keeps what `change` makes of the report `name` as it is now, once it is on the disk. `change` runs
   * again from the start, its checks included, when somebody else was faster.
   */
  async change(name: string, change: (found: Found) => Promise<Change> | Change): Promise<Found> {
    this.assertOn();
    const { store } = this;
    for (let tried = 0; tried < TRIES; tried += 1) {
      const found = await this.find(name);
      const { next, content, report } = await change(found);
      // after the checks: whoever may not do it learns that, not the state of the folder
      if (this.#trouble !== undefined) {
        throw unavailable("The server cannot keep changes to its uploaded reports now.");
      }
      try {
        const kept = await store.commit(found, next, content);
        const newest = next?.versions.at(-1);
        if (newest === undefined) this.forget(name);
        else if (report !== undefined) this.saw(name, newest, report);
        return kept;
      } catch (error) {
        if (!(error instanceof ReportConflict)) throw writeProblem(error);
      }
    }
    throw changedMeanwhile();
  }
}
