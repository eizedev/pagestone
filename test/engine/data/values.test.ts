// Typed values: numbers and dates only where a column is declared, read from one fixed form each,
// as wall-clock values that do not depend on the machine's locale or time zone.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import {
  csvReader,
  DataError,
  jsonReader,
  type Cell,
  type ColumnType,
  type DataErrorCode,
} from "../../../src/engine/index.ts";

/** The one value of column "v" in a CSV with the given type and options. */
function csvValue(text: string, type: ColumnType, options: object = {}): Cell {
  const quoted = `"${text.replaceAll('"', '""')}"`;
  return csvReader.read(`v\n${quoted}\n`, { types: { v: type }, ...options }).rows[0]?.[0] ?? null;
}

function refuses(run: () => unknown, code: DataErrorCode): void {
  assert.throws(run, (error: unknown) => error instanceof DataError && error.code === code);
}

const wall = (kind: "date" | "datetime", iso: string): Cell => ({
  kind,
  ms: Date.parse(iso + "Z"),
});

// the machine's zone must not matter: run every case in a zone far from UTC
const machineZone = process.env.TZ;
before(() => {
  process.env.TZ = "Pacific/Kiritimati";
  assert.equal(
    new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset(),
    -840,
    "the machine zone is UTC+14 for these tests",
  );
});
after(() => {
  if (machineZone === undefined) delete process.env.TZ;
  else process.env.TZ = machineZone;
});

suite("numbers", () => {
  test("one form: sign, digits, a decimal mark, an exponent", () => {
    assert.equal(csvValue("-1234.5", "number"), -1234.5);
    assert.equal(csvValue("+.5", "number"), 0.5);
    assert.equal(csvValue("1e3", "number"), 1000);
    assert.equal(csvValue(" 7 ", "number"), 7);
    assert.equal(csvValue("-0", "number"), 0);
    assert.ok(Object.is(csvValue("-0", "number"), 0));
  });

  test("a comma as decimal mark only when the options say so", () => {
    assert.equal(csvValue("1234,5", "number", { decimal: "," }), 1234.5);
    refuses(() => csvValue("1234,5", "number"), "data-value");
    refuses(() => csvValue("1.5", "number", { decimal: "," }), "data-value");
  });

  test("thousands separators, hex, Infinity and words are refused", () => {
    for (const text of ["1,234.5", "1 234", "0x10", "Infinity", "NaN", "1e400", "12abc", "-"]) {
      refuses(() => csvValue(text, "number"), "data-value");
    }
  });

  test("a number a double cannot keep exact is refused, never rounded", () => {
    assert.equal(csvValue("9007199254740991", "number"), Number.MAX_SAFE_INTEGER);
    assert.equal(csvValue("0.000", "number"), 0);
    for (const text of ["12345678901234567890", "-9007199254740993", "1e-999", "0.5e-400"]) {
      refuses(() => csvValue(text, "number"), "data-value");
    }
    refuses(() => jsonReader.read('[{"id":12345678901234567890}]'), "data-value");
  });

  test("a blank value is null", () => {
    assert.equal(csvValue("  ", "number"), null);
  });

  test("an undeclared CSV column stays text", () => {
    assert.deepEqual(csvReader.read("v\n12\n").rows, [["12"]]);
  });
});

suite("dates", () => {
  test("a date is an ISO calendar date that exists", () => {
    assert.deepEqual(csvValue("2026-12-31", "date"), wall("date", "2026-12-31T00:00:00"));
    assert.deepEqual(csvValue("2024-02-29", "date"), wall("date", "2024-02-29T00:00:00"));
    for (const text of [
      "2026-02-29",
      "2026-13-01",
      "31.12.2026",
      "12/31/2026",
      "2026-12-31T10:00",
    ]) {
      refuses(() => csvValue(text, "date"), "data-value");
    }
  });

  test("years before 100 stay themselves", () => {
    const value = csvValue("0099-01-01", "date") as { ms: number };
    assert.equal(new Date(value.ms).getUTCFullYear(), 99);
  });
});

suite("dates with a time", () => {
  test("a date and time without an offset is the wall clock as written", () => {
    assert.deepEqual(
      csvValue("2026-03-29 02:30", "datetime"),
      wall("datetime", "2026-03-29T02:30:00"),
    );
    assert.deepEqual(
      csvValue("2026-12-31T23:59:58.123456", "datetime"),
      wall("datetime", "2026-12-31T23:59:58.123"),
    );
    assert.deepEqual(csvValue("2026-12-31", "datetime"), wall("datetime", "2026-12-31T00:00:00"));
    for (const text of [
      "2026-12-31T24:00",
      "2026-12-31T10",
      "2026-12-31T10:00+25:00",
      "tomorrow",
    ]) {
      refuses(() => csvValue(text, "datetime"), "data-value");
    }
  });

  test("an offset or Z marks an instant, shown in the time zone of the options", () => {
    assert.deepEqual(
      csvValue("2026-07-01T10:00:00Z", "datetime"),
      wall("datetime", "2026-07-01T10:00:00"),
    );
    assert.deepEqual(
      csvValue("2026-07-01T10:00:00+02:00", "datetime", { timeZone: "Europe/Zurich" }),
      wall("datetime", "2026-07-01T10:00:00"),
    );
    assert.deepEqual(
      csvValue("2026-01-01T10:00:00Z", "datetime", { timeZone: "Europe/Zurich" }),
      wall("datetime", "2026-01-01T11:00:00"),
    );
  });

  test("an offset across the year 1 keeps the year", () => {
    const value = csvValue("0001-01-01T00:00:00+01:00", "datetime") as { ms: number };
    const date = new Date(value.ms);
    assert.deepEqual([date.getUTCFullYear(), date.getUTCMonth(), date.getUTCHours()], [0, 11, 23]);
  });

  test("an unknown time zone is refused before any row", () => {
    refuses(() => csvReader.read("v\n", { timeZone: "Mars/Olympus" }), "data-option");
  });

  test("time zone names are read as Intl reads them", () => {
    assert.deepEqual(
      csvValue("2026-01-01T10:00:00Z", "datetime", { timeZone: "europe/zurich" }),
      wall("datetime", "2026-01-01T11:00:00"),
    );
  });
});

suite("declared types", () => {
  test("a type that is not text, number, date or datetime is refused before any row", () => {
    const types = JSON.parse('{"other":"bogus"}') as Record<string, ColumnType>;
    refuses(() => csvReader.read("v\n1\n", { types }), "data-option");
    refuses(() => jsonReader.read("[]", { types }), "data-option");
  });
});

suite("JSON values", () => {
  test("JSON says what is a number; text becomes typed only where declared", () => {
    const text = '[{"n":"12.5","t":12.5,"d":"2026-12-31","u":"12.5","b":true}]';
    const table = jsonReader.read(text, {
      types: { n: "number", t: "text", d: "date", b: "text" },
    });
    assert.deepEqual(table.rows, [
      [12.5, "12.5", wall("date", "2026-12-31T00:00:00"), "12.5", "true"],
    ]);
  });

  test("a boolean or a number is no date, a boolean no number", () => {
    refuses(() => jsonReader.read('[{"d":20261231}]', { types: { d: "date" } }), "data-value");
    refuses(() => jsonReader.read('[{"n":true}]', { types: { n: "number" } }), "data-value");
  });
});
