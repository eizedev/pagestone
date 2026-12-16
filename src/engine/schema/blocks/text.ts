// The text block: Markdown or an HTML fragment, sanitised by text/text-block.ts.
import { TEXT_LIMITS } from "../../text/limits.ts";
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";

export const textBlock = object(
  "Text in Markdown or as an HTML fragment, sanitised before it is printed.",
  {
    type: blockType("text"),
    format: {
      description: "How the content is written: `markdown` or `html`. Pagestone never guesses it.",
      enum: ["markdown", "html"],
    },
    content: text(
      `The text, in the format \`format\` names: at most ${String(TEXT_LIMITS.sourceBytes / 1024)} KiB as UTF-8, which the renderer checks.`,
      LIMITS.text,
    ),
  },
  ["type", "format", "content"],
);
