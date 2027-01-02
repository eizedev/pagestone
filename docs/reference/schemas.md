---
title: Schemas
description: The JSON Schemas of what Pagestone takes - the report, the render request and the design tokens of a template - with their fields, their limits and the errors validation returns.
---

# Schemas

Everything a caller sends to Pagestone is JSON, and a JSON Schema describes each document:

| Document | What it holds | Schema |
| --- | --- | --- |
| [Report](#the-report) | the sections of a PDF and the blocks in them | [`report-1.json`](https://pagestone.dev/schemas/report-1.json) |
| [Design tokens](#design-tokens) | the colours, fonts and measures of a PDF | [`tokens-1.json`](https://pagestone.dev/schemas/tokens-1.json) |
| [Render request](#the-render-request) | a report and, optionally, its named values, a template, data sets and the locale, in one call | [`request-1.json`](https://pagestone.dev/schemas/request-1.json) |

The schemas follow [JSON Schema 2020-12](https://json-schema.org/draft/2020-12). Each property has
a description, so an editor or a language model can write a document against them. Name the schema
in `$schema` and an editor checks the file as you write it. Pagestone ignores `$schema`.
The operator's configuration file has a schema of its own,
[`config-1.json`](https://pagestone.dev/schemas/config-1.json) ([configuration](configuration.md)),
and so has the description of a [report on the server](../concepts/reports.md),
[`description-1.json`](https://pagestone.dev/schemas/description-1.json).

## Versions and field names

Each document has a `schemaVersion`: the version of its schema it follows. It is `1` for all
three. The field names are public interface: a new field can come in any release, and a break
brings a new `schemaVersion` with a new schema file, as
[versioning](../versioning.md#versions-of-a-schema) says.

The schemas name each other by file name. Pagestone validates against the copies it comes with and
never fetches a schema. Their `$id` values start with `https://pagestone.dev/schemas/`, where
the docs site publishes them. The REST server serves the same files under `/v1/schemas/`, with the
operator's base in their `$id` ([REST API](rest-api.md#the-schemas)).

## The report

A report is a list of sections, each with a list of blocks.

```json
{
  "$schema": "https://pagestone.dev/schemas/report-1.json",
  "schemaVersion": 1,
  "title": "Operations report, November",
  "sections": [
    {
      "title": "Overview",
      "blocks": [
        { "type": "heading", "text": "All services within target" },
        { "type": "text", "format": "markdown", "content": "Maintenance on the 12th is **not** counted." }
      ]
    }
  ]
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `schemaVersion` | yes | `1` |
| `title` | no | the report's title |
| `values` | no | the [named values](../concepts/values.md) each request for this report gives: `name`, `type`, `number` or `date` for how one prints, and `description` |
| `newPagePerSection` | no | `true` starts each section after the first on a new page, in every template. Default `false`. A [page break](layout-blocks.md#page-break) ends a page anywhere |
| `sections` | yes | the sections, in order, at least one |
| `sections[].title` | no | the section's title |
| `sections[].orientation` | no | `landscape` or `portrait`: which way the [section's pages](#landscape-sections) lie. Default: the template's page |
| `sections[].blocks` | yes | the blocks of the section, in order |

### Landscape sections

A report can turn the pages of a single section, such as for a wide table in a portrait report:

```json
{
  "title": "Revenue by month",
  "orientation": "landscape",
  "blocks": [{ "type": "table", "data": "revenue" }]
}
```

- The section starts on a new page, and so does the next one that lies the other way. Page numbers
  run on.
- Landscape sections in a row follow each other on the same pages, like upright ones.
- The page is the [design's](../concepts/design-tokens.md), turned where it does not lie that way
  already. Charts and columns get its full
  width, and a pivot prints up to 18 columns of values instead of 12 in a built-in template.
- In the template [`report-landscape`](templates.md#report-landscape), `portrait` turns a section
  upright.
- A [cover](layout-blocks.md#cover) keeps the template's page, also in a turned section.
- A template of the operator's own may not turn sections. The section then prints on the template's
  page, and the render warns with [`section-not-turned`](problems.md#section-not-turned).

### Blocks

Each block has a `type` that says what it is, such as `heading`, `table` or `columns`. Its `type`
picks the one schema the block is checked against. The [blocks page](blocks.md) lists every type and
shows each block with its fields and an example. A column of a `columns` block holds blocks too,
checked by the same schemas; the schema keeps them in its `$defs` as `contentBlock`.

The report schema checks the shape of a block, not what it refers to. In a render request, the
data set a block names is checked after the schema passed. The columns of a data set, a pivot's
view and the content of a text are checked when the report is rendered.

## Design tokens

A design token document holds a token tree in the DTCG format.
[Design tokens](../concepts/design-tokens.md) explains the tree, the types and the CSS names.

```json
{
  "$schema": "https://pagestone.dev/schemas/tokens-1.json",
  "schemaVersion": 1,
  "tokens": {
    "color": {
      "accent": {
        "$type": "color",
        "$value": { "colorSpace": "srgb", "components": [0.05, 0.45, 0.35] }
      }
    },
    "font": {
      "family": {
        "body": { "$type": "fontFamily", "$value": ["Inter", "DejaVu Sans", "sans-serif"] }
      }
    }
  }
}
```

The schema types each value:

- a colour is an object of numbers
- a length is a number with a unit from a fixed list, and a number token a number, each within the
  range in the [limits](#limits)
- a font name holds letters with their combining marks, digits, spaces, `_`, `.` and `-`, and starts
  with a letter or a digit

Text such as `</style>`, `url(` or `;}` is no valid value. Only typed values, checked font names,
and token names and alias paths of a fixed pattern reach the stylesheet.

Pagestone reads a part of DTCG ([decision 0004](../decisions/0004-dtcg-subset.md)):

- the types `color` (in sRGB), `dimension`, `fontFamily`, `fontWeight` (a number) and `number`
- aliases in braces, and `$type` on groups
- `$description`, `$extensions` and `$deprecated` on tokens and groups, which it accepts and ignores,
  so a design exported from a design tool passes as it is

Anything else is refused with an error at its place, for example another type or colour space,
`none` as a colour component, `$root` and `$extends`.

Some checks need the whole tree, so they run after the schema passed:

- An alias points to a token that exists, and aliases form no circle.
- A token without a `$type` takes its group's or its alias target's, and its value fits that type.
- No two names become the same CSS property.

## The render request

A render request carries a report and, optionally, the values it declares, a template,
data sets and locale settings. The report is a whole document with its own
`schemaVersion`, so a report kept in a file goes into a request as it is. `template`
names one of the operator's [templates](../concepts/templates.md), by default the [default template](templates.md#the-default-template): lower-case
letters, digits, `.`, `_` and `-`. Or it holds the content of one, [for this print alone](../concepts/templates.md#a-look-for-one-print).

```json
{
  "$schema": "https://pagestone.dev/schemas/request-1.json",
  "schemaVersion": 1,
  "report": {
    "schemaVersion": 1,
    "sections": [{ "blocks": [{ "type": "table", "data": "services" }] }]
  },
  "template": "report",
  "data": [{ "name": "services", "format": "csv", "content": "service,uptime\nWeb,99.95\n" }],
  "locale": { "tag": "de-CH", "timeZone": "Europe/Zurich" }
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `schemaVersion` | yes | `1` |
| `report` | yes | the report, or the name of a [report on the server](../concepts/reports.md#rendering-a-report-by-its-name); then the request gives only `values`, `data`, `failOn` and `reportVersion` |
| `reportVersion` | no | the version of an [uploaded report](../concepts/uploaded-reports.md#versions) to print in place of its newest; only with a name |
| `values` | no | the [named values](../concepts/values.md) the report declares, by name |
| `template` | no | the name of one of the operator's [templates](templates.md#the-list), by default the operator's default template. Or the content of one: `design`, a document of the [design tokens](#design-tokens), and `extends`, the name of the template it builds on, by default the one that would print without this field. Both are optional. It wins over the one of a report on the server |
| `data` | no | the data sets the blocks show: their names, formats, reading options and content, as [data](../concepts/data.md#data-sets-in-a-request) describes |
| `locale` | no | the locale per aspect: `tag`, `language`, `numbers`, `dates` and `timeZone`, as [locale](../concepts/locale.md) describes. Each aspect not set here comes from the operator, then the default |
| `failOn` | no | `warning` fails this render on any [warning](problems.md#failing-on-warnings), with no PDF. It can make the operator's setting `render.failOn` stricter, never looser |

A data set's `content` is one text of any length: its size counts against the
[data limits](../concepts/data.md#limits) of the server, not against `text` below.

## Errors

Validation returns every error at once, not only the first. Each error says where it is and what to
do about it:

```json
[
  {
    "path": "/sections/0/blocks/0/level",
    "schemaPath": "report-1.json#/properties/sections/items/properties/blocks/items/allOf/0/then/properties/level/maximum",
    "code": "maximum",
    "message": "Is too large.",
    "hint": "Use a number of at most 3."
  },
  {
    "path": "/sections/0/blocks/1/type",
    "schemaPath": "report-1.json#/properties/sections/items/properties/blocks/items/properties/type/enum",
    "code": "enum",
    "message": "Is not one of the allowed values.",
    "hint": "Use one of: heading, text, kpi, table, pivot, image, svg, address, keyvalue, lineitems, columns, pagebreak, cover, diagram, chart."
  }
]
```

| Field | What it is |
| --- | --- |
| `path` | where in the document, as a [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901); `""` is the whole document |
| `schemaPath` | the keyword of the schema that failed, as the schema's file and a pointer into it; `""` for a check beyond the schema |
| `code` | what kind of problem, from the list below |
| `message` | what is wrong |
| `hint` | what to do |

Messages and hints come from the schema. They repeat no value from the document, only names of
fields and tokens, so an error can go into a log without the data it is about. The operator's
setting `render.namesInProblems` adds the names of data sets and columns
([names in problems](problems.md#names-in-problems)). A `path` holds the field names of the document;
a name longer than the name limit or with a control or formatting character is refused before any
path holds it.

The codes are the JSON Schema keywords that can fail (`required`, `additionalProperties`, `type`,
`const`, `enum`, `minLength`, `maxLength`, `pattern`, `minimum`, `maximum`, `minItems`, `maxItems`,
`maxProperties`, `not`, `anyOf`), and these checks beyond the schema:

| Code | What it means |
| --- | --- |
| `schema` | the document does not match its schema, and no other error says where |
| `maxDepth` | the document nests deeper than the limit below; it is not checked further |
| `unicode` | the document holds text that is not well-formed Unicode; it is not checked further |
| `number` | the document holds a number that is not finite, such as `1e999`; it is not checked further |
| `maxSize` | a list, a text or an object is larger than the [limits](#limits) allow anywhere, also inside a pivot's `view`; the message names the limit. It is not checked further |
| `maxValues` | the document holds more values than the limit below; it is not checked further |
| `fieldName` | a field name is longer than the name limit or holds a control or formatting character; it is not checked further |
| `maxListed` | a report for the server has more description, values and columns than the [list of the reports](../concepts/uploads-setup.md#the-settings) shows of one, 64 KiB |
| `aliasMissing` | a token's alias points to a token that does not exist |
| `aliasCycle` | aliases point to each other in a circle |
| `typeMissing` | a token has no `$type`, and neither its group nor its alias target gives one |
| `typeMismatch` | a token's value is not of the type it has from its group, or its alias points to a token of another type. Also: a token the templates read has another type ([rules](../concepts/design-tokens.md#what-a-design-must-keep)) |
| `tokenRange` | a length or line height the templates read is below zero, or at zero where a page or type size needs more |
| `pageMargins` | the margins across one side of the page leave no room on it |
| `cssNameClash` | two tokens become the same CSS property, such as `a.b-c` and `a-b.c`, in the design or with a token of the default design at another path |
| `tokenPath` | a token of the design stands where the default design has a group, such as `border.width`, or inside a token of the default design, such as `color.accent.hover` |
| `fontMissing` | the design starts a list of fonts with one that no PDF embeds ([fonts](../concepts/fonts.md#a-font-without-a-file)) |
| `template-unknown`, `template-broken` | the template a request sends extends one that is not on offer, or is broken |
| `maxTokens` | the design holds more tokens than the limit below |
| `moreErrors` | the errors past the limit below, counted |
| `maxErrors` | the document has too many errors to list at all; check one part of it |
| `duplicateName` | two data sets of a request, or two values a report declares, have the same name |
| `duplicateColumn` | a data set declares the type of a column twice |
| `block-data-missing` | a block names a data set the request does not have |
| `report-unknown`, `report-broken`, `report-field-fixed`, `report-data-unknown` | the request names a [report on the server](../concepts/reports.md#rendering-a-report-by-its-name) that does not exist or is broken, or sends something the report decides or does not have |
| `value-missing` | the request does not give a value the report declares ([named values](../concepts/values.md#limits-and-errors)) |
| `value-undeclared` | a text, a key figure or a target holds a placeholder for a value the report does not declare |
| `value-type` | a value is not of the type the report declares, or not of the type its place needs |
| `text-choice-missing` | a text block has no text for the value that [picks one](../concepts/values.md#pick-one-of-several-texts) |
| `format-invalid`, `currency-invalid` | the format a named value declares cannot be used |
| `locale-invalid` | a tag of the locale settings is not a BCP 47 tag, has an extension, or names a language without locale data |
| `time-zone-invalid` | the time zone of the locale settings is neither an IANA time zone nor an offset |

## Limits

Every list and text that grows with a document has a limit, and so has every `dimension` and
`number` token, so a page, a margin or a type size stays printable. The schemas state each one
except `depth`, `values` and `errors`, which validation checks before and after the schema. A
request sent as JSON text, to the server or the command line, has its `depth` and `values` counted
on the text before it is parsed. `values` bounds the whole document: a report cannot fill 500
sections with 1000 blocks each, but holds 7,000 to 10,000 blocks. The server has limits of its own
([limits](../concepts/limits.md)). They cover the size of a whole request, the size and rows of a
data set, the size of an image or a drawing, and the pages of a PDF. The server and the renderer
check them. Where a schema states the same thing, such as the source of a text block or the series
of a chart, it states the [ceiling](configuration.md#ceilings) of the operator's setting. So the
schema refuses nothing a render may take, and the renderer checks the setting. The size of a
request also bounds the cost of checking its text.

Before the schema, every part of a document is held to the largest the schemas allow anywhere. This
also applies inside `$extensions`, whose content the schemas leave open:

- at most 202 fields in an object
- at most 1000 items in a list
- at most 8388608 UTF-16 units in a text, except a data set's `content`, a block's `content` and a
  cover's logo, which the size of a request bounds
- at most 64 characters in a field name

A larger part is refused with `maxSize` or `fieldName`. The `values` limit counts `$extensions` too, so a design of
2000 tokens has room for a few values of tool data per token.

| Limit | Value | Counts |
| --- | --- | --- |
| `depth` | 64 | levels of nesting in any document |
| `values` | 30000 | objects, lists, texts and numbers in one document |
| `errors` | 200 | errors reported for one document; the rest are counted |
| `sections` | 500 | sections of a report |
| `blocks` | 1000 | blocks in one section |
| `columns` | 200 | columns a table shows, or adds up in its total row, or a data set declares types for; a data set may have more, as `limits.data.columns` allows |
| `dataSets` | 50 | data sets in one request |
| `sortKeys` | 10 | columns a table sorts by |
| `addressLines` | 10 | lines of an address block |
| `keyValues` | 100 | pairs of a key-value block, or details of a cover |
| `lineItems` | 1000 | lines of a line items block |
| `layoutColumns` | 4 | columns of a columns block |
| `title` | 500 | characters of a title, a heading, a label or a column name |
| `text` | 4194304 | characters of one text block: the ceiling of `limits.text.sourceBytes`, which the renderer checks in bytes ([text](../concepts/text.md#limits)) |
| `diagram` | 65536 | characters of a diagram block's source: the ceiling of `limits.diagram.sourceBytes`, which the renderer checks in bytes ([diagrams](../concepts/diagrams.md#limits)) |
| `languageTag` | 35 | characters of a language tag of the locale settings |
| `timeZone` | 64 | characters of the time zone of the locale settings |
| `template` | 64 | characters of a template's name |
| `reportName` | 129 | characters of the name of a [report on the server](../concepts/reports.md#the-folder): its area's and its own, 64 each, and the slash |
| `address` | 2000 | characters of `$schema` |
| `tokenDepth` | 8 | levels of groups in a token tree |
| `tokensPerGroup` | 200 | fields of one group: its tokens and groups and its `$` fields; also fields of `$extensions` |
| `tokens` | 2000 | tokens in one design |
| `name` | 64 | characters of a token or group name, of a data set's name, or of a named value's |
| `namedValues` | 100 | [named values](../concepts/values.md) a report declares, or a request gives |
| `textChoices` | 50 | texts of a text block a named value picks one of |
| `namedValue` | 10000 | characters of one named value a request gives |
| `fontNames` | 10 | font names in one `fontFamily` token |
| `fontName` | 100 | characters of one font name |
| `description` | 1000 | characters of a `$description`, or of the description of a named value |
| `dimension` | 14400 | `pt` of a length, either way: the largest PDF page side, also 5080 `mm`, 19200 `px`, or 1200 `rem` at 16 `px` each |
| `number` | 1000 | either way of a `number` token, such as a line height |
