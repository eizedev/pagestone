// The limits of each data set, of all data sets of a request, of each text block, diagram and chart
// are the operator's settings: a variable reaches the render through renderOptionsOf, and a wrong
// value given to the engine in code fails before any data is read.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ChartError,
  checkRender,
  DataError,
  DiagramError,
  TextLimitError,
  validateRequest,
  type RenderRequest,
} from "../../../src/engine/index.ts";
import type { MermaidRenderer } from "../../../src/engine/diagram/renderer.ts";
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
    (error) => error instanceof DataError && error.code === "too-many-rows",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_COLUMNS: "2" }, request([TABLE])),
    (error) => error instanceof DataError && error.code === "too-many-columns",
  );
  const second = { name: "more", format: "csv", content: "k,v\na,1\nb,2\n" };
  const both = request([TABLE, { type: "table", data: "more" }], [second]);
  await checkUnder({ PAGESTONE_LIMITS_DATA_TOTAL_CELLS: "13" }, both);
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_TOTAL_CELLS: "12" }, both),
    (error) => error instanceof DataError && error.code === "too-many-cells",
  );
  await assert.rejects(
    checkUnder({ PAGESTONE_LIMITS_DATA_TOTAL_BYTES: "50" }, both),
    (error) => error instanceof DataError && error.code === "too-large",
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
});

test("a limit the engine is given in code that is no whole number of at least 1 fails before any data is read", async () => {
  const checked = request([TABLE]);
  for (const options of [
    { dataLimits: { rows: 0 } },
    { requestDataLimits: { cells: 1.5 } },
    { textLimits: { sourceBytes: -1 } },
    { diagramLimits: { edges: 0 } },
    { chartLimits: { series: 0 } },
    { chartLimits: { colours: 3 } as never },
  ]) {
    await assert.rejects(checkRender(checked, options), RangeError, JSON.stringify(options));
  }
});
