// Checks an answer of the server against an OpenAPI document: its route lists the status, the
// media type, the body and the headers it requires, and a webhook message against its entry.
import assert from "node:assert/strict";
import { Validator, type Schema } from "@cfworker/json-schema";

type Header = { required?: boolean; schema?: Schema };
type Operation = {
  responses: Record<
    string,
    { content?: Record<string, { schema?: Schema }>; headers?: Record<string, Header> }
  >;
};
type Message = {
  parameters: { name: string; required?: boolean }[];
  requestBody: { content: Record<string, { schema: Schema }> };
};
export type Document = {
  paths: Record<string, Record<string, Operation>>;
  webhooks?: Record<string, { post: Message }>;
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

/** Checks the header `header` documents in `response`: there if required, and of its type. */
function headerConforms(where: string, header: Header, response: Response): void {
  const name = where.slice(where.lastIndexOf(" ") + 1);
  const value = response.headers.get(name);
  if (value === null) {
    assert.ok(header.required !== true, `${where} is missing`);
    return;
  }
  if (header.schema === undefined) return;
  // a header is text: a whole number is read as one, as its schema types it
  const typed = header.schema.type === "integer" && /^\d+$/.test(value) ? Number(value) : value;
  const result = new Validator(header.schema, "2020-12").validate(typed);
  assert.ok(result.valid, `${where}: ${value} ${JSON.stringify(result.errors)}`);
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
  for (const [name, header] of Object.entries(documented.headers ?? {})) {
    headerConforms(`${method} ${path} ${String(response.status)} ${name}`, header, response);
  }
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

/** Checks a message the server sent as the webhook `name` of the document `within`. */
export function messageConforms(
  within: Document,
  name: string,
  { headers, body }: { headers: Readonly<Record<string, unknown>>; body: string },
): void {
  const message = within.webhooks?.[name]?.post;
  assert.ok(message !== undefined, `the webhook ${name} is not in the document`);
  for (const { name: header, required } of message.parameters) {
    if (required === true) assert.ok(headers[header] !== undefined, `${name} ${header} is missing`);
  }
  const schema = message.requestBody.content["application/json"]?.schema;
  assert.ok(schema !== undefined, `${name} lists no JSON body`);
  const result = new Validator(resolved(schema, within), "2020-12").validate(JSON.parse(body));
  assert.ok(result.valid, `${name}: ${JSON.stringify(result.errors)}`);
}
