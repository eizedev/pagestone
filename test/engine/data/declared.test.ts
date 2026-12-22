// The columns a data set declares a type for: refused where the data does not have them, with what
// to do about it.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { columnIndex } from "../../../src/engine/blocks/table/rows.ts";
import {
  DataError,
  describeError,
  readDataSets,
  renderBlock,
  resolveLocale,
  type DataSet,
} from "../../../src/engine/index.ts";

suite("declared column types", () => {
  test("a declared column the data does not have is refused at its entry", () => {
    const declared: DataSet[] = [
      { name: "a", format: "json", content: '[{"x":1}]' },
      {
        name: "b",
        format: "csv",
        content: "x\n1\n",
        types: [
          { column: "x", type: "number" },
          { column: "__proto__", type: "date" },
        ],
      },
    ];
    assert.throws(
      () => readDataSets(declared, { timeZone: "UTC" }),
      (error) =>
        error instanceof DataError &&
        error.code === "data-option" &&
        error.path === "/data/1/types/1",
    );
  });

  test("data without columns declares types for nothing it lacks", () => {
    const empty: DataSet[] = [
      { name: "a", format: "json", content: "[]", types: [{ column: "n", type: "number" }] },
    ];
    assert.deepEqual(readDataSets(empty, { timeZone: "UTC" }).get("a"), { columns: [], rows: [] });
  });
});

/** The hint of the engine error `run` fails with. */
function hintOf(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return describeError(error)?.hint ?? "";
  }
  return assert.fail("not refused");
}

/** The tables of one data set `a`, read as `set` says. */
const read = (set: Omit<DataSet, "name">) =>
  readDataSets([{ name: "a", ...set }], { timeZone: "UTC" });

suite("the hint of a column the data does not have", () => {
  const types = [{ column: "sales", type: "number" as const }];
  const csv = (content: string, header = true) =>
    hintOf(() => read({ format: "csv", types, content, header }));

  test("names the delimiter to set, or says to compare the names", () => {
    assert.match(csv("region;sales\nNorth;1\n"), /give the data set `"delimiter": ";"`\.$/);
    assert.match(csv("region\tsales\nNorth\t1\n"), /holds a tab: .* `"delimiter": "\\t"`\.$/);
    assert.match(csv("region,Sales\nNorth,1\n"), /^Compare the names in `types` /);
    assert.match(csv("North,1\n", false), /named `column1`, `column2`/);
    const json = () => read({ format: "json", types, content: '[{"region;Sales":1}]' });
    assert.match(hintOf(json), /^Compare the names in `types` /);
  });

  test("names the delimiter for a block's column too, when the data set declares no types", () => {
    const inBlock = (set: Omit<DataSet, "name">) => {
      const table = read(set).get("a") ?? assert.fail("no table");
      return hintOf(() => columnIndex(table, "sales", "/columns/0/column"));
    };
    const content = "region;sales\nNorth;1\n";
    assert.match(inBlock({ format: "csv", content }), /`"delimiter": ";"`/);
    const bare = { format: "csv", content: "North,1\n", header: false } as const;
    assert.match(inBlock(bare), /named `column1`, `column2`/);
    const json = '[{"region;sales":1}]';
    assert.match(inBlock({ format: "json", content: json }), /^Correct the name/);
  });

  test("names the delimiter for a pivot's field, not for another error of its view", () => {
    const table = read({ format: "csv", content: "region;sales\nNorth;1\n" }).get("a");
    const context = { locale: resolveLocale({ tag: "en-GB" }), data: () => table };
    const pivot = (view: Record<string, unknown>) =>
      hintOf(() => renderBlock({ type: "pivot", data: "a", view }, context));
    assert.match(pivot({ rows: ["region"] }), /`"delimiter": ";"`/);
    assert.equal(pivot({ nope: 1 }), "");
  });
});
