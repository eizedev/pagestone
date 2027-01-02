// What a server does with its uploaded reports beside its requests, and what its log says of it: it
// opens their folder and tries what its volume can do, at the start and every hour, empties the trash,
// checks once in the background that every report still prints, and names those whose name the
// operator's folder has too. The log is the operator's: it names a report, never what is in it.
import { constants, access, mkdir, stat, statfs } from "node:fs/promises";
import { scopesOf, sweep, type Found, type Grant, type Settings } from "../../engine/index.ts";
import type { Folders } from "../folders.ts";
import type { Level, Log } from "../log.ts";
import { systemErrorOf } from "../problem.ts";
import { ownerLabel } from "./access.ts";
import { inFolder } from "./reports.ts";
import type { Uploaded } from "./uploaded.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Whether a token or an issuer of `auth` lets anyone do more to reports than print them. */
function grantsUploads({ tokens, issuers }: Settings["auth"]): boolean {
  const grants: readonly Grant[] = [
    ...(tokens ?? []).flatMap(({ scopes }) => scopes),
    ...(issuers ?? []).flatMap(({ scopes }) => Object.values(scopes.map).flat()),
  ];
  return [...scopesOf(grants)].some((scope) => scope.startsWith("reports:"));
}

/**
 * Says why a server takes no uploads at all, where its settings look as if someone wanted them: a
 * right without a folder is worth a warning, a folder without sign-in or rights may be for
 * the last good state only (last-good.ts).
 */
export function sayUploadsOff(
  log: Log,
  { storage, auth, reports }: Settings,
  signIn: boolean,
): void {
  const granted = grantsUploads(auth);
  const say = (level: Level, why: string) => {
    log.write(level, "uploads_off", `Nobody can upload reports: ${why}`, {}, level === "warn");
  };
  if (reports.uploads === "off") {
    if (storage.dir !== "") say("info", "reports.uploads is off.");
  } else if (storage.dir === "") {
    if (granted) say("warn", "a token or group may, but storage.dir names no folder to keep them.");
  } else if (!signIn) {
    say("info", "the server has no sign-in, so it could not tell whose a report is.");
  } else if (!granted) {
    say("info", "no token or group has the right to, such as user or manager.");
  }
}

/** The magic number of tmpfs, a folder in memory (statfs(2)). */
const TMPFS = 0x01021994;

/** Files a container runtime puts into every container. */
const CONTAINER_MARKS = ["/.dockerenv", "/run/.containerenv"];

/** Whether the folder `dir` goes with the container the server runs in. */
async function isVolatile(dir: string): Promise<boolean> {
  if (process.platform !== "linux") return false;
  try {
    const marks = CONTAINER_MARKS.map((path) => access(path, constants.F_OK));
    const inContainer =
      process.env.KUBERNETES_SERVICE_HOST !== undefined ||
      (await Promise.allSettled(marks)).some(({ status }) => status === "fulfilled");
    if (!inContainer) return false;
    const [folder, root, { type }] = await Promise.all([stat(dir), stat("/"), statfs(dir)]);
    return folder.dev === root.dev || type === TMPFS;
  } catch {
    // only a warning hangs on it
    return false;
  }
}

/** What went wrong, for the log: the system's code where it has one. */
const whyOf = (error: unknown): string =>
  systemErrorOf(error) ?? (error instanceof Error ? error.message : "an error");

export class ReportWatch {
  readonly #uploaded: Uploaded;
  readonly #folders: Folders;
  readonly #log: Log;
  readonly #dir: string;
  /** Whether anyone has rights that need the folder: else trouble with it stops nothing. */
  readonly #wanted: boolean;
  /** The trouble the log last named, and the names in both places it named. */
  #trouble: string | undefined;
  #conflicts: ReadonlySet<string> = new Set();
  #timer: NodeJS.Timeout | undefined;
  /** The work that runs now, one after the other. */
  #work: Promise<void> = Promise.resolve();
  #closed = false;

  constructor(uploaded: Uploaded, folders: Folders, log: Log) {
    this.#uploaded = uploaded;
    this.#folders = folders;
    this.#log = log;
    const { storage, auth } = folders.settings;
    this.#dir = storage.dir;
    this.#wanted = grantsUploads(auth);
  }

  /** Opens the folder, and goes on in the background. */
  async start(): Promise<void> {
    await this.#makeFolder();
    await this.#look();
    this.#uploaded.onTrouble = () => {
      this.#queue(() => this.#look());
    };
    this.#folders.onTaken = () => {
      this.#queue(() => this.#sayConflicts());
    };
    this.#queue(() => this.#first());
    this.#next();
  }

  /** Stops, and waits for what runs. */
  async close(): Promise<void> {
    this.#closed = true;
    clearTimeout(this.#timer);
    await this.#work;
  }

  /** Runs `work` after what runs now; an error of it is logged and stops nothing. */
  #queue(work: () => Promise<void>): void {
    this.#work = this.#work.then(async () => {
      if (this.#closed) return;
      try {
        await work();
      } catch (error) {
        const why = whyOf(error);
        const msg = `The server could not look after its uploaded reports: ${why}.`;
        this.#log.write("error", "error", msg, {}, true);
      }
    });
  }

  #next(): void {
    this.#timer = setTimeout(() => {
      this.#queue(() => this.#hourly());
      if (!this.#closed) this.#next();
    }, HOUR_MS).unref();
  }

  /** Makes the folder of storage.dir where it is missing, only at the start and never in silence. */
  async #makeFolder(): Promise<void> {
    // undefined when it was there
    const made = await mkdir(this.#dir, { recursive: true, mode: 0o700 }).catch(() => undefined);
    if (made === undefined || !this.#wanted) return;
    const msg =
      "The folder of storage.dir did not exist, and the server made it. If it should hold reports, stop the server and check whether its volume is mounted.";
    this.#log.write("warn", "storage_made", msg, {}, true);
  }

  /** Tries the folder, and says what is wrong with it once, and when it is fine again. */
  async #look(): Promise<void> {
    const trouble = await this.#uploaded.look();
    if (trouble === this.#trouble) return;
    const had = this.#trouble !== undefined;
    this.#trouble = trouble;
    if (trouble !== undefined) {
      const msg = `The server takes no changes to uploaded reports: the folder of storage.dir cannot keep them. ${trouble} It looks again every hour.`;
      this.#log.write(
        this.#wanted ? "error" : "info",
        "uploads_unavailable",
        msg,
        {},
        this.#wanted,
      );
    } else if (had) {
      const msg = "The folder of storage.dir can keep uploaded reports again.";
      this.#log.write("info", "uploads_available", msg, {}, true);
    }
  }

  /** The first round after the start: how many reports there are, and whether each still prints. */
  async #first(): Promise<void> {
    if (this.#wanted && (await isVolatile(this.#dir))) {
      const msg =
        "The folder of storage.dir goes with this container: uploaded reports are lost when it is replaced. Mount a volume there.";
      this.#log.write("warn", "storage_volatile", msg, {}, true);
    }
    const all = await this.#uploaded.all();
    const trash = all.filter(({ report }) => report?.trashedAt !== undefined).length;
    if (this.#wanted || all.length > 0) {
      const reports = all.length - trash;
      const msg = `Uploaded reports: ${String(reports)}, and ${String(trash)} in the trash.`;
      this.#log.write("info", "uploads_found", msg, { reports, trash }, true);
    }
    await this.#sayConflicts(all);
    for (const found of all) {
      if (this.#closed) return;
      await this.#check(found);
    }
    await this.#sweep();
  }

  async #hourly(): Promise<void> {
    await this.#look();
    await this.#sayConflicts();
    await this.#sweep();
  }

  /** Names the report of `found` in the log when it no longer prints. */
  async #check(found: Found): Promise<void> {
    const { name, report, error } = found;
    if (report?.trashedAt !== undefined) return;
    const problems: string[] = [];
    if (error !== undefined) {
      problems.push(`It cannot be read: ${whyOf(error)}`);
    } else {
      const newest = report?.versions.at(-1);
      const content = newest && (await this.#uploaded.content(name, newest, false));
      if (newest && content) this.#uploaded.saw(name, newest, content);
      const errors = this.#uploaded.problemsOf(found, this.#folders.settings.templates);
      problems.push(
        ...errors.map(({ path, message, hint }) =>
          [path === "" ? "" : `At ${path}:`, message, hint].filter((part) => part !== "").join(" "),
        ),
      );
    }
    const owner = report && ownerLabel(report.owner);
    for (const problem of problems) {
      const msg = `The uploaded report ${name} cannot be used. ${problem}`;
      this.#log.write(
        "error",
        "report_broken",
        msg,
        { report: name, owner, code: "report-broken" },
        true,
      );
    }
  }

  /** Names the uploaded reports whose name the operator's folder has by now too, each once. */
  async #sayConflicts(all?: readonly Found[]): Promise<void> {
    const { settings } = this.#folders;
    const both = (all ?? (await this.#uploaded.all())).filter(
      ({ name, report }) => report?.trashedAt === undefined && inFolder(settings, name),
    );
    for (const { name, report } of both) {
      if (this.#conflicts.has(name)) continue;
      const who = report?.shared === true ? "everyone" : "its owner";
      const msg = `The report ${name} is in the operator's folder and was uploaded too: ${who} gets the uploaded one, until someone with reports:manage deletes it.`;
      const owner = report && ownerLabel(report.owner);
      this.#log.write("warn", "report_in_both", msg, { report: name, owner }, true);
    }
    this.#conflicts = new Set(both.map(({ name }) => name));
  }

  /** Empties the trash of what has been there long enough, unless nobody could bring it back now. */
  async #sweep(): Promise<void> {
    if (this.#uploaded.off || this.#trouble !== undefined) return;
    const trashMs = this.#uploaded.settings.trashDays * DAY_MS;
    const { removed, failed } = await sweep(this.#uploaded.store, trashMs, new Date());
    for (const name of removed) this.#uploaded.forget(name);
    if (removed.length > 0) {
      const msg = `Removed from the trash for good: ${removed.join(", ")}.`;
      this.#log.write("info", "trash_emptied", msg, { removed: removed.join(",") });
    }
    for (const { name, error } of failed) {
      const why = whyOf(error);
      const msg = `The folder of the uploaded report ${name} could not be tidied up: ${why}`;
      this.#log.write("warn", "report_not_tidied", msg, { report: name });
    }
  }
}
