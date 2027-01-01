// The operator's locale defaults as settings: each field has its variable and its key in the file,
// is checked by the rule of a request's locale, and reaches every render through renderOptionsOf,
// after the request's own settings.
import assert from "node:assert/strict";
import { suite, test } from "node:test";
import { renderPdf, validateRequest, type PdfEngine } from "../../../src/engine/index.ts";
import { settingsFromEnvironment, settingsFromObject } from "../../../src/engine/settings/check.ts";
import { renderOptionsOf } from "../../../src/engine/settings/options.ts";
import { SETTINGS } from "../../../src/engine/settings/settings.ts";
import { linesOf, settingsOf } from "./helpers.ts";

suite("the locale settings", () => {
  test("have a variable each, made from the key, and no default", () => {
    const locale = SETTINGS.filter(({ key }) => key.startsWith("locale."));
    assert.deepEqual(
      locale.map(({ key, variable, default: value }) => [key, variable, value]),
      [
        ["locale.tag", "PAGESTONE_LOCALE_TAG", null],
        ["locale.language", "PAGESTONE_LOCALE_LANGUAGE", null],
        ["locale.numbers", "PAGESTONE_LOCALE_NUMBERS", null],
        ["locale.dates", "PAGESTONE_LOCALE_DATES", null],
        ["locale.timeZone", "PAGESTONE_LOCALE_TIME_ZONE", null],
      ],
    );
    assert.deepEqual(settingsOf().locale, {});
  });

  test("hold what was set, in the spelling of the locale data", () => {
    const env = settingsFromEnvironment({
      PAGESTONE_LOCALE_TAG: "de-ch",
      PAGESTONE_LOCALE_TIME_ZONE: "europe/zurich",
    });
    const file = settingsFromObject({ locale: { numbers: " en-GB " } }, "config.json");
    assert.deepEqual(settingsOf(file, env).locale, {
      tag: "de-CH",
      numbers: "en-GB",
      timeZone: "Europe/Zurich",
    });
  });

  test("refuse what a request's locale refuses, each at the variable or the file's key", () => {
    const env = settingsFromEnvironment({
      PAGESTONE_LOCALE_TAG: "xx",
      PAGESTONE_LOCALE_DATES: "de-CH-u-nu-arab",
      PAGESTONE_LOCALE_TIME_ZONE: "Mars/Olympus",
      PAGESTONE_LOCALE_TIMEZONE: "UTC",
    });
    assert.deepEqual(linesOf(env), [
      "PAGESTONE_LOCALE_TAG: The operator's locale tag names a language without locale data.",
      "PAGESTONE_LOCALE_DATES: The operator's locale dates has an extension (-u-, -t- or -x-), in its canonical form at least; give the language, script and region only.",
      "PAGESTONE_LOCALE_TIME_ZONE: The operator's time zone is neither an IANA time zone, such as UTC, nor an offset such as +01:00.",
      "PAGESTONE_LOCALE_TIMEZONE: There is no such setting. Did you mean PAGESTONE_LOCALE_TIME_ZONE?",
    ]);
    const file = settingsFromObject(
      { locale: { language: "a".repeat(36), timezone: "UTC" } },
      "config.json",
    );
    assert.deepEqual(linesOf(file), [
      "config.json, locale.language: The operator's locale language is longer than 35 characters.",
      "config.json, locale.timezone: There is no such setting. Did you mean timeZone?",
    ]);
  });
});

suite("a render with the operator's locale", () => {
  /** The HTML a request prints with the settings of `env`. */
  async function printed(locale: object | undefined, env: NodeJS.ProcessEnv): Promise<string> {
    let html = "";
    const recorder: PdfEngine = {
      start: () => Promise.resolve(),
      print: (page) => {
        html = page;
        return Promise.resolve(new Uint8Array());
      },
      close: () => Promise.resolve(),
    };
    const document = {
      schemaVersion: 1,
      report: { schemaVersion: 1, sections: [{ blocks: [{ type: "heading", text: "Uptime" }] }] },
      ...(locale === undefined ? {} : { locale }),
    };
    const checked = validateRequest(document);
    assert.ok(checked.valid, JSON.stringify(checked));
    const options = renderOptionsOf(settingsOf(settingsFromEnvironment(env)));
    await renderPdf(checked.value, { ...options, engine: recorder });
    return html;
  }

  test("takes it where the request sets none, and the request's own first", async () => {
    const env = { PAGESTONE_LOCALE_TAG: "de-CH" };
    assert.match(await printed(undefined, env), /<html lang="de-CH"/);
    assert.match(await printed({ tag: "fr-CH" }, env), /<html lang="fr-CH"/);
    assert.match(await printed(undefined, {}), /<html lang="en-US"/);
  });
});
