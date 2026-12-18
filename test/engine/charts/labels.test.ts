// Every category, heatmap row and column, and legend entry prints, wrapped to its room at most two
// lines; names that would print as the same label are refused. An axis too dense for that prints
// every k-th label in full at a fixed interval (#281).
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { fitLabel } from "../../../src/engine/charts/echarts/labels.ts";
import { textWidth } from "../../../src/engine/fonts/metrics.ts";
import { render } from "./fixtures.ts";
import { texts } from "./svg-tree.ts";

const SIZE = 10;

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

  test("that print as the same text are refused with the field", async () => {
    const prefix = "Customer self-service portal reporting ";
    const names = ["one", "two", "three", "four", "five", "six"].map((n) => prefix + n);
    await assert.rejects(barTexts(names), { code: "chart-labels-ambiguous", path: "/categories" });
    // the same names, once they differ early on, print
    const shown = await barTexts(names.map((name) => name.split(" ").at(-1) ?? ""));
    assert.ok(shown.includes("six"));
  });

  test("of a heatmap's rows and columns, and of a legend, are refused the same way", async () => {
    const long = (n: string) => `${"Long row name of a heatmap ".repeat(3)}${n}`;
    const heatmap = (x: string[], y: string[]) =>
      render({ type: "heatmap", x, y, values: y.map(() => x.map(() => 1)) });
    await assert.rejects(heatmap(["a"], [long("1"), long("2")]), { path: "/y" });
    await assert.rejects(heatmap([long("1"), long("2"), "b", "c"], ["a"]), { path: "/x" });
    const legend = render({
      type: "line",
      categories: ["a", "b"],
      series: [long("1"), long("2")].map((name) => ({ name, values: [1, 2] })),
    });
    await assert.rejects(legend, { code: "chart-labels-ambiguous", path: "/series" });
  });
});

suite("a dense axis", () => {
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

  test("of a line over 50 weeks prints every k-th week in full", async () => {
    const weeks = Array.from({ length: 50 }, (_, i) => `W${String(i + 1).padStart(2, "0")}`);
    const values = weeks.map((_, i) => i);
    everyKth(
      await printed({ type: "line", categories: weeks, series: [{ name: "s", values }] }, weeks),
    );
  });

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
  });
});
