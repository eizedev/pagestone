// A problem's path as a log line may hold it (docs/reference/operations.md#lines). A path points
// into the request, and some of its segments are names the caller chose, such as a group of design
// tokens or a property the schema does not know: those are the caller's text, which no line holds.
// So a segment stays only when it is a property name of the published JSON Schemas, words anyone
// can read, or an index right after the name of a list; every other segment becomes `*`. Below a
// `*`, the caller named the place, so an index there is no index of a list either. A caller who
// names a token group after a list, such as `lines`, can still have a short number below it kept.
import { buildSchemas, JOB_STEPS, type JobStep } from "../engine/index.ts";

/** The property names the published schemas declare, and those of them that hold a list. */
interface Names {
  readonly all: Set<string>;
  readonly lists: Set<string>;
}

/** Whether a property's schema is a list: `type` `array`, alone or among others. */
const isList = (schema: unknown): boolean => {
  const type = (schema as { type?: unknown } | null)?.type;
  return type === "array" || (Array.isArray(type) && type.includes("array"));
};

/** Adds the property names of every object of `node` to `names`. */
function collect(node: unknown, names: Names): Names {
  if (typeof node !== "object" || node === null) return names;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "properties" && typeof value === "object" && value !== null) {
      for (const [name, schema] of Object.entries(value as Record<string, unknown>)) {
        names.all.add(name);
        if (isList(schema)) names.lists.add(name);
      }
    }
    collect(value, names);
  }
  return names;
}

const NAMES = collect(buildSchemas(), { all: new Set(), lists: new Set() });

/**
 * A segment that can be an index: no leading zero, and at most 6 digits, more than any list of the
 * schemas holds. A longer number, such as a card number a caller named a group with, is no index.
 */
const INDEX = /^(0|[1-9]\d{0,5})$/;

/** A JSON Pointer's segment, unescaped (RFC 6901). */
const unescape = (segment: string) => segment.replaceAll("~1", "/").replaceAll("~0", "~");

/** `path` with each segment that is neither a schema's property name nor a list's index as `*`. */
function logPath(path: string | undefined): string | undefined {
  if (path === undefined || path === "") return undefined;
  const [first = "", ...rest] = path.split("/");
  const kept = [first === "" ? "" : "*"];
  let named = first !== "";
  let previous = "";
  for (const segment of rest) {
    const name = unescape(segment);
    const index = INDEX.test(segment) && !named && NAMES.lists.has(previous);
    const keep = index || (!/^\d+$/.test(segment) && NAMES.all.has(name));
    kept.push(keep ? segment : "*");
    named ||= !keep;
    previous = name;
  }
  return kept.join("/");
}

/** What a problem gives a log line: its code, its place and the step of a timeout. */
export interface ProblemFields {
  readonly code: string;
  readonly path: string | undefined;
  readonly step: JobStep | undefined;
}

/**
 * The fields of a problem as a log line holds them: the place is its path, or for
 * `request-invalid`, which has none, its first schema error's. A tool's problem carries any field,
 * so each is taken only when it has its type.
 */
export function problemFields(problem: {
  readonly code: string;
  readonly path?: unknown;
  readonly errors?: unknown;
  readonly step?: unknown;
}): ProblemFields {
  const [first] = Array.isArray(problem.errors) ? (problem.errors as { path?: unknown }[]) : [];
  const path = problem.path ?? first?.path;
  return {
    code: problem.code,
    path: typeof path === "string" ? logPath(path) : undefined,
    step: JOB_STEPS.find((known) => known === problem.step),
  };
}
