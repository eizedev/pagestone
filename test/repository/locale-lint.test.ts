// The locale rule of eslint.config.js: in src/, every Intl call and every toLocale* and
// localeCompare call names its locale, and every date formatter its time zone, so no output
// depends on the machine (docs/concepts/locale.md). Each case lints a line of code as if it were a
// file in src/; the file need not exist.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { ESLint } from "eslint";

const root = new URL("../../", import.meta.url).pathname;
const eslint = new ESLint({
  cwd: root,
  // a Date's toLocaleString is told from a number's by its type: the files of these cases do not
  // exist, so TypeScript checks them in its default project
  overrideConfig: {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            "src/*/lint-case.ts",
            "src/lint-case.ts",
            "test/*/lint-case.test.ts",
          ],
        },
        tsconfigRootDir: root,
      },
    },
  },
});

const DECLARED = [
  "declare const d: Date, n: number, s: string, options: object;",
  "declare const maybe: Date | undefined, either: Date | number;",
  "class Day extends Date {}",
  "class Dated<T> extends Date { value?: T }",
  'declare const day: Day, dated: Dated<string>, branded: Date & { brand: "due" };',
  "",
].join("\n");

/** The rules of the locale rule: the selectors, and the check that reads a receiver's type. */
const LOCALE_RULES = new Set(["no-restricted-syntax", "pagestone/date-time-zone"]);

/** The messages of the locale rule for `expression` in a file at `filePath`. */
async function refusals(
  expression: string,
  filePath = "src/engine/lint-case.ts",
): Promise<string[]> {
  const code = `${DECLARED}export const value = [d, n, s, options, maybe, either, day, dated, branded, ${expression}];\n`;
  const [result] = await eslint.lintText(code, { filePath });
  assert.ok(result);
  assert.deepEqual(
    result.messages.filter((m) => m.fatal),
    [],
    `${expression} does not parse`,
  );
  return result.messages.filter((m) => LOCALE_RULES.has(m.ruleId ?? "")).map((m) => m.message);
}

/** Each refused form, with what its message must name. */
const REFUSED: [string, RegExp][] = [
  ["new Intl.NumberFormat()", /locale of an Intl call/],
  ['new Intl.DateTimeFormat(undefined, { timeZone: "UTC" })', /locale of an Intl call/],
  ["Intl.NumberFormat()", /locale of an Intl call/],
  ["new Intl.Collator(undefined, { numeric: true })", /locale of an Intl call/],
  ["new Intl.PluralRules().select(1)", /locale of an Intl call/],
  ['new Intl.DateTimeFormat("en-GB", { dateStyle: "long" })', /timeZone.*Intl\.DateTimeFormat/],
  ['Intl.DateTimeFormat("en-GB")', /timeZone.*Intl\.DateTimeFormat/],
  ['new Intl.DateTimeFormat("en-GB", options)', /timeZone.*Intl\.DateTimeFormat/],
  ["d.toLocaleString()", /locale of a toLocale\* call/],
  ['d.toLocaleString(undefined, { timeZone: "UTC" })', /locale of a toLocale\* call/],
  ['d.toLocaleDateString("en-GB")', /timeZone.*date's toLocale\* call/],
  ['d?.toLocaleTimeString("en-GB", { hour: "2-digit" })', /timeZone.*date's toLocale\* call/],
  ['d.toLocaleString("en")', /timeZone.*Date's toLocaleString/],
  ['d.toLocaleString("en", {})', /timeZone.*Date's toLocaleString/],
  ['d.toLocaleString("en", options)', /timeZone.*Date's toLocaleString/],
  ['maybe?.toLocaleString("en", { hour: "2-digit" })', /timeZone.*Date's toLocaleString/],
  ['either.toLocaleString("en")', /timeZone.*Date's toLocaleString/],
  ['day.toLocaleString("en")', /timeZone.*Date's toLocaleString/],
  ['dated.toLocaleString("en")', /timeZone.*Date's toLocaleString/],
  ['branded.toLocaleString("en")', /timeZone.*Date's toLocaleString/],
  ['new Date().toLocaleString("en")', /timeZone.*Date's toLocaleString/],
  ['(<T extends Date>(t: T) => t.toLocaleString("en"))', /timeZone.*Date's toLocaleString/],
  ["n.toLocaleString()", /locale of a toLocale\* call/],
  ["s.toLocaleUpperCase()", /locale of a toLocale\* call/],
  ["s.toLocaleLowerCase()", /locale of a toLocale\* call/],
  ["d.toLocaleTimeString()", /locale of a toLocale\* call/],
  ['s.localeCompare("b")', /locale of localeCompare/],
  ['s.localeCompare("b", undefined, { numeric: true })', /locale of localeCompare/],
];

/** Calls that name what they need, such as the formatters in src/engine/locale/ make. */
const ALLOWED = [
  'new Intl.NumberFormat("de-CH", { style: "percent" })',
  'new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" })',
  'new Intl.Collator("de", { numeric: true }).compare',
  'Intl.supportedValuesOf("currency")',
  'Intl.NumberFormat.supportedLocalesOf("de-CH")',
  'd.toLocaleDateString("en-GB", { timeZone: "Europe/Zurich" })',
  'n.toLocaleString("de-CH")',
  'n.toLocaleString("de-CH", { maximumFractionDigits: 2 })',
  'd.toLocaleString("en-GB", { timeZone: "UTC" })',
  's.toLocaleUpperCase("tr")',
  's.localeCompare("b", "de")',
];

suite("the locale rule", () => {
  test("refuses every call in src/ that leaves the locale or time zone to the machine", async () => {
    for (const [expression, message] of REFUSED) {
      const found = await refusals(expression);
      assert.ok(
        found.some((text) => message.test(text)),
        `${expression}: ${JSON.stringify(found)}`,
      );
    }
  });

  test("allows a call that names its locale, and a date formatter its time zone", async () => {
    for (const expression of ALLOWED) assert.deepEqual(await refusals(expression), [], expression);
  });

  test("holds in every part of src/", async () => {
    for (const area of ["engine", "cli", "server", "mcp"]) {
      const filePath = `src/${area}/lint-case.ts`;
      assert.notDeepEqual(await refusals("n.toLocaleString()", filePath), [], filePath);
      assert.notDeepEqual(await refusals('d.toLocaleString("en")', filePath), [], filePath);
    }
    // a file of src/ outside the four areas
    assert.notDeepEqual(await refusals("n.toLocaleString()", "src/lint-case.ts"), []);
    assert.notDeepEqual(await refusals('d.toLocaleString("en")', "src/lint-case.ts"), []);
  });

  test("does not hold in test/, where a test reads the machine on purpose", async () => {
    const filePath = "test/engine/lint-case.test.ts";
    assert.deepEqual(await refusals("n.toLocaleString()", filePath), []);
    assert.deepEqual(await refusals('d.toLocaleString("en")', filePath), []);
  });
});
