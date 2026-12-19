// The formatters: numbers, percentages, amounts, dates and times in the resolved locale, from plain
// formats checked against fixed lists. Expected text is written with its no-break spaces (\u00a0).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  csvReader,
  instantFormat,
  LocaleError,
  numberFormat,
  resolveLocale,
  wallTimeFormat,
  type LocaleErrorCode,
  type NumberFormatSpec,
  type WallTime,
} from "../../../src/engine/index.ts";

const swiss = resolveLocale({ tag: "de-CH" });
const german = resolveLocale({ tag: "de-DE" });
const british = resolveLocale({ tag: "en-GB" });

function refuses(run: () => unknown, code: LocaleErrorCode): void {
  assert.throws(run, (error: unknown) => error instanceof LocaleError && error.code === code);
}

const wall = (kind: "date" | "datetime", iso: string): WallTime => ({
  kind,
  ms: Date.parse(iso + "Z"),
});

suite("numbers", () => {
  test("decimal mark and grouping of the numbers locale", () => {
    assert.equal(numberFormat(german)(-1234567.5), "-1.234.567,5");
    assert.equal(numberFormat(british)(-1234567.5), "-1,234,567.5");
  });

  test("the numbers aspect, not the language", () => {
    const mixed = resolveLocale({ tag: "de-DE", numbers: "en-GB" });
    assert.equal(numberFormat(mixed)(1234.5), "1,234.5");
  });

  test("up to three fraction digits, or exactly the digits asked for", () => {
    assert.equal(numberFormat(british)(1.23456), "1.235");
    assert.equal(numberFormat(british, { digits: 2 })(1), "1.00");
    assert.equal(numberFormat(british, { digits: 0 })(2.5), "3");
  });

  test("a value that rounds to zero never shows as -0", () => {
    assert.equal(numberFormat(british, { digits: 2 })(-0.001), "0.00");
    assert.equal(numberFormat(british)(-0), "0");
  });

  test("exactly the fraction digits an axis's steps need, never fewer than the format's", () => {
    const axis = (format: NumberFormatSpec | undefined, value: number) =>
      numberFormat(british, format, { fractionDigits: 4 })(value);
    // up to three by default: four on every label, a whole number too (#291)
    assert.equal(axis(undefined, 0.0005), "0.0005");
    assert.equal(axis(undefined, 2), "2.0000");
    assert.equal(numberFormat(british, undefined, { fractionDigits: 1 })(0.25), "0.3");
    // a fixed number of digits, also a currency's own, stays fixed at four
    assert.equal(axis({ digits: 2 }, 0.001), "0.0010");
    assert.equal(axis({ style: "currency", currency: "JPY" }, 0.001), "JP¥0.0010");
    assert.equal(axis({ style: "percent" }, 0.0005), "0.0005%");
    // a format that shows more keeps them, compact its own, and 20 is the most
    assert.equal(axis({ digits: 6 }, 0.5), "0.500000");
    assert.equal(axis({ compact: true }, 1234.5), numberFormat(british, { compact: true })(1234.5));
    assert.equal(
      numberFormat(british, { digits: 2 }, { fractionDigits: 40 })(0.5),
      `0.5${"0".repeat(19)}`,
    );
  });

  test("compact for axes and KPIs", () => {
    assert.equal(numberFormat(british, { compact: true })(1234567), "1.2m");
    assert.equal(numberFormat(german, { compact: true })(1234567), "1,2\u00a0Mio.");
  });

  test("only finite numbers", () => {
    assert.throws(() => numberFormat(british)(Number.NaN), RangeError);
    assert.throws(() => numberFormat(british)(Infinity), RangeError);
  });
});

suite("percent", () => {
  test("a value in percent, as prepared data sends it", () => {
    assert.equal(numberFormat(british, { style: "percent" })(99.95), "99.95%");
    assert.equal(numberFormat(german, { style: "percent", digits: 1 })(99.95), "100,0\u00a0%");
    assert.equal(numberFormat(german, { style: "percent" })(12.5), "12,5\u00a0%");
  });
});

suite("currency", () => {
  test("the code the format names, in the numbers locale", () => {
    const chf: NumberFormatSpec = { style: "currency", currency: "CHF" };
    assert.equal(numberFormat(british, chf)(1234.5), "CHF\u00a01,234.50");
    assert.equal(numberFormat(german, chf)(1234.5), "1.234,50\u00a0CHF");
    assert.equal(numberFormat(german, { style: "currency", currency: "EUR" })(-5), "-5,00\u00a0€");
    assert.equal(numberFormat(german, { style: "currency", currency: "JPY" })(5), "5\u00a0¥");
  });

  test("never taken from the locale: a currency format without a code is refused", () => {
    refuses(() => numberFormat(swiss, { style: "currency" }), "currency-invalid");
  });

  test("only an ISO 4217 code the locale data knows, in capitals", () => {
    refuses(() => numberFormat(swiss, { style: "currency", currency: "XYZ" }), "currency-invalid");
    refuses(() => numberFormat(swiss, { style: "currency", currency: "chf" }), "currency-invalid");
    refuses(() => numberFormat(swiss, { style: "currency", currency: "EURO" }), "currency-invalid");
  });

  test("a code without the currency style is refused, not ignored", () => {
    refuses(() => numberFormat(swiss, { currency: "CHF" }), "format-invalid");
  });
});

suite("refused formats", () => {
  const formats = [
    "[]",
    '{ "style": "scientific" }',
    '{ "digits": -1 }',
    '{ "digits": 21 }',
    '{ "digits": 1.5 }',
    '{ "digits": "2" }',
    '{ "compact": "yes" }',
    '{ "digit": 2 }',
  ];
  for (const text of formats) {
    test(text, () => {
      refuses(() => numberFormat(british, JSON.parse(text) as NumberFormatSpec), "format-invalid");
    });
  }

  test("date formats", () => {
    refuses(
      () => wallTimeFormat(british, JSON.parse('{ "show": "week" }') as object),
      "format-invalid",
    );
    refuses(
      () => wallTimeFormat(british, JSON.parse('{ "style": "full" }') as object),
      "format-invalid",
    );
    refuses(
      () => instantFormat(british, JSON.parse('{ "seconds": 1 }') as object),
      "format-invalid",
    );
    refuses(
      () => wallTimeFormat(british, JSON.parse('{ "styles": "long" }') as object),
      "format-invalid",
    );
  });
});

suite("wall-clock dates", () => {
  const evening = wall("datetime", "2026-12-31T23:59:30");

  test("what the value holds, in the dates locale", () => {
    assert.equal(wallTimeFormat(swiss)(evening), "31.12.2026, 23:59");
    assert.equal(wallTimeFormat(british)(wall("date", "2026-12-31")), "31 Dec 2026");
    assert.equal(
      wallTimeFormat(german, { style: "long" })(wall("date", "2026-03-01")),
      "1. März 2026",
    );
  });

  test("the dates aspect, not the language: month names follow the dates", () => {
    const mixed = resolveLocale({ tag: "en-GB", dates: "de-DE" });
    assert.equal(
      wallTimeFormat(mixed, { style: "long" })(wall("date", "2026-03-01")),
      "1. März 2026",
    );
  });

  test("date, time or both, with or without seconds", () => {
    assert.equal(wallTimeFormat(british, { show: "date", style: "short" })(evening), "31/12/2026");
    assert.equal(wallTimeFormat(british, { show: "time" })(evening), "23:59");
    assert.equal(wallTimeFormat(british, { show: "time", seconds: true })(evening), "23:59:30");
  });

  test("the time zone does not move a wall clock", () => {
    const far = resolveLocale({ tag: "en-GB", timeZone: "Pacific/Kiritimati" });
    assert.equal(wallTimeFormat(far)(evening), "31 Dec 2026, 23:59");
  });

  test("an instant from the data is shown in the request's time zone, converted once", () => {
    const locale = resolveLocale({ tag: "de-CH", timeZone: "Europe/Zurich" });
    const table = csvReader.read("at\n2026-12-31T23:30:00Z\n", {
      types: { at: "datetime" },
      timeZone: locale.timeZone,
    });
    const value = table.rows[0]?.[0] as WallTime;
    assert.equal(wallTimeFormat(locale)(value), "01.01.2027, 00:30");
  });
});

suite("instants", () => {
  const instant = new Date(Date.UTC(2026, 6, 1, 22, 30));

  test("in the resolved time zone, UTC by default", () => {
    assert.equal(instantFormat(british)(instant), "1 Jul 2026, 22:30");
    const zurich = resolveLocale({ tag: "de-CH", timeZone: "Europe/Zurich" });
    assert.equal(instantFormat(zurich)(instant), "02.07.2026, 00:30");
    assert.equal(instantFormat(zurich, { show: "date" })(instant), "02.07.2026");
  });

  test("daylight saving time follows the zone", () => {
    const zurich = resolveLocale({ tag: "de-CH", timeZone: "Europe/Zurich" });
    const winter = new Date(Date.UTC(2026, 0, 15, 12, 0));
    assert.equal(instantFormat(zurich, { show: "time" })(winter), "13:00");
  });

  test("only a valid date", () => {
    assert.throws(() => instantFormat(british)(new Date(Number.NaN)), RangeError);
  });

  test("a WallTime that is no date is a programmer error, not 00:00", () => {
    assert.throws(() => wallTimeFormat(british)({ kind: "date", ms: Number.NaN }), RangeError);
    const odd = JSON.parse('{ "kind": "week", "ms": 0 }') as WallTime;
    assert.throws(() => wallTimeFormat(british)(odd), RangeError);
  });
});
