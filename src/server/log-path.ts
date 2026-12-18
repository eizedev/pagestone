// A problem's path as a log line may hold it (docs/reference/operations.md#lines). A path points
// into the request, and some of its segments are names the caller chose, such as a group of design
// tokens or a property the schema does not know: those are the caller's text, which no line holds.
// So a segment stays only when it is an index or a property name of the published JSON Schemas,
// words anyone can read; every other segment becomes `*`.
import { buildSchemas } from "../engine/index.ts";

/** Every property name the published schemas declare, in any of their objects. */
function propertyNames(node: unknown, names: Set<string>): Set<string> {
  if (typeof node !== "object" || node === null) return names;
  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    if (key === "properties" && typeof value === "object" && value !== null) {
      for (const name of Object.keys(value)) names.add(name);
    }
    propertyNames(value, names);
  }
  return names;
}

const NAMES: ReadonlySet<string> = propertyNames(buildSchemas(), new Set());

/** A JSON Pointer's segment, unescaped (RFC 6901). */
const unescape = (segment: string) => segment.replaceAll("~1", "/").replaceAll("~0", "~");

/** `path` with each segment that is neither an index nor a schema's property name as `*`. */
function logPath(path: string | undefined): string | undefined {
  if (path === undefined || path === "") return undefined;
  return path
    .split("/")
    .map((segment, i) =>
      (i === 0 && segment === "") || /^\d+$/.test(segment) || NAMES.has(unescape(segment))
        ? segment
        : "*",
    )
    .join("/");
}

/**
 * The place of a problem as a log line holds it: its path, or for `request-invalid`, which has
 * none, its first schema error's. A tool's problem carries any field, so each is checked.
 */
export function problemPath(problem: {
  readonly path?: unknown;
  readonly errors?: unknown;
}): string | undefined {
  const [first] = Array.isArray(problem.errors) ? (problem.errors as { path?: unknown }[]) : [];
  const path = problem.path ?? first?.path;
  return typeof path === "string" ? logPath(path) : undefined;
}
