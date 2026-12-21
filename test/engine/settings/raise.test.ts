// The hint about a limit (#501, #634): the ways to need less, then the setting to raise in words
// for its reader, and no such advice where the setting is at its ceiling already. describeError
// gives it for the errors that know their limit, and the hint of a column no data set has.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { ReportTooLargeError } from "../../../src/engine/budget.ts";
import { BlockError, overBlock } from "../../../src/engine/blocks/limits.ts";
import { DiagramError } from "../../../src/engine/diagram/errors.ts";
import {
  checkRender,
  describeError,
  JobTimeoutError,
  limitHint,
  TextLimitError,
  type HintReader,
  type RenderOptions,
  type RenderRequest,
} from "../../../src/engine/index.ts";
import { CEILINGS, type CeilingKey } from "../../../src/engine/settings/ceilings.ts";
import { atLimit } from "../../../src/engine/settings/raise.ts";

const advice = { ways: ["Split the text", "use fewer links"], setting: "limits.text.outputBytes" };

suite("the hint about a limit", () => {
  const given = advice as { ways: string[]; setting: CeilingKey };

  test("sends a caller to the operator, and tells an operator the variable", () => {
    assert.equal(
      limitHint(given, 1024),
      "Split the text, use fewer links, or ask the operator to raise limits.text.outputBytes.",
    );
    assert.equal(
      limitHint(given, 1024, "operator"),
      "Split the text, use fewer links, or raise limits.text.outputBytes: set PAGESTONE_LIMITS_TEXT_OUTPUT_BYTES, or the key in the configuration file.",
    );
  });

  test("at the ceiling, tells nobody to raise it", () => {
    const { max } = CEILINGS["limits.text.outputBytes"];
    for (const reader of ["caller", "operator"] as const) {
      assert.equal(
        limitHint(given, max, reader),
        "Split the text, or use fewer links: limits.text.outputBytes is at its ceiling already and cannot be raised.",
      );
      assert.match(limitHint(given, max - 1, reader), /raise limits\.text\.outputBytes/);
    }
  });
});

suite("the hint of an error that knows its limit", () => {
  const errors: [CeilingKey, (limit: number) => Error][] = [
    ["limits.budget.pages", (limit) => new ReportTooLargeError("pages", limit, limit + 1)],
    ["limits.text.sourceBytes", (limit) => new TextLimitError("text-source-too-large", limit)],
    ["limits.diagram.edges", (limit) => new DiagramError("diagram-too-many-edges", { limit })],
    ["limits.jobTimeoutMs", (limit) => new JobTimeoutError("print", limit)],
  ];
  for (const [setting, make] of errors) {
    test(`names ${setting}, and its ceiling once it is there`, () => {
      const { max } = CEILINGS[setting];
      const hint = (limit: number, reader?: HintReader) =>
        describeError(make(limit), undefined, reader)?.hint ?? "";
      assert.ok(hint(max - 1).endsWith(`or ask the operator to raise ${setting}.`));
      assert.match(hint(max - 1, "operator"), /: set PAGESTONE_LIMITS_[A-Z_]+, or the key/);
      assert.ok(hint(max).endsWith(`${setting} is at its ceiling already and cannot be raised.`));
    });
  }

  test("a report over its budget is sent to the table's own limit", () => {
    const hint = describeError(new ReportTooLargeError("pages", 100, 128))?.hint;
    assert.match(hint ?? "", /a table's `limit`, split the report/);
  });
});

const table = { type: "table", data: "d" } as const;
const line = {
  type: "chart",
  chart: "line",
  alt: "A line",
  data: "d",
  category: "a",
  series: [{ column: "b" }],
};
const view = { rows: ["a"], values: [{ field: "b", agg: "sum" }] };

/** A limit below what the block or the data has, and how the hint begins. */
const OVER: [
  setting: CeilingKey,
  block: object,
  options: Omit<RenderOptions, "engine">,
  ways: RegExp,
][] = [
  ["limits.data.bytes", table, { dataLimits: { bytes: 9 } }, /^Send less data/],
  ["limits.data.rows", table, { dataLimits: { rows: 2 } }, /^Send fewer rows/],
  ["limits.data.columns", table, { dataLimits: { columns: 1 } }, /^Send only the columns/],
  ["limits.data.cells", table, { dataLimits: { cells: 3 } }, /^Send fewer rows or columns/],
  ["limits.data.totalBytes", table, { requestDataLimits: { bytes: 9 } }, /^Send less data/],
  ["limits.data.totalCells", table, { requestDataLimits: { cells: 3 } }, /^Send fewer rows or/],
  ["limits.chart.categories", line, { chartLimits: { categories: 2 } }, /^Show fewer categ/],
  ["limits.chart.values", line, { chartLimits: { values: 2 } }, /^Show fewer series or/],
  ["limits.chart.outputBytes", line, { chartLimits: { outputBytes: 9 } }, /^Show fewer values/],
  ["limits.block.tableRows", table, { blockLimits: { tableRows: 2 } }, /^Set the table's `limit`/],
  ["limits.block.outputBytes", table, { blockLimits: { outputBytes: 9 } }, /^Show less/],
  [
    "limits.block.pivotRows",
    { type: "pivot", data: "d", view },
    { blockLimits: { pivotRows: 2 } },
    /^Filter the rows/,
  ],
];
suite("the hint of data, a chart or a block over its limit", () => {
  /** The problem of a request with `block` over three rows of data, checked with `options`. */
  async function problemOf(block: object, options: Omit<RenderOptions, "engine">) {
    const request = {
      schemaVersion: 1,
      data: [
        { name: "d", format: "json", content: '[{"a":"x","b":1},{"a":"y","b":2},{"a":"z","b":3}]' },
      ],
      report: { schemaVersion: 1, sections: [{ blocks: [block] }] },
    } as RenderRequest;
    const error = await checkRender(request, options).catch((caught: unknown) => caught);
    return describeError(error);
  }

  for (const [setting, block, options, ways] of OVER) {
    test(`names ${setting}`, async () => {
      const { hint = "", message } = (await problemOf(block, options)) ?? {};
      assert.match(hint, ways);
      assert.ok(hint.endsWith(`, or ask the operator to raise ${setting}.`), hint);
      assert.doesNotMatch(message ?? "", /Set a limit|Filter the rows/);
    });
  }

  test("says at the ceiling that it cannot be raised, and names no setting for a fixed limit", () => {
    const { max } = CEILINGS["limits.block.tableRows"];
    const table = overBlock("Too long.", "tableRows", max, ["Send fewer rows"]);
    assert.match(describeError(table)?.hint ?? "", /tableRows is at its ceiling already/);
    const fixed = atLimit(new BlockError("block-too-large", "Too large."), { ways: ["Show less"] });
    assert.equal(describeError(fixed)?.hint, "Show less.");
  });
});

suite("the hint of a column no data set has", () => {
  /** The hint of a sort by a column that is missing, with render.namesInProblems as given. */
  async function hintOf(namesInProblems: boolean, reader: HintReader) {
    const request: RenderRequest = {
      schemaVersion: 1,
      data: [{ name: "d", format: "csv", content: "a\n1\n" }],
      report: {
        schemaVersion: 1,
        sections: [{ blocks: [{ type: "table", data: "d", sort: [{ column: "Revenue" }] }] }],
      },
    };
    const error = await checkRender(request, { namesInProblems }).catch(
      (caught: unknown) => caught,
    );
    const problem = describeError(error, undefined, reader);
    assert.equal(problem?.code, "block-column-missing");
    assert.doesNotMatch(problem.hint ?? "", /Revenue/);
    return problem.hint ?? "";
  }

  test("points at the path, and at the setting while the message names no column", async () => {
    assert.match(
      await hintOf(false, "caller"),
      /`path`.*operator's setting render\.namesInProblems/,
    );
    assert.match(await hintOf(false, "operator"), /PAGESTONE_RENDER_NAMES_IN_PROBLEMS=true/);
    assert.doesNotMatch(await hintOf(true, "caller"), /namesInProblems/);
  });
});
