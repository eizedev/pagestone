// The columns a data set declares a type for: refused where the data does not have them, with what
// to do about it.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { DataError, describeError, readDataSets, type DataSet } from "../../../src/engine/index.ts";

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

  test("a missing declared column says to compare the names, or which delimiter to set", () => {
    const hintFor = (set: Partial<DataSet>) => {
      const types = [{ column: "sales", type: "number" as const }];
      const sets: DataSet[] = [{ name: "a", format: "csv", types, ...set }];
      try {
        readDataSets(sets, { timeZone: "UTC" });
      } catch (error) {
        return describeError(error)?.hint ?? "";
      }
      return assert.fail("not refused");
    };
    assert.match(hintFor({ content: "region;sales\nNorth;1\n" }), /set `delimiter` .* to ";"\.$/);
    assert.match(hintFor({ content: "region\tsales\nNorth\t1\n" }), /holds a tab: .* to it\.$/);
    for (const set of [
      { content: "region,Sales\nNorth,1\n" },
      { format: "json", content: '[{"region;Sales":1}]' },
    ] as const) {
      assert.match(hintFor(set), /^Compare the names in `types` .* case included\.$/);
    }
  });

  test("data without columns declares types for nothing it lacks", () => {
    const empty: DataSet[] = [
      { name: "a", format: "json", content: "[]", types: [{ column: "n", type: "number" }] },
    ];
    assert.deepEqual(readDataSets(empty, { timeZone: "UTC" }).get("a"), { columns: [], rows: [] });
  });
});
