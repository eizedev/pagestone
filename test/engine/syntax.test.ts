// Where a text stops being JSON: the parser's own place, and the two it does not give.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { syntaxFault } from "../../src/engine/schema/syntax.ts";

/** Why `text` is no JSON: its place as "line:column", or the kind of fault without one. */
function faultOf(text: string): string {
  try {
    JSON.parse(text);
  } catch (error) {
    const fault = syntaxFault(text, error);
    if (fault.kind !== "syntax" || fault.at === undefined) return fault.kind;
    return `${String(fault.at.line)}:${String(fault.at.column)}`;
  }
  return assert.fail("is JSON");
}

suite("the place of a syntax error", () => {
  test("is found for a comma before a closing bracket and for a text that ends too early", () => {
    assert.equal(faultOf('{\n "a": ", ]",\n "b": [1 ,\n ]}'), "3:10");
    assert.equal(faultOf('{"a": [\n\n'), "1:8");
  });

  test("counts lines as the parser does, whatever ends them", () => {
    for (const end of ["\n", "\r\n", "\r"]) {
      assert.equal(faultOf(`{${end}"a": 1,${end}}`), "3:1", JSON.stringify(end));
      assert.equal(faultOf(`[${end}1,${end}]`), "2:2", JSON.stringify(end));
    }
  });

  test("is left out where only a guess would name one", () => {
    for (const text of ["['a,]', 1]", '{"a": True, "b": [1,]}', '{"a":}', '{"a":},"b":[1,]}']) {
      assert.equal(faultOf(text), "syntax", text);
    }
  });

  test("of a text without anything but space is that it is empty", () => {
    for (const text of ["", " \r\n\t"]) assert.equal(faultOf(text), "empty");
    assert.notEqual(faultOf("\f"), "empty");
  });

  test("takes no memory for each line of a text", () => {
    const text = `[${"\n".repeat(16 * 1024 * 1024)}1,]`;
    const before = process.memoryUsage().heapUsed;
    assert.equal(faultOf(text), "16777217:2");
    const grown = process.memoryUsage().heapUsed - before;
    assert.ok(grown < 64 * 1024 * 1024, `${String(grown)} bytes`);
  });
});
