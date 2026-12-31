// The reports on the server as a caller may print and list them, looked up at the moment of each
// request. Every interface asks here, never the settings of the start: the operator's folder changes
// while the server runs (folders.ts), and people upload reports of their own (uploaded.ts).
import {
  brokenNamed,
  errorsOf,
  listReports,
  problemsIn,
  storedReport,
  type Found,
  type ListedReport,
  type ListedUpload,
  type ReportList,
  type Settings,
  type StoredReport,
} from "../../engine/index.ts";
import type { Folders } from "../folders.ts";
import {
  manages,
  ownerLabel,
  reads,
  standingOf,
  versionsFor,
  type ReportCaller,
} from "./access.ts";
import { damaged, type Content } from "./contents.ts";
import type { ReadingPlaces } from "./places.ts";
import type { Uploaded } from "./uploaded.ts";

export type { ReportCaller } from "./access.ts";

export interface Reports {
  /**
   * The settings to check and render a request of `caller` with, which names the report `name`, or
   * none: they hold that report if the caller may print it, in its `version` if it has that, else in
   * its newest. The request keeps them (Sent).
   */
  settingsFor(caller: ReportCaller, name: string | undefined, version?: number): Promise<Settings>;
  /** The reports `caller` may print, those of `area` only if one is given. */
  list(caller: ReportCaller, area?: string): Promise<ReportList>;
}

const inArea = <T extends { readonly name: string }>(reports: readonly T[], area?: string) =>
  area === undefined ? reports : reports.filter(({ name }) => name.startsWith(`${area}/`));

/** The reports of the operator's folder, which everyone who may render may print. */
export const folderReports = (folders: Folders): Reports => ({
  settingsFor: () => Promise.resolve(folders.settings),
  list: (_caller, area) => {
    const { reports } = listReports(folders.settings.reports.stored);
    return Promise.resolve({ reports: inArea(reports, area) });
  },
});

/** Whether the operator's folder has a report `name`, a broken one included. */
export const inFolder = ({ reports }: Settings, name: string): boolean =>
  storedReport(reports.stored, name) !== undefined ||
  brokenNamed(reports.broken, name) !== undefined;

/** `settings` with `content`, somebody's upload, as the report `name` in place of any other. */
function withUpload(settings: Settings, name: string, content: Content): Settings {
  const { reports, templates } = settings;
  const errors = errorsOf(content, templates);
  // a map without a prototype, as the folder's
  const stored = Object.assign(Object.create(null) as Record<string, StoredReport>, reports.stored);
  const others = reports.broken.filter((entry) => entry !== brokenNamed(reports.broken, name));
  if ("errors" in content || errors.length > 0) {
    // the newest is what the caller asks for: no older version, and no other report, prints for it
    Reflect.deleteProperty(stored, name);
    const entry = { file: "", name, problems: problemsIn(errors), uploaded: true };
    return { ...settings, reports: { ...reports, stored, broken: [entry, ...others] } };
  }
  stored[name] = content;
  return { ...settings, reports: { ...reports, stored, broken: others } };
}

/** How often a version is read again that went away since its report was found. */
const READS = 3;

/** The report of `name` as `caller` may print it, or undefined where no upload is theirs to print. */
async function uploadOf(
  uploaded: Uploaded,
  caller: ReportCaller,
  name: string,
  version?: number,
): Promise<Content | undefined> {
  for (let read = 0; read < READS; read += 1) {
    const found = await uploaded.find(name);
    if (!prints(found, caller)) return undefined;
    // the state on the disk is damaged: what it said of the newest version is lost
    if (found.unread !== undefined) return { errors: [damaged()] };
    const versions = versionsFor(found, standingOf(found, caller));
    const wanted = versions.find((each) => each.version === version) ?? versions.at(-1);
    const content = wanted && (await uploaded.content(name, wanted));
    if (content !== undefined) {
      if (wanted && wanted === versions.at(-1)) uploaded.saw(name, wanted, content);
      return content;
    }
  }
  return { errors: [damaged()] };
}

/** Whether `caller` may print the report of `found`. */
function prints(found: Found, caller: ReportCaller): boolean {
  const standing = standingOf(found, caller);
  return (
    (standing === "own" || standing === "shared") &&
    reads(caller) &&
    found.report?.trashedAt === undefined
  );
}

/** How the list shows the report of `found` to `caller`, who may print it. */
function listed(found: Found, caller: ReportCaller, broken: string | undefined): ListedUpload | [] {
  const { report } = found;
  const newest = report?.versions.at(-1);
  if (report === undefined || newest === undefined) return [];
  return {
    ...(report.listed as ListedReport | undefined),
    name: found.name,
    version: newest.version,
    updatedAt: newest.at,
    shared: report.shared,
    mine: report.owner.key === caller.owner,
    // a user name is personal data: whoever only prints does not learn it
    ...(manages(caller) && { owner: ownerLabel(report.owner) }),
    // whoever else prints it learns so from the print
    ...(broken !== undefined &&
      (manages(caller) || report.owner.key === caller.owner) && { broken }),
  };
}

/** The name, the owner and whether it prints of what `caller` manages without seeing it: of others, private or damaged. */
export const privateOf = (
  all: readonly Found[],
  caller: ReportCaller,
  trash = false,
  isBroken: (found: Found) => boolean = () => false,
) =>
  all
    .filter((found) => standingOf(found, caller) === "private")
    .filter(({ report }) => (report?.trashedAt !== undefined) === trash)
    .map((found) => ({
      name: found.name,
      ...(found.report && { owner: ownerLabel(found.report.owner) }),
      // the reason may tell what is in it
      ...(isBroken(found) && { broken: "It does not print. Its owner and the log see why." }),
    }));

/** The operator's reports together with those people uploaded. */
export function allReports(folders: Folders, uploaded: Uploaded, places: ReadingPlaces): Reports {
  const own = folderReports(folders);
  return {
    async settingsFor(caller, name, version) {
      const { settings } = folders;
      if (name === undefined) return settings;
      let content: Content | undefined;
      try {
        content = await uploadOf(uploaded, caller, name, version);
      } catch (error) {
        // the operator's reports print whatever happens to the uploaded ones
        if (inFolder(settings, name)) return settings;
        throw error;
      }
      return content === undefined ? settings : withUpload(settings, name, content);
    },
    async list(caller, area) {
      await places.take(caller);
      const { reports } = await own.list(caller, area);
      let all: readonly Found[];
      try {
        all = inArea(await uploaded.all(), area);
      } catch {
        return { reports, incomplete: true };
      }
      const { templates } = folders.settings;
      const whyBroken = (found: Found) =>
        problemsIn(uploaded.problemsOf(found, templates).slice(0, 1))
          .map(({ path, message }) => (path === "" ? message : `At ${path}: ${message}`))
          .at(0);
      const uploads = all
        .filter((found) => prints(found, caller))
        .flatMap((found) => listed(found, caller, whyBroken(found)));
      const names = new Set(uploads.map(({ name }) => name));
      const merged = [...reports.filter(({ name }) => !names.has(name)), ...uploads];
      merged.sort((a, b) => (a.name < b.name ? -1 : 1));
      return {
        reports: merged,
        // a single one that could not be read is somebody's, and nobody can tell whose
        ...(all.some(({ error }) => error !== undefined) && { incomplete: true }),
        ...(manages(caller) && {
          private: privateOf(all, caller, false, (found) => whyBroken(found) !== undefined),
        }),
      };
    },
  };
}
