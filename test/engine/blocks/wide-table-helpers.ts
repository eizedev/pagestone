// What the tests of wide tables share: tables of a name and a number of months, each month an amount
// that breaks in a column too narrow for it.
import type { Block } from "../../../src/engine/index.ts";

export const NAMES = [
  "Northwind Trading Company",
  "Donaudampfschifffahrtsgesellschaft",
  "Bluewater",
];
export const AMOUNT = 1450000.5;
export const PRINTED = "£1,450,000.50";
export const money = { style: "currency", currency: "GBP" } as const;

export const months = (count: number) =>
  Array.from({ length: count }, (_, i) => `M${String(i + 1)}`);

/** Rows of a customer and `count` months of AMOUNT, as JSON. */
export const source = (count: number, names: readonly string[] = NAMES) =>
  JSON.stringify(
    names.map((name) => ({
      Customer: name,
      ...one(count),
    })),
  );

/** The amounts of one row over `count` months. */
export const one = (count: number) =>
  Object.fromEntries(months(count).map((month) => [month, AMOUNT]));

export const table = (count: number): Block => ({
  type: "table",
  data: "d",
  columns: [{ column: "Customer" }, ...months(count).map((column) => ({ column, number: money }))],
});

export const text: Block = { type: "text", format: "markdown", content: "Text" };
