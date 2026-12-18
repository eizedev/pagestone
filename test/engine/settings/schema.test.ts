// The schema of the configuration file agrees with the check: the file of the configuration page
// is valid against it, and it holds each setting with its range and default and nothing else.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Validator } from "@cfworker/json-schema";
import { settingsFromObject, SETTINGS, UNBOUNDED } from "../../../src/engine/index.ts";
import { configSchema } from "../../../src/engine/settings/schema.ts";

const validator = new Validator(configSchema(), "2020-12", false);
const valid = (document: unknown) => validator.validate(document).valid;

test("the file on the configuration page is valid, and the check takes it", () => {
  const page = readFileSync("docs/reference/configuration.md", "utf8");
  const shown = JSON.parse(/```json\n([\s\S]*?)```/.exec(page)?.[1] ?? "") as unknown;
  assert.ok(valid(shown));
  assert.deepEqual(settingsFromObject(shown, "config.json").problems, []);
});

/** The node of the schema at a setting's key. */
function nodeOf(key: string): Record<string, unknown> {
  let node = configSchema() as { properties?: Record<string, unknown> };
  for (const part of key.split(".")) node = node.properties?.[part] as typeof node;
  return node;
}

test("holds every setting with its kind, range and default, nested as its key", () => {
  for (const setting of SETTINGS) {
    const expected =
      setting.kind === "integer"
        ? {
            type: "integer",
            minimum: setting.min,
            ...(setting.max === UNBOUNDED ? {} : { maximum: setting.max }),
            default: setting.default,
          }
        : setting.kind === "folder"
          ? { type: "string" }
          : setting.kind === "choice"
            ? { type: "string", enum: setting.values, default: setting.default }
            : { type: setting.kind === "boolean" ? "boolean" : "string", default: setting.default };
    assert.deepEqual(
      { ...nodeOf(setting.key), description: undefined },
      {
        ...expected,
        description: undefined,
      },
      setting.key,
    );
  }
});

test("refuses what the check refuses: an unknown name, a dotted name, a fraction", () => {
  for (const document of [
    { limits: { budget: { page: 1 } } },
    { "limits.budget.pages": 1 },
    { limits: { budget: { pages: 1.5 } } },
    { limits: { budget: { pages: -1 } } },
  ]) {
    assert.equal(valid(document), false, JSON.stringify(document));
    assert.notDeepEqual(settingsFromObject(document, "config.json").problems, []);
  }
});
