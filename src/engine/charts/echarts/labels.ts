// Labels of categories, heatmap rows and columns and legend entries as the chart prints them:
// each wrapped to the room it has, at most two lines, the last one shortened with an ellipsis.
// An axis too dense for that shows every k-th label instead, in full on one line, at a fixed
// interval. Pagestone breaks the labels itself, with the widths ECharts measures (measure.ts), so
// it knows the printed text: two different names that print as the same text cannot be told
// apart, and the chart warns, as it does when it skips labels (warnings.ts).
import { textWidth } from "../../fonts/metrics.ts";
import { warning, type Warn } from "../../warnings.ts";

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
    // a word wider than the room is shortened beside other words, so it is not torn apart; a
    // label of that one word alone breaks between its characters
    if (!fits(word) && text.includes(" ")) {
      lines.push(shortened(word, width, size));
      continue;
    }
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
 * `shown`, the printed labels of `names` in order, with a warning at `path` when two different
 * names print as the same text: a reader could not tell which bar, row or line each is. With
 * `every`, only every that many labels print, from the first, and only those count.
 */
export function distinctLabels(
  names: readonly string[],
  shown: readonly string[],
  path: string,
  warn: Warn,
  every = 1,
): readonly string[] {
  const first = new Map<string, string>();
  const same = shown.some((label, i) => {
    if (i % every !== 0) return false;
    const name = names[i] ?? "";
    const earlier = first.get(label);
    if (earlier === undefined) first.set(label, name);
    return earlier !== undefined && earlier !== name;
  });
  if (same) {
    warn(
      warning(
        "chart-labels-ambiguous",
        "Two different names print as the same label, so a reader cannot tell them apart.",
        path,
      ),
    );
  }
  return shown;
}

/** The labels of an axis, and the interval ECharts shows them at: 0 for every label. */
export interface AxisLabels {
  readonly labels: readonly string[];
  readonly interval: number;
}

/** Where the labels of an axis sit, and their room. */
export interface AxisRoom {
  /** Each label's share of the axis: a category's part of the plot's width, or of its height. */
  readonly band: number;
  /** Whether the labels sit one above the other beside the plot, as beside horizontal bars. */
  readonly stacked: boolean;
  /** The width of a label beside the plot, and of one in full on a dense axis. */
  readonly side: number;
}

/** The characters a label keeps at least, with an ellipsis, before its axis counts as dense. */
const LEAST_CHARACTERS = 3;

/** The width of `name` shortened to its least: LEAST_CHARACTERS and an ellipsis, or all of it. */
function leastWidth(name: string, size: number): number {
  const characters = Array.from(name.split("\n")[0] ?? "");
  const least =
    characters.length <= LEAST_CHARACTERS
      ? characters.join("")
      : `${characters.slice(0, LEAST_CHARACTERS).join("")}${ELLIPSIS}`;
  return textWidth(least, size, "regular");
}

/** The room per category along a dense axis, less the half label that sticks out at each end. */
function spacing(room: AxisRoom, count: number, need: number): number {
  const along = room.band * count - (room.stacked ? 0 : need);
  return Math.max(along, 0) / count;
}

/**
 * The labels of `names` on an axis with `room`, at `size`, with a gap of half a line between two.
 * Where each label has room for its least, each prints, wrapped to at most two lines, one beside a
 * bar too low for two. Where it has not, the axis is dense: every k-th label prints from the first,
 * on one line, in full where its k categories hold it and at least `side` wide, k as small as keeps
 * them a line apart. `warn` gets a warning at `path` when labels are skipped, and when two printed
 * labels look the same.
 */
export function axisLabels(
  names: readonly string[],
  room: AxisRoom,
  size: number,
  path: string,
  warn: Warn,
  keys: readonly string[] = names,
): AxisLabels {
  const line = lineHeight(size);
  const room1 = room.band - size / 2;
  const least = room.stacked ? line : Math.max(0, ...names.map((name) => leastWidth(name, size)));
  if (room1 >= least) {
    const width = room.stacked ? room.side : room1;
    const lines = room.stacked ? Math.min(2, Math.floor(room1 / line)) : 2;
    const shown = names.map((name) => fitLabel(name, width, size, lines));
    return { labels: distinctLabels(keys, shown, path, warn), interval: 0 };
  }
  const count = Math.max(names.length, 1);
  const first = names.map((name) => fitLabel(name, room.side, size, 1));
  const need = room.stacked ? line : Math.max(...first.map((label) => labelWidth(label, size)));
  const each = spacing(room, count, need);
  const every = each > 0 ? Math.min(Math.ceil((need + size) / each), count) : count;
  // across the axis, a k-th label may take the room of its k categories, also once it sticks out more
  const wide = room.stacked ? room.side : every * each - size;
  const fits = wide > room.side && every * spacing(room, count, wide) - size >= wide;
  const shown = fits ? names.map((name) => fitLabel(name, wide, size, 1)) : first;
  if (every > 1) {
    const message = `The axis has no room for all ${String(names.length)} labels: one in every ${String(every)} prints.`;
    warn(warning("chart-labels-skipped", message, path));
  }
  return { labels: distinctLabels(keys, shown, path, warn, every), interval: every - 1 };
}
