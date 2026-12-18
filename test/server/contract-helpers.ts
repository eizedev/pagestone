// Checks an answer of the server against an OpenAPI document: its route lists the status, the
// media type and the body. contract.test.ts and contract-busy.test.ts use it.
import assert from "node:assert/strict";
import { Validator, type Schema } from "@cfworker/json-schema";

type Operation = {
  responses: Record<string, { content?: Record<string, { schema?: Schema }> }>;
};
export type Document = {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: Record<string, Schema> };
};

/** `schema` with its references into the components of `within` put in place, at any depth. */
function resolved(schema: Schema, within: Document): Schema {
  const ref = schema.$ref;
  if (typeof ref === "string" && ref.startsWith("#/components/schemas/")) {
    const found = within.components.schemas[ref.slice("#/components/schemas/".length)];
    assert.ok(found !== undefined, ref);
    return resolved(found, within);
  }
  const walk = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(walk)
      : typeof value === "object" && value !== null
        ? resolved(value, within)
        : value;
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => [key, walk(value)]));
}

/** Checks `response` of `method` on `path` against the document `within`. */
export async function conformsTo(
  within: Document,
  method: string,
  path: string,
  response: Response,
): Promise<void> {
  const operation = within.paths[path]?.[method];
  assert.ok(operation !== undefined, `${method} ${path} is not in the document`);
  const documented = operation.responses[String(response.status)];
  assert.ok(documented !== undefined, `${method} ${path} does not list ${String(response.status)}`);
  const type = response.headers.get("content-type")?.split(";")[0] ?? "";
  if (documented.content === undefined) {
    // an answer without a body, such as 204 or 304
    assert.equal(type, "", `${method} ${path} ${String(response.status)} sends a body`);
    assert.equal(await response.text(), "");
    return;
  }
  // a range such as */* stands for every type of the files of the docs
  const content = documented.content[type] ?? documented.content["*/*"];
  assert.ok(content !== undefined, `${method} ${path} ${String(response.status)} lists no ${type}`);
  if (type.endsWith("json") && content.schema !== undefined) {
    const body: unknown = await response.json();
    const result = new Validator(resolved(content.schema, within), "2020-12").validate(body);
    assert.ok(result.valid, `${method} ${path}: ${JSON.stringify(result.errors)}`);
    if (type === "application/problem+json") {
      assert.equal((body as { status: number }).status, response.status);
    }
  }
}
