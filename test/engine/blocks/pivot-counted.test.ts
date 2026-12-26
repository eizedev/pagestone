// What the pivot block changes on the way to pivotkit and back, so that long texts are counted
// before they are made (pivot/counted.ts), against pivotkit's own grid: the pivot stays the same.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { computePivot, encode, normalize, toGrid, type View } from "pivotkit-core";
import { withoutListSorts } from "../../../src/engine/blocks/pivot/counted.ts";
import { fails } from "./helpers.ts";
import { render, sales } from "./pivot-helpers.ts";

type Item = string | number | null;

/** The items of the sorted fields, in no order, and the texts of the lists. */
const CASES: Record<string, { items: Item[]; texts: Item[] }> = {
  texts: { items: ["b", "a", "c"], texts: ["z", "x", "y"] },
  "empty items": { items: ["b", null, "a", ""], texts: ["z", "x", "y", "w"] },
  "empty texts": { items: ["b", "a", "c"], texts: [null, "x", null] },
  "no text at all": { items: ["b", "a", "c"], texts: [null, null, null] },
  "one text in each group": { items: ["b", "a", "c"], texts: ["x", "x", "x"] },
  "one group": { items: ["b", "b"], texts: ["x", "y"] },
  "numbers as text": { items: ["10", "9", "1"], texts: ["2", "10", "1"] },
  numbers: { items: [10, 9, 1], texts: [2, 10, 1] },
  "month names": { items: ["Mar", "Jan", "Feb"], texts: ["Jan", "Mar", "Feb"] },
};
const value = { field: "text", agg: "listUnique" };

/** The texts of pivotkit's grid of `view`. */
const gridOf = (data: ReturnType<typeof encode>, view: View) =>
  toGrid(computePivot(data, view, { strict: true })).rows.map((cells) =>
    cells.map((cell) => cell?.text),
  );

suite("a sort by a list of texts", () => {
  for (const [name, { items, texts }] of Object.entries(CASES)) {
    for (const order of ["asc", "desc"]) {
      test(`${name}, ${order}: rows and columns stand as pivotkit sorts them`, () => {
        const data = encode(
          items.flatMap((row, i) =>
            items.map((col, j) => ({ row, col, text: texts[(i + j) % texts.length] ?? null })),
          ),
        );
        const sorts = [
          ["row", "col"].map((field) => ({ field, by: "value", order, value })),
          // by the lists of one column, not of the whole row
          [{ field: "row", by: "value", order, value, column: [items[0]] }],
        ];
        for (const sort of sorts) {
          const given = { rows: ["row"], cols: ["col"], values: [value], sort };
          const { view, issues } = normalize(given, data);
          assert.deepEqual(issues, []);
          const sorted = withoutListSorts(view);
          assert.ok(sorted.sort.every(({ by }) => by === "label"));
          assert.deepEqual(gridOf(data, sorted), gridOf(data, view));
        }
      });
    }
  }

  test("a sort by a number, by label or in an order of its own stays", () => {
    const data = encode([{ row: "a", col: "b", other: "c", text: "x", n: 1 }]);
    const sort = [
      { field: "row", by: "value", order: "desc", value: { field: "n", agg: "sum" } },
      { field: "col", by: "label", order: "desc" },
      { field: "other", by: "custom", order: "asc", items: ["c"] },
    ];
    const { view } = normalize(
      { rows: ["row", "other"], cols: ["col"], values: [value], sort },
      data,
    );
    assert.deepEqual(withoutListSorts(view), view);
  });
});

test("a text counts as its format prints it", () => {
  const long = { ...sales, rows: sales.rows.map((row) => ["y".repeat(2000), ...row.slice(1)]) };
  const pivot = (format: string) => () =>
    render(
      { view: { rows: ["product"], values: [{ field: "region", agg: "first", format }] } },
      undefined,
      long,
      { limits: { outputBytes: 3000 } },
    );
  // a number of bytes prints nothing for a text
  assert.doesNotMatch(pivot("bytes")(), /yy/);
  fails(pivot("text"), "block-too-large");
});
