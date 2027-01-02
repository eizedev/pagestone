// The schemas of named values: how a report declares them, and how a request gives them.
import { object, text } from "./build.ts";
import { dateFormat, numberFormat, PLAIN_NAME, plainName } from "./blocks/values.ts";
import { LIMITS } from "./limits.ts";

const NAMED_VALUE = {
  ...object(
    "A named value: its name, its type and, optionally, how it prints and what it is.",
    {
      name: plainName(
        `The name in the placeholder, such as customer for {{customer}}: letters, digits, _ and -, starting with a letter or a digit, at most ${String(LIMITS.name)} characters.`,
      ),
      type: {
        description:
          "`text` prints as it is sent, `number` and `date` in the locale. A month with its year, such as December 2026, is a text.",
        enum: ["text", "number", "date"],
      },
      number: numberFormat,
      date: dateFormat,
      description: text(
        "What the value is, for whoever sends it. A render ignores it.",
        LIMITS.description,
      ),
    },
    ["name", "type"],
  ),
  // a format of another type would be ignored without a word
  allOf: [
    {
      if: { required: ["type"], properties: { type: { enum: ["text", "date"] } } },
      then: {
        properties: { number: { not: {}, description: "Only for a value of the type number." } },
      },
    },
    {
      if: { required: ["type"], properties: { type: { enum: ["text", "number"] } } },
      then: {
        properties: { date: { not: {}, description: "Only for a value of the type date." } },
      },
    },
  ],
} as const;

/** The values a report declares. */
export const namedValues = {
  type: "array",
  description: `The values each request for this report gives, at most ${String(LIMITS.namedValues)}. {{name}} stands for one in every text the report prints, and as the value of a key figure or the target of one or of a chart. Without them, {{name}} is text.`,
  maxItems: LIMITS.namedValues,
  items: NAMED_VALUE,
} as const;

/** The values a request gives, by name. */
export const givenValues = {
  type: "object",
  description: `The values the report declares, by name: a text, a number or an exact decimal as text such as "1234.50", or a date as text such as "2026-12-31". Each prints as data, never as Markdown or HTML.`,
  maxProperties: LIMITS.namedValues,
  propertyNames: plainName("The name of a value the report declares."),
  additionalProperties: false,
  patternProperties: {
    [PLAIN_NAME]: {
      description: `A text of at most ${String(LIMITS.namedValue)} characters, or a number.`,
      anyOf: [{ type: "string", maxLength: LIMITS.namedValue }, { type: "number" }],
    },
  },
} as const;
