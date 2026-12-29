// The text block: Markdown or an HTML fragment, sanitised by text/text-block.ts.
import { TEXT_LIMITS } from "../../text/limits.ts";
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { plainName } from "./values.ts";

const BYTES = `at most the render's limit as UTF-8 (limits.text.sourceBytes, ${String(TEXT_LIMITS.sourceBytes / 1024)} KiB by default), which the renderer checks`;

const choice = object(
  "Several finished texts, one of which prints: the one a named value of the report picks.",
  {
    value: plainName(
      "The name of a value of the type text the report declares, such as status. What the request gives for it is the name of the text that prints.",
    ),
    texts: {
      type: "object",
      description: `The texts, each under what the value may be, such as met and missed, at most ${String(LIMITS.textChoices)}. A value without a text here fails the request.`,
      minProperties: 1,
      maxProperties: LIMITS.textChoices,
      additionalProperties: false,
      patternProperties: { "^": text(`One of the texts, ${BYTES}.`, LIMITS.text) },
    },
  },
  ["value", "texts"],
);

export const textBlock = object(
  "Text in Markdown or as an HTML fragment, sanitised before it is printed.",
  {
    type: blockType("text"),
    format: {
      description: "How the content is written: `markdown` or `html`. It is never guessed.",
      enum: ["markdown", "html"],
    },
    content: {
      description:
        "The text, in the format `format` names, or several texts of which a named value of the report picks one.",
      type: ["string", "object"],
      anyOf: [text(`The text, ${BYTES}.`, LIMITS.text), choice],
    },
  },
  ["type", "format", "content"],
);
