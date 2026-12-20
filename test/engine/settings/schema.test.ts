// The schema of the configuration file agrees with the check: the file of the configuration page
// is valid against it, and it holds each setting with its range and default and nothing else.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Validator } from "@cfworker/json-schema";
import { settingsFromObject, SETTINGS, UNBOUNDED } from "../../../src/engine/index.ts";
import { MEANINGS } from "../../../src/engine/settings/meanings.ts";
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

/** The schema node a setting must have, without its description. */
function expectedOf(setting: (typeof SETTINGS)[number]): object {
  switch (setting.kind) {
    case "integer":
      return {
        type: "integer",
        minimum: setting.min,
        ...(setting.max === UNBOUNDED ? {} : { maximum: setting.max }),
        default: setting.default,
      };
    case "folder":
      return { type: "string" };
    case "choice":
      return { type: "string", enum: setting.values, default: setting.default };
    case "names":
      return {
        type: "array",
        maxItems: setting.max,
        items: {
          type: "string",
          description: setting.of === "path" ? "A path." : "A host name.",
        },
        default: [],
      };
    case "line": {
      // a default that holds only under the name Pagestone is the schema's default too (0011)
      const fallback = setting.nameDefault ?? setting.default;
      return {
        type: setting.off ? ["string", "null"] : "string",
        ...(setting.off ? {} : { minLength: 1 }),
        maxLength: setting.maxLength,
        ...(fallback === null ? {} : { default: fallback }),
      };
    }
    default:
      return { type: setting.kind === "boolean" ? "boolean" : "string", default: setting.default };
  }
}

test("holds every setting with its kind, range and default, nested as its key", () => {
  for (const setting of SETTINGS) {
    // the lists of tokens and issuers have tests of their own, below
    if (setting.kind === "tokens" || setting.kind === "issuers") continue;
    assert.deepEqual(
      { ...nodeOf(setting.key), description: undefined },
      { ...expectedOf(setting), description: undefined },
      setting.key,
    );
  }
});

test("says what each setting does, then where it is set, and what each group holds", () => {
  // one meaning per setting, and none for a key that is not one
  assert.deepEqual(Object.keys(MEANINGS).sort(), SETTINGS.map(({ key }) => key).sort());
  assert.equal(new Set(Object.values(MEANINGS)).size, SETTINGS.length, "each meaning is its own");
  for (const setting of SETTINGS) {
    const { description } = nodeOf(setting.key) as { description: string };
    assert.ok(description.startsWith(`${MEANINGS[setting.key] ?? ""} `), setting.key);
    assert.doesNotMatch(description, /^The setting /, setting.key);
    const where =
      setting.variable === null ? "Set only in this file." : `${setting.variable} wins over`;
    assert.ok(description.includes(where), setting.key);
  }
  const groups = new Set(SETTINGS.map(({ key }) => key.slice(0, key.lastIndexOf("."))));
  for (const key of groups) {
    const { description } = nodeOf(key) as { description: string };
    assert.notEqual(description, key, key);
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

test("takes a null where the check switches a branding setting off, and nowhere else", () => {
  const off = { branding: { docsUrl: null, icon: null, logo: null, support: null } };
  assert.ok(valid(off));
  assert.deepEqual(settingsFromObject(off, "config.json").problems, []);
  for (const document of [
    { branding: { name: null } },
    { branding: { name: "x".repeat(65) } },
    { locale: { tag: null } },
    { locale: { timezone: "UTC" } },
  ]) {
    assert.equal(valid(document), false, JSON.stringify(document));
    assert.notDeepEqual(settingsFromObject(document, "config.json").problems, []);
  }
});

test("takes the token entries the check takes, and refuses those it refuses", () => {
  const entry = {
    name: "reports",
    sha256: Buffer.alloc(32, 1).toString("base64url"),
    scopes: ["render"],
  };
  const file = (tokens: unknown) => ({ auth: { tokens } });
  for (const tokens of [[], [entry], [{ ...entry, scopes: [], expires: "2027-06-30" }]]) {
    assert.ok(valid(file(tokens)), JSON.stringify(tokens));
    assert.deepEqual(settingsFromObject(file(tokens), "config.json").problems, []);
  }
  for (const tokens of [
    [{ ...entry, scopes: ["admin"] }],
    [{ ...entry, scopes: ["render", "render"] }],
    [{ ...entry, token: "a token" }],
    [{ ...entry, sha256: "short" }],
    [{ ...entry, name: "" }],
    [{ ...entry, name: " reports" }],
    [{ ...entry, sha256: `${entry.sha256.slice(0, -1)}B` }],
    [{ ...entry, name: "a".repeat(65) }],
    [{ ...entry, expires: "30.06.2027" }],
    [{ name: "reports", sha256: entry.sha256 }],
  ]) {
    assert.equal(valid(file(tokens)), false, JSON.stringify(tokens));
    assert.notDeepEqual(settingsFromObject(file(tokens), "config.json").problems, []);
  }
});

test("takes the issuer entries the check takes, and refuses those it refuses", () => {
  const entry = {
    issuer: "https://auth.example.org/application/o/pagestone/",
    audience: "pagestone",
    scopes: { claim: "groups", map: { "report-writers": ["render"], staff: [] } },
  };
  const file = (issuers: unknown) => ({ auth: { issuers } });
  const map = (value: unknown) => ({ ...entry, scopes: { claim: "groups", map: value } });
  for (const issuers of [[], [entry], [{ ...entry, issuer: "http://127.0.0.1:9000/" }]]) {
    assert.ok(valid(file(issuers)), JSON.stringify(issuers));
    assert.deepEqual(settingsFromObject(file(issuers), "config.json").problems, []);
  }
  for (const issuers of [
    [{ ...entry, issuer: "auth.example.org" }],
    [{ ...entry, issuer: "ftp://auth.example.org/" }],
    [{ ...entry, audience: "" }],
    [{ ...entry, keys: [] }],
    [{ ...entry, scopes: { claim: "groups" } }],
    [{ ...entry, scopes: { claim: "", map: {} } }],
    [map({ admins: ["admin"] })],
    [map({ admins: ["render", "render"] })],
    [map({ admins: "render" })],
    [map(Object.fromEntries(Array.from({ length: 101 }, (_, i) => [String(i), []])))],
    Array.from({ length: 11 }, (_, i) => ({ ...entry, issuer: `https://a.example/${String(i)}/` })),
  ]) {
    assert.equal(valid(file(issuers)), false, JSON.stringify(issuers).slice(0, 80));
    assert.notDeepEqual(settingsFromObject(file(issuers), "config.json").problems, []);
  }
});

test("its descriptions name no Pagestone site or tracker, also where a default is one (0005)", () => {
  const descriptions = JSON.stringify(configSchema(), (key, value: unknown) =>
    key === "default" ? undefined : value,
  );
  assert.doesNotMatch(descriptions, /pagestone\.dev|eizedev\/pagestone/);
});
