// Every category, heatmap row and column, and legend entry prints, wrapped to its room at most two
// lines; names that would print as the same label warn. An axis too dense for that prints every
// k-th label in full at a fixed interval, and warns that it skipped labels (#281, #330).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { fitLabel } from "../../../src/engine/charts/echarts/labels.ts";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import type { RenderWarning } from "../../../src/engine/warnings.ts";
import { render } from "./fixtures.ts";
import { texts } from "./svg-tree.ts";

const SIZE = 10;

/** The warnings of `chart`, as code and path, once it rendered. */
async function warningsOf(chart: unknown): Promise<{ code: string; path: string | undefined }[]> {
  const warnings: RenderWarning[] = [];
  await render(chart, { warn: (warning) => warnings.push(warning) });
  return warnings.map(({ code, path }) => ({ code, path }));
}

/** The bar chart of `categories`, one series, as text pieces of its SVG. */
async function barTexts(categories: string[], horizontal = false): Promise<string[]> {
  const values = categories.map((_, i) => i + 1);
  const svg = await render({
    type: "bar",
    categories,
    horizontal,
    series: [{ name: "s", values }],
  });
  return texts(svg);
}

suite("fitLabel", () => {
  test("keeps a label that fits, and wraps at spaces", () => {
    assert.equal(fitLabel("Web", 100, SIZE, 2), "Web");
    const width = textWidth("Customer portal", SIZE, "regular");
    assert.equal(fitLabel("Customer portal login", width, SIZE, 2), "Customer portal\nlogin");
  });

  test("shortens the last of its lines with an ellipsis, within the width", () => {
    const width = textWidth("Customer portal", SIZE, "regular");
    const shown = fitLabel("Customer portal login page for staff", width, SIZE, 2);
    assert.equal(shown.split("\n").length, 2);
    assert.ok(shown.endsWith("…"), shown);
    for (const line of shown.split("\n")) assert.ok(textWidth(line, SIZE, "regular") <= width);
  });

  test("shortens a word wider than the room, and breaks one that is the whole label", () => {
    const width = textWidth("WWWW", SIZE, "regular");
    assert.equal(fitLabel("WWWWWW", width, SIZE, 2), "WWWW\nWW");
    const shown = fitLabel("WWWWWW W", width, SIZE, 2).split("\n");
    assert.ok(shown[0]?.endsWith("\u2026") && shown[1] === "W", shown.join(" | "));
  });

  test("keeps the line breaks of the label", () => {
    assert.equal(fitLabel("a\nb", 100, SIZE, 2), "a\nb");
    assert.equal(fitLabel("a\nb\nc", 100, SIZE, 2), "a\nb…");
  });
});

suite("category labels", () => {
  test("print for every bar, also short ones beside a long one", async () => {
    const short = await barTexts(["Web", "Mail", "DNS", "VPN", "Backup"]);
    for (const name of ["Web", "Mail", "DNS", "VPN", "Backup"])
      assert.ok(short.includes(name), name);
    const mixed = await barTexts(["A service whose name runs on for a long way here", "Short"]);
    assert.ok(mixed.includes("Short"), mixed.join(" | "));
  });

  test("wrap beside horizontal bars too", async () => {
    const names = ["A service whose name runs on for a long way here", "Short"];
    const shown = await barTexts(names, true);
    assert.ok(shown.includes("Short"), shown.join(" | "));
    // two lines of the long name, the second where the first ended
    const lines = shown.filter((text) => names[0]?.includes(text.replace("\u2026", "")));
    assert.equal(lines.length, 2, shown.join(" | "));
  });
});

suite("labels that print as the same text", () => {
  test("that print as the same text print with a warning at the field", async () => {
    const prefix = "Customer self-service portal reporting ";
    const names = ["one", "two", "three", "four", "five", "six"].map((n) => prefix + n);
    const bar = (categories: string[]) => ({
      type: "bar",
      categories,
      series: [{ name: "s", values: categories.map((_, i) => i + 1) }],
    });
    assert.deepEqual(await warningsOf(bar(names)), [
      { code: "chart-labels-ambiguous", path: "/categories" },
    ]);
    assert.equal((await barTexts(names)).filter((text) => text.startsWith("Customer")).length, 6);
    // the same names, once they differ early on, print without one
    const short = names.map((name) => name.split(" ").at(-1) ?? "");
    assert.deepEqual(await warningsOf(bar(short)), []);
    assert.ok((await barTexts(short)).includes("six"));
  });
});

suite("dates that format as the same text", () => {
  test("such as two hours of one day as dates, warn too", async () => {
    const hour = 3_600_000;
    const day = (ms: number) => ({ kind: "date", ms });
    const chart = (categories: unknown[]) => ({
      type: "line",
      categories,
      series: [{ name: "s", values: categories.map((_, i) => i + 1) }],
    });
    assert.deepEqual(await warningsOf(chart([day(0), day(hour), day(2 * hour)])), [
      { code: "chart-labels-ambiguous", path: "/categories" },
    ]);
    assert.deepEqual(await warningsOf(chart([day(0), day(24 * hour)])), []);
  });

  test("of a heatmap's rows and columns, and of a legend, warn the same way", async () => {
    const long = (n: string) => `${"Long row name of a heatmap ".repeat(3)}${n}`;
    const heatmap = (x: string[], y: string[]) => ({
      type: "heatmap",
      x,
      y,
      values: y.map(() => x.map(() => 1)),
    });
    const ambiguous = (path: string) => [{ code: "chart-labels-ambiguous", path }];
    assert.deepEqual(await warningsOf(heatmap(["a"], [long("1"), long("2")])), ambiguous("/y"));
    assert.deepEqual(
      await warningsOf(heatmap([long("1"), long("2"), "b", "c"], ["a"])),
      ambiguous("/x"),
    );
    const legend = {
      type: "line",
      categories: ["a", "b"],
      series: [long("1"), long("2")].map((name) => ({ name, values: [1, 2] })),
    };
    assert.deepEqual(await warningsOf(legend), ambiguous("/series"));
  });
});

/** The printed labels among `names`, by their place, of `chart`. */
async function printed(chart: unknown, names: string[]): Promise<number[]> {
  const shown = texts(await render(chart));
  return names.flatMap((name, i) => (shown.includes(name) ? [i] : []));
}

/** Asserts that `places` are 0, k, 2k and so on, for a k above 1, and returns k. */
function everyKth(places: number[]): number {
  const every = places[1] ?? 0;
  assert.ok(every > 1, places.join(", "));
  assert.deepEqual(
    places,
    places.map((_, i) => i * every),
  );
  return every;
}

suite("a dense axis", () => {
  test("of a line over 50 weeks prints every k-th week in full, with a warning", async () => {
    const weeks = Array.from({ length: 50 }, (_, i) => `W${String(i + 1).padStart(2, "0")}`);
    const values = weeks.map((_, i) => i);
    const chart = { type: "line", categories: weeks, series: [{ name: "s", values }] };
    everyKth(await printed(chart, weeks));
    assert.deepEqual(await warningsOf(chart), [
      { code: "chart-labels-skipped", path: "/categories" },
    ]);
  });

  test("warns only where labels are skipped", async () => {
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
    const values = months.map((_, i) => i);
    const chart = { type: "line", categories: months, series: [{ name: "s", values }] };
    assert.deepEqual(await printed(chart, months), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(await warningsOf(chart), []);
  });
});

suite("a dense axis of wide labels or of a heatmap", () => {
  test("of wide labels prints the first, then every k-th", async () => {
    const names = Array.from(
      { length: 100 },
      (_, i) => `Fleet member server number ${String(i + 1).padStart(3, "0")}`,
    );
    const values = names.map((_, i) => i);
    for (const type of ["line", "bar"]) {
      const chart = { type, categories: names, series: [{ name: "s", values }] };
      everyKth(await printed(chart, names));
    }
  });

  test("of a heatmap with 100 columns and rows prints every k-th of each", async () => {
    const names = (prefix: string) =>
      Array.from({ length: 100 }, (_, i) => `${prefix}${String(i)}`);
    const [x, y] = [names("x"), names("y")];
    const chart = { type: "heatmap", x, y, values: y.map(() => x.map(() => 1)) };
    everyKth(await printed(chart, x));
    everyKth(await printed(chart, y));
    const skipped = (path: string) => ({ code: "chart-labels-skipped", path });
    assert.deepEqual(await warningsOf(chart), [skipped("/y"), skipped("/x")]);
  });
});
