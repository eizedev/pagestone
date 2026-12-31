// The reports on the server for the tests: a folder for reports.dir made from its files, and the
// example of docs/concepts/reports.md, read from the page itself, so what the page shows is what
// the tests render.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { RenderRequest, ReportDescription } from "../../../src/engine/schema/types.ts";

const PAGE = readFileSync(new URL("../../../docs/concepts/reports.md", import.meta.url), "utf8");

/** The JSON block of the page after `heading`. */
function json(heading: string): unknown {
  const [, block = ""] = /```json\n([\s\S]*?)```/.exec(PAGE.slice(PAGE.indexOf(heading))) ?? [];
  return JSON.parse(block);
}

/** A request that names the report, as the page shows it. */
export const NAMED = json("# Reports on the server") as Omit<RenderRequest, "report"> & {
  report: string;
};

/** The page's description, a fresh copy of it. */
export const monthly = (): ReportDescription =>
  json("## From a draft to a description") as ReportDescription;

/** The list with that one report, as the page shows it. */
export const LIST = json("## The list");

/** `object` without the field `key`. */
export function without<T extends object, K extends keyof T>(object: T, key: K): Omit<T, K> {
  const copy = { ...object };
  Reflect.deleteProperty(copy, key);
  return copy;
}

/** The CSV content NAMED sends. */
export const CSV = NAMED.data?.[0]?.content ?? "";

/** The whole request NAMED stands for, as a caller without the report would send it. */
export function whole(): RenderRequest {
  const { data = [], ...rest } = without(monthly(), "description");
  const { values } = NAMED;
  return {
    ...rest,
    ...(values && { values }),
    data: data.map((set) => ({ ...set, content: CSV })),
  };
}

/** A temporary folder for reports.dir with these files, `area/file` too, a value that is no text as JSON. */
export function reportFolder(files: Record<string, unknown>): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "pagestone-reports-"));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), typeof content === "string" ? content : JSON.stringify(content));
  }
  return {
    dir,
    remove: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
