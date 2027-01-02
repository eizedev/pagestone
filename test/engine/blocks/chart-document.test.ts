// The charts of a document: the request's design and an id for each, the print budget's count,
// and the limits and errors of a chart with the block's place.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { ChartError } from "../../../src/engine/charts/limits.ts";
import {
  describeError,
  renderDocument,
  type Block,
  type Table,
} from "../../../src/engine/index.ts";
import type { Report } from "../../../src/engine/schema/types.ts";
import { srgb } from "../../../src/engine/tokens/dtcg.ts";
import { tokens as defaults } from "../../../src/engine/tokens/generated/default.ts";
import { bar, context } from "./chart-helpers.ts";
import { wearing } from "../operator-design.ts";

suite("charts in a document", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("each chart has ids of its own, and every chart takes the request's design", async () => {
    // a colour of the default design that is no chart colour
    const OTHER = defaults.color.status.critical;
    const design = {
      schemaVersion: 1 as const,
      tokens: { color: { chart: { "1": { $type: "color" as const, $value: srgb(OTHER) } } } },
    };
    // a line chart clips its lines, so its SVG holds an id
    const line = bar({ chart: "line", series: [{ column: "opened" }] });
    const html = await renderDocument({ report: report([line, line]) }, context, wearing(design));
    assert.match(html, /id="ps-chart-1-/);
    assert.match(html, /id="ps-chart-2-/);
    // the line takes the request's first chart colour, not the default's
    const charts = html.slice(html.indexOf('<div class="ps-chart">'));
    assert.match(charts, new RegExp(`stroke="${OTHER}"`));
    assert.doesNotMatch(charts, /#2563eb/i);
  });

  test("a chart's ids are its own: a text block may not take them", async () => {
    const line = bar({ chart: "line", series: [{ column: "opened" }] });
    const ids = (html: string) => [...html.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id ?? "");
    const alone = ids(await renderDocument({ report: report([line]) }, context));
    assert.ok(alone.length > 0 && alone.every((id) => id.startsWith("ps-chart-1-")));
    // a text block before the chart with every id of the chart, and one of its own
    // Markdown writes no ids: its HTML is shown as text
    const content = [...alone, "chart-1"].map((id) => `<p id="${id}">x</p>`).join("");
    const text: Block = { type: "text", format: "html", content };
    const shown = ids(await renderDocument({ report: report([text, line]) }, context));
    // each of the chart's ids is on the page once, the chart's; the text keeps its own
    assert.deepEqual(shown.sort(), [...alone, "chart-1"].sort());
  });
});

suite("the design of charts", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("a design that sets only the accent colours the first series, an alias of it", async () => {
    const OTHER = defaults.color.status.critical;
    const design = {
      schemaVersion: 1 as const,
      tokens: { color: { accent: { $type: "color" as const, $value: srgb(OTHER) } } },
    };
    const line = bar({ chart: "line", series: [{ column: "opened" }] });
    const html = await renderDocument({ report: report([line]) }, context, wearing(design));
    const charts = html.slice(html.indexOf('<div class="ps-chart">'));
    assert.match(charts, new RegExp(`stroke="${OTHER}"`));
  });

  test("a chart over a limit of its own fails with the block's place", async () => {
    const many: Table = {
      columns: ["c", "v"],
      rows: Array.from({ length: 1001 }, (_, i) => [`c${String(i)}`, i]),
    };
    const blocks: Block[] = [
      { type: "heading", text: "x" },
      bar({ category: "c", series: [{ column: "v" }] }),
    ];
    await assert.rejects(
      renderDocument({ report: report(blocks) }, { ...context, data: () => many }),
      (error: unknown) => {
        assert.ok(error instanceof ChartError);
        assert.equal(error.code, "chart-too-many-categories");
        assert.equal(describeError(error)?.path, "/report/sections/0/blocks/1");
        return true;
      },
    );
  });
  test("the engine's own checks fail at the block's field, such as a gauge's scale", async () => {
    const gauge: Block = {
      type: "chart",
      chart: "gauge",
      data: "one",
      value: "uptime",
      min: 100,
      max: 100,
    };
    await assert.rejects(renderDocument({ report: report([gauge]) }, context), {
      code: "chart-value",
      path: "/sections/0/blocks/0/min",
      message: "min must be less than max.",
    });
  });
});

suite("values from the data that a chart cannot draw", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("a chart whose values from the data are all too small fails with the block's place", async () => {
    const one: Table = { columns: ["uptime"], rows: [[1e-300]] };
    const tiny = { ...context, data: (name: string) => (name === "one" ? one : undefined) };
    const gauge: Block = {
      type: "chart",
      chart: "gauge",
      data: "one",
      value: "uptime",
      min: 0,
      max: 1e-300,
    };
    await assert.rejects(renderDocument({ report: report([gauge]) }, tiny), {
      code: "chart-value",
      path: "/sections/0/blocks/0",
    });
  });
});

suite("the limits and places of charts in a document", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("a heatmap's grid past the chart's limits fails before it is built", async () => {
    const heatmap = (): Block => ({
      type: "chart",
      chart: "heatmap",
      data: "d",
      x: "x",
      y: "y",
      value: "v",
    });
    // each row its own column and row: the grid would be rows times rows cells
    const diagonal = (rows: number): Table => ({
      columns: ["x", "y", "v"],
      rows: Array.from({ length: rows }, (_, i) => [`x${String(i)}`, `y${String(i)}`, i]),
    });
    const code = async (rows: number) => {
      try {
        await renderDocument(
          { report: report([heatmap()]) },
          { ...context, data: () => diagonal(rows) },
        );
      } catch (error) {
        assert.ok(error instanceof ChartError);
        assert.equal(error.path, "/sections/0/blocks/0");
        return error.code;
      }
      return "drawn";
    };
    assert.equal(await code(100), "drawn");
    assert.equal(await code(101), "chart-too-many-values");
    assert.equal(await code(100_000), "chart-too-many-categories");
  });

  test("a chart in a column has the column's place and an id of its own", async () => {
    const line = bar({ chart: "line", series: [{ column: "opened" }] });
    const columns: Block = { type: "columns", columns: [{ blocks: [line] }, { blocks: [line] }] };
    const html = await renderDocument({ report: report([line, columns]) }, context);
    assert.match(html, /id="ps-chart-3-/);
    const pie: Block = { type: "chart", chart: "pie", data: "empty", category: "c", value: "v" };
    const empty: Table = { columns: ["c", "v"], rows: [] };
    const inColumn: Block = { type: "columns", columns: [{ blocks: [pie] }] };
    await assert.rejects(
      renderDocument({ report: report([inColumn]) }, { ...context, data: () => empty }),
      { code: "chart-shape", path: "/sections/0/blocks/0/columns/0/blocks/0" },
    );
  });
});

suite("the print budget of charts", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("the charts of a report count against its print budget before any is drawn", async () => {
    const blocks: Block[] = [bar(), { type: "columns", columns: [{ blocks: [bar()] }] }];
    await assert.rejects(
      renderDocument({ report: report(blocks) }, context, { budget: { charts: 1 } }),
      {
        code: "report-too-large",
        setting: "charts",
        path: "/sections/0/blocks/1/columns/0/blocks/0",
      },
    );
  });

  test("a design that puts a token inside a token of the default design fails at the tokens", async () => {
    const hover = { $type: "color" as const, $value: srgb(defaults.color.status.critical) };
    const design = { schemaVersion: 1 as const, tokens: { color: { accent: { hover } } } };
    await assert.rejects(renderDocument({ report: report([bar()]) }, context, wearing(design)), {
      code: "chart-design",
      path: "",
    });
  });

  test("a chart colour with alpha fails at its token, also in what a caller is told", async () => {
    const seeThrough = {
      $type: "color" as const,
      $value: { ...srgb(defaults.color.status.critical), alpha: 0.5 },
    };
    const design = { schemaVersion: 1 as const, tokens: { color: { chart: { "1": seeThrough } } } };
    const error = await renderDocument({ report: report([bar()]) }, context, wearing(design)).catch(
      (caught: unknown) => caught,
    );
    assert.ok(error instanceof ChartError);
    const told = {
      code: "chart-design",
      message: "color.chart.1 has an alpha below 1: a chart needs opaque colours.",
    };
    // the place is in the template's design, which a caller did not send
    assert.equal(error.path, "/tokens/color/chart/1");
    assert.deepEqual({ code: error.code, message: error.message }, told);
    assert.deepEqual(describeError(error), {
      ...told,
      hint: "Give the token an opaque colour, fewer font names or a length up to 1000 `px`.",
      docs: "https://pagestone.dev/reference/problems/#chart-design",
    });
  });
});

suite("the page of a chart", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("a page too narrow for a chart fails at the chart, and one just wide enough does not", async () => {
    const mm = (value: number) => ({
      $type: "dimension" as const,
      $value: { value, unit: "mm" as const },
    });
    const page = (width: number) => ({
      schemaVersion: 1 as const,
      tokens: { page: { width: mm(width), margin: { inside: mm(20), outside: mm(20) } } },
    });
    // the text is 20 mm wide, 57 pt; a bar chart needs 64 pt for its height of 36 pt
    await assert.rejects(renderDocument({ report: report([bar()]) }, context, wearing(page(60))), {
      code: "chart-option",
      path: "/sections/0/blocks/0",
    });
    const html = await renderDocument({ report: report([bar()]) }, context, wearing(page(63)));
    assert.match(html, /<div class="ps-chart">/);
  });
});

suite("the chart values of the print budget", () => {
  const report = (blocks: Block[]): Report => ({ schemaVersion: 1, sections: [{ blocks }] });

  test("the values of all charts add up, and the report fails at the chart that went over", async () => {
    // a bar chart of two series over three quarters draws 6 values
    const blocks: Block[] = [bar(), { type: "columns", columns: [{ blocks: [bar()] }] }];
    await renderDocument({ report: report(blocks) }, context, { budget: { chartValues: 12 } });
    await assert.rejects(
      renderDocument({ report: report(blocks) }, context, { budget: { chartValues: 11 } }),
      {
        code: "report-too-large",
        setting: "chartValues",
        counted: 12,
        path: "/sections/0/blocks/1/columns/0/blocks/0",
      },
    );
  });

  test("a pie counts its slices, a gauge its value and a heatmap its cells", async () => {
    const blocks: Block[] = [
      { type: "chart", chart: "pie", data: "quarters", category: "quarter", value: "opened" },
      { type: "chart", chart: "gauge", data: "one", value: "uptime" },
      { type: "chart", chart: "heatmap", data: "cells", x: "day", y: "team", value: "n" },
    ];
    // 3 slices, 1 value, and 2 days times 2 teams
    await renderDocument({ report: report(blocks) }, context, { budget: { chartValues: 8 } });
    await assert.rejects(
      renderDocument({ report: report(blocks) }, context, { budget: { chartValues: 7 } }),
      { code: "report-too-large", setting: "chartValues", path: "/sections/0/blocks/2" },
    );
  });

  test("a chart over its own limit of values fails with that limit, not with the budget", async () => {
    const columns = Array.from({ length: 11 }, (_, i) => `v${String(i)}`);
    const wide: Table = {
      columns: ["c", ...columns],
      rows: Array.from({ length: 1000 }, (_, i) => [`c${String(i)}`, ...columns.map(() => i)]),
    };
    // 11 series times 1,000 categories, past the chart's 10,000 values and the default budget
    const block = bar({ category: "c", series: columns.map((column) => ({ column })) });
    await assert.rejects(
      renderDocument({ report: report([block]) }, { ...context, data: () => wide }),
      { code: "chart-too-many-values" },
    );
  });
});
