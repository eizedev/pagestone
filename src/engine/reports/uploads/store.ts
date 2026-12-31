// The store of the reports people upload (docs/concepts/uploaded-reports.md#the-folder): files in a folder of the
// operator's, which several servers may share. It knows no rights: who may see or change a report is
// decided by its caller.
//
//   uploaded-reports/
//     r~monitoring~sla-report~/   one folder for each name (names.ts)
//       000012.json               a state: whose, private or shared, its versions (state.ts)
//       c-<random>.json           the content of a version, byte for byte as it was uploaded
//     tmp/                        files on their way to their name
//
// The newest state counts. A change writes its content first, then the state after the one it was
// made from, under the next number, which only one writer can get (disk.ts). So a change is there
// whole or not at all, and of two at the same time the second gets a ReportConflict. A change is
// confirmed once it is on the disk. Nothing is ever overwritten; what no longer counts is removed
// after the change, or by sweep.ts when a server stopped before.
import { access, chmod, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { overviewOf, Shared } from "./overview.ts";
import { inTurns } from "./turns.ts";
import {
  discard,
  isMissing,
  makeFolder,
  nameOnce,
  syncFolder,
  volumeProblem,
  writeSynced,
} from "./disk.ts";
import { folderOf, nameOfFolder } from "./names.ts";
import {
  checksum,
  decodeState,
  encodeState,
  unusedName,
  type NewContent,
  type ReportState,
  type StateRecord,
  type StoredVersion,
} from "./state.ts";
import { contentBytes, inUse, Usage, type StoreLimits, type Taken } from "./usage.ts";

/** What the store has under a name. */
export interface Found {
  readonly name: string;
  /** The number of the newest state, 0 for none, and its id, "" when it is damaged. */
  readonly number: number;
  readonly id: string;
  /** When the newest state was written, as ISO 8601; "" when it is damaged. */
  readonly at: string;
  /**
   * The report, in the trash or not; undefined when the name is free, or when the report is damaged
   * and nobody can tell whose it is (`unread`). Of one whose newest state is damaged, the last that
   * can be read, as private: it may have been made private since.
   */
  readonly report?: ReportState;
  /** Only for a damaged newest state: how many states since the one in `report` cannot be read. */
  readonly unread?: number;
  /** Only in a list: why the report could not be read at all, if not for its content. */
  readonly error?: unknown;
}

/**
 * Somebody else changed the report since it was found. Nothing was changed, unless this server was
 * so slow that several changes after its own came in between: then nobody can tell.
 */
export class ReportConflict extends Error {
  constructor() {
    super("The report was changed meanwhile.");
    this.name = "ReportConflict";
  }
}

/** The content of a version is missing or not what was uploaded. */
export class ReportDamaged extends Error {
  constructor() {
    super("The stored content of the report is damaged.");
    this.name = "ReportDamaged";
  }
}

/** The older states a report keeps, to know its owner when the newest is damaged. */
const OLDER_STATES = 4;
const KEPT_STATES = OLDER_STATES + 1;

/** The folder of the store: a name an operator would not give the folder of reports.dir beside it. */
const FOLDER = "uploaded-reports";

const STATE = /^(\d{6,15})\.json$/;

/** How often a report is read again whose newest state went away meanwhile. */
const READS = 20;

/** The file of the state `number`. */
export const stateFile = (number: number): string => `${String(number).padStart(6, "0")}.json`;

/** The numbers of the states among the names of a report's folder, the newest first. */
export const stateNumbers = (names: readonly string[]): number[] =>
  names
    .flatMap((name) => STATE.exec(name)?.[1] ?? [])
    .map(Number)
    .sort((a, b) => b - a);

/** The names in `folder`, none when it does not exist. */
export async function namesOf(folder: string): Promise<string[]> {
  try {
    return await readdir(folder);
  } catch (error) {
    if (isMissing(error)) return [];
    throw error;
  }
}

/** What a list has of a report that could not be read. */
const unreadable = (name: string, error: unknown): Found => ({
  name,
  number: 0,
  id: "",
  at: "",
  unread: 1,
  error,
});

/** The number of the newest version. */
const newestOf = (report: ReportState | undefined): number | undefined =>
  report?.versions.at(-1)?.version;

export class UploadStore {
  readonly #root: string;
  readonly #usage: Usage;
  readonly #overview = new Shared(() => this.#readAll());

  private constructor(root: string, limits: StoreLimits) {
    this.#root = root;
    this.#usage = new Usage(limits, () => this.#taken());
  }

  /**
   * The store in the folder FOLDER of `dir`, created for the server's user only. `dir` itself has
   * to exist: it may be the place of a volume that is not there. The mode of a folder that exists is
   * narrowed where it can be: Kubernetes widens it for the group of a volume.
   */
  static async open(dir: string, limits: StoreLimits): Promise<UploadStore> {
    const root = join(dir, FOLDER);
    try {
      await makeFolder(root);
      await makeFolder(join(root, "tmp"));
      await chmod(root, 0o700);
    } catch (error) {
      // a stored folder on a volume that is read-only by now: its reports still print
      await access(root).catch(() => {
        throw error;
      });
    }
    return new UploadStore(root, limits);
  }

  /** The folder of the report `name`. */
  folder(name: string): string {
    return join(this.#root, folderOf(name));
  }

  /** The folder for files on their way to their name. */
  get passage(): string {
    return join(this.#root, "tmp");
  }

  /** Why the folder can take no upload, in words for the operator, or undefined when it can. */
  problem(): Promise<string | undefined> {
    return volumeProblem(this.passage);
  }

  /** Every name that has a folder, sorted. */
  async names(): Promise<string[]> {
    const folders = await readdir(this.#root);
    return folders.flatMap((folder) => nameOfFolder(folder) ?? []).sort();
  }

  /** What the store has under `name` now, read from the disk. */
  async find(name: string): Promise<Found> {
    return (await this.#read(name)).found;
  }

  /**
   * What the store has under `name`, with the room of its states: of as many as
   * it keeps, each as large as the newest, so sharing and deleting pass no limit later.
   */
  async #read(name: string): Promise<{ readonly found: Found; readonly states: number }> {
    const folder = this.folder(name);
    for (let read = 0; read < READS; read += 1) {
      const numbers = stateNumbers(await namesOf(folder));
      const [number] = numbers;
      if (number === undefined) {
        // a volume that is gone has no reports either, and says nothing about their names
        await access(this.#root);
        return { found: { name, number: 0, id: "", at: "" }, states: 0 };
      }
      try {
        const text = await readFile(join(folder, stateFile(number)), "utf8");
        const states = Buffer.byteLength(text) * KEPT_STATES;
        const newest = decodeState(text);
        if (newest === undefined) return { found: await this.#lastReadable(name, numbers), states };
        const { id, at, report } = newest;
        const { unread } = report ?? {};
        const found = {
          name,
          number,
          id,
          at,
          ...(report && { report }),
          ...(unread !== undefined && { unread }),
        };
        return { found, states };
      } catch (error) {
        // removed since the folder was read, as a newer one took its place: look again
        if (!isMissing(error)) throw error;
      }
    }
    throw new Error(`The newest state of the report ${name} is listed, but cannot be opened.`);
  }

  /** The report `name` whose newest state is damaged, as far as an older one tells. */
  async #lastReadable(name: string, [number = 0, ...older]: readonly number[]): Promise<Found> {
    const damaged = { name, number, id: "", at: "" };
    for (const each of older) {
      const state = await this.#state(this.folder(name), each);
      if (state === undefined) continue;
      // removed for good: what is damaged is a new report, and the old one stays gone
      if (state.report === undefined) break;
      const { unread = 0 } = state.report;
      // who saw it as shared may not see it any more
      return {
        ...damaged,
        report: { ...state.report, shared: false },
        unread: number - each + unread,
      };
    }
    return { ...damaged, unread: number };
  }

  /** The state `number` in `folder`, or undefined when it is damaged. */
  async #state(folder: string, number: number): Promise<StateRecord | undefined> {
    return decodeState(await readFile(join(folder, stateFile(number)), "utf8"));
  }

  /**
   * What the store has under every name in use, sorted by name, for a list: of each report only its
   * newest version, and `listed` only while there is room (overview.ts). A change starts from find().
   */
  all(): Promise<readonly Found[]> {
    return this.#overview.get();
  }

  async #readAll(): Promise<readonly Found[]> {
    const all = await overviewOf(await this.names(), (name) =>
      // one report that cannot be read now hides no other
      this.find(name).catch((error: unknown) => unreadable(name, error)),
    );
    return all.filter(inUse);
  }

  /** What each name takes of the room. */
  async #taken(): Promise<Taken[]> {
    return inTurns(await this.names(), async (name) => {
      const { found, states } = await this.#read(name).catch((error: unknown) => ({
        found: unreadable(name, error),
        states: 0,
      }));
      return { inUse: inUse(found), bytes: contentBytes(found) + states };
    });
  }

  /**
   * The content of a version of the report `name`, or undefined when the store no longer has the
   * version. Throws a ReportDamaged for a content that is not what was uploaded.
   */
  async content(
    name: string,
    { version, file, sha256 }: StoredVersion,
  ): Promise<Uint8Array | undefined> {
    try {
      const body = await readFile(join(this.folder(name), file));
      if (checksum(body) === sha256) return body;
    } catch (error) {
      if (!isMissing(error)) throw error;
      const { report } = await this.find(name);
      const kept = report?.versions.some((each) => each.version === version && each.file === file);
      if (kept !== true) return undefined;
    }
    throw new ReportDamaged();
  }

  /**
   * Keeps `next` as what follows `found`, with the `content` its newest version names if that is
   * new; or, without `next`, removes the report for good, which frees its name but for one small state. Settles once it is on
   * the disk. Throws a ReportConflict when somebody changed the report since it was found, a
   * StoreFull when the new content has no room, or the file system's error. An error after the state
   * was written leaves the change in place, unconfirmed.
   */
  async commit(found: Found, next: ReportState | undefined, content?: NewContent): Promise<Found> {
    const folder = this.folder(found.name);
    const number = found.number + 1;
    const at = new Date().toISOString();
    const state = { id: unusedName(), after: found.id, at, ...(next && { report: next }) };
    const part = join(this.passage, `${state.id}.part`);
    const text = encodeState(state);
    // a new version may bring larger states than the ones counted; no other change is ever refused, as
    // it may be what makes room
    const before = found.report ? Buffer.byteLength(JSON.stringify(found.report)) : 0;
    const growth = Math.max(0, Buffer.byteLength(text) - before) * KEPT_STATES;
    const isVersion = next !== undefined && newestOf(next) !== newestOf(found.report);
    const release =
      isVersion && (await this.#usage.take((content?.bytes ?? 0) + growth, !inUse(found)));
    const undo = async () => {
      if (release !== false) release();
      if (content !== undefined) await discard(join(folder, content.file));
      await discard(part);
    };
    try {
      await this.#prepare(folder, found, content);
      await writeSynced(part, text);
    } catch (error) {
      await undo();
      throw error;
    }
    // an error here may leave the state in place, so its content stays, for the sweep if need be
    if (!(await nameOnce(part, join(folder, stateFile(number)), text))) {
      await undo();
      throw new ReportConflict();
    }
    await discard(part);
    if (await this.#overtaken(folder, number, state.id)) {
      // its content stays for the sweep: this server cannot know that no state names it
      await discard(join(folder, stateFile(number)));
      throw new ReportConflict();
    }
    await syncFolder(folder);
    await this.#tidy(found, next, number);
    return { name: found.name, number, id: state.id, at, ...(next && { report: next }) };
  }

  /** Makes the folder of a new name, and puts the new content there. */
  async #prepare(folder: string, { number }: Found, content?: NewContent): Promise<void> {
    if (number === 0) {
      // never the folder above it, which would hide that the volume is gone
      await makeFolder(folder);
    }
    if (content === undefined) return;
    await writeSynced(join(folder, content.file), content.body);
    // before the state that names it, so no crash leaves a state without its content
    await syncFolder(folder);
  }

  /**
   * Whether the state `number` just written was late: its number was free only because others had
   * gone on from it and removed theirs. Then the state after it is missing or follows another one.
   * A late state is never the newest, as the numbers of a name never begin again (sweep.ts): it
   * changes nothing, also when this server stops before it removes it.
   */
  async #overtaken(folder: string, number: number, id: string): Promise<boolean> {
    const [newest = number] = stateNumbers(await namesOf(folder));
    if (newest === number) return false;
    try {
      const after = await this.#state(folder, number + 1);
      return after !== undefined && after.after !== id;
    } catch (error) {
      if (isMissing(error)) return true;
      throw error;
    }
  }

  /** Removes what `next`, the state `number`, no longer needs; what fails is left to the sweep. */
  async #tidy(found: Found, next: ReportState | undefined, number: number): Promise<void> {
    const folder = this.folder(found.name);
    const needed = new Set(next?.versions.map(({ file }) => file));
    const dropped = new Map(
      (found.report?.versions ?? [])
        .filter(({ file }) => !needed.has(file))
        .map(({ file, bytes }) => [file, bytes]),
    );
    for (const bytes of dropped.values()) this.#usage.free(bytes);
    if (next === undefined && inUse(found)) this.#usage.freeName();
    const names = await namesOf(folder).catch(() => []);
    // a report removed for good leaves no name of its owner behind
    const keep = next === undefined ? 0 : OLDER_STATES;
    const states = stateNumbers(names).filter((each) => each < number - keep);
    for (const each of states.reverse()) await discard(join(folder, stateFile(each)));
    for (const file of dropped.keys()) await discard(join(folder, file));
  }
}
