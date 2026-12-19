// A render request to a PDF on the path every interface takes, and what its errors tell a caller:
// the engine's code, and a path into the request where the error knows one.
import assert from "node:assert/strict";
import { after, before, suite, test } from "node:test";
import {
  BlockError,
  checkRender,
  DataError,
  describeError,
  JobTimeoutError,
  PdfEngineError,
  renderPdf,
  TemplateError,
  validateRequest,
  type ChromiumEngine,
  type PdfEngine,
  type RenderRequest,
} from "../../src/engine/index.ts";
import { testEngine } from "./pdf/trap.ts";

/** A request with a table of the data set `services`, which has no content of its own. */
function request(table: object = {}): RenderRequest {
  const document = {
    schemaVersion: 1,
    report: {
      schemaVersion: 1,
      title: "Services",
      sections: [
        { blocks: [{ type: "heading", text: "Uptime" }] },
        {
          blocks: [
            { type: "heading", text: "Table" },
            { type: "table", data: "services", ...table },
          ],
        },
      ],
    },
    data: [{ name: "services", format: "csv" }],
  };
  const checked = validateRequest(document);
  assert.ok(checked.valid, JSON.stringify(checked));
  return checked.value;
}

const CSV = new TextEncoder().encode("service,uptime\nMail,99.95\nWeb,99.99\n");

let engine: ChromiumEngine;
before(() => {
  engine = testEngine();
});
after(async () => {
  await engine.close();
});

suite("renderPdf", () => {
  test("prints a request with its data set's content given beside it", async () => {
    const pdf = await renderPdf(request(), { engine, contents: new Map([["services", CSV]]) });
    assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), "%PDF-");
  });

  test("renders in the request's locale", async () => {
    let printed = "";
    const recorder: PdfEngine = {
      start: () => Promise.resolve(),
      print: (html) => {
        printed = html;
        return Promise.resolve(new Uint8Array());
      },
      close: () => Promise.resolve(),
    };
    const german = { ...request(), locale: { tag: "de-CH" } };
    await renderPdf(german, { engine: recorder, contents: new Map([["services", CSV]]) });
    assert.match(printed, /<html lang="de-CH"/);
  });

  test("a data set without content fails with the data set's path", async () => {
    await assert.rejects(renderPdf(request(), { engine }), (error) => {
      assert.deepEqual(describeError(error), {
        code: "content",
        message: (error as Error).message,
        path: "/data/0",
        cause: "input",
        docs: "https://pagestone.dev/reference/problems/#content",
      });
      return true;
    });
  });
});

suite("checkRender", () => {
  test("reads the data and renders the blocks as renderPdf does, and draws no diagram", async () => {
    const contents = new Map([["services", CSV]]);
    const diagram = { type: "diagram", format: "mermaid", content: "flowchart LR\n  A --> B" };
    const checked = validateRequest({
      ...request(),
      report: {
        schemaVersion: 1,
        sections: [{ blocks: [diagram, { type: "table", data: "services" }] }],
      },
    });
    assert.ok(checked.valid, JSON.stringify(checked));
    // no engine and no Mermaid renderer: nothing is printed or drawn
    await checkRender(checked.value, { contents });
    await assert.rejects(checkRender(request(), {}), (error) => error instanceof DataError);
    await assert.rejects(
      checkRender(request({ sort: [{ column: "missing" }] }), { contents }),
      (error) => error instanceof BlockError && error.code === "block-column-missing",
    );
  });
});

suite("a block's error in the request", () => {
  test("a block's error points into the request, from its place in the report", async () => {
    const sorted = request({ sort: [{ column: "missing" }] });
    await assert.rejects(
      renderPdf(sorted, { engine, contents: new Map([["services", CSV]]) }),
      (error) => {
        assert.ok(error instanceof BlockError);
        assert.equal(error.code, "block-column-missing");
        assert.match(error.path, /^\/sections\/1\/blocks\/1\/sort/);
        assert.equal(describeError(error)?.path, `/report${error.path}`);
        return true;
      },
    );
  });

  test("a text block over a limit points into the request, at the block's content", async () => {
    const deep = { type: "text", format: "html", content: "<div>".repeat(101) + "x" };
    const document = {
      schemaVersion: 1,
      report: {
        schemaVersion: 1,
        sections: [
          { blocks: [{ type: "text", format: "markdown", content: "Fine." }, deep] },
          { blocks: [{ type: "columns", columns: [{ blocks: [] }, { blocks: [deep] }] }] },
        ],
      },
    };
    const checked = validateRequest(document);
    assert.ok(checked.valid, JSON.stringify(checked));
    await assert.rejects(renderPdf(checked.value, { engine }), (error) => {
      assert.deepEqual(describeError(error), {
        code: "text-nesting-too-deep",
        message: (error as Error).message,
        path: "/report/sections/0/blocks/1/content",
        cause: "input",
        docs: "https://pagestone.dev/reference/problems/#text-nesting-too-deep",
      });
      return true;
    });
    // in a column, the path runs through the column to the block
    const columns = { ...checked.value, report: { ...checked.value.report } };
    columns.report.sections = checked.value.report.sections.slice(1);
    await assert.rejects(renderPdf(columns, { engine }), (error) => {
      const path = "/report/sections/0/blocks/0/columns/1/blocks/0/content";
      assert.equal(describeError(error)?.path, path);
      return true;
    });
  });
});

suite("describeError", () => {
  test("names whose problem an engine error is", () => {
    assert.equal(describeError(new PdfEngineError("launch", "x"))?.cause, "engine");
    assert.equal(describeError(new PdfEngineError("sandbox", "x"))?.cause, "engine");
    assert.equal(describeError(new PdfEngineError("refused", "x"))?.cause, "input");
    assert.deepEqual(describeError(new TemplateError("template-unknown", "x")), {
      code: "template-unknown",
      message: "x",
      cause: "input",
      docs: "https://pagestone.dev/reference/problems/#template-unknown",
    });
    assert.equal(describeError(new DataError("syntax", "x"))?.path, undefined);
  });

  test("a render past its time limit is the request's problem, with its step", () => {
    const timeout = new JobTimeoutError("print", 60_000);
    assert.deepEqual(describeError(timeout), {
      code: "job-timeout",
      message: timeout.message,
      cause: "input",
      step: "print",
      docs: "https://pagestone.dev/reference/problems/#job-timeout",
    });
    assert.match(timeout.message, /printing/);
    assert.equal(describeError(new PdfEngineError("timeout", "x"))?.cause, "input");
  });

  test("describes no other error, also one with a code such as a file system error", () => {
    const fileError = Object.assign(new Error("ENOENT: no such file, open '/home/user/x'"), {
      code: "ENOENT",
    });
    assert.equal(describeError(fileError), undefined);
    assert.equal(describeError(new TypeError("x")), undefined);
    assert.equal(describeError("text"), undefined);
  });
});
