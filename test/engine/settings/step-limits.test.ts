// The limits of each data set, of all data sets of a request, of each text block, diagram and chart
// are the operator's settings: a variable reaches the render through renderOptionsOf, and a wrong
// value given to the engine in code fails before any data is read.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ChartError,
  checkRender,
  renderPdf,
  type PdfEngine,
  type CheckOptions,
  DataError,
  DiagramError,
  TextLimitError,
  validateRequest,
  type RenderRequest,
} from "../../../src/engine/index.ts";
import { chartBlockFits } from "../../../src/engine/blocks/chart.ts";
import type { BlockContext } from "../../../src/engine/blocks/context.ts";
import { readDataSets } from "../../../src/engine/data/sets.ts";
import type { MermaidRenderer } from "../../../src/engine/diagram/renderer.ts";
import type { ChartBlock } from "../../../src/engine/schema/types.ts";
import type { DiagramLimits } from "../../../src/engine/diagram/limits.ts";
import { resolveLocale } from "../../../src/engine/locale/resolve.ts";
import { settingsFromEnvironment } from "../../../src/engine/settings/check.ts";
import { renderOptionsOf } from "../../../src/engine/settings/settings.ts";
import { renderDocument } from "../../../src/engine/templates/document.ts";
import { settingsOf } from "./helpers.ts";

/** A checked request of `blocks`, with the data set `rows` of three rows and two value columns. */
function request(blocks: object[], data: object[] = []): RenderRequest {
  const rows = {
    name: "rows",
    format: "json",
    content: '[{"k":"a","v":1,"w":2},{"k":"b","v":3,"w":4},{"k":"c","v":5,"w":6}]',
  };
  const checked = validateRequest({
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks }] },
    data: [rows, ...data],
  });
  assert.ok(checked.valid, JSON.stringify(checked));
  return checked.value;
}

/** What checkRender does with the request under the settings of `env`. */
const checkUnder = (env: NodeJS.ProcessEnv, checked: RenderRequest) =>
  checkRender(checked, renderOptionsOf(settingsOf(settingsFromEnvironment(env))));

const TABLE = { type: "table", data: "rows" };

test("a setting reaches the render: the limits of each data set and of all of them together", async () => {
  await checkUnder({}, request([TABLE]));
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_ROWS: "2" }, request([TABLE])),
    (error) => error instanceof DataError && error.code === "data-too-many-rows",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_COLUMNS: "2" }, request([TABLE])),
    (error) => error instanceof DataError && error.code === "data-too-many-columns",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_CELLS: "8" }, request([TABLE])),
    (error) => error instanceof DataError && error.code === "data-too-many-cells",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_BYTES: "10" }, request([TABLE])),
    (error) => error instanceof DataError && error.code === "data-too-large",
  );
  const second = { name: "more", format: "csv", content: "k,v\na,1\nb,2\n" };
  const both = request([TABLE, { type: "table", data: "more" }], [second]);
  await checkUnder({ PAGESTONE_LIMITS_DATA_TOTAL_CELLS: "13" }, both);
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_TOTAL_CELLS: "12" }, both),
    (error) => error instanceof DataError && error.code === "data-too-many-cells",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_TOTAL_BYTES: "50" }, both),
    (error) => error instanceof DataError && error.code === "data-too-large",
  );
});

test("a setting reaches the render: the limits of each text block", async () => {
  const text = { type: "text", format: "markdown", content: "Some *words* to print." };
  await checkUnder({}, request([text]));
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_TEXT_SOURCE_BYTES: "10" }, request([text])),
    (error) => error instanceof TextLimitError && error.code === "text-source-too-large",
  );
  const nested = { type: "text", format: "html", content: "<p><b><i>deep</i></b></p>" };
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_TEXT_NESTING_DEPTH: "2" }, request([nested])),
    (error) => error instanceof TextLimitError && error.code === "text-nesting-too-deep",
  );
  const table = { type: "text", format: "markdown", content: "| a | b |\n| - | - |\n| 1 | 2 |\n" };
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_TEXT_TABLE_CELLS: "3" }, request([table])),
    (error) => error instanceof TextLimitError && error.code === "text-table-too-large",
  );
  // a raised limit lets through what the default refuses: a source of 300 KiB, over 256 KiB
  const long = { type: "text", format: "markdown", content: "word ".repeat(60_000) };
  await assert.rejects(
    checkUnder({}, request([long])),
    (error) => error instanceof TextLimitError && error.code === "text-source-too-large",
  );
  const raised = {
    PAGESTONE_LIMITS_TEXT_SOURCE_BYTES: String(400 * 1024),
    PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_BYTES: String(4 * 1024 * 1024),
  };
  await checkUnder(raised, request([long]));
});

test("a setting reaches the render: the limits of each chart", async () => {
  const chart = {
    type: "chart",
    chart: "bar",
    data: "rows",
    category: "k",
    series: [{ column: "v" }, { column: "w" }],
  };
  await checkUnder({}, request([chart]));
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_CHART_SERIES: "1" }, request([chart])),
    (error) => error instanceof ChartError && error.code === "chart-too-many-series",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_CHART_CATEGORIES: "2" }, request([chart])),
    (error) => error instanceof ChartError && error.code === "chart-too-many-categories",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_CHART_VALUES: "5" }, request([chart])),
    (error) => error instanceof ChartError && error.code === "chart-too-many-values",
  );
  await assert.rejects(
    checkUnder(
      { PAGESTONE_LIMITS_CHART_LABEL_LENGTH: "5" },
      request([{ ...chart, title: "Totals" }]),
    ),
    (error) => error instanceof ChartError && error.code === "chart-label-too-long",
  );
  // a raised limit lets through what the default refuses: 30 series, over 24
  const columns = Array.from({ length: 30 }, (_, i) => `s${String(i)}`);
  const wide = {
    name: "wide",
    format: "csv",
    content: `k,${columns.join(",")}\na,${columns.map(() => "1").join(",")}\n`,
    types: columns.map((column) => ({ column, type: "number" })),
  };
  const many = { ...chart, data: "wide", series: columns.map((column) => ({ column })) };
  await assert.rejects(
    checkUnder({}, request([many], [wide])),
    (error) => error instanceof ChartError && error.code === "chart-too-many-series",
  );
  await checkUnder({ PAGESTONE_LIMITS_CHART_SERIES: "30" }, request([many], [wide]));
});

test("a setting reaches the render: the limits of each diagram, which the renderer that draws it gets", async () => {
  const given: Partial<DiagramLimits>[] = [];
  const mermaid: MermaidRenderer = {
    renderMermaid(_source, limits) {
      given.push(limits);
      return Promise.resolve(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
      );
    },
  };
  const settings = settingsOf(
    settingsFromEnvironment({
      PAGESTONE_LIMITS_DIAGRAM_EDGES: "7",
      PAGESTONE_LIMITS_DIAGRAM_SOURCE_BYTES: "40",
    }),
  );
  const { diagramLimits } = renderOptionsOf(settings);
  const context = { locale: resolveLocale({}), data: () => undefined };
  const report = (content: string) => ({
    schemaVersion: 1 as const,
    sections: [{ blocks: [{ type: "diagram" as const, format: "mermaid" as const, content }] }],
  });
  await renderDocument({ report: report("flowchart LR\n  A --> B") }, context, {
    mermaid,
    diagramLimits,
  });
  assert.equal(given[0]?.edges, 7);
  await assert.rejects(
    renderDocument({ report: report(`flowchart LR\n  ${"A --> B\n".repeat(10)}`) }, context, {
      mermaid,
      diagramLimits,
    }),
    (error) => error instanceof DiagramError && error.code === "diagram-source-too-large",
  );
  // a raised limit lets through what the default refuses: a source of 52 KiB, over 50 KiB
  const long = { report: report(`flowchart LR\n  A --> B\n%% ${"x".repeat(52 * 1024)}\n`) };
  await assert.rejects(
    renderDocument(long, context, { mermaid }),
    (error) => error instanceof DiagramError && error.code === "diagram-source-too-large",
  );
  await renderDocument(long, context, { mermaid, diagramLimits: { sourceBytes: 64 * 1024 } });
});

test("renderPdf hands the diagram settings to the renderer that draws a diagram", async () => {
  const given: Partial<DiagramLimits>[] = [];
  const stop = new Error("drawn");
  // the renderer stops the render once it has the limits, so no browser prints
  const mermaid: MermaidRenderer = {
    renderMermaid(_source, limits) {
      given.push(limits);
      return Promise.reject(stop);
    },
  };
  const diagram = { type: "diagram", format: "mermaid", content: "flowchart LR\n  A --> B" };
  const settings = settingsOf(settingsFromEnvironment({ PAGESTONE_LIMITS_DIAGRAM_EDGES: "7" }));
  await assert.rejects(
    renderPdf(request([diagram]), {
      ...renderOptionsOf(settings),
      engine: {} as PdfEngine,
      mermaid,
    }),
    (error) => error === stop || (error instanceof Error && error.cause === stop),
  );
  assert.equal(given[0]?.edges, 7);
});

test("a raised data limit lets through what the default refuses", async () => {
  // 201 columns, over the default of 200; a data set no block shows is read all the same
  const columns = Array.from({ length: 201 }, (_, i) => `c${String(i)}`);
  const wide = {
    name: "wide",
    format: "csv",
    content: `${columns.join(",")}\n${columns.join(",")}\n`,
  };
  await assert.rejects(
    checkUnder({}, request([TABLE], [wide])),
    (error) => error instanceof DataError && error.code === "data-too-many-columns",
  );
  await checkUnder({ PAGESTONE_LIMITS_DATA_COLUMNS: "201" }, request([TABLE], [wide]));
});

test("a limit the engine is given in code that is no whole number of at least 1 fails before any data is read", async () => {
  const checked = request([TABLE]);
  const wrong: [CheckOptions, RegExp][] = [
    [{ dataLimits: { rows: 0 } }, /^dataLimits\.rows must be a whole number of at least 1$/],
    [{ requestDataLimits: { cells: 1.5 } }, /^requestDataLimits\.cells must be/],
    [{ textLimits: { sourceBytes: -1 } }, /^textLimits\.sourceBytes must be/],
    [{ chartLimits: { series: 0 } }, /^chartLimits\.series must be/],
    [{ chartLimits: { colours: 3 } as never }, /^chartLimits\.colours is no limit$/],
    // a JavaScript caller's null or unset value would otherwise drop the limits without a word
    [{ dataLimits: null as never }, /^dataLimits must be an object of limits$/],
    [{ textLimits: { nestingDepth: undefined } as never }, /^textLimits\.nestingDepth must be/],
  ];
  for (const [options, message] of wrong) {
    await assert.rejects(checkRender(checked, options), (error) => {
      assert.ok(error instanceof RangeError, String(error));
      assert.match(error.message, message);
      return true;
    });
  }
  // a check draws no diagram, so only a render takes the limits of a diagram; the engine is never
  // reached
  await assert.rejects(
    renderPdf(checked, { engine: {} as PdfEngine, diagramLimits: { edges: 0 } }),
    /^RangeError: diagramLimits\.edges must be/,
  );
});

test("a raised chart limit counts where a chart's fit is measured too, not only where it is drawn", () => {
  // 30 series of two categories: over the default of 24, under a raised limit of 40
  const columns = Array.from({ length: 30 }, (_, i) => `series number ${String(i)}`);
  const values = columns.map(() => "1").join(",");
  const content = `k,${columns.join(",")}\na,${values}\nb,${values}\n`;
  const types = columns.map((column) => ({ column, type: "number" as const }));
  const sets = readDataSets([{ name: "d", format: "csv", content, types }], { timeZone: "UTC" });
  const block = {
    type: "chart",
    chart: "line",
    data: "d",
    category: "k",
    series: columns.map((column) => ({ column })),
  } as ChartBlock;
  const context = (chartLimits: object): BlockContext => ({
    locale: resolveLocale({}),
    data: (name) => sets.get(name),
    chartLimits,
  });
  // a legend of 30 series does not fit 200 points; under the default it cannot be drawn at all,
  // which counts as fitting, since the block then fails where it renders
  assert.equal(chartBlockFits(block, context({}), 200), true);
  assert.equal(chartBlockFits(block, context({ series: 40 }), 200), false);
});
