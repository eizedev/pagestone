---
title: Data
description: How Pagestone reads the data of a report from JSON or CSV into a table, which values it converts, the limits it checks first and the errors it gives.
---

# Data

The data of a report is a table: named columns and rows of values. A caller sends it as JSON or
CSV, prepared and ready to show ([principle 5](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#principles)).
Pagestone reads it with a reader for each format. A reader checks the limits first, reads the
values and refuses anything it cannot read with certainty. It never guesses.

A [table](../reference/blocks.md#table) or [pivot](../reference/blocks.md#pivot) block shows a data set by its name. The render request
names each data set, says how to read it and carries its content or points to an upload.

## Data sets in a request

The request lists its data sets in `data`. Each has a name, a format and the reading options this
page describes:

```json
{
  "name": "services",
  "format": "csv",
  "delimiter": ";",
  "decimal": ",",
  "types": [{ "column": "checked", "type": "date" }],
  "content": "service;uptime;checked\nWeb;99,95;2026-12-01\n"
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `name` | yes | the name blocks use: letters, digits, `_` and `-`, starting with a letter or a digit, at most 64 characters. Each data set has its own |
| `format` | yes | `json` or `csv` |
| `content` | no | the data as text: JSON text or CSV text |
| `decimal` | no | the decimal mark of numbers in text, `.` (the default) or `,` |
| `types` | no | the [type](#types) of each column that is to be read as one, as `column` and `type`. A column named here must be in the data, unless the data has no columns at all |
| `delimiter` | no | [CSV](#csv) only: `,` (the default), `;`, a tab or `\|` |
| `header` | no | [CSV](#csv) only: whether the first row names the columns, default `true` |

The time zone of a `datetime` comes from the [locale](locale.md), not from the data set.

The content comes in one of two ways, never both:

- **Inline**, in `content`. Its size counts against the [data limits](#limits), not against the
  text limit of the request schema. So the size of a whole request is bounded before it is
  checked ([the size of a request](limits.md#the-size-of-a-request)).
- **Under the data set's name**, without `content`: as a part of a multipart request over
  [REST](../reference/rest-api.md#sending-a-request), as an upload for MCP, or as a file the
  [command line](../reference/cli.md#data-files-and-the-root-folder) is given with `--data`. REST
  and MCP take no file paths: only the command line reads files, and only those it is given.

A data set without content is an error, and so is an upload or a file for a name the request does
not have. A block that names a data set the request does not have fails validation with
`block-data-missing` at the block's path
([schemas](../reference/schemas.md#errors)).

## JSON

JSON data is an array of objects, one per row. Each key is a column, in the order the keys first
appear. A row without a key has `null` in that column.

```json
[
  { "service": "Mail", "uptime": 99.95, "checked": "2026-12-01" },
  { "service": "Web", "uptime": 99.99, "checked": "2026-12-01" }
]
```

- A value is text, a number, `true`, `false` or `null`. A nested object or array is refused: send
  the values you want to show, flat.
- JSON says what is a number. Text stays text, unless the request declares its column (see
  [types](#types)).
- A key such as `__proto__` or `constructor` is a column name like any other. If a row names a
  key twice, the last value counts, as in JavaScript; for the [limits](#limits) the key counts twice.

## CSV

CSV data follows [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180).

| Rule | What Pagestone does |
| --- | --- |
| Delimiter | `,` by default; `;`, a tab or `\|` when the request names it. It is never guessed from the data |
| Header | the first row names the columns. Without a header row, the columns are `column1`, `column2` and so on |
| Column names | none may be empty, none may repeat |
| Quotes | a value in double quotes may hold the delimiter, line breaks and quotes, written as `""`: `5" pipe` is written `"5"" pipe"` |
| Broken quotes | a quote that is never closed, text after a closing quote and a quote inside a value without quotes are errors |
| Rows | every row has as many values as the first row. An empty line is a row with one empty value, so in data with more than one column it is an error |
| Line ends | CRLF, LF or CR. Line breaks at the end add no row |
| Encoding | UTF-8, with or without a byte order mark. Other encodings are refused, not guessed |
| Values | text, as written, spaces included, unless the column's type is declared |

Excel saves UTF-8 with "CSV UTF-8". Its "CSV" in a German or Swiss locale uses `;` and the
computer's own encoding: save as UTF-8 and name the delimiter. Data read with the wrong delimiter
prints as one column of whole lines. When another delimiter splits its first two rows alike, it
prints with the warning [`data-delimiter`](../reference/problems.md#data-delimiter). When a later row
splits into more values, the `data-shape` error names the delimiter the first row holds.

## Types

A column keeps the values as its format gives them, unless the data set declares its type in `types`.
Then each value must have the one form of its type. Anything else is an error that names the row
and the column. A blank value is `null` in a `number`, `date` or `datetime` column. Without a
declared type, a blank CSV value is empty text, and a JSON `null` or a missing key is `null`.

| Type | Form | Examples |
| --- | --- | --- |
| `text` | any text; a JSON number or boolean becomes text as JavaScript writes it (`1.50` as `1.5`) | `Mail`, `12.5` |
| `number` | an optional sign, digits, a decimal mark, an optional exponent. No thousands separators | `-1234.5`, `.5`, `1e3` |
| `date` | a calendar date that exists, in the ISO 8601 extended form | `2026-12-31` |
| `datetime` | a date and time in the common form of RFC 3339: `T` or a space between them, seconds and fractions optional, an optional offset such as `+01:00` or `Z`, `T` and `Z` in capitals | `2026-12-31 23:59`, `2026-12-31T23:59:00+01:00` |

- A number must stay exact enough to print. Pagestone refuses a whole number beyond
  9,007,199,254,740,991, such as an ID of 20 digits. In text it also refuses a number too small to
  tell from 0. A JSON number is read as JavaScript reads it, so `1e-999` there becomes 0. Send such
  values as text.
- The decimal mark is `.`; a data set can name `,` instead. It applies to numbers in text, in CSV
  and in JSON alike.
- Dates are wall-clock values: a date and a time as a clock shows them, without a time zone. The
  machine's locale and time zone never change a value.
- A `datetime` with an offset or `Z` names an instant. Pagestone turns it into the wall clock of the
  time zone the [locale](locale.md#resolution-order) resolves, `UTC` by default. A `datetime`
  without an offset is shown as written.
- A `datetime` column also takes a date alone, as midnight.

## Limits

Each limit is checked before the work it guards, for each data set on its own, inline or uploaded.
The limits are the operator's [settings](../reference/configuration.md#the-limits-of-a-render): a
request cannot change them.

| Limit | Setting | Default | Checked |
| --- | --- | --- | --- |
| Size | `limits.data.bytes` | 10 MiB | before the data is decoded or parsed |
| Rows | `limits.data.rows` | 100,000 | CSV: as each row is read. JSON: in a first pass, before parsing |
| Columns | `limits.data.columns` | 200 | the same |
| Cells (rows times columns) | `limits.data.cells` | 1,000,000 | the same |

All data sets of one request together, inline and uploaded, have limits of their own:

| Limit | Setting | Default | Checked |
| --- | --- | --- | --- |
| Size of all data sets | `limits.data.totalBytes` | 32 MiB | before any data set is read |
| Cells of all data sets | `limits.data.totalCells` | 2,000,000 | after each data set is read, which its own limits bound |

The limits of all data sets also bound a request with one data set. So raising the size or the
cells of each data set past 32 MiB or 2,000,000 cells needs `limits.data.totalBytes` or
`limits.data.totalCells` raised with it; the error names which limit was met.

Data over a limit is refused as a whole: Pagestone never prints part of the data as if it were all
of it. These limits bound what is read. What a report prints is bounded by its
[print budget](limits.md), which is smaller: a pivot can read every row and print a short summary
of them.

### What the limits cost

A data set's memory and time grow with its cells, counted over every column of the input, also
those no block uses. The [capacity measurement](../reference/operations.md#capacity) read data sets
of 40 columns and summed them up with a pivot, in containers of 1 CPU and 1 GiB and of 2 CPUs and
2 GiB:

- Each million cells took about 70 to 85 MiB of memory. On 1 CPU, it held the server's thread for
  about 0.4 to 0.6 seconds, while the server answered nothing else.
- At the defaults, a data set of a million cells, 6 MiB of CSV, took 0.7 seconds and grew the small
  container by about 110 MiB. So it fits beside a render at the print budget's defaults.
- Four data sets of 2 million cells took what one of 8 million did, so the total of a request, not
  the count of its data sets, bounds the memory.
- The columns cost nothing of their own: a million cells in 10,000 columns took what 40 columns
  took.
- As JSON, the same cells take more than twice the bytes of CSV: a million cells took 6 MiB as CSV
  and 14 MiB as JSON. Raise the size with the cells when callers send JSON.

The defaults of rows and columns suit a printed report: 100,000 rows are about 2,000 pages of a
plain table. A table's list of `columns` names at most 200, and a data set declares `types` for at
most 200 ([schemas](../reference/schemas.md#limits)): with more columns, a CSV column past them
stays text. A table without a list shows every column, as many as the print budget prints. A
caller sends prepared data, not raw data to summarise ([PRODUCT.md](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#principles),
principle 5). An export that holds far more columns than the report uses is best cut down before
the call.

An operator may raise each limit up to its
[ceiling](../reference/configuration.md#ceilings). At 8 million cells, the ceiling of
`limits.data.cells` and `limits.data.totalCells`, a data set took about 850 MiB in the larger
container and held the thread about 3.3 seconds. On 1 CPU, at 0.4 to 0.6 seconds for each million
cells, that is about 3 to 5 seconds, close to the image's health check of 5 seconds. That was not
measured at this size. In 1 GiB it ended the server in one of three runs:
reading data that large ends Node.js itself, not only the job. Inline data sets also count against
the size of a request ([limits](limits.md#the-size-of-a-request)), which `limits.requestBytes`
sets apart.

Before JSON is parsed, a first pass over the text counts its rows, the keys of each row and its
nesting. So JSON over a limit, or with a nested value, is refused before it takes memory.

## Errors

An error has a code and a message that says in plain words what was refused and where: the row,
the CSV line and the column, by number. Its `path` names the data set in the request, such as
`/data/1`; it is `/data` for all data sets together, and empty for the time zone. Neither the
message nor the error holds a value from the data; a message may name one of the four delimiters.
By default, they hold no column name and no data set name either: all of them can be customer
data, and messages reach logs. The operator's setting `render.namesInProblems` adds the names,
never a value ([names in problems](../reference/problems.md#names-in-problems)).

The [problems](../reference/problems.md#data) page lists every code with what it means and what
to do.

The REST API answers each code in [Problem Details](../reference/rest-api.md#answers) with the
status 422.
