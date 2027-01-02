// Exact decimals: read from text and from numbers, added, multiplied, rounded and compared without a
// double on the way, and shown through the formatter module exactly.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  addDecimal,
  compareDecimal,
  decimalOfNumber,
  decimalText,
  fitsDecimalDigits,
  multiplyDecimal,
  parseDecimal,
  roundDecimal,
  subtractDecimal,
  trimDecimal,
  type Decimal,
} from "../../src/engine/decimal/decimal.ts";
import { numberFormat, resolveLocale } from "../../src/engine/index.ts";

const of = (text: string): Decimal => parseDecimal(text) ?? assert.fail(text);

suite("reading", () => {
  test("text in the one form: an optional minus, digits and a fraction after a point", () => {
    for (const text of ["0", "-12.50", "1234567890123456789012345678.12345678901234567890"]) {
      assert.equal(decimalText(of(text)), text);
    }
    for (const text of ["", "+1", "1.", ".5", "1,5", "1e3", " 1", "0x10", "1.2.3", "١٢"]) {
      assert.equal(parseDecimal(text), undefined, text);
    }
    assert.equal(parseDecimal("1".repeat(31)), undefined);
    assert.equal(parseDecimal(`0.${"1".repeat(21)}`), undefined);
  });

  test("a number is the decimal JavaScript writes for it, exponents included", () => {
    const cases: [number, string][] = [
      [0.1, "0.1"],
      [-0, "0"],
      [99.95, "99.95"],
      [1e21, "1000000000000000000000"],
      [1.5e-7, "0.00000015"],
      [-2.5e-10, "-0.00000000025"],
      [123456789012345, "123456789012345"],
    ];
    for (const [value, text] of cases) assert.equal(decimalText(decimalOfNumber(value)), text);
    for (const value of [NaN, Infinity, -Infinity]) {
      assert.throws(() => decimalOfNumber(value), RangeError);
    }
  });

  test("a number fits when it has no more digits than decimal text may", () => {
    for (const value of [0, -1e29, 1e-20, 99.95, -123456789012345.67]) {
      assert.equal(fitsDecimalDigits(decimalOfNumber(value)), true, String(value));
    }
    for (const value of [1e30, -1e30, 1e-21, 5e-324, 1e300]) {
      assert.equal(fitsDecimalDigits(decimalOfNumber(value)), false, String(value));
    }
    assert.equal(fitsDecimalDigits(of(`-${"9".repeat(30)}.${"9".repeat(20)}`)), true);
  });
});

suite("arithmetic", () => {
  test("sums stay exact where doubles drift", () => {
    assert.notEqual(0.1 + 0.2, 0.3);
    const sum = addDecimal(decimalOfNumber(0.1), decimalOfNumber(0.2));
    assert.equal(decimalText(sum), "0.3");
    assert.equal(decimalText(subtractDecimal(of("99.95"), of("99.9"))), "0.05");
    assert.equal(decimalText(subtractDecimal(of("1"), of("1.005"))), "-0.005");
  });

  test("comparison aligns the scales", () => {
    assert.equal(compareDecimal(of("1.10"), of("1.1")), 0);
    assert.equal(compareDecimal(of("-0.01"), of("0")), -1);
    assert.equal(compareDecimal(of("10"), of("9.999")), 1);
  });
});

suite("multiplying and rounding", () => {
  test("a product keeps every digit", () => {
    assert.equal(decimalText(multiplyDecimal(of("0.1"), of("0.2"))), "0.02");
    assert.equal(decimalText(multiplyDecimal(of("3"), of("0.335"))), "1.005");
    assert.equal(decimalText(multiplyDecimal(of("-1.5"), of("120.00"))), "-180.000");
    const big = "123456789012345678901234567890";
    assert.equal(decimalText(multiplyDecimal(of(big), of(big))), (BigInt(big) ** 2n).toString());
  });

  test("rounding is half away from zero, as Intl shows a value", () => {
    const swiss = resolveLocale({ tag: "de-CH" });
    const cases: [string, number, string][] = [
      ["1.005", 2, "1.01"],
      ["-1.005", 2, "-1.01"],
      ["1.0049", 2, "1.00"],
      ["-0.004", 2, "0.00"],
      ["2.5", 0, "3"],
      ["-2.5", 0, "-3"],
      ["0.0005", 3, "0.001"],
      ["12.5", 3, "12.5"],
    ];
    for (const [text, digits, rounded] of cases) {
      const value = roundDecimal(of(text), digits);
      assert.equal(decimalText(value), rounded, text);
      // what Intl shows of the value is what rounding gave
      const shown = numberFormat(swiss, { digits })(of(text));
      assert.equal(numberFormat(swiss, { digits })(value), shown, text);
    }
  });
});

suite("trimming", () => {
  test("only zeros after the point go, never those of the whole number", () => {
    const cases: [string, string][] = [
      ["19.0", "19"],
      ["1.500", "1.5"],
      ["0.10", "0.1"],
      ["10", "10"],
      ["100.00", "100"],
      ["-20.0", "-20"],
      ["0.000", "0"],
    ];
    for (const [text, trimmed] of cases) {
      const value = trimDecimal(of(text));
      assert.equal(decimalText(value), trimmed, text);
      assert.ok(value.scale >= 0, text);
    }
  });
});

suite("formatting", () => {
  const swiss = resolveLocale({ tag: "de-CH" });

  test("a decimal reaches Intl as text, so no digit is lost and halves round away from zero", () => {
    const amount = numberFormat(swiss, { style: "currency", currency: "CHF", digits: 2 });
    assert.equal(amount(of("12345678901234567890.125")), "CHF\u00a012'345'678'901'234'567'890.13");
    assert.equal(amount(of("-0.125")), "CHF-0.13");
    assert.equal(amount(of("-0.004")), "CHF\u00a00.00");
    assert.equal(numberFormat(swiss, { digits: 2 })(of("1.005")), "1.01");
  });

  test("a signed format writes the sign also of a value that rounds to zero, and a real minus sign", () => {
    const signed = numberFormat(swiss, { style: "percent", digits: 2 }, { signed: true });
    assert.equal(signed(of("0.05")), "+0.05%");
    assert.equal(signed(of("-0.05")), "\u22120.05%");
    assert.equal(signed(of("0.001")), "+0.00%");
    assert.equal(signed(of("-0.004")), "\u22120.00%");
    // every other number keeps the locale's own minus, which a spreadsheet reads
    assert.equal(numberFormat(swiss, { digits: 2 })(of("-0.05")), "-0.05");
  });
});
