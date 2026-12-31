// Which files of the folder reports.dir are reports: its .json files, and those of the folders in
// it, each an area whose name comes first in theirs (docs/concepts/reports.md#the-folder).
import { extname, join } from "node:path";
import {
  brokenBy,
  inside,
  namesIn,
  OperatorFolderError,
  shownAt,
  type BrokenEntry,
  type OperatorFolder,
} from "../util/operator-folder.ts";
import { isNamePart, isReportName, NAME_PART_RULE } from "./name.ts";

const EXTENSION = ".json";
const isReport = (file: string): boolean => extname(file) === EXTENSION;

/** A file that is meant as a report. */
export interface ReportFile {
  /** Its path as a problem shows it. */
  readonly at: string;
  /** The name a request gives, or undefined where the file's is none. */
  readonly name: string | undefined;
  readonly real: string;
  readonly size: number;
}

/** The files found, and what of the folder cannot be looked at. */
interface FoundReports {
  readonly files: ReportFile[];
  readonly broken: BrokenEntry[];
}

/** The name of the report in `file`, in `area` or in none. */
function nameOf(file: string, area?: string): string | undefined {
  const own = file.slice(0, -EXTENSION.length);
  const name = area === undefined ? own : `${area}/${own}`;
  return isReportName(name) ? name : undefined;
}

/** Adds what `path` is to `found`: a report, or nothing for a folder, whose path it returns. */
async function fileAt(
  root: OperatorFolder,
  path: string,
  { at, name }: Pick<ReportFile, "at" | "name">,
  found: FoundReports,
): Promise<string | undefined> {
  try {
    const { real, folder, size } = await inside(root, path, at);
    if (folder) return real;
    found.files.push({ at, name, real, size });
  } catch (error) {
    found.broken.push(brokenBy(error, name));
  }
  return undefined;
}

/** The real path of the folder `path`, undefined for a file, or why it cannot be reached. */
async function areaAt(root: OperatorFolder, path: string, at: string) {
  try {
    const { real, folder } = await inside(root, path, at, "folder");
    return folder ? real : undefined;
  } catch (error) {
    if (error instanceof OperatorFolderError) return error;
    throw error;
  }
}

/** Adds the reports of the area `area` in the folder `path` to `found`; a folder in it is left out. */
async function addArea(root: OperatorFolder, path: string, area: string, found: FoundReports) {
  const at = shownAt(area);
  const named = isNamePart(area);
  let names: string[];
  try {
    names = (await namesIn(path, at)).filter(isReport);
  } catch (error) {
    // a folder no report can be in, such as `lost+found`, is none of the operator's areas
    if (named) found.broken.push({ ...brokenBy(error, undefined), area });
    return;
  }
  if (!named) {
    if (names.length === 0) return;
    const message = `An area's name, the folder's, ${NAME_PART_RULE}. Its reports are not loaded.`;
    found.broken.push(brokenBy(new OperatorFolderError(at, message), undefined));
    return;
  }
  for (const file of names) {
    const entry = { at: shownAt(area, file), name: nameOf(file, area) };
    await fileAt(root, join(path, file), entry, found);
  }
}

/**
 * The reports in `root`. `isArea` says whether an area had reports before: one that cannot be
 * reached now is then broken, while another link that leads nowhere is left out.
 */
export async function findReports(
  root: OperatorFolder,
  isArea: (name: string) => boolean,
): Promise<FoundReports> {
  const found: FoundReports = { files: [], broken: [] };
  for (const entry of await namesIn(root.root, "")) {
    const path = join(root.root, entry);
    const at = shownAt(entry);
    const area = isReport(entry)
      ? await fileAt(root, path, { at, name: nameOf(entry) }, found)
      : await areaAt(root, path, at);
    if (typeof area === "string") await addArea(root, area, entry, found);
    else if (area !== undefined && isArea(entry)) {
      found.broken.push({ ...brokenBy(area, undefined), area: entry });
    }
  }
  return found;
}
