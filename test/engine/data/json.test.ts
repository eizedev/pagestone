// The JSON reader: an array of objects in, columns in the order their keys appear, flat values only,
// limits before the table is built, and keys such as __proto__ as plain column names.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  DataError,
  createJsonReader,
  jsonReader,
  type ColumnType,
  type DataErrorCode,
} from "../../../src/engine/index.ts";

function refuses(run: () => unknown, code: DataErrorCode, place?: object): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof DataError);
    assert.equal(error.code, code);
    if (place !== undefined) assert.deepEqual(error.place, place);
    return true;
  });
}

suite("shape", () => {
  test("an array of objects; columns in the order keys first appear, a missing key is null", () => {
    const table = jsonReader.read('[{"a":1,"b":"x"},{"c":true,"a":2}]');
    assert.deepEqual(table.columns, ["a", "b", "c"]);
    assert.deepEqual(table.rows, [
      [1, "x", null],
      [2, null, true],
    ]);
  });

  test("bytes in UTF-8 with or without a byte order mark", () => {
    const bytes = new TextEncoder().encode('﻿[{"Ort":"Zürich"}]');
    assert.deepEqual(jsonReader.read(bytes).rows, [["Zürich"]]);
  });

  test("an empty array is an empty table", () => {
    assert.deepEqual(jsonReader.read("[]"), { columns: [], rows: [] });
  });

  test("anything but an array of objects is refused", () => {
    refuses(() => jsonReader.read('{"rows":[]}'), "data-shape", {});
    refuses(() => jsonReader.read("[[1,2]]"), "data-shape", { row: 1 });
    refuses(() => jsonReader.read('[{"a":1},null]'), "data-shape", { row: 2 });
  });

  test("a nested object or array is refused with its row, before parsing", () => {
    refuses(() => jsonReader.read('[{"a":1,"b":{"c":2}}]'), "data-shape", { row: 1 });
    refuses(() => jsonReader.read('[{"a":1},{"a":[1]}'), "data-shape", { row: 2 });
    // already parsed data is refused with its column too
    refuses(() => jsonReader.readValue([{ a: 1, b: { c: 2 } }]), "data-shape", {
      row: 1,
      column: 2,
    });
  });

  test("brackets, colons and quotes inside strings do not count", () => {
    // a key that ends in a backslash, and a value with escaped quotes and a bracket
    const table = jsonReader.read(String.raw`[{"a":"[{,:}]","b\\":"say \"x\" {"}]`);
    assert.deepEqual(table.columns, ["a", "b\\"]);
    assert.deepEqual(table.rows, [["[{,:}]", 'say "x" {']]);
  });

  test("a JSON number too small for a double is 0, as JSON.parse reads it", () => {
    assert.deepEqual(jsonReader.read('[{"a":1e-999}]').rows, [[0]]);
  });

  test("a number too large for a double is refused", () => {
    refuses(() => jsonReader.read('[{"a":1e400}]'), "data-value", { row: 1, column: 1 });
  });

  test("invalid JSON gives its line where the parser names a position", () => {
    refuses(() => jsonReader.read('[\n{"a":1},\n{"a":1 "b":2}\n]'), "data-syntax", { line: 3 });
    refuses(() => jsonReader.read('[{"a":1},'), "data-syntax");
  });

  test("deep nesting is refused as a shape, not a crash", () => {
    refuses(() => jsonReader.read("[".repeat(10_000) + "]".repeat(10_000)), "data-shape");
  });
});

suite("parsed data", () => {
  test("readValue applies the same rules to data that is already parsed", () => {
    assert.deepEqual(jsonReader.readValue([{ a: "1" }], { types: { a: "number" } }).rows, [[1]]);
    refuses(() => jsonReader.readValue({ a: 1 }), "data-shape");
    // eslint-disable-next-line no-sparse-arrays -- a hole is what this test is about
    refuses(() => jsonReader.readValue([{ a: 1 }, , { a: 2 }]), "data-shape", { row: 2 });
    refuses(() => jsonReader.readValue([new Date(0)]), "data-shape", { row: 1 });
  });

  test("input that is neither text nor bytes is refused with a code", () => {
    for (const input of [123, {}, null]) {
      refuses(() => jsonReader.read(input as unknown as string), "data-shape");
    }
  });
});

suite("limits", () => {
  test("bytes before parsing, rows before columns, columns as they appear", () => {
    refuses(
      () => createJsonReader({ bytes: 10 }).read("[" + " ".repeat(20) + "]"),
      "data-too-large",
    );
    refuses(
      () => createJsonReader({ rows: 2 }).read('[{"a":1},{"a":2},{"a":3}]'),
      "data-too-many-rows",
    );
    // the row limit fails before the rows' shape is looked at
    refuses(() => createJsonReader({ rows: 2 }).read("[1,2,3]"), "data-too-many-rows");
    refuses(
      () => createJsonReader({ columns: 2 }).read('[{"a":1,"b":2,"c":3}]'),
      "data-too-many-columns",
    );
    refuses(
      () => createJsonReader({ cells: 3 }).read('[{"a":1,"b":2},{"a":3}]'),
      "data-too-many-cells",
    );
  });

  test("rows, keys and nesting are counted before JSON.parse builds anything", () => {
    // the text is cut off: a limit error, not a syntax error, shows the parser never ran
    refuses(
      () => createJsonReader({ rows: 2 }).read('[{"a":1},{"a":2},{"a":3},'),
      "data-too-many-rows",
    );
    refuses(
      () => createJsonReader({ columns: 2 }).read('[{"a":1,"b":2,"c":3},'),
      "data-too-many-columns",
    );
    refuses(
      () => createJsonReader({ cells: 3 }).read('[{"a":1,"b":2},{"a":3,"b":4},'),
      "data-too-many-cells",
    );
    refuses(() => jsonReader.read("[".repeat(1_000_000)), "data-shape");
    refuses(() => jsonReader.read("[{},[1,1,1"), "data-shape", { row: 2 });
    refuses(() => jsonReader.readValue([{ a: Number.NaN }]), "data-value", { row: 1, column: 1 });
  });
});

suite("keys from the data", () => {
  test("plain whole numbers come first in their row, ascending; other keys keep their place", () => {
    const text = '[{"region":"North","02":4,"-1":5,"2025":2,"2024":1},{"2023":3}]';
    assert.deepEqual(jsonReader.read(text).columns, ["2024", "2025", "region", "02", "-1", "2023"]);
  });

  test("__proto__, constructor and prototype are column names, and nothing is polluted", () => {
    const types = JSON.parse('{"constructor":"text"}') as Record<string, ColumnType>;
    const table = jsonReader.read('[{"__proto__":"x","constructor":2,"prototype":3}]', { types });
    assert.deepEqual(table.columns, ["__proto__", "constructor", "prototype"]);
    assert.deepEqual(table.rows, [["x", "2", 3]]);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  test("a nested __proto__ object is refused like any nested value and pollutes nothing", () => {
    const text = '[{"__proto__":{"polluted":1}}]';
    refuses(() => jsonReader.read(text), "data-shape", { row: 1 });
    refuses(() => jsonReader.readValue(JSON.parse(text)), "data-shape", { row: 1, column: 1 });
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  test("a key missing in a row is not read from the prototype", () => {
    const table = jsonReader.read('[{"toString":"x"},{"a":1}]');
    assert.deepEqual(table.rows[1], [null, 1]);
  });
});
