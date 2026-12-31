// What a model gets of the reports on a server that takes uploads. A list for a program may have some
// MiB; a model reads only so much at once, and what other people upload must not use that up. So the
// caller's own reports and the operator's come first, whole where they all fit; what others share gets
// what is left. Where they do not all fit, the names of others get a part of the room before them. A note says what is missing and how to get it.
import type { ListedUpload, ReportList, TrashedReport } from "../../engine/index.ts";

/** The most characters of a list for a model: some 50 usual reports with everything a request needs. */
const ROOM = 48 * 1024;

/** What of it the names of others' reports take first where the caller's own and the operator's do not all fit. */
const NAMES_OF_OTHERS = ROOM / 4;

/** A list as a model gets it: `note` says what it leaves out. */
export type Noted<T> = T & { readonly note?: string };

/** A report of the list as far as it has room; the operator's are nobody's, without `mine`. */
type Shown = Pick<ListedUpload, "name"> & Partial<ListedUpload>;

/** What a model gets of the list. */
type ShortList = Noted<Omit<ReportList, "reports"> & { readonly reports: readonly Shown[] }>;

/** How much of a report the list holds: nothing, its name with whose it is and that it is broken, all but its values and data, or all. */
type Level = 0 | 1 | 2 | 3;

/** What the list says of `report` at `level`. */
function shownAt(report: Shown, level: Level): Shown | undefined {
  if (level === 0) return undefined;
  if (level === 1) {
    const { name, mine, broken } = report;
    return { name, ...(mine !== undefined && { mine }), ...(broken !== undefined && { broken }) };
  }
  if (level === 3) return report;
  const brief = { ...report };
  Reflect.deleteProperty(brief, "values");
  Reflect.deleteProperty(brief, "data");
  return brief;
}

/** What `value` takes of the room, with the comma after it. */
const sizeOf = (value: unknown): number =>
  value === undefined ? 0 : JSON.stringify(value).length + 1;

/** Takes from the room of one list: whether `size` more fits. */
type Take = (size: number) => boolean;

function roomOf(room = ROOM): Take {
  let left = room;
  return (size) => {
    const fits = size <= left;
    if (fits) left -= size;
    return fits;
  };
}

/** Shows as many of `reports` as fit at `level`, the smallest first, so one long one hides no other. */
function raise(levels: Map<Shown, Level>, reports: Shown[], level: 1 | 2 | 3, take: Take): void {
  const before = (level - 1) as Level;
  const steps = reports
    .filter((report) => levels.get(report) === before)
    .map((report) => ({
      report,
      size: sizeOf(shownAt(report, level)) - sizeOf(shownAt(report, before)),
    }))
    .sort((a, b) => a.size - b.size);
  for (const { report, size } of steps) if (take(size)) levels.set(report, level);
}

/** The sentence for the model on what is missing, or undefined when nothing is. */
function noteOf(levels: readonly Level[], hidden: number): string | undefined {
  const at = (level: Level) => levels.filter((each) => each === level).length;
  const parts = [
    [at(2), "without values and data"],
    [at(1), "by name only"],
    [at(0) + hidden, "left out"],
  ] as const;
  const missing = parts.filter(([count]) => count > 0);
  if (missing.length === 0) return undefined;
  const what = missing.map(([count, how]) => `${String(count)} ${how}`).join(", ");
  const how = [
    ...(at(2) + at(1) > 0 ? ["Call list_reports with the name of a report for all of it."] : []),
    ...(at(0) + hidden > 0
      ? [
          "To find those left out, call list_reports with an area, or with a name the user gives. Over REST, GET /v1/reports has them all.",
        ]
      : []),
  ];
  return [`The list has no room for all of the reports: ${what}.`, ...how].join(" ");
}

/** `list` within the room a model has for it. */
export function listForModel(list: ReportList): ShortList {
  const reports = list.reports as readonly Shown[];
  const levels = new Map<Shown, Level>(reports.map((report) => [report, 0]));
  const near = reports.filter(({ mine }) => mine ?? true);
  const others = reports.filter(({ mine }) => !(mine ?? true));
  const take = roomOf();
  const nearFits = near.reduce((sum, report) => sum + sizeOf(report), 0) <= ROOM;
  const names = roomOf(nearFits ? 0 : NAMES_OF_OTHERS);
  raise(levels, near, 1, take);
  raise(levels, near, 2, take);
  raise(levels, others, 1, (size) => names(size) && take(size));
  raise(levels, near, 3, take);
  for (const level of [1, 2, 3] as const) raise(levels, others, level, take);
  const hidden = list.private?.filter((each) => take(sizeOf(each)));
  const note = noteOf(
    [...levels].map(([{ values }, level]) => (values === undefined && level === 3 ? 2 : level)),
    (list.private?.length ?? 0) - (hidden?.length ?? 0),
  );
  return {
    ...list,
    reports: reports.flatMap((report) => shownAt(report, levels.get(report) ?? 0) ?? []),
    ...(hidden && { private: hidden }),
    ...(note !== undefined && { note }),
  };
}

/** Of `list`, the report `name` alone, whole. */
export function only(name: string, list: ReportList): ReportList {
  const named = <T extends { readonly name: string }>(all: readonly T[]) =>
    all.filter((each) => each.name === name);
  return {
    ...list,
    reports: named(list.reports),
    ...(list.private && { private: named(list.private) }),
  };
}

/** The reports in the trash within the room a model has for them, the caller's own first. */
export function trashForModel(
  all: readonly TrashedReport[],
): Noted<{ readonly reports: readonly TrashedReport[] }> {
  const take = roomOf();
  const kept = new Set(
    [...all.filter(({ mine }) => mine), ...all.filter(({ mine }) => !mine)].filter((each) =>
      take(sizeOf(each)),
    ),
  );
  const left = all.length - kept.size;
  const note = `The list has no room for all of the reports: ${String(left)} left out. Over REST, GET /v1/trash/reports has them all.`;
  return { reports: all.filter((each) => kept.has(each)), ...(left > 0 && { note }) };
}
