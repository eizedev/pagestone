// The ECharts renderer: each chart type as SVG, the same SVG for the same chart, ids that start
// with the caller's prefix, values shown only through the caller's formats, and the same output
// under any machine locale and time zone.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { suite, test } from "node:test";
import { charts, render } from "./fixtures.ts";
import { elements, texts } from "./svg-tree.ts";

suite("echarts renderer", () => {
  test("draws each chart type as one svg element of the given size", async () => {
    for (const chart of charts()) {
      const svg = await render(chart);
      const [root] = elements(svg);
      assert.equal(root?.tag, "svg", chart.type);
      // 480 by 320 points are 640 by 426.67 CSS pixels
      assert.equal(root.attrs.width, "640");
      assert.equal(Number(root.attrs.height).toFixed(2), "426.67");
      assert.match(root.attrs.viewBox ?? "", /^0 0 640 426\.6/);
      assert.ok(elements(svg).length > 5, `${chart.type} draws something`);
    }
  });

  test("gives the same SVG for the same chart, whatever was drawn before", async () => {
    const first = await Promise.all(charts().map((chart) => render(chart)));
    const second = await Promise.all(charts().map((chart) => render(chart)));
    assert.deepEqual(second, first);
  });

  test("starts every id and every reference to one with the caller's prefix", async () => {
    for (const chart of charts()) {
      const svg = await render(chart, { id: "report-7" });
      for (const { attrs } of elements(svg)) {
        if (attrs.id !== undefined) assert.match(attrs.id, /^report-7-/);
        for (const value of Object.values(attrs)) {
          for (const [, ref] of value.matchAll(/url\(#([^)]*)\)/g))
            assert.match(ref ?? "", /^report-7-/);
        }
      }
    }
  });
});

suite("echarts renderer options", () => {
  test("refuses an id, a width or a height it cannot use", async () => {
    const [chart] = charts();
    for (const bad of ['a"b', "Chart", "1a", "", "a".repeat(65)]) {
      await assert.rejects(render(chart, { id: bad }), { code: "chart-option" });
    }
    for (const size of [0, 35, 1201, Number.NaN, Infinity]) {
      await assert.rejects(render(chart, { width: size }), { code: "chart-option" });
      await assert.rejects(render(chart, { height: size }), { code: "chart-option" });
    }
  });

  test("shows values and dates in the formats of the locale's aspects", async () => {
    const svg = await render(
      {
        type: "bar",
        categories: [{ kind: "date", ms: 86_400_000 }, "text"],
        series: [{ name: "s", values: [1234.5, 2] }],
        labels: true,
      },
      { valueFormat: { style: "percent" } },
    );
    const shown = texts(svg);
    // dates in en-GB, numbers in de-DE
    assert.ok(shown.includes("2 Jan 1970"));
    assert.ok(shown.includes("1.234,5\u00a0%"));
    // every number on the value axis went through the number format
    const numbers = shown.filter((text) => /\d/.test(text) && text !== "2 Jan 1970");
    assert.ok(numbers.length > 2);
    for (const text of numbers) assert.match(text, /\u00a0%$/);
  });

  test("refuses a format the formatter module cannot use", async () => {
    const [chart] = charts();
    await assert.rejects(render(chart, { valueFormat: { style: "currency" } }), {
      name: "LocaleError",
    });
  });

  test("gives the same SVG under another machine locale and time zone", () => {
    // a new process, as a process reads its locale and time zone when it starts
    const fixtures = new URL("fixtures.ts", import.meta.url).href;
    const code = `const { charts, render } = await import(${JSON.stringify(fixtures)});
      for (const chart of charts()) process.stdout.write(await render(chart));`;
    const run = (env: Record<string, string>) =>
      execFileSync(process.execPath, ["--input-type=module", "-e", code], {
        env: { ...process.env, ...env },
        encoding: "utf8",
      });
    const here = run({ TZ: "UTC", LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8" });
    const there = run({ TZ: "Pacific/Chatham", LANG: "de_DE.UTF-8", LC_ALL: "de_DE.UTF-8" });
    assert.equal(there, here);
    assert.ok(here.length > 1000);
  });
});
