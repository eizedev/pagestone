// What the pivot block changes on the way to pivotkit and back, so that long texts are counted
// before they are made (pivot/counted.ts), against pivotkit's own grid: the pivot stays the same.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { computePivot, encode, normalize, toGrid, type View } from "pivotkit-core";
import {
  withoutListSorts,
  withoutLongCalendars,
} from "../../../src/engine/blocks/pivot/counted.ts";
import { jsonReader } from "../../../src/engine/index.ts";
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

suite("a long text in a format of numbers", () => {
  const print = (text: string, format: string) => {
    const rows = sales.rows.map((row) => [text, ...row.slice(1)]);
    const view = { rows: ["product"], values: [{ field: "region", agg: "first", format }] };
    return render({ view }, undefined, { ...sales, rows });
  };

  test("the longest exact decimals of a number still read as one", () => {
    // the smallest number JavaScript has, with all its digits
    const digits = `0.${"0".repeat(323)}${"4940656458412465".padEnd(751, "1")}`;
    assert.equal(print(digits, "integer"), print("0", "integer"));
    assert.equal(print(digits, "bytes"), print("0", "bytes"));
  });

  test("a longer one prints as a text that is no number", () => {
    const zeros = "0".repeat(1101);
    assert.ok(print(zeros, "number:2").includes(zeros));
    assert.ok(print(zeros, "date").includes(zeros));
    assert.equal(print(zeros, "bytes"), print("no number", "bytes"));
    assert.equal(print(zeros, "duration"), print("no number", "duration"));
  });
});

suite("a field of month names", () => {
  /** Rows with `spellings` of three months. */
  const rowsOf = (spellings: number) =>
    Array.from({ length: spellings }, (_, i) => ({
      month: `${" ".repeat(Math.floor(i / 3))}${String(["Mar", "Jan", "Feb"][i % 3])}`,
      n: 1,
    }));
  /** The view of a pivot by `month` of such rows, and the data. */
  const pivotOf = (spellings: number, sort: object[] = []) => {
    const data = encode(rowsOf(spellings));
    const given = { rows: ["month"], values: [{ field: "n", agg: "sum" }], sort };
    return { view: normalize(given, data).view, data };
  };

  test("sorts by the calendar with 500 spellings, and by label with more", () => {
    const some = pivotOf(500);
    assert.deepEqual(withoutLongCalendars(some.view, some.data), some.view);
    const many = pivotOf(501);
    const { sort } = withoutLongCalendars(many.view, many.data);
    assert.deepEqual(sort, [{ field: "month", by: "label", order: "asc" }]);
  });

  test("prints so", () => {
    const byLabel = [{ field: "month", by: "label" }];
    for (const axis of ["rows", "cols"]) {
      const print = (spellings: number, sort: object[]) => {
        const table = jsonReader.read(JSON.stringify(rowsOf(spellings)));
        const view = { [axis]: ["month"], values: [{ field: "n", agg: "sum" }], sort };
        return render({ view }, undefined, table, { limits: { pivotValueColumns: 600 } });
      };
      assert.notEqual(print(500, []), print(500, byLabel), axis);
      assert.equal(print(501, []), print(501, byLabel), axis);
    }
  });

  test("prints beside as many sorts of other fields as pivotkit takes", () => {
    const others = Array.from({ length: 64 }, (_, i) => `f${String(i)}`);
    const empty = Object.fromEntries(others.map((name) => [name, null]));
    const table = jsonReader.read(JSON.stringify(rowsOf(501).map((row) => ({ ...row, ...empty }))));
    const sort = others.map((field) => ({ field, by: "label" }));
    const view = { rows: ["month"], values: [{ field: "n", agg: "sum" }], sort };
    assert.match(render({ view }, undefined, table), /Jan/);
  });

  test("keeps a sort of its own, and is left alone where the view does not show it", () => {
    const sorted = pivotOf(501, [{ field: "month", by: "label", order: "desc" }]);
    assert.deepEqual(withoutLongCalendars(sorted.view, sorted.data), sorted.view);
    const hidden = { ...pivotOf(501).view, rows: ["n"] };
    assert.deepEqual(withoutLongCalendars(hidden, sorted.data), hidden);
  });
});
