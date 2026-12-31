// What people do with uploaded reports, for REST and MCP alike: each checks first that the caller may
// do it (access.ts), on the report as it is at that moment, then keeps the change (uploaded.ts).
import {
  changed,
  created,
  errorsOf,
  listedError,
  listedReport,
  newContent,
  restored,
  shown,
  trashed,
  untrashed,
  warning,
  type BroughtBack,
  type Found,
  type ListedVersion,
  type ReportSummary,
  type TrashedReport,
  type ReportState,
  type StoredVersion,
} from "../../engine/index.ts";
import type { Folders } from "../folders.ts";
import {
  manages,
  may,
  reads,
  standingOf,
  versionsFor,
  type Action,
  type ReportCaller,
  type Standing,
} from "./access.ts";
import { damaged, ownerless, sentContent, type Content } from "./contents.ts";
import {
  broken,
  changedMeanwhile,
  invalidDescription,
  missingScope,
  nameTaken,
  noJson,
  noVersion,
  notFound,
  notYours,
} from "./problems.ts";
import type { ReadingPlaces, UploadPlaces } from "./places.ts";
import { inFolder, privateOf } from "./reports.ts";
import type { Uploaded } from "./uploaded.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

const inTrash = ({ report }: Found): boolean => report?.trashedAt !== undefined;

const newestOf = ({ report }: Found): StoredVersion | undefined => report?.versions.at(-1);

function summaryOf({ name, report }: Found): ReportSummary {
  const newest = report?.versions.at(-1);
  if (report === undefined || newest === undefined) throw new Error("The report has no version.");
  return { name, version: newest.version, updatedAt: newest.at, shared: report.shared };
}

export class ReportChanges {
  readonly #uploaded: Uploaded;
  readonly #folders: Folders;
  readonly #reading: ReadingPlaces;
  readonly #uploads: UploadPlaces;

  constructor(
    uploaded: Uploaded,
    folders: Folders,
    places: { readonly reading: ReadingPlaces; readonly uploads: UploadPlaces },
  ) {
    this.#uploaded = uploaded;
    this.#folders = folders;
    this.#reading = places.reading;
    this.#uploads = places.uploads;
  }

  /** Whether the operator's folder has the name now. */
  #inFolder(name: string): boolean {
    return inFolder(this.#folders.settings, name);
  }

  /**
   * What the report of `found` is to `caller`, who wants to do `action` to it, there or in the
   * `trash`; or the problem that says why not, and to who does not see it only that there is none.
   */
  #allowed(action: Action, found: Found, caller: ReportCaller, trash = false): Standing {
    const standing = standingOf(found, caller);
    if (standing === "none" || inTrash(found) !== trash) {
      // the operator's report of the name is no secret
      if (!trash && reads(caller) && this.#inFolder(found.name)) throw notYours("operator");
      throw notFound();
    }
    if (may(action, standing, caller, this.#uploaded.settings.othersMayChange)) return standing;
    throw standing === "private" ? notFound() : notYours("other");
  }

  /** The report in the bytes of a description, which has to print, and what a list shows of it. */
  #checked(name: string, body: Uint8Array) {
    const report = sentContent(name, body);
    if ("fault" in report) throw noJson(report.fault);
    const errors = this.#errorsOf(report);
    if ("errors" in report || errors.length > 0) throw invalidDescription({ errors });
    const listed = listedReport(report);
    const error = listedError(listed);
    if (error !== undefined) throw invalidDescription({ errors: [error] });
    return { report, listed };
  }

  #errorsOf(report: Content) {
    return errorsOf(report, this.#folders.settings.templates);
  }

  #moment() {
    return { now: new Date(), keep: this.#uploaded.settings.keepVersions };
  }

  /** Keeps a new report of `caller` under a name nobody has. */
  async create(
    caller: ReportCaller,
    name: string,
    body: Uint8Array,
    shared: boolean,
  ): Promise<ReportSummary> {
    this.#uploaded.assertOn();
    // as for sharing it later
    if (shared && !manages(caller) && !caller.scopes.has("reports:change")) {
      throw missingScope("reports:change", "sharing a report");
    }
    this.#uploads.take(caller);
    const { report, listed } = this.#checked(name, body);
    const { owner: key, name: shownName } = caller;
    const owner = { key, ...(shownName !== undefined && { name: shownName }) };
    const kept = await this.#uploaded.change(name, (found) => {
      if (this.#inFolder(name)) throw nameTaken(reads(caller) ? "create" : undefined);
      // the same whoever has it, the caller included
      if (found.report !== undefined || found.unread !== undefined) throw nameTaken();
      const content = newContent(body);
      return { next: created(found, owner, shared, content, listed, new Date()), content, report };
    });
    const summary = summaryOf(kept);
    if (!caller.byToken || shared) return summary;
    const message = "You signed in with a token, and whoever has the same token sees this report.";
    return { ...summary, warnings: [warning("report-visible-to-token", message)] };
  }

  /** Keeps a new version of a report, based on its version `basedOn` where one is given. */
  async replace(
    caller: ReportCaller,
    name: string,
    body: Uint8Array,
    basedOn?: number,
  ): Promise<ReportSummary> {
    this.#uploaded.assertOn();
    // who may not change it learns nothing from the check of what they sent, and it costs them nothing
    this.#allowed("change", await this.#uploaded.find(name), caller);
    this.#uploads.take(caller);
    const { report, listed } = this.#checked(name, body);
    const kept = await this.#uploaded.change(name, (found) => {
      this.#allowed("change", found, caller);
      this.#current(found, basedOn);
      const content = newContent(body);
      return { next: changed(found, content, listed, this.#moment()), content, report };
    });
    return summaryOf(kept);
  }

  /** Refuses a change based on another version than the newest one. */
  #current(found: Found, basedOn: number | undefined): void {
    const newest = newestOf(found)?.version;
    if (basedOn !== undefined && basedOn !== newest) throw changedMeanwhile(newest);
  }

  /** Makes a report visible to everyone who may print, or to its owner only. */
  async share(caller: ReportCaller, name: string, shared: boolean): Promise<ReportSummary> {
    const kept = await this.#uploaded.change(name, (found) => {
      this.#allowed("share", found, caller);
      // what is known of it is older than what its owner last kept
      if (found.unread !== undefined) throw broken(name, [damaged()]);
      if (shared && this.#inFolder(name)) throw nameTaken("share");
      return { next: shown(found, shared) };
    });
    return summaryOf(kept);
  }

  /**
   * Moves a report to the trash. One of which nobody can tell any more whose it is has no place there:
   * it goes for good, or is refused without `forGood`.
   */
  async remove(caller: ReportCaller, name: string, forGood = true): Promise<void> {
    await this.#uploaded.change(name, (found) => {
      this.#allowed("delete", found, caller);
      if (found.report === undefined && !forGood) throw broken(name, [ownerless()]);
      return { next: found.report && trashed(found, new Date()) };
    });
  }

  /** The version `version` of the report of `found` for who has this `standing`, or the newest; a problem when it has none such. */
  #versionOf(found: Found, standing: Standing, version: number | undefined): StoredVersion {
    const newest = newestOf(found);
    if (newest === undefined) throw notFound();
    if (version === undefined) return newest;
    const wanted = versionsFor(found, standing).find((each) => each.version === version);
    if (wanted === undefined) throw noVersion(newest.version);
    return wanted;
  }

  /** Takes over an older version as the newest one, based on `basedOn` where one is given. */
  async takeOver(
    caller: ReportCaller,
    name: string,
    version: number,
    basedOn?: number,
  ): Promise<ReportSummary> {
    // it reads and checks the whole file
    await this.#reading.take(caller);
    const kept = await this.#uploaded.change(name, async (found) => {
      const standing = this.#allowed("change", found, caller);
      this.#current(found, basedOn);
      const old = this.#versionOf(found, standing, version);
      const content = await this.#uploaded.content(name, old);
      if (content === undefined) throw noVersion(newestOf(found)?.version ?? version);
      const errors = this.#errorsOf(content);
      if ("errors" in content || errors.length > 0) throw broken(name, errors);
      const next = restored(found, old, listedReport(content), this.#moment());
      return { next, report: content };
    });
    return summaryOf(kept);
  }

  /** The versions of a report, the newest first. */
  async versions(caller: ReportCaller, name: string): Promise<readonly ListedVersion[]> {
    const found = await this.#uploaded.find(name);
    const standing = this.#allowed("read", found, caller);
    return versionsFor(found, standing)
      .map(({ version, at, bytes, restored: from }) => ({
        version,
        at,
        bytes,
        ...(from !== undefined && { restored: from }),
      }))
      .reverse();
  }

  /** The file of a report as it was uploaded, of its newest version or of `version`. */
  async read(
    caller: ReportCaller,
    name: string,
    version?: number,
  ): Promise<{ readonly body: Uint8Array; readonly version: number }> {
    await this.#reading.take(caller);
    const found = await this.#uploaded.find(name);
    return this.#file(found, this.#allowed("read", found, caller), version);
  }

  async #file(found: Found, standing: Standing, version?: number) {
    const { name } = found;
    const wanted = this.#versionOf(found, standing, version);
    // an older one can be asked for by its number while nobody can tell which is the newest
    if (version === undefined && found.unread !== undefined) throw broken(name, [damaged()]);
    const body = await this.#uploaded.file(name, wanted);
    if (body === "damaged") throw broken(name, [damaged()]);
    if (body === undefined) throw noVersion(newestOf(found)?.version ?? wanted.version);
    return { body, version: wanted.version };
  }

  /** The reports in the trash: the caller's own, and to who manages reports the names of the others. */
  async trash(caller: ReportCaller): Promise<readonly TrashedReport[]> {
    await this.#reading.take(caller);
    const all = await this.#uploaded.all();
    const own = all.filter((found) => inTrash(found) && standingOf(found, caller) === "own");
    const { trashDays } = this.#uploaded.settings;
    const mine = own.map(({ name, report }) => {
      const deletedAt = report?.trashedAt ?? "";
      const removedAt = new Date(Date.parse(deletedAt) + trashDays * DAY_MS).toISOString();
      return { name, mine: true, deletedAt, removedAt };
    });
    const others = privateOf(all, caller, true).map((each) => ({ ...each, mine: false }));
    return [...mine, ...others].sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  /** The file of a report of the caller's own in the trash, to keep it under another name. */
  async readTrashed(caller: ReportCaller, name: string) {
    await this.#reading.take(caller);
    const found = await this.#uploaded.find(name);
    const standing = this.#allowed("delete", found, caller, true);
    if (standing !== "own" || !reads(caller)) throw notFound();
    return this.#file(found, standing);
  }

  /**
   * Brings a report back from the trash, private or shared as it was. Of another's private one, who
   * manages reports learns no more by it than its name.
   */
  async bringBack(caller: ReportCaller, name: string): Promise<BroughtBack> {
    const kept = await this.#uploaded.change(name, (found) => {
      const standing = this.#allowed("delete", found, caller, true);
      if (this.#inFolder(name)) {
        throw nameTaken(standing === "own" && reads(caller) ? "restore" : "restoreUnread");
      }
      return { next: untrashed(found) };
    });
    return standingOf(kept, caller) === "private" ? { name } : summaryOf(kept);
  }

  /** Removes a report in the trash for good, which frees its name. */
  async purge(caller: ReportCaller, name: string): Promise<void> {
    await this.#uploaded.change(name, (found) => {
      this.#allowed("delete", found, caller, true);
      return { next: undefined as ReportState | undefined };
    });
  }
}
