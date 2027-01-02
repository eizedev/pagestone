// Turns the output of the schema validator into the errors Pagestone reports: each with its place
// in the document, the keyword of the schema that failed, a code, a message and a hint. The
// validator reports every failure and every summary above it; this keeps the failures, and for a
// choice between forms (anyOf, oneOf) only the form the document meant. Messages and hints come
// from the schema, never from the document, so an error shows no value a caller sent.
//
// It relies on the order of the validator's output: the units of a choice follow the choice. An
// update of @cfworker/json-schema needs test/engine/validate.test.ts read again, not only run.
import type { OutputUnit } from "@cfworker/json-schema";
import type { Node, Place } from "./locate.ts";
import { child, escape, instanceAt, locate, pointer } from "./locate.ts";

/** One problem in a document. The codes are listed on docs/reference/schemas.md. */
export interface SchemaError {
  /** Where in the document, as a JSON Pointer (RFC 6901); "" is the document itself. */
  path: string;
  /** The keyword of the schema that failed, as `<file>#<pointer>`; "" for a check beyond it. */
  schemaPath: string;
  /** What kind of problem: the keyword of the schema, or the name of a check beyond it. */
  code: string;
  message: string;
  /** What to do about it. */
  hint: string;
}

/** The schemas by file name, and the file of the document's own schema. */
export interface SchemaSet {
  schemas: Readonly<Record<string, object>>;
  root: string;
}

interface Context extends SchemaSet {
  document: unknown;
  /** Required and additionalProperties keywords already reported, by their location. */
  reported: Set<string>;
}

/** An error, and the place the validator reported it, to compare depths. */
interface Found {
  error: SchemaError;
  at: string;
}

/** Keywords that only summarise the failures below them. */
const SUMMARY = new Set([
  "properties",
  "patternProperties",
  "propertyNames",
  "items",
  "prefixItems",
  "$ref",
  "allOf",
  "if",
  "then",
  "else",
  // additionalProperties: false reports each extra field again as a boolean schema `false`;
  // additionalProperties itself is reported, with the field's name, by leaf()
  "false",
]);

const ARTICLE: Record<string, string> = {
  object: "an object",
  array: "an array",
  integer: "an integer",
};

/** The description of a schema object, the hint for most keywords it holds. */
function describedAs(node: unknown): string {
  const description = child(node, "description");
  return typeof description === "string" ? description : "";
}

/** An allowed value as a hint shows it: a word as it is, anything else, such as a tab, in JSON. */
const shown = (value: unknown) =>
  typeof value === "string" && /^\w+$/.test(value) ? value : JSON.stringify(value);

const characters = (count: string) => (count === "1" ? "1 character" : `${count} characters`);

/** The message and hint for one failed keyword, from the schema object that holds it. */
function describe(node: Node, keyword: string): Pick<SchemaError, "message" | "hint"> {
  const value = node[keyword];
  const about = describedAs(node);
  const limit = String(value);
  switch (keyword) {
    case "type": {
      const types = [value].flat().map(String);
      const names = types.map((type) => ARTICLE[type] ?? `a ${type}`);
      return { message: `Must be ${names.join(" or ")}.`, hint: about };
    }
    case "const":
      return { message: `Must be ${JSON.stringify(value)}.`, hint: about };
    case "enum":
      return {
        message: "Is not one of the allowed values.",
        hint: `Use one of: ${(value as unknown[]).map(shown).join(", ")}.`,
      };
    case "minLength":
      return { message: "Is too short.", hint: `Use at least ${characters(limit)}.` };
    case "maxLength":
      return { message: "Is too long.", hint: `Use at most ${characters(limit)}.` };
    case "minimum":
      return { message: "Is too small.", hint: `Use a number of at least ${limit}.` };
    case "maximum":
      return { message: "Is too large.", hint: `Use a number of at most ${limit}.` };
    case "minItems":
      return { message: "Has too few entries.", hint: `Give at least ${limit}.` };
    case "maxItems":
      return { message: "Has too many entries.", hint: `Give at most ${limit}.` };
    case "maxProperties":
      return { message: "Has too many names.", hint: `Use at most ${limit}.` };
    case "pattern":
      return { message: "Holds characters or a form that is not allowed.", hint: about };
    case "not":
      return { message: "Is not allowed.", hint: about };
    case "oneOf":
      return { message: "Matches none, or more than one, of the allowed forms.", hint: about };
    default:
      return { message: "Does not match any allowed form.", hint: about };
  }
}

/** An error at the unit's place in the document, or at `name` inside it. */
function report(
  unit: OutputUnit,
  place: Place,
  error: Pick<SchemaError, "code" | "message" | "hint">,
  name?: string,
): Found {
  const path = pointer(unit.instanceLocation) + (name === undefined ? "" : `/${escape(name)}`);
  return { at: unit.instanceLocation, error: { path, schemaPath: place.schemaPath, ...error } };
}

/** The error of a failed keyword, worded from the schema object that holds it. */
function failed(unit: OutputUnit, place: Place): Found {
  return report(unit, place, { code: unit.keyword, ...describe(place.node, place.keyword) });
}

/** One error per required field the object lacks. */
function missing(context: Context, unit: OutputUnit, place: Place): Found[] {
  const object = instanceAt(context.document, unit.instanceLocation);
  const properties = place.node.properties as Node | undefined;
  return (place.node.required as string[])
    .filter((name) => child(object, name) === undefined)
    .map((name) => {
      const hint = describedAs(child(properties, name));
      return report(unit, place, { code: "required", message: "Is missing.", hint }, name);
    });
}

/** One error per field the object has that its schema does not name. */
function extra(context: Context, unit: OutputUnit, place: Place): Found[] {
  const object = instanceAt(context.document, unit.instanceLocation);
  const named = Object.keys(place.node.properties ?? {});
  const patterns = Object.keys(place.node.patternProperties ?? {}).map(
    (source) => new RegExp(source, "u"),
  );
  const hint = named.length > 0 ? `Remove it. Fields here: ${named.join(", ")}.` : "Remove it.";
  return Object.keys(object ?? {})
    .filter((name) => !named.includes(name) && !patterns.some((p) => p.test(name)))
    .map((name) => {
      const error = { code: "additionalProperties", message: "Is not a field here.", hint };
      return report(unit, place, error, name);
    });
}

function leaf(context: Context, unit: OutputUnit): Found[] {
  const place = locate(context.schemas, context.root, unit.keywordLocation);
  if (unit.keyword === "required" || unit.keyword === "additionalProperties") {
    // the validator reports each missing field; one look at the object finds them all
    if (context.reported.has(unit.keywordLocation + unit.instanceLocation)) return [];
    context.reported.add(unit.keywordLocation + unit.instanceLocation);
    return unit.keyword === "required"
      ? missing(context, unit, place)
      : extra(context, unit, place);
  }
  return [failed(unit, place)];
}

function choice(context: Context, unit: OutputUnit, below: OutputUnit[]): Found[] {
  const place = locate(context.schemas, context.root, unit.keywordLocation);
  const prefix = `${unit.keywordLocation}/`;
  const branches = new Map<number, OutputUnit[]>();
  for (const item of below) {
    // it names no form: its keyword location is its place in the document
    if (item.keyword === "false") continue;
    const index = Number(item.keywordLocation.slice(prefix.length).split("/")[0]);
    const branch = branches.get(index);
    if (branch === undefined) branches.set(index, [item]);
    else branch.push(item);
  }
  // the form the document meant fails only further down, or at least is of the right type
  const forms = [...branches.values()].map((items) => failures(context, items));
  const here = unit.instanceLocation;
  const deeper = forms.filter((found) => found.every(({ at }) => at.startsWith(`${here}/`)));
  const typed = forms.filter(
    (found) => !found.some((f) => f.at === here && f.error.code === "type"),
  );
  for (const meant of [deeper, typed]) if (meant.length === 1 && meant[0]) return meant[0];
  return [failed(unit, place)];
}

/** Whether `item` reports on the keyword `unit` names, for the same place in the document. */
function within(item: OutputUnit, unit: OutputUnit): boolean {
  const place = item.instanceLocation;
  return (
    item.keywordLocation.startsWith(`${unit.keywordLocation}/`) &&
    (place === unit.instanceLocation || place.startsWith(`${unit.instanceLocation}/`))
  );
}

/**
 * The units that report on a choice, which follow it in the validator's output. A boolean schema
 * `false` reports its own place as its keyword location; it belongs to the run as well.
 */
function belowChoice(units: readonly OutputUnit[], start: number): OutputUnit[] {
  const unit = units[start];
  let end = start + 1;
  for (; unit !== undefined && end < units.length; end++) {
    const item = units[end];
    if (item === undefined) break;
    const inside =
      item.keyword === "false"
        ? within({ ...item, keywordLocation: `${unit.keywordLocation}/` }, unit)
        : within(item, unit);
    if (!inside) break;
  }
  return units.slice(start + 1, end);
}

function failures(context: Context, units: readonly OutputUnit[]): Found[] {
  const found: Found[] = [];
  const mistyped = new Set<string>();
  for (let index = 0; index < units.length; index++) {
    const unit = units[index];
    if (unit === undefined || SUMMARY.has(unit.keyword)) continue;
    if (unit.keyword === "anyOf" || unit.keyword === "oneOf") {
      const below = belowChoice(units, index);
      index += below.length;
      // a value of a type no form has is told by the `type` beside the choice
      if (mistyped.has(unit.instanceLocation)) continue;
      found.push(...choice(context, unit, below));
    } else {
      if (unit.keyword === "type") mistyped.add(unit.instanceLocation);
      found.push(...leaf(context, unit));
    }
  }
  return found;
}

/** The error of a document the validator refuses for a reason none of the above words. */
const unexplained = ({ root }: SchemaSet): SchemaError => ({
  path: "",
  schemaPath: `${root}#`,
  code: "schema",
  message: "Does not match its schema.",
  hint: `Check the document against ${root}.`,
});

/**
 * The errors of a document from the validator's output, each once. A name a group does not allow
 * is reported by the rule for names alone, not again as a field that is not there.
 */
export function schemaErrors(
  output: readonly OutputUnit[],
  document: unknown,
  set: SchemaSet,
): SchemaError[] {
  const context: Context = { ...set, document, reported: new Set() };
  const errors = failures(context, output).map(({ error }) => error);
  // the validator refuses the document, so it never passes here without a word
  if (output.length > 0 && errors.length === 0) return [unexplained(set)];
  const named = new Set(errors.filter((e) => e.code !== "additionalProperties").map((e) => e.path));
  const seen = new Set<string>();
  return errors.filter((error) => {
    const key = `${error.path}\n${error.code}\n${error.message}`;
    if (seen.has(key) || (error.code === "additionalProperties" && named.has(error.path))) {
      return false;
    }
    seen.add(key);
    return true;
  });
}
