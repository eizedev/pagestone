// The server's settings from a parsed configuration file: its keys nest as the settings' keys do,
// and each problem names the file and the key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsFromObject } from "../../src/server/settings-check.ts";
import { linesOf } from "./helpers.ts";
test("nests its keys as the settings' keys do; $schema is for editors", () => {
  const layer = settingsFromObject(
    { $schema: "x", limits: { requestBytes: 1024, budget: { pages: 5 }, block: {} } },
    "pagestone.json",
  );
  assert.deepEqual(layer, {
    values: { "limits.requestBytes": 1024, "limits.budget.pages": 5 },
    problems: [],
  });
});

test("lists every wrong key and value, each with the file and the key", () => {
  const layer = settingsFromObject(
    {
      limit: {},
      limits: {
        budget: { page: 1, pages: "200", images: 1.5, charts: -1 },
        block: 5,
      },
    },
    "pagestone.json",
  );
  assert.deepEqual(linesOf(layer), [
    "pagestone.json, limit: There is no such setting. Did you mean limits?",
    "pagestone.json, limits.budget.page: There is no such setting. Did you mean limits.budget.pages?",
    'pagestone.json, limits.budget.pages: "200" is not a whole number of at least 0.',
    "pagestone.json, limits.budget.images: 1.5 is not a whole number of at least 0.",
    "pagestone.json, limits.budget.charts: -1 is not a whole number of at least 0.",
    "pagestone.json, limits.block: 5 is not an object of settings.",
  ]);
  assert.deepEqual(layer.values, {});
});

test("a file that holds no object is one problem", () => {
  assert.deepEqual(linesOf(settingsFromObject([1], "pagestone.json")), [
    "pagestone.json: a list is not an object of settings.",
  ]);
});

test("a key such as __proto__ is an unknown setting, never an object's own", () => {
  const layer = settingsFromObject(JSON.parse('{"__proto__": {"pages": 1}}'), "pagestone.json");
  assert.deepEqual(linesOf(layer), ["pagestone.json, __proto__: There is no such setting."]);
});
