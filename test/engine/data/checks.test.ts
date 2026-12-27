// What a data set asks of its data beyond the types: a value in every row of a required column, and
// a least number of rows. Without the two fields, blank values and short data read as they always did.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  csvReader,
  DataError,
  readDataSets,
  validateRequest,
  type DataSet,
} from "../../../src/engine/index.ts";
import { CEILINGS } from "../../../src/engine/settings/ceilings.ts";
import { brief, errors, report } from "../documents.ts";

type Types = NonNullable<DataSet["types"]>;

/** The table of one data set, read as `set` says. */
const read = (set: Omit<DataSet, "name">) =>
  readDataSets([{ name: "a", ...set }], { timeZone: "UTC" }).get("a");

/** The error reading `set` ends with: its code, place, path and message. */
function refusal(set: Omit<DataSet, "name">) {
  try {
    read(set);
  } catch (error) {
    assert.ok(error instanceof DataError);
    const { code, place, path, message } = error;
    return { code, place, path, message };
  }
  return assert.fail("not refused");
}

const amount: Types = [{ column: "amount", type: "number", required: true }];
const optional: Types = [{ column: "amount", type: "number" }];

suite("a required column refuses", () => {
  test("a blank CSV value of each type, with its row, line and column", () => {
    for (const type of ["text", "number", "date", "datetime"] as const) {
      const types: Types = [{ column: "b", type, required: true }];
      for (const blank of ["", "  ", "\u00a0", '"\n"']) {
        // the first value spans two lines, so the row and the line differ by more than the header
        const content = `a,b\n"x\ny",${blank}\n`;
        assert.deepEqual(refusal({ format: "csv", types, content }), {
          code: "data-value-missing",
          place: { row: 1, line: 2, column: 2 },
          path: "/data/0",
          message:
            "row 1, line 2, column 2: The column is declared as required; the value is blank.",
        });
      }
    }
  });

  test("a JSON null, a missing key and blank text", () => {
    for (const row of ['{"amount":null}', '{"other":1}', '{"amount":" "}']) {
      const content = `[{"amount":1},${row}]`;
      const { code, place } = refusal({ format: "json", types: amount, content });
      assert.deepEqual([code, place], ["data-value-missing", { row: 2, column: 1 }], row);
    }
  });
});

suite("a required column", () => {
  test("takes 0 and false, and says nothing about the other columns", () => {
    const csv = read({ format: "csv", types: amount, content: "amount,note\n0,\n" });
    assert.deepEqual(csv?.rows, [[0, ""]]);
    const types: Types = [{ column: "amount", type: "text", required: true }];
    const json = '[{"amount":false,"note":null},{"amount":0}]';
    assert.deepEqual(read({ format: "json", types, content: json })?.rows, [
      ["false", null],
      ["0", null],
    ]);
  });

  test("without a type keeps its values as the format gives them, and refuses a blank one", () => {
    const types: Types = [{ column: "met", required: true }];
    const json = (text: string) => ({ format: "json", types, content: text }) as const;
    assert.deepEqual(read(json('[{"met":false},{"met":0},{"met":"x"}]'))?.rows, [
      [false],
      [0],
      ["x"],
    ]);
    assert.deepEqual(read({ format: "csv", types, content: "met\n 01\n" })?.rows, [[" 01"]]);
    assert.equal(refusal(json('[{"met":null}]')).code, "data-value-missing");
    assert.equal(
      refusal({ format: "csv", types, content: "a,met\n1,\n" }).code,
      "data-value-missing",
    );
    assert.equal(refusal(json('[{"other":1}]')).code, "data-option");
  });

  test("is missing from rows without any key, while data without rows lacks nothing", () => {
    const { code, path } = refusal({ format: "json", types: amount, content: "[{},{}]" });
    assert.deepEqual([code, path], ["data-option", "/data/0/types/0"]);
    assert.deepEqual(read({ format: "json", types: amount, content: "[]" })?.rows, []);
    assert.deepEqual(read({ format: "csv", types: amount, content: "amount\n" })?.rows, []);
  });

  test("is given to a reader as a list of names", () => {
    for (const required of ["amount", [1], {}]) {
      const options = { required } as unknown as { required: string[] };
      assert.throws(() => csvReader.read("amount\n1\n", options), { code: "data-option" });
    }
  });

  test("not asked for, or set to false, leaves a blank value as null", () => {
    const off: Types = [{ column: "amount", type: "number", required: false }];
    for (const types of [optional, off]) {
      const table = read({ format: "csv", types, content: "a,amount\nx,\n" });
      assert.deepEqual(table?.rows, [["x", null]]);
      assert.equal(read({ format: "json", types, content: "[{},{}]" })?.rows.length, 2);
    }
  });
});

suite("the least number of rows", () => {
  test("refuses fewer rows, with both numbers, and takes as many or more", () => {
    const csv = (minRows: number, content = "a\n1\n2\n") =>
      ({ format: "csv", minRows, content }) as const;
    assert.deepEqual(refusal(csv(3)), {
      code: "data-too-few-rows",
      place: {},
      path: "/data/0",
      message: "The data has 2 rows; the data set requires at least 3.",
    });
    assert.match(refusal(csv(2, "a\n1\n")).message, /has 1 row;/);
    assert.equal(read(csv(2))?.rows.length, 2);
    assert.equal(read(csv(1))?.rows.length, 2);
  });

  test("refuses data without rows or columns, in both formats", () => {
    for (const set of [
      { format: "csv", content: "" },
      { format: "csv", content: "amount\n" },
      { format: "json", content: "[]" },
    ] as const) {
      const { code, message } = refusal({ ...set, minRows: 1, types: amount });
      assert.equal(code, "data-too-few-rows");
      assert.match(message, /has 0 rows;/);
    }
  });

  test("names a renamed column before it counts the rows", () => {
    const set = { format: "csv", minRows: 9, types: amount, content: "net\n1\n" } as const;
    assert.equal(refusal(set).code, "data-option");
  });
});

test("the schema takes a whole number of rows from 1 to the ceiling, and true or false", () => {
  const found = (set: object) => {
    const data = [{ name: "a", format: "csv", ...set }];
    const result = validateRequest({ schemaVersion: 1, report: report(), data });
    return result.valid ? [] : brief(errors(result));
  };
  const most = CEILINGS["limits.data.rows"].max;
  assert.deepEqual(found({ minRows: 1, types: amount }), []);
  assert.deepEqual(found({ minRows: most }), []);
  assert.deepEqual(found({ minRows: 0 }), ["/data/0/minRows minimum"]);
  assert.deepEqual(found({ minRows: most + 1 }), ["/data/0/minRows maximum"]);
  assert.deepEqual(found({ minRows: 1.5 }), ["/data/0/minRows type"]);
  assert.deepEqual(found({ types: [{ column: "amount", required: true }] }), []);
  for (const entry of [{}, { required: false }]) {
    const types = [{ column: "amount", ...entry }];
    assert.deepEqual(found({ types }), ["/data/0/types/0/type required"]);
  }
  const types = [{ column: "amount", type: "number", required: "yes" }];
  assert.deepEqual(found({ types }), ["/data/0/types/0/required type"]);
});
