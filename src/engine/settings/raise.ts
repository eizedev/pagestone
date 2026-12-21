// What to do about a limit that stopped a request, the one wording for every interface: the ways to
// need less of it, then the setting to raise, for whoever reads it. A limit already at its ceiling
// (ceilings.ts) cannot be raised, so its hint says so instead of sending the reader to the operator.
import { CEILINGS, type CeilingKey } from "./ceilings.ts";
import { variableOf } from "./define.ts";

/**
 * Who reads a hint: a `caller` of the server or of an MCP tool, whose limits an operator sets, or
 * the `operator`, such as whoever runs the command line and so sets its limits.
 */
export type HintReader = "caller" | "operator";

/** How to stay within a limit, and the setting that holds it. */
export interface LimitAdvice {
  /** The ways to need less, each a part of one sentence, such as "Split the text". */
  readonly ways: readonly string[];
  readonly setting: CeilingKey;
}

/**
 * The limit an error met, as describeError (errors.ts) needs it for the hint: the setting that holds
 * it and its value, none for a limit that is fixed, such as one of pivotkit's. `ways` where they
 * differ from those of the error's code.
 */
export type LimitMet =
  | { readonly setting: CeilingKey; readonly limit: number; readonly ways?: readonly string[] }
  | { readonly setting?: undefined; readonly ways?: readonly string[] };

/** `error` with the limit it met, so its problem gets the hint. */
export function atLimit<T extends { met?: LimitMet }>(error: T, met: LimitMet): T {
  error.met = met;
  return error;
}

/** "a", "a, or b", "a, b, or c". */
const either = (ways: readonly string[]) =>
  ways.length < 2 ? ways.join("") : `${ways.slice(0, -1).join(", ")}, or ${ways.at(-1) ?? ""}`;

/** The hint about a limit, whose value was `limit` where it is known, for `reader`. */
export function limitHint(
  { ways, setting }: LimitAdvice,
  limit?: number,
  reader: HintReader = "caller",
): string {
  if (limit !== undefined && limit >= CEILINGS[setting].max)
    return `${either(ways)}: ${setting} is at its ceiling already and cannot be raised.`;
  if (reader === "caller") return `${either([...ways, `ask the operator to raise ${setting}`])}.`;
  const raise = `raise ${setting}: set ${variableOf(setting)}, or the key in the configuration file`;
  return `${either([...ways, raise])}.`;
}

/** The hint of an error that met `met`, whose code names `ways` to need less. */
export function metHint(met: LimitMet, ways: readonly string[] = [], reader?: HintReader): string {
  const own = met.ways ?? ways;
  if (met.setting === undefined) return `${either(own)}.`;
  return limitHint({ ways: own, setting: met.setting }, met.limit, reader);
}
