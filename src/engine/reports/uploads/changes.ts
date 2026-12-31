// What each change makes of an uploaded report: from the state the store found to the one it is
// asked to keep. Whether the caller may do it, and whether the change is based on the newest version,
// is decided before (the server's access rules); that nobody was faster, by the store.
import type { Found } from "./store.ts";
import { inUse } from "./usage.ts";
import type { NewContent, ReportState, StoredVersion } from "./state.ts";

/** What a change needs beside the report. */
interface Moment {
  readonly now: Date;
  /** How many versions a report keeps. */
  readonly keep: number;
}

/** The report of `found`, for a change only an existing one can have. */
function existing({ report }: Found): ReportState {
  if (report === undefined) throw new Error("There is no report to change.");
  return report;
}

/**
 * The number of the next version. Each state between the last readable one and a damaged newest one
 * may have added a version, so their numbers are left out: a number is never given twice.
 */
const nextVersion = ({ report, unread = 0 }: Found): number =>
  (report?.versions.at(-1)?.version ?? 0) + unread + 1;

const versionOf = (content: NewContent, version: number, now: Date): StoredVersion => ({
  version,
  file: content.file,
  bytes: content.bytes,
  sha256: content.sha256,
  at: now.toISOString(),
});

/** A new report of `owner` under the name of `found`, which has to be free. */
export function created(
  found: Found,
  owner: ReportState["owner"],
  shared: boolean,
  content: NewContent,
  listed: unknown,
  now: Date,
): ReportState {
  // a damaged report is still somebody's, also when nobody can tell whose
  if (inUse(found)) throw new Error("The name of the report is taken.");
  const versions = [versionOf(content, 1, now)];
  return { owner, shared, ...(shared && { sharedFrom: 1 }), versions, listed };
}

/** `report` without its field `field`. */
function without(report: ReportState, field: "unread" | "trashedAt"): ReportState {
  const rest = { ...report };
  Reflect.deleteProperty(rest, field);
  return rest;
}

/** The report once somebody chose its newest version, so nothing of it is damaged any more. */
function repaired(report: ReportState): ReportState {
  return without(report, "unread");
}

/** The report with `content` as its newest version, without the oldest ones over `keep`. */
export function changed(
  found: Found,
  content: NewContent,
  listed: unknown,
  { now, keep }: Moment,
): ReportState {
  const report = repaired(existing(found));
  const versions = [...report.versions, versionOf(content, nextVersion(found), now)].slice(-keep);
  return { ...report, versions, listed };
}

/** The report with the content of its version `old` as its newest version, under a new number. */
export function restored(
  found: Found,
  old: StoredVersion,
  listed: unknown,
  { now, keep }: Moment,
): ReportState {
  const report = repaired(existing(found));
  const version = {
    ...old,
    version: nextVersion(found),
    at: now.toISOString(),
    restored: old.version,
  };
  return { ...report, versions: [...report.versions, version].slice(-keep), listed };
}

/** The report, private or shared. A damaged one has to be repaired first. */
export function shown(found: Found, shared: boolean): ReportState {
  if (found.unread !== undefined) throw new Error("The report is damaged.");
  const { sharedFrom, ...report } = existing(found);
  // one shared already goes on from where it was; else from now, whatever an older sharing showed
  const from = (report.shared ? sharedFrom : undefined) ?? report.versions.at(-1)?.version ?? 1;
  return { ...report, shared, ...(shared && { sharedFrom: from }) };
}

/** The report in the trash; a damaged one stays damaged there, and after it. */
export const trashed = (found: Found, now: Date): ReportState => ({
  ...existing(found),
  ...(found.unread !== undefined && { unread: found.unread }),
  trashedAt: now.toISOString(),
});

/** The report back from the trash, private or shared as it was. */
export function untrashed(found: Found): ReportState {
  return without(existing(found), "trashedAt");
}
