// The reports on the server as a caller may print and list them, looked up at the moment of each
// request. Every interface asks here, never the settings of the start: the operator's folder changes
// while the server runs (folders.ts).
import { listReports, type ReportList, type Settings } from "../engine/index.ts";
import type { Folders } from "./folders.ts";

/** Who asks for a report. */
export interface ReportCaller {
  /** Who the caller is, as the owner of the jobs they create (Routes.ownerOf). */
  readonly owner: string;
}

export interface Reports {
  /**
   * The settings to check and render a request of `caller` with, which names the report `name`, or
   * none: they hold that report if the caller may print it. The request keeps them (Sent).
   */
  settingsFor(caller: ReportCaller, name: string | undefined): Promise<Settings>;
  /** The reports `caller` may print. */
  list(caller: ReportCaller): Promise<ReportList>;
}

/** The reports of the operator's folder, which everyone who may render may print. */
export const folderReports = (folders: Folders): Reports => ({
  settingsFor: () => Promise.resolve(folders.settings),
  list: () => Promise.resolve(listReports(folders.settings.reports.stored)),
});
