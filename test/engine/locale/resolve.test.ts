// Locale per aspect: each of language, numbers and dates takes the request's aspect, the request's
// tag, the operator's aspect, the operator's tag, then the default; the time zone takes the
// request's, the operator's, then UTC. A setting Pagestone cannot use is a coded error, never a
// silent fall back to the machine's locale.
import assert from "node:assert/strict";
import { mock, suite, test } from "node:test";
import {
  LOCALE_DEFAULTS,
  LOCALE_LIMITS,
  LocaleError,
  resolveLocale,
  type LocaleErrorCode,
  type LocaleSettings,
} from "../../../src/engine/index.ts";

function refuses(run: () => unknown, code: LocaleErrorCode): void {
  assert.throws(run, (error: unknown) => error instanceof LocaleError && error.code === code);
}

// the same cases as the table on docs/concepts/locale.md
const CASES: [string, LocaleSettings, LocaleSettings, object][] = [
  ["nothing set: the defaults", {}, {}, LOCALE_DEFAULTS],
  [
    "the operator's tag",
    {},
    { tag: "de-CH" },
    { language: "de-CH", numbers: "de-CH", dates: "de-CH", timeZone: "UTC" },
  ],
  [
    "the request's tag before the operator's",
    { tag: "fr-CH" },
    { tag: "de-CH", timeZone: "Europe/Zurich" },
    { language: "fr-CH", numbers: "fr-CH", dates: "fr-CH", timeZone: "Europe/Zurich" },
  ],
  [
    "the operator's aspect before its tag",
    {},
    { tag: "de-CH", numbers: "en-GB" },
    { language: "de-CH", numbers: "en-GB", dates: "de-CH", timeZone: "UTC" },
  ],
  [
    "the request's tag before the operator's aspect",
    { tag: "en-GB" },
    { tag: "de-CH", numbers: "de-CH" },
    { language: "en-GB", numbers: "en-GB", dates: "en-GB", timeZone: "UTC" },
  ],
  [
    "the request's aspect before its tag",
    { tag: "de-DE", numbers: "en-US", timeZone: "America/New_York" },
    { tag: "en-GB", timeZone: "Europe/London" },
    { language: "de-DE", numbers: "en-US", dates: "de-DE", timeZone: "America/New_York" },
  ],
  [
    "aspects alone, without a tag",
    { language: "en-GB" },
    { dates: "de-CH" },
    { language: "en-GB", numbers: "en-US", dates: "de-CH", timeZone: "UTC" },
  ],
];

suite("resolution order", () => {
  for (const [name, request, operator, expected] of CASES) {
    test(name, () => {
      assert.deepEqual(resolveLocale(request, operator), expected);
    });
  }

  test("without settings at all", () => {
    assert.deepEqual(resolveLocale(), LOCALE_DEFAULTS);
  });

  test("tags in their canonical form", () => {
    assert.equal(resolveLocale({ tag: "EN-gb" }).numbers, "en-GB");
    assert.equal(resolveLocale({ tag: "zh-hant-tw" }).dates, "zh-Hant-TW");
  });

  test("a region without locale data of its own falls back to its language", () => {
    assert.equal(resolveLocale({ tag: "de-XX" }).numbers, "de");
  });

  test("a time zone in its canonical spelling", () => {
    assert.equal(resolveLocale({ timeZone: "utc" }).timeZone, "UTC");
    assert.equal(resolveLocale({ timeZone: "europe/zurich" }).timeZone, "Europe/Zurich");
    assert.equal(resolveLocale({ timeZone: "+01:00" }).timeZone, "+01:00");
  });
});

suite("refused settings", () => {
  test("a tag without locale data, which Intl would replace with the machine's locale", () => {
    refuses(() => resolveLocale({ tag: "xx" }), "locale-invalid");
    refuses(() => resolveLocale({ numbers: "und" }), "locale-invalid");
  });

  test("a tag that is not BCP 47", () => {
    refuses(() => resolveLocale({ tag: "" }), "locale-invalid");
    refuses(() => resolveLocale({ tag: "de_CH" }), "locale-invalid");
    refuses(() => resolveLocale({ dates: "i-klingon" }), "locale-invalid");
  });

  test("a tag with an extension", () => {
    refuses(() => resolveLocale({ tag: "de-CH-u-nu-arab" }), "locale-invalid");
    refuses(() => resolveLocale({ tag: "en-u-hc-h12" }), "locale-invalid");
    refuses(() => resolveLocale({ tag: "de-x-private" }), "locale-invalid");
    // its canonical form is en-US-u-va-posix
    refuses(() => resolveLocale({ tag: "en-US-POSIX" }), "locale-invalid");
  });

  test("an unknown time zone", () => {
    refuses(() => resolveLocale({ timeZone: "Europe/Atlantis" }), "time-zone-invalid");
    refuses(() => resolveLocale({}, { timeZone: "+01:00x" }), "time-zone-invalid");
  });

  test("a value past its length, before Intl reads it", () => {
    const canonical = mock.method(Intl, "getCanonicalLocales");
    try {
      refuses(
        () => resolveLocale({ tag: `de-${"a".repeat(LOCALE_LIMITS.tag)}` }),
        "locale-invalid",
      );
      assert.equal(canonical.mock.callCount(), 0);
    } finally {
      canonical.mock.restore();
    }
    const zone = "a".repeat(LOCALE_LIMITS.timeZone + 1);
    refuses(() => resolveLocale({}, { timeZone: zone }), "time-zone-invalid");
  });
});

suite("refused settings, whatever their place", () => {
  test("a field the settings do not have, such as a misspelt time zone", () => {
    refuses(
      () => resolveLocale(JSON.parse('{ "timezone": "Europe/Zurich" }') as LocaleSettings),
      "locale-invalid",
    );
  });

  test("values that are not text, and settings that are not an object", () => {
    refuses(() => resolveLocale(JSON.parse('{ "tag": 7 }') as LocaleSettings), "locale-invalid");
    refuses(
      () => resolveLocale(JSON.parse('{ "timeZone": null }') as LocaleSettings),
      "time-zone-invalid",
    );
    refuses(() => resolveLocale(JSON.parse('["de-CH"]') as LocaleSettings), "locale-invalid");
  });

  test("every value given is checked, also one a step before it hides", () => {
    refuses(() => resolveLocale({ tag: "de-CH" }, { tag: "xx" }), "locale-invalid");
    refuses(
      () => resolveLocale({ tag: "de-CH", numbers: "de-CH" }, { numbers: "xx" }),
      "locale-invalid",
    );
    refuses(() => resolveLocale({ timeZone: "UTC" }, { timeZone: "Nowhere" }), "time-zone-invalid");
  });

  test("a message names the setting, not its value", () => {
    assert.throws(
      () => resolveLocale({}, { dates: "qq-QQ" }),
      (error: unknown) =>
        error instanceof LocaleError &&
        error.message.includes("operator's locale dates") &&
        !error.message.includes("qq"),
    );
  });
});

test("the locale data covers the locales the docs name as examples", () => {
  // official Node.js builds carry full ICU; a build with less would refuse these with an error
  for (const tag of [
    "en-US",
    "en-GB",
    "de-DE",
    "de-CH",
    "de-AT",
    "fr-FR",
    "fr-CH",
    "it-CH",
    "ja-JP",
  ]) {
    assert.equal(resolveLocale({ tag }).numbers, tag);
  }
});
