// The fields of each chart type: validation refuses what a render refuses, at the same field, from
// the one table (CHART_FIELDS). chart.test.ts has what a render does with the fields it takes.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  ALL_CHART_FIELDS,
  CHART_FIELDS,
  type ChartField,
} from "../../../src/engine/schema/blocks/chart.ts";
import { validateReport } from "../../../src/engine/schema/validate.ts";
import type { Block } from "../../../src/engine/index.ts";
import { errors, report } from "../documents.ts";
import { render } from "./chart-helpers.ts";
import { fails } from "./helpers.ts";

type ChartType = keyof typeof CHART_FIELDS;

/** A value of each field, for a block of the data set `quarters`. */
const VALUES: Record<ChartField, unknown> = {
  category: "quarter",
  series: [{ column: "opened" }],
  value: "opened",
  x: "quarter",
  y: "note",
  min: 0,
  max: 200,
  label: "Opened",
  area: true,
  stacked: true,
  horizontal: true,
  donut: true,
  share: true,
  labels: true,
  target: { value: 100, label: "Target" },
  valueAxis: { title: "Opened", min: 0 },
  categoryAxis: { title: "Quarter" },
};

/** A chart of the type with the fields it needs but `without`, and `change` on top. */
const chartOf = (chart: ChartType, change: object = {}, without?: ChartField) =>
  ({
    type: "chart",
    chart,
    data: "quarters",
    ...Object.fromEntries(
      CHART_FIELDS[chart].needs
        .filter((field: ChartField) => field !== without)
        .map((field) => [field, VALUES[field]]),
    ),
    ...change,
  }) as Block;

const validated = (block: object) =>
  errors(validateReport(report(block))).map(({ path, code, hint }) => ({ path, code, hint }));

const TYPES = Object.keys(CHART_FIELDS) as ChartType[];

suite("the fields of each chart type, in validation", () => {
  test("a chart with the fields its type needs, and each it may have, is valid", () => {
    for (const chart of TYPES) {
      const { may } = CHART_FIELDS[chart];
      const all = Object.fromEntries(may.map((field: ChartField) => [field, VALUES[field]]));
      assert.ok(validateReport(report(chartOf(chart))).valid, chart);
      assert.ok(validateReport(report(chartOf(chart, all))).valid, chart);
    }
  });

  test("a field the type needs and lacks fails at that field, in validation and in a render", () => {
    for (const chart of TYPES) {
      for (const field of CHART_FIELDS[chart].needs) {
        const block = chartOf(chart, {}, field);
        assert.deepEqual(validated(block), [
          {
            path: `/sections/0/blocks/0/${field}`,
            code: "required",
            hint: `A ${chart} chart needs ${field}.`,
          },
        ]);
        fails(() => render(block), "block-value", `/${field}`);
      }
    }
  });

  test("a field the type does not take fails at that field, in validation and in a render", () => {
    for (const chart of TYPES) {
      const { needs, may } = CHART_FIELDS[chart];
      const taken: readonly ChartField[] = [...needs, ...may];
      for (const field of ALL_CHART_FIELDS.filter((each) => !taken.includes(each))) {
        const block = chartOf(chart, { [field]: VALUES[field] });
        assert.deepEqual(validated(block), [
          {
            path: `/sections/0/blocks/0/${field}`,
            code: "not",
            hint: `A ${chart} chart takes no ${field}.`,
          },
        ]);
        fails(() => render(block), "block-value", `/${field}`);
      }
    }
  });
});
