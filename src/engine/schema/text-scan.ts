// A pass over a document's JSON text before JSON.parse builds it. JSON.parse holds every value of
// the text in memory at once and needs seconds for megabytes of nothing but brackets, all on the
// thread that serves every caller; validation would refuse such a document only afterwards. The
// pass skips strings and counts brackets and commas, so it refuses what validation would refuse
// for its depth or its number of values, before anything is built.
import { stringEnd } from "../data/json-scan.ts";
import type { SchemaError } from "./errors.ts";
import { LIMITS } from "./limits.ts";
import { UNREADABLE } from "./validate.ts";

const QUOTE = 34;
const OPEN_ARRAY = 91;
const CLOSE_ARRAY = 93;
const OPEN_OBJECT = 123;
const CLOSE_OBJECT = 125;
const COMMA = 44;

/** Room for levels and values around a document, such as JSON-RPC's envelope around a request. */
export interface Envelope {
  readonly depth: number;
  readonly values: number;
}

const NONE: Envelope = { depth: 0, values: 0 };

/**
 * Why the JSON text `text` holds a document that nests deeper than LIMITS.depth or holds more than
 * LIMITS.values values, as validation would find after parsing it, or undefined. Each bracket that
 * opens is a value, and so is the value after each comma, so either count is at most the values
 * of the document. A key an object names twice counts twice here, though JSON.parse keeps one: such
 * a document can be refused here that validation would take. Text that is no JSON passes as far as
 * it can be counted; JSON.parse refuses it.
 */
export function unreadableText(text: string, envelope: Envelope = NONE): SchemaError | undefined {
  const depthLimit = LIMITS.depth + envelope.depth;
  const valueLimit = LIMITS.values + envelope.values;
  let depth = 0;
  let opened = 0;
  let commas = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text.charCodeAt(at);
    if (char === QUOTE) {
      at = stringEnd(text, at);
    } else if (char === OPEN_ARRAY || char === OPEN_OBJECT) {
      depth += 1;
      opened += 1;
      if (depth > depthLimit) return UNREADABLE.depth;
      if (opened > valueLimit) return UNREADABLE.values;
    } else if (char === CLOSE_ARRAY || char === CLOSE_OBJECT) {
      depth -= 1;
    } else if (char === COMMA) {
      commas += 1;
      // the values are at least one more than the commas
      if (commas >= valueLimit) return UNREADABLE.values;
    }
  }
  return undefined;
}
