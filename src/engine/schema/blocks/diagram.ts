// The diagram block: Mermaid source, drawn in a page of its own and placed as an image (diagram/).
import { DIAGRAM_LIMITS } from "../../diagram/limits.ts";
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";

export const diagram = object(
  "A diagram from its source, drawn on the server and placed as an image. Its alternative text is the source's accTitle.",
  {
    type: blockType("diagram"),
    format: {
      description: "How the source is written: `mermaid`.",
      enum: ["mermaid"],
    },
    content: text(
      `The diagram's source, at most the render's limit as UTF-8 (limits.diagram.sourceBytes, ${String(DIAGRAM_LIMITS.sourceBytes / 1024)} KiB by default), which the renderer checks.`,
      LIMITS.diagram,
    ),
  },
  ["type", "format", "content"],
);
