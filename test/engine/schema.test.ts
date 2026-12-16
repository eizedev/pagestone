// The JSON Schemas as files and as documentation: the published files match their source, every
// property is described, each base URL gives a schema set that validates alone without a fetch,
// and the examples and limits on the docs pages are what the schemas say.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import net from "node:net";
import { mock, suite, test } from "node:test";
import { Validator } from "@cfworker/json-schema";
import { generate, SCHEMA_FOLDER } from "../../scripts/schemas.ts";
import { LIMITS } from "../../src/engine/schema/limits.ts";
import type { Report } from "../../src/engine/schema/report.ts";
import { buildSchemas, DEFAULT_SCHEMA_BASE, SCHEMAS } from "../../src/engine/schema/schemas.ts";
import {
  validateReport,
  validateRequest,
  validateTokens,
} from "../../src/engine/schema/validate.ts";

const root = new URL("../../", import.meta.url);
const read = (path: string) => readFile(new URL(path, root), "utf8");

const VALIDATE = {
  "report-1.json": validateReport,
  "request-1.json": validateRequest,
  "tokens-1.json": validateTokens,
} as const;

/** The fenced JSON blocks of a docs page. */
async function jsonBlocks(page: string): Promise<unknown[]> {
  const blocks = [...(await read(page)).matchAll(/```json\n([\s\S]*?)```/g)];
  return blocks.map(([, body]) => JSON.parse(body ?? "") as unknown);
}

const EXAMPLE_PAGES = ["docs/reference/schemas.md", "docs/concepts/design-tokens.md"];

suite("published schemas", () => {
  test(`match their source; run \`npm run schemas\` after a change to the schemas`, async () => {
    for (const [file, text] of Object.entries(await generate())) {
      assert.equal(await read(SCHEMA_FOLDER + file), text, `${SCHEMA_FOLDER}${file} is stale`);
    }
  });

  test("each file name carries the schemaVersion of its schema", () => {
    for (const [file, schema] of Object.entries(SCHEMAS)) {
      assert.equal(
        file,
        file.replace(/-\d+\.json$/, `-${String(schema.properties.schemaVersion.const)}.json`),
      );
    }
  });

  test("describe every property, for people, editors and models", () => {
    const undescribed: string[] = [];
    // a property that refers to a definition takes the definition's description
    const described = (property: unknown, schema: object) => {
      const { $ref, description } = property as { $ref?: string; description?: unknown };
      if (typeof description === "string") return true;
      const name = $ref?.startsWith("#/$defs/") === true ? $ref.slice("#/$defs/".length) : "";
      const target = (schema as { $defs?: Record<string, { description?: unknown }> }).$defs?.[
        name
      ];
      return typeof target?.description === "string";
    };
    const walk = (node: unknown, path: string, schema: object) => {
      if (typeof node !== "object" || node === null) return;
      for (const [key, value] of Object.entries(node)) {
        if (key === "properties") {
          for (const [name, property] of Object.entries(value as object)) {
            if (!described(property, schema)) {
              undescribed.push(`${path}/properties/${name}`);
            }
          }
        }
        walk(value, `${path}/${key}`, schema);
      }
    };
    for (const [file, schema] of Object.entries(SCHEMAS)) walk(schema, file, schema);
    // a value's own fields (colorSpace, unit, ...) and the $type conditions are described in full
    // by their parent; every field a caller writes by name is described
    assert.deepEqual(
      undescribed.filter((path) => !path.includes("/if/")),
      [],
    );
  });
});

suite("schema base", () => {
  test("gives each schema its $id; the schemas refer to each other by file name", () => {
    const base = "https://reports.example/schemas/";
    const built = buildSchemas(base);
    for (const file of Object.keys(SCHEMAS) as (keyof typeof SCHEMAS)[]) {
      assert.equal(built[file].$id, `${base}${file}`);
      assert.equal(buildSchemas()[file].$id, DEFAULT_SCHEMA_BASE + file);
    }
    assert.doesNotMatch(JSON.stringify(built), /pagestone\.eize\.dev/);
    assert.throws(() => buildSchemas("https://reports.example/schemas"), /ends with \//);
    assert.throws(() => buildSchemas("schemas/"), /absolute URL/);
  });

  test("validate with any base and never fetch: every reference is in the set", async () => {
    const fetch = mock.method(globalThis, "fetch", () => {
      throw new Error("fetch");
    });
    const connect = mock.method(net.Socket.prototype, "connect", () => {
      throw new Error("connect");
    });
    try {
      const examples = (await Promise.all(EXAMPLE_PAGES.map(jsonBlocks))).flat();
      for (const base of [DEFAULT_SCHEMA_BASE, "https://reports.example/schemas/"]) {
        const built = buildSchemas(base);
        const validator = new Validator(built["request-1.json"], "2020-12", false);
        validator.addSchema(built["report-1.json"]);
        validator.addSchema(built["tokens-1.json"]);
        const request = examples.find((e) => (e as { report?: unknown }).report !== undefined);
        assert.equal(validator.validate(request).valid, true, base);
        assert.equal(validator.validate({ schemaVersion: 1, report: {} }).valid, false, base);
      }
      for (const example of examples) validateRequest(example);
      assert.equal(fetch.mock.callCount() + connect.mock.callCount(), 0);
    } finally {
      fetch.mock.restore();
      connect.mock.restore();
    }
  });
});

suite("docs", () => {
  test("every example with a Pagestone $schema validates against that schema", async () => {
    const checked = new Set<string>();
    for (const page of EXAMPLE_PAGES) {
      for (const example of await jsonBlocks(page)) {
        const address = (example as { $schema?: unknown }).$schema;
        if (typeof address !== "string" || !address.startsWith(DEFAULT_SCHEMA_BASE)) continue;
        const file = address.slice(DEFAULT_SCHEMA_BASE.length) as keyof typeof VALIDATE;
        assert.deepEqual(VALIDATE[file](example), { valid: true, value: example }, page);
        checked.add(file);
      }
    }
    assert.deepEqual([...checked].sort(), Object.keys(VALIDATE).sort());
  });

  test("the error example is what validation returns", async () => {
    const report = {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "heading", text: "Overview", level: 4 }, { type: "chart" }] }],
    };
    const shown = (await jsonBlocks("docs/reference/schemas.md")).find(Array.isArray);
    assert.deepEqual(validateReport(report), { valid: false, errors: shown });
  });

  test("the table of limits is LIMITS", async () => {
    const page = await read("docs/reference/schemas.md");
    const rows = [...page.matchAll(/^\| `(\w+)` \| (\d+) \|/gm)].map(([, key, value]) => [
      key,
      Number(value),
    ]);
    assert.deepEqual(Object.fromEntries(rows), { ...LIMITS });
  });

  test("a report typed in TypeScript is one the schema accepts", () => {
    // the type is derived from the schema (json-schema-to-ts); `npm run types` checks this file
    const report: Report = {
      schemaVersion: 1,
      sections: [{ blocks: [{ type: "heading", text: "Overview", level: 2 }] }],
    };
    // @ts-expect-error a block type the schema does not have is no Report either
    const unknown: Report = { schemaVersion: 1, sections: [{ blocks: [{ type: "chart" }] }] };
    assert.equal(validateReport(report).valid, true);
    assert.equal(validateReport(unknown).valid, false);
  });
});
