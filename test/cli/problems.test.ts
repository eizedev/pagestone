// What the command line says when it fails, checked without a process: the exit code of each kind
// of error, an unexpected error without its message or stack, the display name, and a PDF that
// would go to a terminal.
import assert from "node:assert/strict";
import { Readable, Writable } from "node:stream";
import { suite, test } from "node:test";
import { runCli, type Io } from "../../src/cli/index.ts";
import { displayName } from "../../src/cli/name.ts";
import { EXIT_CODES, problemOf } from "../../src/cli/problems.ts";
import {
  BrandingError,
  CODES,
  PdfEngineError,
  type PdfEngineErrorCode,
  ReportTooLargeError,
  resolveBranding,
  TemplateError,
} from "../../src/engine/index.ts";

/** A stream that keeps what is written to it. */
function sink(isTTY = false): Writable & { text: () => string; isTTY: boolean } {
  const chunks: Buffer[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk);
      done();
    },
  });
  return Object.assign(stream, { isTTY, text: () => Buffer.concat(chunks).toString() });
}

suite("problemOf", () => {
  test("an engine error keeps its code; the engine's own failure has an exit code of its own", () => {
    assert.deepEqual(problemOf(new TemplateError("template-unknown", "x")), {
      exit: EXIT_CODES.input,
      problem: {
        code: "template-unknown",
        message: "x",
        docs: "https://pagestone.dev/reference/problems/#template-unknown",
      },
    });
    assert.equal(problemOf(new PdfEngineError("browser-launch", "x")).exit, EXIT_CODES.engine);
  });

  test("a report over its print budget is the input's problem, with the setting, limit and count", () => {
    const { exit, problem } = problemOf(new ReportTooLargeError("pages", 120, 121));
    assert.equal(exit, EXIT_CODES.input);
    assert.equal(problem.code, "report-too-large");
    assert.deepEqual(problem.budget, { setting: "pages", limit: 120, counted: 121 });
  });

  test("an unexpected error is internal and shows neither its message nor its stack", () => {
    const error = Object.assign(new Error("EACCES: open '/home/user/secret'"), { code: "EACCES" });
    const { exit, problem } = problemOf(error);
    assert.equal(exit, EXIT_CODES.internal);
    assert.equal(problem.code, "internal-error");
    assert.doesNotMatch(JSON.stringify(problem), /secret|EACCES|at /);
  });

  test("the support line and the docs link come from the branding, and are left out without one", () => {
    const own = resolveBranding({
      support: "Ask the reports team.",
      docsUrl: "https://docs.example/",
    });
    const internal = problemOf(new Error("x"), own).problem;
    assert.match(internal.hint ?? "", /\(--version\)\. Ask the reports team\.$/);
    const launch = new PdfEngineError("browser-launch", "x");
    assert.equal(problemOf(launch, own).problem.docs, "https://docs.example/concepts/printing/");
    const sandbox = problemOf(new PdfEngineError("browser-sandbox", "x"), own);
    assert.equal(sandbox.exit, EXIT_CODES.engine);
    assert.equal(sandbox.problem.docs, "https://docs.example/concepts/printing/#the-sandbox");
    const none = resolveBranding({ support: null, docsUrl: null });
    assert.match(problemOf(new Error("x"), none).problem.hint ?? "", /\(--version\)\.$/);
    assert.equal(problemOf(launch, none).problem.docs, undefined);
  });

  test("a branding setting that cannot be used is wrong usage that names its variable", () => {
    const { exit, problem } = problemOf(new BrandingError("docsUrl", "is empty."));
    assert.equal(exit, EXIT_CODES.usage);
    assert.equal(problem.code, "branding-invalid");
    assert.match(problem.hint ?? "", /PAGESTONE_BRANDING_DOCS_URL/);
  });
});

suite("the exit code of a code", () => {
  test("each exit code is one the command line has, and never 0 for an error", () => {
    // exitOf falls back to the exit code of a bug for a number the command line does not know
    const known = new Set<number>(
      Object.values(EXIT_CODES).filter((exit) => exit !== EXIT_CODES.ok),
    );
    for (const [code, { exit }] of Object.entries(CODES)) {
      if (exit !== undefined) assert.ok(known.has(exit), `${code}: exit ${String(exit)}`);
    }
  });

  test("each print engine's code exits as its entry says: 1 for the document, 4 for the engine", () => {
    for (const [code, entry] of Object.entries(CODES).filter(([, e]) => e.area === "printing")) {
      const { exit } = problemOf(new PdfEngineError(code as PdfEngineErrorCode, "x"));
      assert.equal(exit, entry.exit, code);
      assert.equal(exit, entry.level === "fault" ? EXIT_CODES.engine : EXIT_CODES.input, code);
    }
  });
});

suite("displayName", () => {
  test("is pagestone without a setting, and the setting cut to one short printable line", () => {
    assert.equal(displayName({}), "pagestone");
    assert.equal(displayName({ PAGESTONE_CLI_NAME: " \u0007 " }), "pagestone");
    assert.equal(displayName({ PAGESTONE_CLI_NAME: " Acme\nReports " }), "AcmeReports");
    assert.equal(displayName({ PAGESTONE_CLI_NAME: "x".repeat(100) }), "x".repeat(64));
  });

  test("is the branding name when the operator set one, and PAGESTONE_CLI_NAME wins over it", () => {
    assert.equal(displayName({}, "Acme Reports"), "Acme Reports");
    assert.equal(displayName({ PAGESTONE_CLI_NAME: "acme" }, "Acme Reports"), "acme");
    assert.equal(displayName({ PAGESTONE_CLI_NAME: "\u0007" }, "Acme Reports"), "Acme Reports");
  });
});

test("render refuses to write a PDF to a terminal", async () => {
  const stdout = sink(true);
  const stderr = sink();
  const io: Io = { stdin: Readable.from([]), stdout, stderr, env: {} };
  const code = await runCli(["render", "--json"], io);
  assert.equal(code, EXIT_CODES.usage);
  assert.equal(stdout.text(), "");
  assert.equal((JSON.parse(stderr.text()) as { code: string }).code, "usage-error");
});
