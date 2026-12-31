// The JSON Schemas a caller writes requests against, served under /v1/schemas/ with the file names
// the docs site publishes them under, so a caller who moves from the public copy to the server's
// changes only the prefix (decision on #39). Each file is the published one with its top-level
// `$id` under the operator's schemaBaseUrl; the schemas refer to each other by file name, so they
// resolve below any base. A report description's is served only where callers upload one. Like the OpenAPI document, they need no sign-in: they hold only the shape
// every installation shares. The configuration file's schema is the operator's and is not served.
// Validation reads its own copies (src/engine/schema/) and never fetches these. The routes'
// entries of the OpenAPI document are here too, beside the code they describe.
import { createHash } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { buildDescriptionSchema, buildSchemas } from "../engine/index.ts";
import { COMMON_HEADERS, send } from "./answer.ts";
import { operation, jsonAnswer, problem } from "./openapi-answers.ts";
import type { Route } from "./routes.ts";

/** The path the schemas are served under. */
const SCHEMAS_PATH = "/v1/schemas/";

/** An answer made once at the start: its text, its media type and the ETag of its text. */
export interface Served {
  readonly text: string;
  readonly type: string;
  readonly etag: string;
}

/** `body` as JSON of `type`, with an ETag of its bytes. */
function served(body: unknown, type: string): Served {
  const text = JSON.stringify(body);
  const etag = `"${createHash("sha256").update(text).digest("base64url").slice(0, 27)}"`;
  return { text, type, etag };
}

/**
 * Each answer under SCHEMAS_PATH by its path, for the schema base `base`: the list of the files,
 * and each file as `application/schema+json`; with that of a report description for `uploads`.
 */
export function servedSchemas(base: string, uploads: boolean): ReadonlyMap<string, Served> {
  const description = uploads ? buildDescriptionSchema(base) : {};
  const schemas = Object.entries({ ...buildSchemas(base), ...description });
  const list = { schemas: schemas.map(([file, schema]) => ({ file, $id: schema.$id })) };
  return new Map([
    [SCHEMAS_PATH, served(list, "application/json")],
    ...schemas.map(
      ([file, schema]) =>
        [`${SCHEMAS_PATH}${file}`, served(schema, "application/schema+json")] as const,
    ),
  ]);
}

/** Whether `header`, an If-None-Match, names `etag` or any (`*`). */
function matches(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  return header.split(",").some((tag) => {
    const each = tag.trim();
    return each === "*" || each === etag || each === `W/${etag}`;
  });
}

/**
 * Answers with `answer`, or 304 without a body when the caller holds it already. A schema version
 * can still gain optional fields, so a file is never immutable: `no-cache` lets a cache keep it
 * and ask again with its ETag.
 */
function answerServed(message: IncomingMessage, response: ServerResponse, answer: Served): void {
  const headers = { ...COMMON_HEADERS, "cache-control": "no-cache", etag: answer.etag };
  if (matches(message.headers["if-none-match"], answer.etag)) {
    response.writeHead(304, headers);
    response.end();
    return;
  }
  response.writeHead(200, {
    ...headers,
    "content-type": `${answer.type}; charset=utf-8`,
    "content-length": Buffer.byteLength(answer.text),
  });
  send(response, answer.text);
}

/** The answer 304: the caller's copy, named by its If-None-Match, is still current. */
const NOT_MODIFIED = {
  description: "The copy the caller holds, named by If-None-Match, is current. No body.",
};

/**
 * The routes of the schemas as the OpenAPI document (openapi.ts) lists them, each file by its name
 * in `files`.
 */
export function schemaPaths(files: readonly string[]) {
  return {
    "/v1/schemas/": {
      get: operation(
        "schemas",
        "The JSON Schemas this server serves, each with its file name and $id.",
        [],
        {
          "200": jsonAnswer("The schema files.", {
            type: "object",
            required: ["schemas"],
            properties: {
              schemas: {
                type: "array",
                items: {
                  type: "object",
                  required: ["file", "$id"],
                  properties: { file: { type: "string" }, $id: { type: "string", format: "uri" } },
                },
              },
            },
          }),
          "304": NOT_MODIFIED,
        },
      ),
    },
    "/v1/schemas/{file}": {
      get: operation(
        "schema",
        "One JSON Schema, as the docs site publishes it, with its $id under the operator's schema base URL.",
        [{ name: "file", in: "path", required: true, schema: { type: "string", enum: files } }],
        {
          "200": {
            description: "The schema.",
            content: { "application/schema+json": { schema: { type: "object" } } },
          },
          "304": NOT_MODIFIED,
          "404": problem("There is no schema of this name: not-found."),
        },
      ),
    },
  };
}

/** The route of a schema or their list, open to everyone: its answer was made at the start. */
export const schemaRoute = (answer: Served): Route => ({
  scope: "open",
  methods: {
    GET: (message, response) => {
      answerServed(message, response, answer);
    },
  },
});
