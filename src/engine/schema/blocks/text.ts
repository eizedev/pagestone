// The text block: Markdown or an HTML fragment, sanitised by text/text-block.ts.
import { TEXT_LIMITS } from "../../text/limits.ts";
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";

export const textBlock = object(
  "Text in Markdown or as an HTML fragment, sanitised before it is printed.",
  {
    type: blockType("text"),
    format: {
      description: "How the content is written: `markdown` or `html`. It is never guessed.",
      enum: ["markdown", "html"],
    },
    content: text(
      `The text, in the format \`format\` names: at most the render's limit as UTF-8 (limits.text.sourceBytes, ${String(TEXT_LIMITS.sourceBytes / 1024)} KiB by default), which the renderer checks.`,
      LIMITS.text,
    ),
  },
  ["type", "format", "content"],
);
