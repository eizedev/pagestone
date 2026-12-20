// The data sets of a render request: what validation accepts and refuses, and how readDataSets
// turns them into the tables blocks show, from inline content, uploads and files, within the data
// limits.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  DataError,
  readDataSets,
  renderBlock,
  resolveLocale,
  validateReport,
  validateRequest,
  type DataErrorCode,
  type DataErrorPlace,
  type DataSet,
  type RenderRequest,
} from "../../src/engine/index.ts";
import { LIMITS } from "../../src/engine/schema/limits.ts";
import { LARGEST } from "../../src/engine/schema/validate.ts";
import { brief, errors, report } from "./documents.ts";

const CSV = "service;uptime;checked\nWeb;99,95;2026-12-01T23:30:00Z\nMail;99,5;2026-12-01\n";
const table = { type: "table", data: "services" } as const;

/** A request with these data sets and a report of these blocks. */
const request = (data: unknown, ...blocks: unknown[]) => ({
  schemaVersion: 1,
  report: report(...(blocks.length > 0 ? blocks : [table])),
  ...(data === undefined ? {} : { data }),
});

function valid(document: unknown): RenderRequest {
  const result = validateRequest(document);
  assert.deepEqual(result.valid ? [] : result.errors, []);
  return document as RenderRequest;
}

/** Checks that `run` throws a DataError of `code` at `path`, and at `place` where one is given. */
function refuses(run: () => unknown, code: DataErrorCode, path: string, place?: DataErrorPlace) {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof DataError);
    assert.deepEqual([error.code, error.path], [code, path]);
    if (place !== undefined) assert.deepEqual(error.place, place);
    return true;
  });
}

suite("a request's data sets", () => {
  test("carry a name, a format, the reading options and their content", () => {
    const sets: DataSet[] = [
      {
        name: "services",
        format: "csv",
        delimiter: ";",
        decimal: ",",
        types: [
          { column: "uptime", type: "number" },
          { column: "checked", type: "datetime" },
        ],
        content: CSV,
      },
      { name: "people-2", format: "json", content: '[{"name":"Ada"}]' },
    ];
    const checked = valid(request(sets));
    const tables = readDataSets(checked.data, { timeZone: "Europe/Zurich" });
    assert.deepEqual(tables.get("services")?.rows, [
      ["Web", 99.95, { kind: "datetime", ms: Date.UTC(2026, 11, 2, 0, 30) }],
      ["Mail", 99.5, { kind: "datetime", ms: Date.UTC(2026, 11, 1) }],
    ]);
    assert.deepEqual(tables.get("people-2"), { columns: ["name"], rows: [["Ada"]] });
  });

  test("reach a table block, in the resolved locale", () => {
    const sets = [{ name: "services", format: "csv", delimiter: ";", content: CSV }];
    const checked = valid(request(sets));
    const tables = readDataSets(checked.data, { timeZone: "UTC" });
    const html = renderBlock(checked.report.sections[0]?.blocks[0] ?? table, {
      locale: resolveLocale({ tag: "de-CH" }),
      data: (name) => tables.get(name),
    });
    assert.match(html, /<td>Mail<\/td>/);
  });
});

suite("inline content", () => {
  test("is a text of any length, which the data limits bound, not the schema", () => {
    // 60,000 rows of 150 characters: longer together than any other text of a document may be
    const content = `name\n${`${"x".repeat(150)}\n`.repeat(60_000)}`;
    assert.ok(content.length > LARGEST.text);
    const checked = valid(request([{ name: "services", format: "csv", content }]));
    assert.equal(
      readDataSets(checked.data, { timeZone: "UTC" }).get("services")?.rows.length,
      60_000,
    );
    refuses(
      () => readDataSets(checked.data, { timeZone: "UTC", limits: { rows: 59_999 } }),
      "data-too-many-rows",
      "/data/0",
    );
    refuses(
      () => readDataSets(checked.data, { timeZone: "UTC", limits: { bytes: 1000 } }),
      "data-too-large",
      "/data/0",
    );
  });

  test("has no bound, while a text block's text and a data set's name keep theirs", () => {
    // a text block's own limit refuses its long text in the schema
    const content = "x".repeat(LARGEST.text + 1);
    const found = errors(
      validateRequest(request(undefined, { type: "text", format: "markdown", content })),
    );
    assert.deepEqual(brief(found), ["/report/sections/0/blocks/0/content maxLength"]);
    const long = "x".repeat(LARGEST.text + 1);
    const named = errors(validateRequest(request([{ name: long, format: "csv" }])));
    assert.deepEqual(brief(named), ["/data/0/name maxSize"]);
  });

  test("that is not well-formed Unicode is refused before the schema", () => {
    const found = errors(
      validateRequest(request([{ name: "services", format: "csv", content: "a\ud800" }])),
    );
    assert.deepEqual(brief(found), ["/data/0/content unicode"]);
  });
});

suite("data set names", () => {
  test("follow one pattern, in the request and in a block", () => {
    for (const name of ["a", "services_2026-11", "0", "x".repeat(LIMITS.name)]) {
      valid(request([{ name, format: "json", content: "[]" }], { type: "table", data: name }));
    }
    for (const name of ["", "-flag", "_x", "a b", "a.csv", "a/b", "x".repeat(LIMITS.name + 1)]) {
      const found = errors(
        validateRequest(request([{ name, format: "json" }], { type: "table", data: name })),
      );
      const paths = new Set(found.map(({ path }) => path));
      assert.deepEqual(paths, new Set(["/data/0/name", "/report/sections/0/blocks/0/data"]), name);
    }
  });

  test("follow the same pattern in every block that names a data set", () => {
    const blocks = [
      { type: "table", data: "a.csv" },
      { type: "pivot", data: "a.csv", view: {} },
    ];
    const found = errors(validateReport(report(...blocks)));
    assert.deepEqual(brief(found), [
      "/sections/0/blocks/0/data pattern",
      "/sections/0/blocks/1/data pattern",
    ]);
  });
});

suite("reading options", () => {
  test("give CSV settings to CSV data only; each missing or unknown field is named", () => {
    const json = { name: "services", format: "json", delimiter: ";", header: false };
    assert.deepEqual(brief(errors(validateRequest(request([json])))), [
      "/data/0/delimiter not",
      "/data/0/header not",
    ]);
    const broken = { format: "xlsx", path: "/etc/passwd", types: [{ column: "a" }] };
    assert.deepEqual(brief(errors(validateRequest(request([broken])))), [
      "/data/0/name required",
      "/data/0/format enum",
      "/data/0/types/0/type required",
      "/data/0/path additionalProperties",
    ]);
  });

  test("show a tab among the allowed delimiters in a hint that can be read", () => {
    const found = errors(
      validateRequest(request([{ name: "a", format: "csv", delimiter: "," + "," }])),
    );
    assert.equal(found[0]?.hint, 'Use one of: ",", ";", "\\t", "|".');
  });

  test("declare each column once", () => {
    const columns = [
      { column: "a", type: "number" },
      { column: "a", type: "date" },
    ];
    const sets = [{ name: "services", format: "csv", types: columns }];
    assert.deepEqual(brief(errors(validateRequest(request(sets)))), [
      "/data/0/types/1/column duplicateColumn",
    ]);
  });
});

suite("data sets per request", () => {
  test("have a name of their own each", () => {
    const sets = [
      { name: "services", format: "csv" },
      { name: "services", format: "json" },
    ];
    assert.deepEqual(brief(errors(validateRequest(request(sets)))), ["/data/1/name duplicateName"]);
  });

  test("are at most LIMITS.dataSets", () => {
    const sets = Array.from({ length: LIMITS.dataSets + 1 }, (_, i) => ({
      name: `d${String(i)}`,
      format: "json",
    }));
    assert.deepEqual(brief(errors(validateRequest(request(sets)))), ["/data maxItems"]);
  });
});

suite("a block that names a missing data set", () => {
  test("fails validation with block-data-missing at its path", () => {
    const blocks = [
      { type: "heading", text: "Services" },
      { type: "table", data: "constructor" },
    ];
    for (const data of [undefined, [{ name: "services", format: "json" }]]) {
      const found = errors(validateRequest(request(data, ...blocks)));
      assert.deepEqual(brief(found), ["/report/sections/0/blocks/1/data block-data-missing"]);
      assert.equal(found[0]?.schemaPath, "");
    }
  });
});

suite("content from an upload or a file", () => {
  const sets: DataSet[] = [{ name: "services", format: "csv" }];

  test("takes content from an upload or a file, as bytes or text", () => {
    const bytes = new TextEncoder().encode("\uFEFFname\nWeb\n");
    for (const content of [bytes, "name\nWeb\n"]) {
      const tables = readDataSets(sets, {
        timeZone: "UTC",
        contents: new Map([["services", content]]),
      });
      assert.deepEqual(tables.get("services"), { columns: ["name"], rows: [["Web"]] });
    }
  });

  test("refuses a data set without content, with content twice, and content no data set names", () => {
    const content = (read: () => unknown, path: string) => {
      refuses(read, "data-content", path);
    };
    content(() => readDataSets(sets, { timeZone: "UTC" }), "/data/0");
    const both = [{ ...sets[0], name: "services", format: "csv", content: "a\n" } as const];
    const upload = new Map([["services", "a\n"]]);
    content(() => readDataSets(both, { timeZone: "UTC", contents: upload }), "/data/0");
    const stray = new Map([["other", "a\n"]]);
    content(() => readDataSets(both, { timeZone: "UTC", contents: stray }), "/data");
    content(() => readDataSets(undefined, { timeZone: "UTC", contents: stray }), "/data");
  });
});

suite("declared column types", () => {
  test("a declared column the data does not have is refused at its entry", () => {
    const declared: DataSet[] = [
      { name: "a", format: "json", content: '[{"x":1}]' },
      {
        name: "b",
        format: "csv",
        content: "x\n1\n",
        types: [
          { column: "x", type: "number" },
          { column: "__proto__", type: "date" },
        ],
      },
    ];
    refuses(() => readDataSets(declared, { timeZone: "UTC" }), "data-option", "/data/1/types/1");
  });

  test("data without columns declares types for nothing it lacks", () => {
    const empty: DataSet[] = [
      { name: "a", format: "json", content: "[]", types: [{ column: "n", type: "number" }] },
    ];
    assert.deepEqual(readDataSets(empty, { timeZone: "UTC" }).get("a"), { columns: [], rows: [] });
  });
});

suite("reading errors", () => {
  test("a reader's error names the data set and keeps its place", () => {
    const broken: DataSet[] = [
      { name: "a", format: "json", content: "[]" },
      { name: "b", format: "csv", content: "x,y\n1\n" },
    ];
    refuses(() => readDataSets(broken, { timeZone: "UTC" }), "data-shape", "/data/1", {
      row: 1,
      line: 2,
    });
  });

  test("every data set is held to the operator's limits on its own", () => {
    const two: DataSet[] = [
      { name: "a", format: "csv", content: "x\n1\n2\n" },
      { name: "b", format: "json", content: '[{"x":1},{"x":2},{"x":3}]' },
    ];
    refuses(
      () => readDataSets(two, { timeZone: "UTC", limits: { rows: 2 } }),
      "data-too-many-rows",
      "/data/1",
    );
    assert.throws(() => readDataSets(two, { timeZone: "UTC", limits: { rows: 0 } }), DataError);
  });
});

suite("all data sets of a request together", () => {
  const two: DataSet[] = [
    { name: "a", format: "csv", content: "x,y\n1,2\n3,4\n" },
    { name: "constructor", format: "json", content: '[{"x":1,"y":2},{"x":3,"y":4}]' },
  ];

  test("are held to the request's limits, before reading for their size", () => {
    const options = { timeZone: "UTC", limits: { bytes: 1000 } };
    assert.equal(readDataSets(two, options).get("constructor")?.rows.length, 2);
    refuses(
      () => readDataSets(two, { ...options, total: { bytes: 20 } }),
      "data-too-large",
      "/data",
    );
    refuses(
      () => readDataSets(two, { ...options, total: { cells: 7 } }),
      "data-too-many-cells",
      "/data",
    );
    assert.throws(() => readDataSets(two, { ...options, total: { cells: 0 } }), DataError);
  });

  test("share one time zone, whose error names no data set", () => {
    refuses(() => readDataSets(two, { timeZone: "Nowhere/City" }), "data-option", "");
  });

  test("keep their content exemption to its one place in the request", () => {
    const long = "x".repeat(LARGEST.text + 1);
    const found = errors(validateRequest({ ...request([]), "data/0": { content: long } }));
    assert.deepEqual(brief(found), ["/data~10/content maxSize"]);
  });
});
