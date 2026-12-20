---
title: Locale
description: How Pagestone resolves language, numbers, dates and the time zone one by one from the request and the operator, and how it shows numbers, percentages, amounts, dates and times.
---

# Locale

A German customer may want English text with Swiss numbers, or the other way round. So Pagestone
resolves the locale per aspect:

| Aspect | What it decides |
| --- | --- |
| language | the text Pagestone writes itself, such as labels, and the document's language |
| numbers | decimal mark, grouping, the percent sign and where the currency symbol goes |
| dates | the order and separators of dates and times, month names, 12 or 24 hours |
| time zone | the wall clock an instant is shown in |

Pagestone formats with the locale data of Node.js (ICU). It never uses the locale or the time zone
of the machine it runs on: on the same Node.js release, the same request gives the same text on
every server.

A request sets the locale in `locale`, with any of the fields `tag`, `language`, `numbers`,
`dates` and `timeZone` ([request schema](../reference/schemas.md#the-render-request)). In a
request:

```json
"locale": { "tag": "de-CH", "language": "en-GB", "timeZone": "Europe/Zurich" }
```

The operator sets defaults for the same fields in the [configuration](../reference/configuration.md#the-locale):
`locale.tag`, `locale.language`, `locale.numbers`, `locale.dates` and `locale.timeZone`, or their
variables, such as `PAGESTONE_LOCALE_TAG=de-CH`. They apply to every render on the command line,
the REST server and the MCP server.

## Resolution order

Each of language, numbers and dates takes the first value set of:

1. the request's aspect, such as `numbers`
2. the request's tag, such as `de-CH`
3. the operator's aspect
4. the operator's tag
5. the default, `en-US`

A language tag names no time zone. So the time zone takes the request's, then the operator's, then
`UTC`.

| Request | Operator | language | numbers | dates | time zone |
| --- | --- | --- | --- | --- | --- |
| nothing | nothing | `en-US` | `en-US` | `en-US` | `UTC` |
| nothing | tag `de-CH` | `de-CH` | `de-CH` | `de-CH` | `UTC` |
| tag `fr-CH` | tag `de-CH`, time zone `Europe/Zurich` | `fr-CH` | `fr-CH` | `fr-CH` | `Europe/Zurich` |
| nothing | tag `de-CH`, numbers `en-GB` | `de-CH` | `en-GB` | `de-CH` | `UTC` |
| tag `en-GB` | tag `de-CH`, numbers `de-CH` | `en-GB` | `en-GB` | `en-GB` | `UTC` |
| tag `de-DE`, numbers `en-US`, time zone `America/New_York` | tag `en-GB`, time zone `Europe/London` | `de-DE` | `en-US` | `de-DE` | `America/New_York` |
| language `en-GB` | dates `de-CH` | `en-GB` | `en-US` | `de-CH` | `UTC` |

The fifth row shows the order at work: the request's tag comes before the operator's aspect, so a
request for `en-GB` gets British numbers although the operator set Swiss ones.

## Settings Pagestone refuses

Every value given is checked, even one that an earlier step makes unused. A value Pagestone cannot
use is an error with a code, never skipped. So is a field the settings do not have, such as
`timezone` for `timeZone`, and a value longer than its [limit](../reference/schemas.md#limits).
Validation of a request reports each refused field at its path, such as `/locale/tag`, with a hint.
A tag Pagestone cannot use fails with `locale-invalid`, a time zone with `time-zone-invalid`
([problems](../reference/problems.md#the-request)). The operator's values follow the same rules,
and a wrong one is a [wrong setting](../reference/configuration.md#checked-before-the-start): the
server does not start, and the command line renders nothing.

- A tag is a [BCP 47](https://www.rfc-editor.org/info/bcp47) language tag without an extension
  (`-u-`, `-t-` or `-x-`, such as `de-CH-u-nu-arab`), of a language with locale data; `xx` and
  `und` have none.
- A time zone is an [IANA time zone](https://www.iana.org/time-zones), such as `Europe/Zurich` or
  `UTC`, or a fixed offset such as `+01:00`.
- Pagestone refuses a tag Node.js has no data for, because it would quietly format in the machine's
  locale.
- A region or variant without data of its own falls back to its language, as BCP 47 lookup does:
  `de-XX` formats as `de`.
- Tags and time zones are taken in any case and stored in the spelling of the locale data: `EN-gb`
  is `en-GB`, `utc` is `UTC`.
- An extension also counts when only the canonical form has it: `en-US-POSIX` becomes
  `en-US-u-va-posix` and is refused.
- Official Node.js builds carry the full locale data of ICU. A Node.js built with less data refuses
  the missing languages with the `locale-invalid` error. The time zones, too, are those of the Node.js
  release's data.
- Without extensions, a locale shows its own digits: `ar-EG` writes Arabic-Indic digits, and there
  is no setting for Latin digits yet.

## Formats

One set of formatters shows every value, so a table, a KPI and a chart show the same number the
same way.

| Format | Takes | `en-GB` | `de-DE` |
| --- | --- | --- | --- |
| number | a number | `-1,234,567.5` | `-1.234.567,5` |
| number, 2 digits | a number | `1.00` | `1,00` |
| compact number | a number | `1.2m` | `1,2 Mio.` |
| percent | a value in percent: `99.95`, not `0.9995` | `99.95%` | `99,95 %` |
| currency `CHF` | an amount | `CHF 1,234.50` | `1.234,50 CHF` |
| date | a date | `31 Dec 2026` | `31.12.2026` |
| date and time | a date with a time | `31 Dec 2026, 23:59` | `31.12.2026, 23:59` |

- A format with a field it does not have, an unknown style or more than 20 digits is a `format-invalid`
  error.
- A number shows up to three fraction digits, or exactly the number of digits a format names, from
  0 to 20. A chart's value axis shows more where its steps need them
  ([charts](charts.md#numbers-and-dates)). A value that rounds to zero shows as `0`, never as `-0`.
- A compact number rounds to two significant digits, but keeps every digit before the point, in the
  locale's own units: `1.3bn`, `13bn` and `125m` in `en-GB`, a currency too. With `digits` it shows
  exactly that many after the point, such as `1.25bn`.
- Percent takes the value as prepared data sends it, such as an uptime of `99.95`. Where the sign
  goes, and whether a space comes before it, depends on the numbers locale.
- A currency amount needs an [ISO 4217](https://www.iso.org/iso-4217-currency-codes.html) code in
  capitals, such as `EUR`. The locale never decides the currency: `de-CH` does not mean francs. A
  currency format without a code, or with a code the locale data does not know, is a `currency-invalid`
  error. The codes are those of the Node.js release's locale data: an old currency such as `DEM` is
  refused, and a code ISO added after that release may be missing. An amount
  without its own digits shows the currency's digits, such as two for `EUR` and none for `JPY`.
- A date has a short, medium (the default) or long style. A time shows hours and minutes, and the
  seconds when a format asks for them. Whether the clock has 12 or 24 hours comes from the dates
  locale.
- Month names follow the dates aspect, not the language: a report in English with `de-DE` dates
  shows `1. März 2026` in the long style.

The exact text comes from the locale data of the Node.js release and can change with it, such as
the grouping mark of `de-CH`. Like the look of the default templates, it is not public interface
([versioning](../versioning.md#what-is-public-interface)); the value it shows stays the same.

## Dates and time zones

Dates in the data are wall-clock values: a date and a time as a clock shows them
([data](data.md#types)). A `datetime` with an offset names an instant. The data reader turns it into
the wall clock of the resolved time zone once, as it reads it. The formatters then show that wall
clock as it is, so the time zone never moves a value twice. The dates in a diagram's source are
wall clock too: a Gantt chart shows them as written, in UTC
([diagrams](diagrams.md#what-a-diagram-can-and-cannot-do)).

An instant Pagestone knows itself, such as the time a report was made, is shown in the resolved
time zone, with summer time where the zone has it. With the time zone `Europe/Zurich`, the instant
`2026-07-01T22:30Z` shows as `02.07.2026, 00:30` in `de-CH`.

## Use it from code

Tables, KPIs and charts take their formatters from one module of the engine. `resolveLocale` takes
the request's settings (`request.locale`) and the operator's (`locale` of the render's options,
from the settings `locale.*`) and returns the four aspects. A format
is plain data, checked when the formatter is made; the formatter is a function from a value to
text. Code inside the engine imports them from `src/engine/index.ts`. The text holds no-break
spaces where the locale puts them, such as after `CHF`.

```ts
const locale = resolveLocale({ tag: "de-CH", numbers: "en-GB" }, { timeZone: "Europe/Zurich" });
numberFormat(locale, { style: "currency", currency: "CHF" })(1234.5); // "CHF 1,234.50"
wallTimeFormat(locale)({ kind: "date", ms: Date.UTC(2026, 11, 31) }); // "31.12.2026"
instantFormat(locale)(new Date("2026-07-01T22:30:00Z")); // "02.07.2026, 00:30"
```

These functions belong to the engine, not to the public interface
([versioning](../versioning.md#what-is-public-interface)), and can change in any release.

A setting or a format Pagestone cannot use throws a `LocaleError` with the code from this page. A
value that cannot be shown, such as `NaN` or an invalid date, throws a `RangeError`. So a block that
shows a computed value, such as a ratio, checks it with `Number.isFinite` first. How an empty cell or
such a value shows is up to the block.
