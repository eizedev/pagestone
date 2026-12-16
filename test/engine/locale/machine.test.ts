// The machine's locale and time zone never show: the same formats run in child processes with
// other machine settings and must give the same text. ICU reads the default locale when Node.js
// starts, so it cannot be changed inside this process. LC_ALL and TZ set the machine's locale and
// zone on Linux and macOS, where CI and maintainers run the tests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

const engine = new URL("../../../src/engine/index.ts", import.meta.url).href;

// one of each format, for the defaults and for a German reader
const sample = `
import { instantFormat, numberFormat, resolveLocale, wallTimeFormat } from ${JSON.stringify(engine)};
const wall = { kind: "datetime", ms: Date.UTC(2026, 11, 31, 23, 59) };
const instant = new Date(Date.UTC(2026, 6, 1, 22, 30));
const text = [];
for (const locale of [resolveLocale(), resolveLocale({ tag: "de-DE", timeZone: "Europe/Berlin" })]) {
  text.push(
    numberFormat(locale)(-1234567.891),
    numberFormat(locale, { style: "percent" })(99.95),
    numberFormat(locale, { style: "currency", currency: "EUR" })(1234.5),
    numberFormat(locale, { compact: true })(1234567),
    wallTimeFormat(locale)(wall),
    wallTimeFormat(locale)({ kind: "date", ms: wall.ms }),
    instantFormat(locale)(instant),
  );
}
const machine = Intl.DateTimeFormat().resolvedOptions();
console.log(JSON.stringify({ machine: [machine.locale, machine.timeZone], text }));
`;

interface Run {
  machine: [string, string];
  text: string[];
}

function run(locale: string, timeZone: string): Run {
  const env = { ...process.env, LC_ALL: locale, LANG: locale, TZ: timeZone };
  const out = execFileSync(process.execPath, ["--input-type=module", "-e", sample], { env });
  return JSON.parse(out.toString()) as Run;
}

test("the same text under other machine locales and time zones", () => {
  const runs = [
    run("en_US.UTF-8", "UTC"),
    run("de_DE.UTF-8", "Pacific/Kiritimati"),
    run("ja_JP.UTF-8", "America/Los_Angeles"),
  ];
  // the machines really differ, so an equal result is not an accident of the setup
  assert.deepEqual(
    runs.map((each) => each.machine),
    [
      ["en-US", "UTC"],
      ["de-DE", "Pacific/Kiritimati"],
      ["ja-JP", "America/Los_Angeles"],
    ],
  );
  for (const each of runs.slice(1)) assert.deepEqual(each.text, runs[0]?.text);
  assert.deepEqual(runs[0]?.text.slice(7), [
    "-1.234.567,891",
    "99,95\u00a0%",
    "1.234,50\u00a0€",
    "1,2\u00a0Mio.",
    "31.12.2026, 23:59",
    "31.12.2026",
    "02.07.2026, 00:30",
  ]);
});
