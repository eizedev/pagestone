// Labels of categories, heatmap rows and legend entries as the chart prints them: wrapped to the
// room they have, at most a few lines, the last one shortened with an ellipsis. Pagestone breaks
// them itself, with the widths ECharts measures (measure.ts), so it knows the printed text: two
// different names that print as the same text cannot be told apart, and the chart is refused.
import { textWidth } from "../../fonts/metrics.ts";
import { ChartError } from "../limits.ts";

/** The height of a line of text at `size`, as ECharts takes it: the width of a wide character. */
export function lineHeight(size: number): number {
  return textWidth("\u56fd", size, "regular");
}

/** The width of the widest line of `label` at `size`. */
export function labelWidth(label: string, size: number): number {
  return Math.max(...label.split("\n").map((line) => textWidth(line, size, "regular")));
}

/** The mark at the end of a shortened label. */
const ELLIPSIS = "…";

/** `line`, shortened with an ellipsis until it fits `width`; the ellipsis alone when nothing fits. */
function shortened(line: string, width: number, size: number): string {
  const characters = Array.from(line.trimEnd());
  while (characters.length > 0) {
    const text = `${characters.join("").trimEnd()}${ELLIPSIS}`;
    if (textWidth(text, size, "regular") <= width) return text;
    characters.pop();
  }
  return ELLIPSIS;
}

/** The lines of one paragraph of `text` within `width`: at spaces, inside a word only where it must. */
function wrapped(text: string, width: number, size: number): string[] {
  const fits = (line: string) => textWidth(line, size, "regular") <= width;
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const joined = line === "" ? word : `${line} ${word}`;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line !== "") lines.push(line);
    line = "";
    // a word wider than the room breaks between its characters
    for (const character of word) {
      if (line !== "" && !fits(line + character)) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  lines.push(line);
  return lines;
}

/**
 * `text` as it prints in `width` at `size`: wrapped to at most `most` lines, the last one ending in
 * an ellipsis when more would follow. A line break in the text starts a new line.
 */
export function fitLabel(text: string, width: number, size: number, most: number): string {
  const lines = text.split("\n").flatMap((paragraph) => wrapped(paragraph, width, size));
  if (lines.length <= most) return lines.join("\n");
  const kept = lines.slice(0, most);
  kept[most - 1] = shortened(kept[most - 1] ?? "", width, size);
  return kept.join("\n");
}

/**
 * `shown`, the printed labels of `names` in order, or a ChartError at `path` when two different
 * names print as the same text: a reader could not tell which bar, row or line each is.
 */
export function distinctLabels(
  names: readonly string[],
  shown: readonly string[],
  path: string,
): readonly string[] {
  const first = new Map<string, string>();
  shown.forEach((label, i) => {
    const name = names[i] ?? "";
    const earlier = first.get(label);
    if (earlier === undefined) first.set(label, name);
    else if (earlier !== name) {
      const error = new ChartError(
        "chart-labels-ambiguous",
        "Two different names print as the same label. Shorten them so they differ early on.",
      );
      error.path = path;
      throw error;
    }
  });
  return shown;
}
