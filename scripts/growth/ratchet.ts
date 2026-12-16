// The ratchet of the growth guards: how today's findings compare with scripts/growth-baseline.json,
// and how --update writes it. scripts/growth.ts says what each guard measures.
import { format, resolveConfig } from "prettier";

/** Numbers per offender, such as "src/engine/a.ts Function 'render'" -> [62]. */
export type Counts = Record<string, number[]>;

/** What a guard found against the baseline: offenders that grew or are new, and stale entries. */
export interface Comparison {
  grew: string[];
  stale: string[];
}

export interface Baseline {
  code: { fileLines: Counts; functionLines: Counts; complexity: Counts };
  unused: string[];
  docs: { pages: Counts };
}

/** The baseline the repository started with: no offender at all. */
export const EMPTY_BASELINE: Baseline = Object.freeze({
  code: { fileLines: {}, functionLines: {}, complexity: {} },
  unused: [],
  docs: { pages: {} },
});

/** What is wrong with one value of a baseline against the shape of `expected`, by key path. */
function shapeProblems(value: unknown, expected: unknown, path: string): string[] {
  const at = path === "" ? "the baseline" : path;
  if (Array.isArray(expected)) {
    // a list of findings, such as "unused"
    const ok = Array.isArray(value) && value.every((entry) => typeof entry === "string");
    return ok ? [] : [`${at} is not a list of texts`];
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return [`${at} is not an object`];
  }
  const keys = Object.keys(expected as object);
  if (keys.length === 0) {
    // Counts: numbers per offender
    return Object.entries(value)
      .filter(([, numbers]) => !Array.isArray(numbers) || !numbers.every(Number.isInteger))
      .map(([key]) => `${path}["${key}"] is not a list of whole numbers`);
  }
  const unknown = Object.keys(value)
    .filter((key) => !keys.includes(key))
    .map((key) => `${path === "" ? "" : `${path}.`}${key} is no key of the baseline`);
  return [
    ...keys.flatMap((key) => {
      const inner = path === "" ? key : `${path}.${key}`;
      return Object.hasOwn(value, key)
        ? shapeProblems(
            (value as Record<string, unknown>)[key],
            (expected as Record<string, unknown>)[key],
            inner,
          )
        : [`${inner} is missing`];
    }),
    ...unknown,
  ];
}

/**
 * The baseline in `text`, read from `file`, checked against the shape of EMPTY_BASELINE. A hand
 * edit that drops a key or breaks the JSON fails with the file and each key path, such as
 * `code.fileLines is missing`, instead of an error from deep inside a guard.
 */
export function parseBaseline(text: string, file: string): Baseline {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`growth: ${file} is no JSON: ${error instanceof Error ? error.message : ""}`, {
      cause: error,
    });
  }
  const problems = shapeProblems(parsed, EMPTY_BASELINE, "");
  if (problems.length > 0) throw new Error(`growth: ${file}: ${problems.join("; ")}`);
  return parsed as Baseline;
}

export function merge(...results: Comparison[]): Comparison {
  return { grew: results.flatMap((r) => r.grew), stale: results.flatMap((r) => r.stale) };
}

/**
 * Adds `value` to the list under `key`, kept in descending order. Several anonymous functions of a
 * file share a name; a sorted list of their numbers compares without knowing which one is which.
 */
export function addSorted(counts: Counts, key: string, value: number): void {
  const list = (counts[key] ??= []);
  list.push(value);
  list.sort((a, b) => b - a);
}

/** One line of a report, such as "a.ts f: 61 lines, baseline 60". */
const finding = (key: string, value: number, unit: string, note: string) =>
  `${key}: ${String(value)} ${unit}${note}`;

/**
 * Compares numbers per offender with the baseline's. An offender that grew or is new has grown; one
 * that shrank or went leaves the baseline stale, so the room it left cannot be filled again unseen.
 * Under one key each number is matched with the smallest baseline number that still covers it, so
 * a new anonymous function between two old ones counts once and the old ones stay matched.
 */
export function compareCounts(baseline: Counts, current: Counts, unit: string): Comparison {
  const grew: string[] = [];
  const stale: string[] = [];
  for (const key of new Set([...Object.keys(baseline), ...Object.keys(current)])) {
    const was = [...(baseline[key] ?? [])].sort((a, b) => a - b);
    const unmatched: number[] = [];
    for (const value of [...(current[key] ?? [])].sort((a, b) => b - a)) {
      const fit = was.findIndex((w) => w >= value);
      if (fit === -1) {
        unmatched.push(value);
        continue;
      }
      const [old] = was.splice(fit, 1);
      if (old !== undefined && old > value)
        stale.push(finding(key, value, unit, `, baseline ${String(old)}`));
    }
    // what is left on both sides: an old offender that grew, a new one, or one that went
    was.reverse();
    unmatched.forEach((value, i) => {
      const old = was[i];
      grew.push(
        finding(key, value, unit, old === undefined ? ", new" : `, baseline ${String(old)}`),
      );
    });
    for (const old of was.slice(unmatched.length)) {
      stale.push(finding(key, old, unit, " in the baseline, now within the limit"));
    }
  }
  return { grew, stale };
}

/** Compares a list of findings with the baseline's. */
export function compareLists(baseline: string[], current: string[]): Comparison {
  const was = new Set(baseline);
  const now = new Set(current);
  return {
    grew: current.filter((f) => !was.has(f)),
    stale: baseline.filter((f) => !now.has(f)).map((f) => `${f}: gone`),
  };
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value) || typeof value !== "object" || value === null) return value;
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return Object.fromEntries(entries.map(([k, v]) => [k, sortKeys(v)]));
}

/**
 * The baseline as JSON with sorted keys, one offender per line, formatted by Prettier as
 * `npm run lint` checks it. A pull request's diff then shows each change on its own line.
 */
export async function formatBaseline(baseline: Baseline, file: string): Promise<string> {
  const options = (await resolveConfig(file)) ?? {};
  return format(JSON.stringify(sortKeys(baseline), null, 2), { ...options, parser: "json" });
}
