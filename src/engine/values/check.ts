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
import { bracesSuffix, valueSuffix } from "../problem-names.ts";
import type { AddError } from "../schema/error-list.ts";
import type { SchemaError } from "../schema/errors.ts";
import { escape } from "../schema/locate.ts";
import type { GivenValue, NamedValue, RenderRequest, Report, TextChoice } from "../schema/types.ts";
import { warning, type RenderWarning } from "../warnings.ts";
import { otherBraces, placeholderName, placeholderNames } from "./placeholders.ts";
import { inReport } from "./texts.ts";

/** What a message may tell the caller. */
interface Naming {
  /** Whether it may name a value, as render.namesInProblems says. */
  readonly namesInProblems?: boolean;
  /** Whether the report is one on the server, whose texts the caller neither sees nor changes. */
  readonly onServer?: boolean;
}

/** A place in a report that uses a named value. */
interface Use {
  readonly name: string;
  readonly at: string;
  /**
   * The type the place needs: a key figure or a target a number, a choice a text, a pair with a format of its
   * own that format's. A text takes any type.
   */
  readonly needs?: NamedValue["type"];
  /** Where the value picks a text: the texts there are, and the path of the content. */
  readonly choice?: { readonly texts: TextChoice["texts"]; readonly at: string };
}

/** Whether a report declares named values: only then its texts are read for placeholders. */
export const declaresValues = (report: Report): boolean => (report.values?.length ?? 0) > 0;

/** What takes the places of a report where values count. */
interface Visitor {
  /** A text that takes values, each of a choice too; only of a report that declares some. */
  readonly text: (text: string, at: string) => void;
  /** A place that is one value of a type, or picks a text by one. */
  readonly use: (use: Use) => void;
}

function visit(report: Report, { text: visitText, use }: Visitor): void {
  const declares = declaresValues(report);
  const texts = <T extends string>(text: T, at: string): T => {
    if (declares) visitText(text, at);
    return text;
  };
  inReport(report, {
    text: texts,
    formatted: (text, at, { number }) => {
      const name = declares ? placeholderName(text) : undefined;
      if (name === undefined) return texts(text, at);
      use({ name, at, needs: number === undefined ? "date" : "number" });
      return text;
    },
    content: (content, at) => {
      if (typeof content === "string") return texts(content, at);
      const { value: name, texts: choices } = content;
      use({ name, at: `${at}/value`, needs: "text", choice: { texts: choices, at } });
      for (const [key, text] of Object.entries(choices)) texts(text, `${at}/texts/${escape(key)}`);
      return content;
    },
    figure: (value, at) => {
      const name = placeholderName(value);
      if (name !== undefined) use({ name, at, needs: "number" });
      return { value };
    },
  });
}

/**
 * Gives `use` every use of a named value in a report; without declared values only those that need
 * one. One by one: a long text can hold hundreds of thousands.
 */
function eachUse(report: Report, use: (use: Use) => void): void {
  const text = (source: string, at: string) => {
    for (const name of placeholderNames(source)) use({ name, at });
  };
  visit(report, { text, use });
}

/** The uses that pick a text, at most one for each text block. */
function choicesOf(report: Report): (Use & Required<Pick<Use, "choice">>)[] {
  const choices: (Use & Required<Pick<Use, "choice">>)[] = [];
  visit(report, {
    text: () => undefined,
    use: ({ choice, ...use }) => choice && choices.push({ ...use, choice }),
  });
  return choices;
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
 * Gives `add` the errors of a report's named values, as far as the report alone shows them, with paths into the
 * report: a name declared twice, a format that cannot be used, a placeholder no value is declared
 * for, and a key figure, a target, a pair with a format or a choice of texts whose value is not declared as
 * the type it needs.
 */
export function declaredErrors(report: Report, options: Naming, add: AddError): void {
  const named = (name: string) => valueSuffix(options.namesInProblems, name);
  const types = new Map<string, NamedValue["type"]>();
  for (const [index, value] of (report.values ?? []).entries()) {
    const at = `/values/${String(index)}`;
    if (types.has(value.name)) {
      const message = `Is the name of an earlier value.${named(value.name)}`;
      add(error(`${at}/name`, "duplicateName", message, "Give each value its own name."));
    }
    types.set(value.name, value.type);
    formatError(value, at).forEach(add);
  }
  eachUse(report, ({ name, at, needs }) => {
    const type = types.get(name);
    if (type === undefined) {
      add(
        error(
          at,
          "value-undeclared",
          `Uses a value the report does not declare.${named(name)}`,
          "Declare the value in the report's `values`, or correct the name here.",
        ),
      );
    } else if (needs !== undefined && type !== needs) {
      add(
        error(
          at,
          "value-type",
          `Takes a value of the type ${needs}, and the report declares this one as ${type}.${named(name)}`,
          `Declare the value with the type \`${needs}\`, or name one that has it.`,
        ),
      );
    }
  });
}

/** The words each value that picks a text may be: those every text block it picks for has. */
export function sharedChoices(report: Report): ReadonlyMap<string, readonly string[]> {
  const shared = new Map<string, readonly string[]>();
  for (const { name, choice } of choicesOf(report)) {
    const before = shared.get(name) ?? Object.keys(choice.texts);
    shared.set(
      name,
      before.filter((word) => Object.hasOwn(choice.texts, word)),
    );
  }
  return shared;
}

/**
 * The errors of a report on the server that no value could print: text blocks whose texts share no
 * word for the value that picks from all of them. The path is the last of these blocks.
 */
export function choiceConflicts(report: Report): SchemaError[] {
  const last = new Map(choicesOf(report).map(({ name, choice }) => [name, choice.at]));
  return [...sharedChoices(report)]
    .filter(([, words]) => words.length === 0)
    .map(([name]) => {
      const message = `Shares no word in \`texts\` with the other blocks this value picks a text for.${valueSuffix(true, name)}`;
      const hint = "Give every one of them a text for each value a request may send.";
      return error(`${last.get(name) ?? ""}/texts`, "text-choice-missing", message, hint);
    });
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

/**
 * What to give for each value that picks a text, by its name. The words themselves only for a report
 * on the server, whose texts the caller does not see.
 */
function choiceHints(report: Report, { onServer = false }: Naming): ReadonlyMap<string, string> {
  return new Map(
    Array.from(sharedChoices(report), ([name, words]) => [
      name,
      onServer
        ? `Give one of these, written the same: ${words.join(", ")}.`
        : "Give a value that `texts` has a text for, written the same.",
    ]),
  );
}

/** The errors of the values a request gives against those its report declares. */
function givenErrors({ report, values = {} }: RenderRequest, options: Naming): SchemaError[] {
  const named = (name: string) => valueSuffix(options.namesInProblems, name);
  let choices: ReturnType<typeof choiceHints> | undefined;
  // the report is read for its choices only once a value is wrong
  const hint = (name: string, type: NamedValue["type"]) =>
    (choices ??= choiceHints(report, options)).get(name) ?? `Give ${EXPECTED[type]}.`;
  return (report.values ?? []).flatMap(({ name, type }) => {
    const at = `/values/${escape(name)}`;
    if (!Object.hasOwn(values, name)) {
      const message = `The report declares this value, and the request does not give it.${named(name)}`;
      return [error(at, "value-missing", message, hint(name, type))];
    }
    if (OF_TYPE[type](values[name] as GivenValue)) return [];
    const message = `Is not of the type the report declares for this value, ${type}.${named(name)}`;
    return [error(at, "value-type", message, hint(name, type))];
  });
}

/** The errors of the values that pick a text: one the block has no text for. */
function choiceErrors({ report, values = {} }: RenderRequest, options: Naming): SchemaError[] {
  let hints: ReturnType<typeof choiceHints> | undefined;
  return choicesOf(report).flatMap(({ name, choice }) => {
    const picked = Object.hasOwn(values, name) ? values[name] : undefined;
    if (typeof picked !== "string") return [];
    if (Object.hasOwn(choice.texts, picked)) return [];
    const message = `Has no text for the value the request gives.${valueSuffix(options.namesInProblems, name)}`;
    const words = options.onServer ? (hints ??= choiceHints(report, options)).get(name) : undefined;
    const hint =
      words ?? "Give a value that `texts` has a text for, written the same, or add its text.";
    return [error(`/report${choice.at}`, "text-choice-missing", message, hint)];
  });
}

/** Gives `add` every error of a request's named values: the report's first, then what it gives. */
export function valueErrors(request: RenderRequest, options: Naming, add: AddError): void {
  declaredErrors(request.report, options, (found) => {
    add({ ...found, path: `/report${found.path}` });
  });
  givenErrors(request, options).forEach(add);
  choiceErrors(request, options).forEach(add);
}

/** One warning for each text of a report that holds double braces which are no placeholder. */
function bracesWarnings(report: Report, options: Naming): RenderWarning[] {
  const found: RenderWarning[] = [];
  const text = (source: string, at: string) => {
    const braces = otherBraces(source);
    if (braces.length === 0) return;
    const count = braces.length === 1 ? "once" : `${String(braces.length)} times`;
    const message = `The text holds {{...}} ${count} with something other than the name of a value in it, and prints it as typed.${bracesSuffix(options.namesInProblems, braces)}`;
    found.push(warning("value-placeholder-invalid", message, `/report${at}`));
  };
  visit(report, { text, use: () => undefined });
  return found;
}

/**
 * The warnings of a request that passed: a value it gives or its report declares, and none uses,
 * and double braces in a text that are no placeholder.
 */
export function valueWarnings(
  { report, values = {} }: RenderRequest,
  options: Naming = {},
): RenderWarning[] {
  const declared = report.values ?? [];
  const names = new Set(declared.map(({ name }) => name));
  const used = new Set<string>();
  // a report that declares none is not read for its uses
  if (names.size > 0) eachUse(report, ({ name }) => used.add(name));
  const given = Object.keys(values)
    .filter((name) => !names.has(name))
    .map((name) => {
      const message = "The request gives a value the report does not declare.";
      return warning("value-unused", message, `/values/${escape(name)}`);
    });
  const idle = declared.flatMap(({ name }, index) => {
    if (used.has(name)) return [];
    const message = "The report declares a value that no text, key figure or target of it uses.";
    return [warning("value-unused", message, `/report/values/${String(index)}`)];
  });
  return [...given, ...idle, ...(names.size > 0 ? bracesWarnings(report, options) : [])];
}
