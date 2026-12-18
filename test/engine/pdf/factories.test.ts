// Every PDF engine factory the engine exports returns its engine wrapped in finished()
// (pdf/finished-engine.ts), so no PDF leaves it unchecked (#92). The factories are found by type:
// every function exported from src/engine/index.ts whose result, or what its promise gives, has the
// methods of a PdfEngine, read with the options of tsconfig.json. A factory that needs arguments
// gets them from ARGUMENTS, and the test fails until it is named there.
//
// Known limit: a factory that copies a wrapped engine and then replaces its `print` keeps the mark
// without the check; the review of such a factory has to catch it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import * as engine from "../../../src/engine/index.ts";
import { finished, isFinished } from "../../../src/engine/pdf/finished-engine.ts";
import type { PdfEngine } from "../../../src/engine/index.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const INDEX = `${ROOT}src/engine/index.ts`;
const CONFIG = `${ROOT}tsconfig.json`;

/** The methods every PdfEngine has (pdf/pdf-engine.ts). */
const METHODS = ["start", "print", "close"];

/** The arguments of a factory that cannot be called without them, by its name. */
const ARGUMENTS: Readonly<Record<string, readonly unknown[]>> = {};

/** The names of the functions index.ts exports whose result has every method of a PdfEngine. */
function engineFactories(): string[] {
  // the options of `npm run types`, so the types resolve as they do there
  const read = ts.readConfigFile(CONFIG, (path) => ts.sys.readFile(path));
  const { options } = ts.parseJsonConfigFileContent(read.config, ts.sys, ROOT);
  const program = ts.createProgram([INDEX], options);
  const checker = program.getTypeChecker();
  const index = program.getSourceFile(INDEX) ?? assert.fail("index.ts is not in the program");
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(index) ?? assert.fail());
  return exports
    .filter((symbol) => {
      const type = checker.getTypeOfSymbol(checker.getAliasedSymbol(symbol));
      return type.getCallSignatures().some((signature) => {
        // an async factory: the engine its promise gives
        const result =
          checker.getAwaitedType(signature.getReturnType()) ?? signature.getReturnType();
        return METHODS.every((method) => result.getProperty(method) !== undefined);
      });
    })
    .map((symbol) => symbol.getName());
}

test("every engine factory index.ts exports returns an engine wrapped in finished()", async () => {
  const factories = engineFactories();
  assert.ok(factories.includes("createChromiumEngine"), factories.join(", "));
  for (const name of factories) {
    const factory = (engine as Record<string, unknown>)[name];
    assert.equal(typeof factory, "function", name);
    const made = await (factory as (...given: unknown[]) => PdfEngine | Promise<PdfEngine>)(
      ...(ARGUMENTS[name] ?? []),
    );
    try {
      assert.ok(isFinished(made), `${name} returns an engine that finished() did not wrap`);
    } finally {
      await made.close();
    }
  }
});

test("an engine is marked only when finished() wrapped it", () => {
  const plain: PdfEngine = {
    start: () => Promise.resolve(),
    print: () => Promise.resolve(new Uint8Array()),
    close: () => Promise.resolve(),
  };
  assert.equal(isFinished(plain), false);
  assert.equal(isFinished(finished(plain)), true);
  assert.equal(isFinished({ ...finished(plain), extra: true }), true);
});
