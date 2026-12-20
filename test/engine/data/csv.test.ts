// The CSV reader: RFC 4180 fields, the delimiter, the header row, line ends, the encoding and the
// limits, each checked before the work it guards.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  createCsvReader,
  csvReader,
  DataError,
  checkRender,
  RenderWarningsError,
  validateRequest,
  type ColumnType,
  type DataErrorCode,
  type DataSet,
} from "../../../src/engine/index.ts";
import { cpuTime } from "../cpu-time.ts";

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

function refuses(run: () => unknown, code: DataErrorCode, place?: object): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof DataError);
    assert.equal(error.code, code);
    if (place !== undefined) assert.deepEqual(error.place, place);
    return true;
  });
}

suite("fields", () => {
  test("quoted fields hold delimiters, line breaks and doubled quotes", () => {
    const table = csvReader.read('name,note\r\n"a,b","say ""hi""\r\nnext"\r\n');
    assert.deepEqual(table.columns, ["name", "note"]);
    assert.deepEqual(table.rows, [["a,b", 'say "hi"\r\nnext']]);
  });

  test("lines end in CRLF, LF or CR; a final line break adds no row", () => {
    for (const text of [
      "a,b\r\n1,2\r\n3,4\r\n",
      "a,b\n1,2\n3,4\n",
      "a,b\r1,2\r3,4",
      "a,b\n1,2\n3,4",
    ]) {
      assert.deepEqual(csvReader.read(text).rows, [
        ["1", "2"],
        ["3", "4"],
      ]);
    }
  });

  test("an empty line is a row with one empty value; breaks at the end add none", () => {
    assert.deepEqual(csvReader.read("a\n1\n\n2\n\r\n\n").rows, [["1"], [""], ["2"]]);
    refuses(() => csvReader.read("a,b\n1,2\n\n3,4\n"), "data-shape", { row: 2, line: 3 });
    assert.deepEqual(csvReader.read("a,b\n,\n").rows, [["", ""]]);
  });

  test("many empty lines take linear time", () => {
    const { result: table, ms } = cpuTime(() =>
      csvReader.read("a\n" + "\n".repeat(99_000) + "x\n"),
    );
    assert.equal(table.rows.length, 99_001);
    assert.ok(ms < 1000, "read 99,000 empty lines in under a second");
  });

  test("values keep their spaces", () => {
    assert.deepEqual(csvReader.read("a\n  x  \n").rows, [["  x  "]]);
  });

  test("a quote that is never closed names the line it opens on", () => {
    refuses(() => csvReader.read('a,b\n1,2\n3,"open\nmore\n'), "data-syntax", { line: 3 });
  });

  test("text after a closing quote is refused", () => {
    refuses(() => csvReader.read('a\n"x"y\n'), "data-syntax", { line: 2 });
  });

  test("a quote inside a field without quotes is refused", () => {
    refuses(() => csvReader.read('a\n5" display\n'), "data-syntax", { line: 2 });
  });

  test("the line count goes on after a line break inside quotes", () => {
    refuses(() => csvReader.read('a,b\n"x\ny",1\n1\n'), "data-shape", { row: 2, line: 4 });
  });
});

suite("delimiter and header", () => {
  test("the delimiter is the one named, never guessed", () => {
    assert.deepEqual(csvReader.read("a;b\n1;2\n").rows, [["1;2"]]);
    assert.deepEqual(csvReader.read("a;b\n1;2\n", { delimiter: ";" }).rows, [["1", "2"]]);
    assert.deepEqual(csvReader.read("a\tb\n1\t2\n", { delimiter: "\t" }).rows, [["1", "2"]]);
    assert.deepEqual(csvReader.read("a|b\n1|2\n", { delimiter: "|" }).rows, [["1", "2"]]);
  });

  test("an unknown delimiter is refused", () => {
    // a caller's schema can send any text, whatever the type says
    const options = JSON.parse('{ "delimiter": "\\"" }') as { delimiter: ";" };
    refuses(() => csvReader.read("a\n", options), "data-option");
  });

  test("without a header row the columns are column1, column2, ...", () => {
    const table = csvReader.read("1,2\n3,4\n", { header: false });
    assert.deepEqual(table.columns, ["column1", "column2"]);
    assert.equal(table.rows.length, 2);
  });

  test("a column without a name and a repeated name are refused", () => {
    refuses(() => csvReader.read("a, \n1,2\n"), "data-header", { line: 1, column: 2 });
    refuses(() => csvReader.read("a,b,a\n1,2,3\n"), "data-header", { line: 1, column: 3 });
  });

  test("every row is as wide as the first", () => {
    refuses(() => csvReader.read("a,b\n1,2\n3\n"), "data-shape", { row: 2, line: 3 });
    refuses(() => csvReader.read("a,b\n1,2,3\n"), "data-shape", { row: 1, line: 2 });
  });

  test("a short row after a first row of one value that holds another delimiter names it", () => {
    // a semicolon file read with the default comma: a decimal comma makes the rows two values
    const hinted = (text: string, options = {}) => {
      try {
        csvReader.read(text, options);
      } catch (error) {
        assert.ok(error instanceof DataError && error.code === "data-shape");
        return error.message;
      }
      assert.fail("no shape error");
    };
    assert.match(hinted("region;sales\nNorth;1,5\n"), /holds ";"/);
    assert.match(hinted("a\tb\n1,5\tx\n"), /holds a tab/);
    assert.match(hinted("a|b\n1;2|3\n", { delimiter: ";" }), /holds "\|"/);
    assert.doesNotMatch(hinted("a,b\n1,2,3\n"), /holds/);
  });

  test("empty input is an empty table; a header alone has no rows", () => {
    assert.deepEqual(csvReader.read(""), { columns: [], rows: [] });
    assert.deepEqual(csvReader.read("a,b\r\n"), { columns: ["a", "b"], rows: [] });
  });
});

suite("a data set read as one column", () => {
  /** A request that shows one CSV data set as a table. */
  const request = (set: Omit<DataSet, "name" | "format">) => {
    const checked = validateRequest({
      schemaVersion: 1,
      data: [{ name: "sales", format: "csv", ...set }],
      report: { schemaVersion: 1, sections: [{ blocks: [{ type: "table", data: "sales" }] }] },
    });
    assert.ok(checked.valid, JSON.stringify(checked));
    return checked.value;
  };
  /** The codes and paths of the warnings of checking that request as a render does. */
  const warningsOf = async (set: Omit<DataSet, "name" | "format">) =>
    (await checkRender(request(set), {})).map(({ code, path }) => ({ code, path }));
  const warned = [{ code: "data-delimiter", path: "/data/0" }];

  test("warns with data-delimiter when another delimiter splits its first rows alike", async () => {
    assert.deepEqual(await warningsOf({ content: "region;sales;target\nNorth;120;100\n" }), warned);
    assert.deepEqual(
      await warningsOf({ content: "region|sales\nNorth|120\n", delimiter: ";" }),
      warned,
    );
    assert.deepEqual(await warningsOf({ content: "a\tb\n1\t2\n", header: false }), warned);
  });

  test("fails a render that fails on warnings", async () => {
    const content = "region;sales\nNorth;120\n";
    await assert.rejects(
      checkRender(request({ content }), { failOn: "warning" }),
      (error) => error instanceof RenderWarningsError,
    );
  });

  test("stays silent for data read with its delimiter, or a name that only holds one", async () => {
    assert.deepEqual(
      await warningsOf({ content: "region;sales\nNorth;120\n", delimiter: ";" }),
      [],
    );
    assert.deepEqual(await warningsOf({ content: "Notes | remarks\nfirst\nsecond\n" }), []);
    assert.deepEqual(await warningsOf({ content: "region\nNorth;South\n" }), []);
    assert.deepEqual(await warningsOf({ content: "region;sales\n" }), []);
  });
});

suite("encoding", () => {
  test("UTF-8 with and without a byte order mark", () => {
    const expected = { columns: ["Größe"], rows: [["Zürich"]] };
    assert.deepEqual(csvReader.read(utf8("Größe\nZürich\n")), expected);
    assert.deepEqual(csvReader.read(utf8("﻿Größe\nZürich\n")), expected);
    assert.deepEqual(csvReader.read("﻿Größe\nZürich\n"), expected);
  });

  test("bytes that are not UTF-8 are refused, not guessed", () => {
    // "Zürich" in Windows-1252
    refuses(
      () => csvReader.read(new Uint8Array([0x5a, 0xfc, 0x72, 0x69, 0x63, 0x68])),
      "data-encoding",
    );
    refuses(() => csvReader.read(new Uint8Array([0xff, 0xfe, 0x61, 0x00])), "data-encoding");
  });
});

suite("limits", () => {
  test("the byte limit is checked before decoding", () => {
    // invalid UTF-8 over the limit fails on the size: decoding never started
    refuses(
      () => createCsvReader({ bytes: 10 }).read(new Uint8Array(11).fill(0xff)),
      "data-too-large",
    );
    refuses(() => createCsvReader({ bytes: 11 }).read("ä".repeat(6)), "data-too-large");
  });

  test("the column limit stops a row as soon as it is crossed", () => {
    refuses(() => createCsvReader({ columns: 2 }).read("a,b,c\n"), "data-too-many-columns", {
      line: 1,
    });
  });

  test("the row limit stops at the first row over it; later rows are never read", () => {
    const text = "a\n1\n2\n3\n" + '"never closed';
    // the broken last line is never reached: the row limit stops at row 3
    refuses(() => createCsvReader({ rows: 2 }).read(text), "data-too-many-rows");
    assert.equal(createCsvReader({ rows: 2 }).read("a\n1\n2\n").rows.length, 2);
  });

  test("the cell limit counts rows times columns", () => {
    refuses(() => createCsvReader({ cells: 3 }).read("a,b\n1,2\n3,4\n"), "data-too-many-cells");
    assert.equal(createCsvReader({ cells: 4 }).read("a,b\n1,2\n3,4\n").rows.length, 2);
  });

  test("a limit that is no whole number of at least 1 is refused", () => {
    for (const rows of [0, -1, 1.5, Number.NaN]) {
      refuses(() => createCsvReader({ rows }).read("a\n"), "data-option");
    }
  });
});

suite("names from the data", () => {
  test("__proto__ and constructor are column names like any other", () => {
    // as a schema sends them: JSON.parse makes "__proto__" an own key
    const types = JSON.parse('{"__proto__":"number","constructor":"number"}') as Record<
      string,
      ColumnType
    >;
    const table = csvReader.read("__proto__,constructor\n1,2\n", { types });
    assert.deepEqual(table.columns, ["__proto__", "constructor"]);
    assert.deepEqual(table.rows, [[1, 2]]);
    assert.equal(Object.getPrototypeOf({}), Object.prototype);
    assert.equal(({} as Record<string, unknown>).polluted, undefined);
  });

  test("a type is looked up as an own property: inherited names declare nothing", () => {
    const table = csvReader.read("toString,valueOf\nx,y\n", { types: {} });
    assert.deepEqual(table.rows, [["x", "y"]]);
  });
});
