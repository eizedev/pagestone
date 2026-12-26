// With the operator's setting render.namesInProblems, a problem names the columns and the data set
// it is about, and still no value of the data. Each case fails in its own step with names that
// hold one marker and values that hold another. The default, no names, is error-privacy.test.ts.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import {
  checkRender,
  describeError,
  renderPdf,
  validateRequest,
  type ChromiumEngine,
} from "../../src/engine/index.ts";
import { testEngine } from "./pdf/trap.ts";

/** Markers no message would hold by chance: one in every name, one in every value. */
const NAME = "Nm4wQe";
const VALUE = "Vx9pLt";

const SET = `${NAME}set`;
const COLUMN = `${NAME}col`;

/** A valid request of one section with these blocks and data sets. */
function request(blocks: object[], data: object[]) {
  const checked = validateRequest({
    schemaVersion: 1,
    report: { schemaVersion: 1, sections: [{ blocks }] },
    data,
  });
  assert.ok(checked.valid, JSON.stringify(checked));
  return checked.value;
}

const csv = (content: string, extra: object = {}) => ({
  name: SET,
  format: "csv",
  content,
  ...extra,
});
const rows = `${COLUMN},other\n${VALUE} a,${VALUE}\n${VALUE} b,${VALUE}\n`;

interface Case {
  readonly code: string;
  readonly blocks: object[];
  readonly data: object[];
  /** The text the message ends with. */
  readonly names: string;
  readonly contents?: ReadonlyMap<string, Uint8Array>;
}

const CASES: Record<string, Case> = {
  "a column the data set does not have": {
    code: "block-column-missing",
    blocks: [{ type: "table", data: SET, sort: [{ column: `${COLUMN}x` }] }],
    data: [csv(rows)],
    names: `Column "${COLUMN}x", data set "${SET}".`,
  },
  "a total over a column the table does not show": {
    code: "block-column-missing",
    blocks: [
      {
        type: "table",
        data: SET,
        columns: [{ column: "other" }],
        total: { label: "Total", columns: [COLUMN] },
      },
    ],
    data: [csv(rows)],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "a total over text": {
    code: "block-value",
    blocks: [{ type: "table", data: SET, total: { label: "Total", columns: [COLUMN] } }],
    data: [csv(rows)],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "a value that is not of its declared type": {
    code: "data-value",
    blocks: [{ type: "table", data: SET }],
    data: [csv(rows, { types: [{ column: COLUMN, type: "number" }] })],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "a JSON value that is not of its declared type": {
    code: "data-value",
    blocks: [{ type: "table", data: SET }],
    data: [
      {
        name: SET,
        format: "json",
        content: JSON.stringify([{ [COLUMN]: VALUE }]),
        types: [{ column: COLUMN, type: "date" }],
      },
    ],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "a blank value in a required column": {
    code: "data-value-missing",
    blocks: [{ type: "table", data: SET }],
    data: [
      csv(`${COLUMN},other\n,${VALUE}\n`, {
        types: [{ column: COLUMN, type: "text", required: true }],
      }),
    ],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "fewer rows than the data set requires": {
    code: "data-too-few-rows",
    blocks: [{ type: "table", data: SET }],
    data: [csv(rows, { minRows: 3 })],
    names: `Data set "${SET}".`,
  },
  "two columns of the same name": {
    code: "data-header",
    blocks: [{ type: "table", data: SET }],
    data: [csv(`${COLUMN},${COLUMN}\n${VALUE},${VALUE}\n`)],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "a type for a column the data does not have": {
    code: "data-option",
    blocks: [{ type: "table", data: SET }],
    data: [csv(rows, { types: [{ column: `${COLUMN}x`, type: "number" }] })],
    names: `Column "${COLUMN}x", data set "${SET}".`,
  },
  "a data set without content": {
    code: "data-content",
    blocks: [{ type: "table", data: SET }],
    data: [{ name: SET, format: "csv" }],
    names: `Data set "${SET}".`,
  },
  "an upload for a data set the request does not name": {
    code: "data-content",
    blocks: [{ type: "table", data: SET }],
    data: [csv(rows)],
    contents: new Map([[`${SET}x`, new TextEncoder().encode(rows)]]),
    names: `Data set "${SET}x".`,
  },
  "a chart value that is no number": {
    code: "block-value",
    blocks: [{ type: "chart", chart: "pie", data: SET, category: "other", value: COLUMN }],
    data: [csv(rows)],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "an empty pie slice": {
    code: "block-value",
    blocks: [{ type: "chart", chart: "pie", data: SET, category: "other", value: COLUMN }],
    data: [csv(`${COLUMN},other\n,${VALUE}\n`, { types: [{ column: COLUMN, type: "number" }] })],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "an empty gauge value": {
    code: "block-value",
    blocks: [{ type: "chart", chart: "gauge", data: SET, value: COLUMN }],
    data: [csv(`${COLUMN},other\n,${VALUE}\n`, { types: [{ column: COLUMN, type: "number" }] })],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "two rows of one heatmap cell": {
    code: "block-value",
    blocks: [{ type: "chart", chart: "heatmap", data: SET, x: COLUMN, y: "other", value: "n" }],
    data: [
      csv(`${COLUMN},other,n\n${VALUE},${VALUE},1\n${VALUE},${VALUE},2\n`, {
        types: [{ column: "n", type: "number" }],
      }),
    ],
    names: `Columns "${COLUMN}", "other", data set "${SET}".`,
  },
  "a pie slice below zero": {
    code: "chart-value",
    blocks: [{ type: "chart", chart: "pie", data: SET, category: "other", value: COLUMN }],
    data: [csv(`${COLUMN},other\n-1,${VALUE}\n`, { types: [{ column: COLUMN, type: "number" }] })],
    names: `Column "${COLUMN}", data set "${SET}".`,
  },
  "a pivot over columns that differ only in case": {
    code: "block-column-case",
    blocks: [{ type: "pivot", data: SET, view: {} }],
    data: [csv(`${COLUMN},${COLUMN.toUpperCase()}\n${VALUE},${VALUE}\n`)],
    names: `Columns "${COLUMN}", "${COLUMN.toUpperCase()}", data set "${SET}".`,
  },
  "a pivot view of a field the data does not have": {
    code: "block-view",
    blocks: [{ type: "pivot", data: SET, view: { rows: [`${COLUMN}x`] } }],
    data: [csv(rows)],
    names: `Column "${COLUMN}x", data set "${SET}".`,
  },
};

suite("with render.namesInProblems", () => {
  for (const [name, { code, blocks, data, names, contents }] of Object.entries(CASES)) {
    test(`${name}: names the columns and the data set, and no value`, async () => {
      const failure = await checkRender(request(blocks, data), {
        namesInProblems: true,
        ...(contents === undefined ? {} : { contents }),
      }).then(
        () => assert.fail("the check did not fail"),
        (error: unknown) => error,
      );
      const problem = describeError(failure);
      assert.ok(problem, `not an engine error: ${String(failure)}`);
      assert.equal(problem.code, code, problem.message);
      assert.ok(problem.message.endsWith(` ${names}`), problem.message);
      assert.ok(!JSON.stringify(problem).includes(VALUE), problem.message);
    });
  }

  for (const [name, { code, blocks, data, contents }] of Object.entries(CASES)) {
    test(`${name}: without the setting, names nothing`, async () => {
      const failure = await checkRender(request(blocks, data), {
        ...(contents === undefined ? {} : { contents }),
      }).then(
        () => assert.fail("the check did not fail"),
        (error: unknown) => error,
      );
      const problem = describeError(failure);
      assert.equal(problem?.code, code);
      const text = JSON.stringify(problem);
      assert.ok(!text.includes(NAME) && !text.includes(VALUE), text);
    });
  }
});

suite("how a problem quotes a name", () => {
  test("a name is cut at 80 characters", async () => {
    const long = `${NAME}${"n".repeat(200)}`;
    const blocks = [{ type: "table", data: SET, sort: [{ column: long }] }];
    const failure: unknown = await checkRender(request(blocks, [csv(rows)]), {
      namesInProblems: true,
    }).catch((error: unknown) => error);
    const message = describeError(failure)?.message ?? "";
    assert.ok(message.includes(`Column "${long.slice(0, 80)}...", data set`), message);
  });

  test("a formatting character in a name is escaped", async () => {
    const spoofed = `${NAME}\u202ecod.exe\u200b`;
    const blocks = [{ type: "table", data: SET, sort: [{ column: spoofed }] }];
    const failure: unknown = await checkRender(request(blocks, [csv(rows)]), {
      namesInProblems: true,
    }).catch((error: unknown) => error);
    const message = describeError(failure)?.message ?? "";
    assert.ok(message.includes(`Column "${NAME}\\u202ecod.exe\\u200b", data set`), message);
  });

  test("a C1 control or DEL in a column name of the data is escaped", async () => {
    const header = `${NAME}\u009b2J\u007f`;
    const blocks = [{ type: "table", data: SET }];
    const failure: unknown = await checkRender(
      request(blocks, [csv(`${header},${header}\n1,2\n`)]),
      {
        namesInProblems: true,
      },
    ).catch((error: unknown) => error);
    const message = describeError(failure)?.message ?? "";
    assert.ok(message.includes(`Column "${NAME}\\u009b2J\\u007f", data set`), message);
  });
});

suite("validateRequest with render.namesInProblems", () => {
  const set = { name: SET, format: "csv", content: rows };
  const VALIDATION: Record<string, { document: object; code: string; names: string }> = {
    "a block that names a data set the request does not have": {
      document: { blocks: [{ type: "table", data: `${SET}x` }], data: [set] },
      code: "block-data-missing",
      names: `Data set "${SET}x".`,
    },
    "a data set name given twice": {
      document: { blocks: [{ type: "table", data: SET }], data: [set, set] },
      code: "duplicateName",
      names: `Data set "${SET}".`,
    },
    "a column whose type is declared twice": {
      document: {
        blocks: [{ type: "table", data: SET }],
        data: [{ ...set, types: [0, 1].map(() => ({ column: COLUMN, type: "number" })) }],
      },
      code: "duplicateColumn",
      names: `Column "${COLUMN}", data set "${SET}".`,
    },
  };
  for (const [name, { document, code, names }] of Object.entries(VALIDATION)) {
    test(`${name}: names it only with the setting`, () => {
      const { blocks, data } = document as { blocks: object[]; data: object[] };
      const request = {
        schemaVersion: 1,
        report: { schemaVersion: 1, sections: [{ blocks }] },
        data,
      };
      for (const namesInProblems of [true, false]) {
        const checked = validateRequest(request, { namesInProblems });
        assert.ok(!checked.valid);
        const [error] = checked.errors;
        assert.equal(error?.code, code);
        assert.equal(error.message.endsWith(` ${names}`), namesInProblems, error.message);
        assert.equal(error.message.includes(NAME), namesInProblems, error.message);
      }
    });
  }
});

suite("renderPdf with render.namesInProblems", () => {
  let engine: ChromiumEngine;
  before(() => {
    engine = testEngine();
  });
  after(async () => {
    await engine.close();
  });

  test("names them as checkRender does", async () => {
    const { blocks, data, names } = CASES["a column the data set does not have"] ?? assert.fail();
    const failure: unknown = await renderPdf(request(blocks, data), {
      engine,
      namesInProblems: true,
    }).catch((error: unknown) => error);
    assert.ok(describeError(failure)?.message.endsWith(` ${names}`), String(failure));
  });
});
