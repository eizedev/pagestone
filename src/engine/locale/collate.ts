// The order of text, for sorting rows: the collation of the language aspect, never the machine's.
// Numbers inside text sort by their value, so "Item 9" comes before "Item 10".
import type { ResolvedLocale } from "./resolve.ts";

/** Compares two texts as a reader of the report's language expects them in order. */
export function textOrder(locale: ResolvedLocale): (a: string, b: string) => number {
  return new Intl.Collator(locale.language, { numeric: true }).compare;
}
