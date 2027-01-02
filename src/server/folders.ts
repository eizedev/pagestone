// Taking over changes in the operator's files while the server runs: templates.dir, reports.dir,
// fonts.dir, the design and the logo (docs/concepts/folders.md). Every folders.reloadMs the server looks at them,
// without reading a file. When two looks in a row see the same, and it is not what the server has
// read, it reads them again: files that are still being copied differ from look to look. What it reads
// becomes new settings. A request keeps the settings it was checked with (Sent, body.ts), so a render
// or a job that began goes on as it began. The log says what was taken over and what was not.
import { isDeepStrictEqual } from "node:util";
import {
  isFolder,
  LastGood,
  lastGoodDir,
  lookAt,
  operatorProblems,
  ownTemplates,
  reloadFolders,
  type Settings,
  type SettingsProblem,
} from "../engine/index.ts";
import type { Log } from "./log.ts";
import { warnBroken } from "./settings.ts";

/** What a change did, each a list of names such as `templates/quarterly` or `reports/monitoring/sla`. */
interface Changes {
  readonly added: readonly string[];
  readonly changed: readonly string[];
  /** Broken before and fine now, with the content that printed all along. */
  readonly corrected: readonly string[];
  readonly removed: readonly string[];
}

/** What the operator's files of `settings` hold, by the names the log gives it. */
function entriesOf({
  templates,
  reports,
  fonts,
  design,
  logo,
}: Settings): ReadonlyMap<string, unknown> {
  return new Map<string, unknown>([
    ...Object.entries(ownTemplates(templates.catalogue ?? {})).map(
      ([name, template]) => [`templates/${name}`, template] as const,
    ),
    ...Object.entries(reports.stored ?? {}).map(
      ([name, report]) => [`reports/${name}`, report] as const,
    ),
    ...Object.entries(fonts.files ?? {}).map(([name, font]) => [`fonts/${name}`, font] as const),
    ...(design.value === undefined ? [] : [["design.file", design.value] as const]),
    ...(logo.value === undefined ? [] : [["branding.logo", logo.value] as const]),
  ]);
}

/** The names of the broken ones, as entriesOf gives them. */
const brokenOf = ({ templates, reports, fonts, design, logo }: Settings): ReadonlySet<string> =>
  new Set([
    ...templates.broken.map(({ name }) => `templates/${name ?? ""}`),
    ...reports.broken.map(({ name }) => `reports/${name ?? ""}`),
    // without its folder, each font that prints is in its last good state
    ...(fonts.broken.some(isFolder) ? Object.keys(fonts.files ?? {}) : []).map(
      (name) => `fonts/${name}`,
    ),
    ...fonts.broken.map(({ name }) => `fonts/${name ?? ""}`),
    ...(design.error === undefined ? [] : ["design.file"]),
    ...(logo.error === undefined ? [] : ["branding.logo"]),
  ]);

function changesOf(before: Settings, after: Settings): Changes {
  const [old, now] = [entriesOf(before), entriesOf(after)];
  const [wasBroken, broken] = [brokenOf(before), brokenOf(after)];
  const names = [...now.keys()];
  return {
    added: names.filter((name) => !old.has(name)),
    // an unchanged one is the same object (readTemplateFolder, readReportFolder)
    changed: names.filter((name) => old.has(name) && old.get(name) !== now.get(name)),
    corrected: names.filter(
      (name) => old.get(name) === now.get(name) && wasBroken.has(name) && !broken.has(name),
    ),
    removed: [...old.keys()].filter((name) => !now.has(name)),
  };
}

/** The paths a look at the operator's files sees: the folders and the single files. */
function watchedOf({ templates, reports, fonts, design, branding }: Settings) {
  const given = (paths: readonly (string | null)[]) =>
    paths.filter((path) => path !== null && path !== "") as string[];
  return {
    dirs: given([templates.dir, reports.dir, fonts.dir]),
    files: given([design.file, branding.logo]),
  };
}

/** The operator's files of a running server, as they were last taken over. */
export class Folders {
  readonly #log: Log;
  readonly #lastGood: LastGood | undefined;
  #settings: Settings;
  /** What the look before saw, and what the folders looked like when they were last read. */
  #seen: string | undefined;
  #read: string | undefined;
  /** Whether the log said that the folders are changing, since they were last read. */
  #changing = false;
  /** Why a folder was left as it was, as the log last said it. */
  #untouched: readonly SettingsProblem[] = [];
  #timer: NodeJS.Timeout | undefined;
  #looking: Promise<void> = Promise.resolve();
  #closed = false;

  /** Called after a change was taken over. */
  onTaken: () => void = () => undefined;

  constructor(settings: Settings, log: Log) {
    this.#settings = settings;
    this.#log = log;
    const kept = lastGoodDir(settings);
    this.#lastGood = kept === undefined ? undefined : new LastGood(kept);
  }

  /** The settings with what the folders hold now: a new object after each change. */
  get settings(): Settings {
    return this.#settings;
  }

  /** Keeps what the start read, then looks every folders.reloadMs, unless that is 0. */
  async start(): Promise<void> {
    await this.#keep();
    this.#next();
  }

  /** Stops looking, and waits for the look that runs. */
  async close(): Promise<void> {
    this.#closed = true;
    clearTimeout(this.#timer);
    await this.#looking;
  }

  #next(): void {
    const { folders } = this.#settings;
    const { dirs, files } = watchedOf(this.#settings);
    if (this.#closed || folders.reloadMs === 0 || dirs.length + files.length === 0) return;
    // one look after the other: a slow disk never has two at once
    this.#timer = setTimeout(() => {
      this.#looking = this.look().finally(() => {
        this.#next();
      });
    }, folders.reloadMs).unref();
  }

  /**
   * One look at the folders, which takes a change over once it is whole. The first two after the
   * start read them once more, as nothing says what changed while the server read them the first time.
   */
  async look(): Promise<void> {
    try {
      const { dirs, files } = watchedOf(this.#settings);
      const see = () => lookAt(dirs, files);
      const seen = await see();
      if (seen === this.#read) {
        this.#seen = seen;
        this.#changing = false;
        return;
      }
      if (seen !== this.#seen) {
        if (this.#seen !== undefined && this.#seen !== this.#read) this.#sayChanging();
        this.#seen = seen;
        return;
      }
      const next = await reloadFolders(this.#settings);
      this.#seen = await see();
      // changed while it was read: what was read may be half of it
      if (this.#seen !== seen) return;
      await this.#take(next);
      // what may be gone at the next try is read again then
      this.#read = next.again ? undefined : seen;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.#log.write(
        "error",
        "error",
        `The server could not look at the operator's files: ${reason}`,
        {},
        true,
      );
    }
  }

  #sayChanging(): void {
    if (this.#changing) return;
    this.#changing = true;
    const msg =
      "The operator's files are changing. The server takes the change over once two looks in a row see the same.";
    this.#log.write("info", "folders_changing", msg, {}, true);
  }

  async #take({ settings, untouched }: Awaited<ReturnType<typeof reloadFolders>>): Promise<void> {
    const before = this.#settings;
    this.#changing = false;
    for (const { source, message, hint } of untouched) {
      if (this.#untouched.some((said) => said.source === source && said.message === message)) {
        continue;
      }
      const msg = `${source}: ${message} What it held before still prints.${hint === undefined ? "" : ` ${hint}`}`;
      this.#log.write("warn", "folder_untouched", msg, { setting: source }, true);
    }
    this.#untouched = untouched;
    warnBroken(this.#log, settings, before);
    const problems = operatorProblems(settings);
    const changes = Object.entries(changesOf(before, settings)).filter(
      ([, names]: [string, readonly string[]]) => names.length > 0,
    ) as [string, readonly string[]][];
    // the same object while nothing changed: who keeps what it printed with it need not print again
    if (changes.length > 0 || !isDeepStrictEqual(problems, operatorProblems(before))) {
      this.#settings = settings;
    }
    if (changes.length === 0) return;
    const msg = changes.map(([what, names]) => `${what} ${names.join(", ")}`).join("; ");
    const fields = Object.fromEntries(changes.map(([what, names]) => [what, names.join(",")]));
    this.#log.write("info", "folders_changed", `Taken over: ${msg}.`, fields, true);
    this.onTaken();
    await this.#keep();
  }

  /** Keeps the last good state for the next start; a disk that takes no file stops nothing else. */
  async #keep(): Promise<void> {
    try {
      await this.#lastGood?.keep(this.#settings);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "an error";
      const msg = `The last good state of the operator's files could not be kept for the next start: ${code}.`;
      this.#log.write("warn", "last_good_not_kept", msg, { error: code }, true);
    }
  }
}
