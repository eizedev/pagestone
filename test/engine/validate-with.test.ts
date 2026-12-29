// validateWith: a document against one schema of its own, such as an MCP tool's arguments, with
// the errors of a request, and the names of its fields checked before any becomes a path.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LARGEST } from "../../src/engine/schema/readable.ts";
import { validateWith } from "../../src/engine/schema/validate.ts";

const SCHEMA = {
  type: "object",
  properties: { jobId: { type: "string", maxLength: 64, description: "The job's id." } },
  required: ["jobId"],
  additionalProperties: false,
};

const codes = (document: unknown) => {
  const checked = validateWith(SCHEMA, "get_job", document);
  return checked.valid ? [] : checked.errors.map(({ path, code }) => `${path} ${code}`);
};

test("names each error with its path, its keyword and the schema it is in", () => {
  assert.deepEqual(codes({ jobId: "a" }), []);
  assert.deepEqual(codes({}), ["/jobId required"]);
  assert.deepEqual(codes({ jobId: 5 }), ["/jobId type"]);
  assert.deepEqual(codes(null), [" type"]);
  const checked = validateWith(SCHEMA, "get_job", { jobId: 5 });
  assert.equal(
    checked.valid ? "" : checked.errors[0]?.schemaPath,
    "get_job#/properties/jobId/type",
  );
});

test("refuses a long, control-laden or broken field name, or too many, before it becomes a path", () => {
  assert.deepEqual(codes({ jobId: "a", ["x".repeat(LARGEST.name + 1)]: 1 }), [" fieldName"]);
  assert.deepEqual(codes({ jobId: "a", "x\u001b[31m": 1 }), [" fieldName"]);
  assert.deepEqual(codes({ jobId: "a", "\ud800": 1 }), [" unicode"]);
  const many = Object.fromEntries(
    Array.from({ length: LARGEST.fields + 1 }, (_, i) => [`f${String(i)}`, 1]),
  );
  assert.deepEqual(codes(many), [" maxSize"]);
});
