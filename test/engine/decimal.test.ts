// Exact decimals: read from text and from numbers, added and compared without a double on the way,
// and shown through the formatter module exactly.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  addDecimal,
  compareDecimal,
  decimalOfNumber,
  decimalText,
  parseDecimal,
  subtractDecimal,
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

suite("formatting", () => {
  const swiss = resolveLocale({ tag: "de-CH" });

  test("a decimal reaches Intl as text, so no digit is lost and halves round away from zero", () => {
    const amount = numberFormat(swiss, { style: "currency", currency: "CHF", digits: 2 });
    assert.equal(amount(of("12345678901234567890.125")), "CHF\u00a012'345'678'901'234'567'890.13");
    assert.equal(amount(of("-0.125")), "CHF-0.13");
    assert.equal(amount(of("-0.004")), "CHF\u00a00.00");
    assert.equal(numberFormat(swiss, { digits: 2 })(of("1.005")), "1.01");
  });

  test("a signed format writes the sign also of a value that rounds to zero", () => {
    const signed = numberFormat(swiss, { style: "percent", digits: 2 }, { signed: true });
    assert.equal(signed(of("0.05")), "+0.05%");
    assert.equal(signed(of("-0.05")), "-0.05%");
    assert.equal(signed(of("0.001")), "+0.00%");
    assert.equal(signed(of("-0.004")), "-0.00%");
  });
});
