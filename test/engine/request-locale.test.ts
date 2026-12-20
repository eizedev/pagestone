// The locale settings of a render request: what validation accepts and refuses, and how the
// request's settings come before the operator's when the locale is resolved.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import {
  readDataSets,
  resolveLocale,
  validateReport,
  validateRequest,
  validateTokens,
  type RenderRequest,
} from "../../src/engine/index.ts";
import { LIMITS } from "../../src/engine/schema/limits.ts";
import { brief, errors, report } from "./documents.ts";

const request = (locale: unknown, extra: object = {}) => ({
  schemaVersion: 1,
  report: report({ type: "heading", text: "Overview" }),
  locale,
  ...extra,
});

function valid(document: unknown): RenderRequest {
  const result = validateRequest(document);
  assert.deepEqual(result.valid ? [] : result.errors, []);
  return document as RenderRequest;
}

suite("a request's locale settings", () => {
  test("carry a tag, the three aspects and a time zone", () => {
    const settings = {
      tag: "de-CH",
      language: "en-GB",
      numbers: "de-CH",
      dates: "fr-CH",
      timeZone: "Europe/Zurich",
    };
    const checked = valid(request(settings));
    assert.deepEqual(resolveLocale(checked.locale), {
      language: "en-GB",
      numbers: "de-CH",
      dates: "fr-CH",
      timeZone: "Europe/Zurich",
    });
    valid(request({}));
    valid(request({ timeZone: "+01:00" }));
  });

  test("come before the operator's, aspect by aspect", () => {
    const checked = valid(request({ numbers: "en-GB" }));
    const operator = { tag: "de-CH", timeZone: "Europe/Zurich" };
    assert.deepEqual(resolveLocale(checked.locale, operator), {
      language: "de-CH",
      numbers: "en-GB",
      dates: "de-CH",
      timeZone: "Europe/Zurich",
    });
  });

  test("give the time zone a data set's datetime is shown in", () => {
    const content = "at\n2026-07-01T22:30:00Z\n";
    const data = [
      { name: "a", format: "csv", content, types: [{ column: "at", type: "datetime" }] },
    ];
    const checked = valid(request({ timeZone: "Europe/Zurich" }, { data }));
    const { timeZone } = resolveLocale(checked.locale);
    const tables = readDataSets(checked.data, { timeZone });
    assert.deepEqual(tables.get("a")?.rows, [
      [{ kind: "datetime", ms: Date.UTC(2026, 6, 2, 0, 30) }],
    ]);
  });
});

suite("refused locale settings", () => {
  test("an unknown tag and an unknown time zone, each at its path, with a hint", () => {
    const found = errors(
      validateRequest(request({ tag: "xx", dates: "de-CH-u-nu-arab", timeZone: "Mars/Olympus" })),
    );
    assert.deepEqual(brief(found), [
      "/locale/tag locale-invalid",
      "/locale/dates locale-invalid",
      "/locale/timeZone time-zone-invalid",
    ]);
    for (const error of found) {
      assert.equal(error.schemaPath, "");
      assert.match(error.hint, /\S/);
      assert.doesNotMatch(`${error.message} ${error.hint}`, /xx|arab|Mars|Olympus/);
    }
  });

  test("a field the settings do not have, and values past their length", () => {
    const misspelt = errors(validateRequest(request({ timezone: "UTC" })));
    assert.deepEqual(brief(misspelt), ["/locale/timezone additionalProperties"]);
    const long = {
      tag: "a".repeat(LIMITS.languageTag + 1),
      timeZone: "a".repeat(LIMITS.timeZone + 1),
    };
    assert.deepEqual(brief(errors(validateRequest(request(long)))), [
      "/locale/tag maxLength",
      "/locale/timeZone maxLength",
    ]);
  });

  test("keep the data checks waiting, as they need a request that passed", () => {
    const blocks = { type: "table", data: "missing" };
    const document = { ...request({ tag: "xx" }), report: report(blocks) };
    assert.deepEqual(brief(errors(validateRequest(document))), ["/locale/tag locale-invalid"]);
  });
});

suite("the checks beyond the schema", () => {
  test("wait for a request that is an object at all", () => {
    const documents = [
      null,
      "request",
      3,
      [],
      { schemaVersion: 1, report: report(), locale: null },
    ];
    for (const document of documents) {
      const codes = errors(validateRequest(document)).map(({ code }) => code);
      assert.ok(
        codes.every((code) => code === "type" || code === "required"),
        codes.join(),
      );
    }
    for (const validate of [validateRequest, validateReport, validateTokens]) {
      assert.deepEqual(brief(errors(validate(null))), [" type"]);
      assert.deepEqual(brief(errors(validate([]))), [" type"]);
    }
  });
});
