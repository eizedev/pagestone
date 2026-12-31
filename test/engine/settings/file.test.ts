// The server's settings from a parsed configuration file: its keys nest as the settings' keys do,
// and each problem names the file and the key.
import assert from "node:assert/strict";
import { test } from "node:test";
import { settingsFromObject } from "../../../src/engine/settings/check.ts";
import { linesOf } from "./helpers.ts";
test("nests its keys as the settings' keys do", () => {
  const layer = settingsFromObject(
    { limits: { requestBytes: 1024, budget: { pages: 5 }, block: {} } },
    "the configuration file",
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
    "the configuration file",
  );
  assert.deepEqual(linesOf(layer), [
    "the configuration file, limit: There is no such setting. Did you mean limits?",
    "the configuration file, limits.budget.page: There is no such setting. Did you mean pages?",
    'the configuration file, limits.budget.pages: "200" is not a whole number from 0 to 2400.',
    "the configuration file, limits.budget.images: 1.5 is not a whole number from 0 to 1000.",
    "the configuration file, limits.budget.charts: -1 is not a whole number from 0 to 200.",
    "the configuration file, limits.block: 5 is not an object of settings.",
  ]);
  assert.deepEqual(layer.values, {});
});

test("a text in the place of a group is not quoted, since it may be a token", () => {
  const layer = settingsFromObject({ auth: "synthetic-token", jobs: "x" }, "the file");
  assert.deepEqual(linesOf(layer), [
    "the file, auth: a text is not an object of settings.",
    "the file, jobs: a text is not an object of settings.",
  ]);
});

test("a file that holds no object is one problem", () => {
  assert.deepEqual(linesOf(settingsFromObject([1], "the configuration file")), [
    "the configuration file: a list is not an object of settings.",
  ]);
});

test("a key such as __proto__ is an unknown setting, never an object's own", () => {
  const layer = settingsFromObject(
    JSON.parse('{"__proto__": {"pages": 1}}'),
    "the configuration file",
  );
  assert.deepEqual(linesOf(layer), [
    "the configuration file, __proto__: There is no such setting.",
  ]);
});

test("a name with a dot in it is a problem: a file has one shape", () => {
  const layer = settingsFromObject(
    { "limits.budget.pages": 5, limits: { "budget.images": 3 } },
    "the configuration file",
  );
  assert.deepEqual(linesOf(layer), [
    "the configuration file, limits.budget.pages: A name holds a dot; nest each part as an object.",
    "the configuration file, limits.budget.images: A name holds a dot; nest each part as an object.",
  ]);
  assert.deepEqual(layer.values, {});
});

test("shows a wrong name short and without control characters", () => {
  const layer = settingsFromObject(
    { [`\u001b[2J${"x".repeat(100)}`]: 1 },
    "the configuration file",
  );
  assert.deepEqual(linesOf(layer), [
    `the configuration file, [2J${"x".repeat(77)}...: There is no such setting.`,
  ]);
});

test("suggests a name of the same group, as the file writes it", () => {
  const layer = settingsFromObject(
    { limits: { budgets: {}, block: { tableRow: 1 } } },
    "the configuration file",
  );
  assert.deepEqual(linesOf(layer), [
    "the configuration file, limits.budgets: There is no such setting. Did you mean budget?",
    "the configuration file, limits.block.tableRow: There is no such setting. Did you mean tableRows?",
  ]);
});

test("takes the API tokens, a list set only in the file, and names a wrong entry by its place", () => {
  const sha256 = Buffer.alloc(32, 1).toString("base64url");
  const tokens = [{ name: "reports", sha256, scopes: ["render"] }];
  assert.deepEqual(settingsFromObject({ auth: { tokens } }, "the configuration file"), {
    values: { "auth.tokens": tokens },
    problems: [],
  });
  assert.deepEqual(
    linesOf(
      settingsFromObject(
        { auth: { tokens: [{ ...tokens[0], scopes: ["admin"] }] } },
        "the configuration file",
      ),
    ),
    [
      "the configuration file, auth.tokens: Token 1 has a scope that is not one of render, reports:create, reports:change, reports:delete, reports:manage, user, manager.",
    ],
  );
});
