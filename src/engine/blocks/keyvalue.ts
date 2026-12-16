// A key-value block as HTML: each label with its value, as a description list. A value prints as
// text, as a number in the locale of numbers, or as a date in the locale of dates, by the format
// its pair gives, as a column of a table does.
import { parseWallTime } from "../data/values.ts";
import type { WallTime } from "../data/table.ts";
import { markup, type Html } from "../html/html.ts";
import { zoneClock } from "../locale/time-zone.ts";
import type { KeyValueBlock, KeyValuePair } from "../schema/types.ts";
import type { BlockContext } from "./context.ts";
import { BlockError } from "./limits.ts";
import { dateFormatOf, decimalValue, formatOf } from "./values.ts";

/** The date or date and time a pair's text holds, in the report's time zone. */
function wallTime(value: string | number, context: BlockContext, at: string): WallTime {
  const zone = zoneClock(context.locale.timeZone);
  const text = typeof value === "string" ? value : "";
  const wall = parseWallTime(text, "date", zone) ?? parseWallTime(text, "datetime", zone);
  if (wall === undefined) {
    throw new BlockError(
      "block-value",
      "The value is not a date such as 2026-12-31 or a date and time such as 2026-12-31T14:30.",
      `${at}/value`,
    );
  }
  return wall;
}

/** The text a pair's value prints as; `at` is the pair's place in its block. */
function pairText(pair: KeyValuePair, context: BlockContext, at: string): string {
  if (pair.date !== undefined) {
    if (pair.number !== undefined) {
      throw new BlockError("block-format", "A pair has a number or a date format, not both.", at);
    }
    return dateFormatOf(context.locale, pair.date, `${at}/date`)(wallTime(pair.value, context, at));
  }
  if (typeof pair.value === "string" && pair.number === undefined) return pair.value;
  const show = formatOf(context.locale, pair.number, `${at}/number`);
  return show(decimalValue(pair.value, `${at}/value`));
}

/** The pairs as a description list, each in a group of its own so it is not split over a page. */
export function renderPairs(
  pairs: readonly KeyValuePair[],
  context: BlockContext,
  path: string,
): Html {
  const items = pairs.map((pair, i) => {
    const text = pairText(pair, context, `${path}/${String(i)}`);
    return markup`<div><dt>${pair.label}</dt><dd>${text}</dd></div>`;
  });
  return markup`<dl class="ps-keyvalue">${items}</dl>`;
}

/**
 * The block's pairs. Each prints a label and a value, two cells of the report's print budget, as
 * a table of two columns would.
 */
export function renderKeyValue(block: KeyValueBlock, context: BlockContext): Html {
  context.budget?.count("printedCells", block.items.length * 2);
  return renderPairs(block.items, context, "/items");
}
