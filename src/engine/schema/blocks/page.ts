// The page blocks: a page break, and a cover on a page of its own.
import { blockType, object, text } from "../build.ts";
import { LIMITS } from "../limits.ts";
import { logo } from "./image.ts";
import { keyValuePair } from "./keyvalue.ts";

export const pagebreak = object(
  "The end of a page: the next block starts on a new page.",
  { type: blockType("pagebreak") },
  ["type"],
);

export const cover = object(
  "A cover page: a logo, a title, a subtitle and details such as the date, on a page of their own.",
  {
    type: blockType("cover"),
    title: { ...text("The title on the cover.", LIMITS.title), minLength: 1 },
    subtitle: text("A line under the title.", LIMITS.title),
    details: {
      type: "array",
      description: `Labels with their values at the foot of the cover, such as Prepared for and Date, at most ${String(LIMITS.keyValues)}.`,
      maxItems: LIMITS.keyValues,
      items: keyValuePair,
    },
    logo,
  },
  ["type", "title"],
);
