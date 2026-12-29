// The checks of a report's named values beyond the schemas. What a report declares is checked against
// what its texts use, without any value, so a description on its own can be checked too; then the
// values a request gives are checked against what its report declares. A message says no value; it
// says a value's name only with the setting render.namesInProblems (problem-names.ts). A path
// holds the name of a value a request gives, as it holds every field name of the document.
import { parseDateOrTime } from "../data/values.ts";
import { decimalOfNumber, fitsDecimalDigits, parseDecimal } from "../decimal/decimal.ts";
import { LocaleError } from "../locale/errors.ts";
import { numberFormat, wallTimeFormat } from "../locale/format.ts";
import { resolveLocale } from "../locale/resolve.ts";
import { valueSuffix } from "../problem-names.ts";
import type { SchemaError } from "../schema/errors.ts";
import { escape } from "../schema/locate.ts";
import type { GivenValue, NamedValue, RenderRequest, Report, TextChoice } from "../schema/types.ts";
import { warning, type RenderWarning } from "../warnings.ts";
import { placeholderName, placeholderNames } from "./placeholders.ts";
import { inReport } from "./texts.ts";

/** Whether a message may name a value, as render.namesInProblems says. */
interface Naming {
  readonly namesInProblems?: boolean;
}

/** A place in a report that uses a named value. */
interface Use {
  readonly name: string;
  readonly at: string;
  /** The type the place needs: a key figure a number, a choice a text. A text takes any type. */
  readonly needs?: "number" | "text";
  /** Where the value picks a text: the texts there are, and the path of the content. */
  readonly choice?: { readonly texts: TextChoice["texts"]; readonly at: string };
}

/** Whether a report declares named values: only then its texts are read for placeholders. */
export const declaresValues = (report: Report): boolean => (report.values?.length ?? 0) > 0;

/** Every use of a named value in a report; without declared values only those that need one. */
function usesOf(report: Report): Use[] {
  const uses: Use[] = [];
  const declares = declaresValues(report);
  const texts = <T extends string>(text: T, at: string): T => {
    if (declares) for (const name of placeholderNames(text)) uses.push({ name, at });
    return text;
  };
  inReport(report, {
    text: texts,
    formatted: texts,
    content: (content, at) => {
      if (typeof content === "string") return texts(content, at);
      const { value: name, texts: choices } = content;
      uses.push({ name, at: `${at}/value`, needs: "text", choice: { texts: choices, at } });
      for (const [key, text] of Object.entries(choices)) texts(text, `${at}/texts/${escape(key)}`);
      return content;
    },
    figure: (value, at) => {
      const name = placeholderName(value);
      if (name !== undefined) uses.push({ name, at, needs: "number" });
      return { value };
    },
  });
  return uses;
}

const error = (path: string, code: string, message: string, hint: string): SchemaError => ({
  path,
  schemaPath: "",
  code,
  message,
  hint,
});

/** The error of a declared format the formatters cannot use, found with any locale. */
function formatError({ number, date }: NamedValue, at: string): SchemaError[] {
  const [field, make] =
    number === undefined
      ? (["date", () => wallTimeFormat(resolveLocale(), date)] as const)
      : (["number", () => numberFormat(resolveLocale(), number)] as const);
  try {
    make();
    return [];
  } catch (caught) {
    if (!(caught instanceof LocaleError)) throw caught;
    return [error(`${at}/${field}`, caught.code, caught.message, "Correct the format.")];
  }
}

/**
 * The errors of a report's named values, as far as the report alone shows them, with paths into the
 * report: a name declared twice, a format that cannot be used, a placeholder no value is declared
 * for, and a key figure or a choice of texts whose value is not declared as the type it needs.
 * @internal exported for its tests
 */
export function declaredErrors(report: Report, options: Naming = {}): SchemaError[] {
  const named = (name: string) => valueSuffix(options.namesInProblems, name);
  const types = new Map<string, NamedValue["type"]>();
  const errors: SchemaError[] = [];
  for (const [index, value] of (report.values ?? []).entries()) {
    const at = `/values/${String(index)}`;
    if (types.has(value.name)) {
      const message = `Is the name of an earlier value.${named(value.name)}`;
      errors.push(error(`${at}/name`, "duplicateName", message, "Give each value its own name."));
    }
    types.set(value.name, value.type);
    errors.push(...formatError(value, at));
  }
  for (const { name, at, needs } of usesOf(report)) {
    const type = types.get(name);
    if (type === undefined) {
      errors.push(
        error(
          at,
          "value-undeclared",
          `Uses a value the report does not declare.${named(name)}`,
          "Declare the value in the report's `values`, or correct the name here.",
        ),
      );
    } else if (needs !== undefined && type !== needs) {
      errors.push(
        error(
          at,
          "value-type",
          `Takes a value of the type ${needs}, and the report declares this one as ${type}.${named(name)}`,
          `Declare the value with the type \`${needs}\`, or name one that has it.`,
        ),
      );
    }
  }
  return errors;
}

/** Whether a sent value is of its declared type. */
const OF_TYPE: Readonly<Record<NamedValue["type"], (value: GivenValue) => boolean>> = {
  text: (value) => typeof value === "string",
  number: (value) => {
    const decimal = typeof value === "string" ? parseDecimal(value) : decimalOfNumber(value);
    return decimal !== undefined && fitsDecimalDigits(decimal);
  },
  // any zone tells whether a text is a date; the render reads it in the report's
  date: (value) => typeof value === "string" && parseDateOrTime(value, "UTC") !== undefined,
};

const EXPECTED: Readonly<Record<NamedValue["type"], string>> = {
  text: 'a text, such as "December 2026"',
  number: 'a number such as 99.95, or a decimal as text such as "1234.50"',
  date: 'a date such as "2026-12-31", or a date and time such as "2026-12-31T14:30"',
};

/** The errors of the values a request gives against those its report declares. */
function givenErrors({ report, values = {} }: RenderRequest, options: Naming): SchemaError[] {
  const named = (name: string) => valueSuffix(options.namesInProblems, name);
  return (report.values ?? []).flatMap(({ name, type }) => {
    const at = `/values/${escape(name)}`;
    if (!Object.hasOwn(values, name)) {
      const message = `The report declares this value, and the request does not give it.${named(name)}`;
      return [error(at, "value-missing", message, `Give ${EXPECTED[type]}.`)];
    }
    if (OF_TYPE[type](values[name] as GivenValue)) return [];
    const message = `Is not of the type the report declares for this value, ${type}.${named(name)}`;
    return [error(at, "value-type", message, `Give ${EXPECTED[type]}.`)];
  });
}

/** The errors of the values that pick a text: one the block has no text for. */
function choiceErrors({ report, values = {} }: RenderRequest, options: Naming): SchemaError[] {
  return usesOf(report).flatMap(({ name, choice }) => {
    const picked = Object.hasOwn(values, name) ? values[name] : undefined;
    if (choice === undefined || typeof picked !== "string") return [];
    if (Object.hasOwn(choice.texts, picked)) return [];
    const message = `Has no text for the value the request gives.${valueSuffix(options.namesInProblems, name)}`;
    const hint = "Give a value that `texts` has a text for, written the same, or add its text.";
    return [error(`/report${choice.at}`, "text-choice-missing", message, hint)];
  });
}

/** Every error of a request's named values, in the report first, then in what the request gives. */
export function valueErrors(request: RenderRequest, options: Naming = {}): SchemaError[] {
  const declared = declaredErrors(request.report, options);
  return [
    ...declared.map((found) => ({ ...found, path: `/report${found.path}` })),
    ...givenErrors(request, options),
    ...choiceErrors(request, options),
  ];
}

/** The warnings of a request that passed: a value it gives or its report declares, and none uses. */
export function valueWarnings({ report, values = {} }: RenderRequest): RenderWarning[] {
  const declared = report.values ?? [];
  const names = new Set(declared.map(({ name }) => name));
  // a report that declares none is not read for its uses
  const used = new Set(names.size === 0 ? [] : usesOf(report).map(({ name }) => name));
  const given = Object.keys(values)
    .filter((name) => !names.has(name))
    .map((name) => {
      const message = "The request gives a value the report does not declare.";
      return warning("value-unused", message, `/values/${escape(name)}`);
    });
  const idle = declared.flatMap(({ name }, index) => {
    if (used.has(name)) return [];
    const message = "The report declares a value that no text and no key figure of it uses.";
    return [warning("value-unused", message, `/report/values/${String(index)}`)];
  });
  return [...given, ...idle];
}
