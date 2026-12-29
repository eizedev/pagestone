---
title: Blocks
description: The blocks a report is built from - heading, text, key figure, table, pivot, image, SVG drawing, diagram, chart, address, key-value pairs and line items, and the layout blocks - with an example of each, what Pagestone prints for it, and the errors a block can fail with.
---

# Blocks

A report is a list of sections, and each section a list of blocks. A block is an object with a
`type` that says what it is. This page shows what each block prints, with an example. The
[schemas page](schemas.md#the-report) has the report around them.

| `type` | What it prints |
| --- | --- |
| [`heading`](#heading) | a heading |
| [`text`](#text) | Markdown or an HTML fragment, sanitised |
| [`kpi`](#key-figure) | a key figure, optionally against a target |
| [`table`](#table) | rows of a data set |
| [`pivot`](#pivot) | a pivot table of a data set, from a pivotkit view |
| [`image`](#image) | a picture in PNG or JPEG |
| [`svg`](#svg-drawing) | a drawing in SVG |
| [`diagram`](#diagram) | a Mermaid diagram, drawn from its source |
| [`chart`](#chart) | a line, bar, pie, gauge or heatmap chart of a data set |
| [`address`](#address) | a postal address, line by line |
| [`keyvalue`](#key-value-pairs) | labels with their values, such as an invoice's number and date |
| [`lineitems`](#line-items) | the lines of an invoice, with the net total, the tax of each rate and the total |
| [`columns`](layout-blocks.md#columns) | blocks side by side |
| [`pagebreak`](layout-blocks.md#page-break) | the end of a page |
| [`cover`](layout-blocks.md#cover) | a cover page |

The last three lay out the page. They have a [page of their own](layout-blocks.md).

Two rules hold for every block:

- **Every word comes from you.** Pagestone writes no word of its own into a block, such as "Total"
  or "Target": each label is a field of the block, in the language of your report. Pagestone writes
  only numbers, dates and signs. A pivot is the one exception: pivotkit names its totals and values,
  unless you name them ([words](#words-and-locale)). Words and numbers that change with each request
  can be [named values](../concepts/values.md), such as `{{customer}}`.
- **Numbers and dates follow the locale.** Decimal mark, grouping, currency symbol and date order
  come from the [locale](../concepts/locale.md), never from the server's settings. The
  [formats page](formats.md) has the fields of a number or a date format.

## Heading

```json
{ "type": "heading", "text": "Availability", "level": 2 }
```

| Field | Required | What it is |
| --- | --- | --- |
| `text` | yes | the heading's text |
| `level` | no | 1, 2 or 3; 1 is the largest. Default 1 |

## Text

```json
{ "type": "text", "format": "markdown", "content": "All services met the **SLA** in November." }
```

`format` is `markdown` or `html`. Pagestone sanitises the text before it prints it: the
[text page](../concepts/text.md) says what stays and what goes. Instead of one text, `content` can
hold several, of which a [named value picks one](../concepts/values.md#pick-one-of-several-texts).

## Key figure

A key figure shows one value large, with its label. With a target, it also shows the target and the
deviation from it, and marks whether the target is met.

```json
{
  "type": "kpi",
  "label": "Uptime",
  "value": 99.95,
  "number": { "style": "percent", "digits": 2 },
  "target": { "value": 99.9, "label": "Target", "better": "higher" }
}
```

This prints `99.95%` under "Uptime", and below it a green triangle pointing up, "+0.05" with a
check, as met, and "Target 99.90%".

| Field | Required | What it is |
| --- | --- | --- |
| `label` | yes | what the value is |
| `value` | yes | the value: a number, a [decimal as text](formats.md#exact-numbers) or a [named value](../concepts/values.md) |
| `number` | no | how the value shows: a [number format](formats.md#number-formats), as in a table's column |
| `target.value` | with `target` | the value to measure against |
| `target.label` | with `target` | the word before the target, such as `Target` or `Ziel` |
| `target.better` | no | `higher` (the default) when a value above the target is better, `lower` when one below it is |

- The deviation is the value minus the target, computed exactly and shown in the value's format with
  its sign: `+0.05`, never `+0.04999999`. Only a deviation of exactly zero has no sign. A small
  one keeps its sign even where it rounds to zero, such as `-0.00`.
- The deviation of a percentage prints without the percent sign. It is a number of percentage
  points: `99.95%` is 0.05 points above `99.90%`, not 0.05% more. An amount keeps its currency.
- A met target is marked by a check after the deviation and, unless the deviation is exactly zero,
  by the triangle before it, in the colour `color.status.ok` of the design. A missed one gets a
  cross and a triangle in `color.status.critical`.
  The triangle points up for a value above the target and down for one below it; an exact zero
  has none. The check and the cross are drawn in the deviation's text colour and need no font, so
  they read in black and white and for readers who cannot tell the colours apart. They are
  drawings, not text: a screen reader or a copy of the PDF's text does not carry them. The status
  colours are for graphics, not for text, so the deviation stays in the text colour.
- The block has a border of `border.width.default` in `color.line.default` and no fill.
- The deviation's sign and the triangle give the direction only. With `better: lower`, a plus and
  a triangle pointing up are a miss: the cross and the red colour say so. A `label` that says which
  way is better, such as `Target (at most)`, still helps the reader.
- Key figures next to each other in a section stand side by side while the page has room.

## Table

A table shows rows of a data set. The block names the data set, and Pagestone selects, sorts, limits
and formats its rows. It adds nothing up but an optional total row
([principle 5](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#principles)).

This data set, named `services`, with the column `checked` read as a date
([types](../concepts/data.md#types)):

```json
[
  { "service": "Web", "uptime": 99.95, "incidents": 1, "checked": "2026-12-01" },
  { "service": "Mail", "uptime": 99.5, "incidents": 4, "checked": "2026-12-01" },
  { "service": "Item 10", "uptime": 99.99, "incidents": 0, "checked": "2026-11-30" }
]
```

with this block:

```json
{
  "type": "table",
  "data": "services",
  "columns": [
    { "column": "service", "label": "Service" },
    { "column": "uptime", "label": "Uptime", "number": { "style": "percent", "digits": 2 } },
    { "column": "incidents", "label": "Incidents" },
    { "column": "checked", "label": "Checked", "date": { "style": "short" } }
  ],
  "sort": [{ "column": "uptime", "order": "descending" }],
  "limit": 10,
  "total": { "label": "Total", "columns": ["incidents"] }
}
```

prints three rows, `Item 10` first, and a total row with 5 incidents.

| Field | Required | What it is |
| --- | --- | --- |
| `data` | yes | the name of a data set of the request |
| `columns` | no | the columns to show, in order. Default: every column of the data set, under its name |
| `columns[].column` | yes | the column's name in the data set |
| `columns[].label` | no | the column's heading. Default: its name |
| `columns[].number` | no | how numbers in the column show: a [number format](formats.md#number-formats) |
| `columns[].date` | no | how dates in the column show: a [date format](formats.md#date-formats) |
| `sort` | no | the columns to sort by, the first one first; each with `order`, `ascending` (the default) or `descending` |
| `limit` | no | the most rows to show, after sorting |
| `total` | no | a last row with the sum of the rows shown, for the columns in `total.columns`, and `total.label` in the first column that is not added up |

### Where the data comes from

The request carries its data sets in `data`. Each has a name, its format, how to read it and its
content, inline or as an upload or a file under its name
([data sets in a request](../concepts/data.md#data-sets-in-a-request)). The data set declares
which columns hold numbers and dates, so the block only names them. A block that names a data set
the request does not have fails validation with `block-data-missing` at the block's path.

### Rows and columns

- A column the block names must be in the data set, by its exact name.
- A column of numbers aligns right, its heading too.
- Text, `true` and `false` show as the data holds them. An empty value shows empty.
- Each column is as wide as its heading and values print, within bounds, so a long text column
  takes more of the page than a column of small numbers. Where the columns do not fit side by side,
  text wraps between its words first, and numbers and dates stay on one line.
- A table still too wide prints in smaller text, then with its columns in several parts, one below
  the other. Where a number may break even so, it warns with `table-too-wide`
  ([wide tables](../concepts/tables.md#wide-tables)).

### Sorting

- Text sorts in the order of the report's language, and numbers inside text by their value:
  `Item 9` comes before `Item 10`.
- Numbers sort by value, dates by time, `false` before `true`.
- Empty values come last, in both orders.
- Rows with equal values keep the order of the data.

### The total row

The total row adds up the rows the table shows, after `limit`. The values are added as exact
decimals, so 0.1 and 0.2 add up to 0.3. Each column in `total.columns` must be shown and hold only
numbers or empty values. A CSV column, or numbers written as JSON strings, hold text until the data
set's `types` give the type `number`; then an empty cell is left out, unless the data set
[requires a value](../concepts/data.md#checks). A total over text fails with
the first row shown that holds text, numbered as in the data set. The sum shows in the column's number format. If every column is added up,
the row has no room for its label.

### Long tables

A table of many rows prints over many pages, with its heading on top of each page. It starts and
ends with at least three rows on a page; its total row prints with at least two rows before it. A
table prints at most 20,000 rows, and its HTML may be at most 32 MiB. Its cells and pages count
towards the report's [print budget](../concepts/limits.md). A table over a limit fails as a whole:
Pagestone never prints part of the rows as if they were all. Set `limit` to show the first rows
only. The [tables page](../concepts/tables.md#long-tables) says how a long table prints and what it
costs.

## Pivot

A pivot block prints a pivot table of a data set, as [pivotkit](https://pivotkit.eize.dev/)
shows it: rows and columns grouped by fields, values added up, with subtotals and totals. The block
takes a pivotkit view, the JSON a pivotkit report saves, and pivotkit-core computes the table. So
the numbers are the ones the reader saw in pivotkit. The view brings its own totals
([principle 5](https://github.com/eizedev/pagestone/blob/main/PRODUCT.md#principles)).

With the `services` data set of the [table](#table) above, this block:

```json
{
  "type": "pivot",
  "data": "services",
  "view": {
    "rows": ["Month"],
    "derived": [{ "name": "Month", "field": "checked", "by": "yearMonth" }],
    "values": [
      { "field": "incidents", "agg": "sum", "label": "Incidents" },
      { "field": "uptime", "agg": "average", "format": "percent100:2", "label": "Uptime" }
    ]
  },
  "labels": { "grandTotal": "All months" }
}
```

prints a row for Nov 2026 with 0 incidents and 99.99%, a row for Dec 2026 with 5 and 99.73%, and
a last row "All months" with 5 and 99.81%.

| Field | Required | What it is |
| --- | --- | --- |
| `data` | yes | the name of a data set of the request |
| `view` | yes | a [pivotkit view](https://pivotkit.eize.dev/concepts/views/): its rows, columns, values, filters, date groups and sorting |
| `labels` | no | the words the pivot writes itself: `total` (a subtotal, with `{label}` for the group's label), `grandTotal`, `blank`, `values`, `true` and `false` |

### The view

pivotkit's docs describe the view: [views](https://pivotkit.eize.dev/concepts/views/),
[values and formats](https://pivotkit.eize.dev/concepts/values/),
[dates](https://pivotkit.eize.dev/concepts/dates/) and
[filters](https://pivotkit.eize.dev/concepts/filters/). What a reader does in a report, and what
the view then holds, is in pivotkit's [behaviour reference](https://pivotkit.eize.dev/use/behaviour/).
Pagestone reads the view as pivotkit does, with the pivotkit-core release it brings. An update of
that release can change what a pivot prints, and the changelog names it. The rules:

- A view holds names only. pivotkit resolves each against the columns of the data set, without
  case, and never runs anything a view holds.
- The view passes pivotkit's own check, with pivotkit's tighter
  [limits](https://pivotkit.eize.dev/concepts/limits/) for a view from outside, such as at most 50
  filters. Before that, the report's own [limits](schemas.md#limits) hold inside the view too. A
  list holds at most 1000 items, such as the items of a filter, and an object at most 202 fields;
  a larger one fails with `maxSize`. A key has at most 64 characters,
  such as a field's name in `fieldLabels`. A field named in a value, such as in `rows`, may have up to 256
  characters, pivotkit's limit. pivotkit leaves out a part it cannot use. Pagestone prints no pivot of what is left:
  every issue pivotkit counts as an error fails the block with `block-view`. A warning prints, as
  pivotkit shows it: a filter item that matches only by case selects nothing.
- A column has the type its reader gave it. A text that looks like a date stays text, so a view
  can group a column by month only when the reader reads it as a date
  ([types](../concepts/data.md#types)).
- Dates are in the request's time zone. A view made for another time zone fails, with the issue
  `timeZoneMismatch`. A relative date filter, such as the last 30 days, counts from the time of
  printing.
- Colour scales and data bars do not print, nor does the view's chart.

### Words and locale

- Values print in pivotkit's [formats](https://pivotkit.eize.dev/concepts/values/): numbers in the
  locale of numbers, so `percent100:2` shows 99.73 as `99.73%`, and dates in the locale of dates.
- pivotkit's own text follows the locale of dates: the headings of rows and columns, such as month
  names, and the order of text items, apart from month and day names. A number in a heading or in a
  list of distinct values has the decimal mark of that locale and is not grouped: `1234,5` for
  `de-DE`, and a year stays `2024`. Where that mark is a comma, such a list has `; ` between its
  numbers: `2,5; 1000`. A text filter with `on: "label"` finds such a number as `1234,5` and `1234.5`. The view's own `formatting.locale` does not apply: the
  pivot reads like the rest of the report.
- A text field of month or day names sorts in calendar order, in every locale, when the view does
  not sort it: "Jan, Feb, Mar", not "Feb, Jan, Mar". Every item must be such a name, in English or
  German; pivotkit says [which names count](https://pivotkit.eize.dev/use/filters/#month-and-day-names).
  A sort in the view wins: `{ "field": "Month", "by": "label" }` keeps A to Z.
  A field with more than 500 spellings of such names sorts A to Z too.
- A sort with `"by": "custom"` puts its `items` first, in their order, and the rest after them by
  label. Without `items` it takes the calendar order of month and day names, which `"order": "desc"`
  reverses, and sorts any other field by label, without a warning.
- pivotkit writes a few words itself: "Grand Total", "North Total", "(blank)", and a value's name
  such as "Sum of incidents". It writes them in German for a report in German, in English for any
  other language. Give a value its name with `label` in the view, and the other words with
  `labels` in the block.

### Wide and long pivots

- A pivot prints through the table's chunks, so a long pivot prints like a [long table](#long-tables).
  A row label stands in the first row of its group, and again at the top of each chunk.
- A field on the columns can add a column for each of its values. A pivot prints at most 12
  columns of values for the items on its columns, such as 12 months. Its row labels and its
  subtotal and grand total columns do not count. The template
  [`report-landscape`](templates.md#report-landscape) and a
  [landscape section](schemas.md#landscape-sections) print up to 18.
- Each column is as wide as its text prints, and the columns of one value, such as its months,
  are equally wide. What fits on one line was measured on an A4 page in the default design, with
  four row labels, one value and totals. Four-digit values fit up to 11 columns, all 18 on
  landscape; five-digit values up to 9, 15 on landscape. A column header such as `2026-01` fits
  up to 7 columns, 12 on landscape; with more, a header may break at its hyphen, some of them
  and not others. Put a field with many values on the rows, or turn the page.
  A pivot with wider numbers prints in [smaller text](../concepts/tables.md#wide-tables), and warns
  with [`table-too-wide`](problems.md#table-too-wide) where that is not enough.
- A pivot prints at most 20,000 rows, its subtotals and totals included, as many as a table, and at
  most 20,000 cells, headers included. pivotkit counts the cells while it computes the pivot and
  before it builds the table, so a pivot that cannot print stops early
  ([limits](../concepts/limits.md)). pivotkit's own limit on its work applies too.
- A pivot over a limit fails as a whole with `block-too-large`.
- A pivot's cells count towards the report's [print budget](../concepts/limits.md), with those of
  the other blocks. A pivot that needs more cells than the budget has left fails before pivotkit
  builds its table.

## Image

A picture you send in the block, as base64: a logo, a photo or a chart you drew yourself.

```json
{
  "type": "image",
  "mediaType": "image/png",
  "content": "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNQTX79//9/AAx6BHE7f23gAAAAAElFTkSuQmCC",
  "alt": "Company logo",
  "width": 25
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `mediaType` | yes | `image/png` or `image/jpeg` |
| `content` | yes | the file as base64, without line breaks and without a `data:` prefix |
| `alt` | yes | what the picture shows, for readers who cannot see it; empty for a picture that only decorates |
| `width` | no | its width in percent of the width it has room for, 1 to 100. Without it: its own size, one pixel to one CSS pixel, at most the full width. A picture taller than a page is scaled down to fit one, in its proportions |

Pagestone checks the file before it places it:

- Its first bytes must be those of the type in `mediaType`. A file of another type is refused, so a
  page cannot pass as a picture. Pagestone reads only the file's header: a file broken after it
  prints as a broken picture, without an error.
- It may be at most 10 MiB and 25 million pixels, unless the operator or the template sets other
  limits (`limits.block.imageBytes` and `limits.block.imagePixels`), up to their
  [ceilings](configuration.md#ceilings) of 23 MiB and 100 million pixels. A picture over 16 MiB
  also needs a larger byte budget of the report (`limits.budget.totalImageBytes`).
  Pagestone reads the size from the file's header, before anything decodes the picture. A full A4 page at 300 dpi has under 9 million pixels.
- It goes into the PDF as an image with a `data:` address. Pagestone does not scale, convert or
  compress it, and never fetches a picture from an address.

Chromium decodes each picture to four bytes per pixel. The limits above hold per picture. Over the
whole report, its [print budget](../concepts/limits.md#the-print-budget) allows at most 20 images,
its image and SVG blocks together. It also allows 50 million pixels of all its pictures, and 16 MiB
of their files. The limits page has the measurement behind them.

## SVG drawing

A drawing you send in the block as SVG text, such as a floor plan or a diagram from another tool.

```json
{
  "type": "svg",
  "content": "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 120 40\"><rect width=\"120\" height=\"40\" rx=\"6\" fill=\"#2563eb\"/></svg>",
  "alt": "Blue bar",
  "width": 50
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `content` | yes | the SVG text, with a `viewBox` or a `width` and `height` |
| `alt` | yes | what the drawing shows, for readers who cannot see it; empty for a drawing that only decorates |
| `width` | no | as for an [image](#image). Without it: the size of the `viewBox`, in CSS pixels, at most the full width |

Pagestone never places your SVG in the page itself. The [SVG check](../concepts/svg.md) parses it
as XML and refuses what a drawing in a report never needs, such as a script, a link to an address
or animation. It also refuses a drawing that would cost Chromium too much to print. The error
names the reason. Its bytes and its drawing cost count against the report's
[print budget](../concepts/limits.md#the-print-budget), summed over all SVG blocks.

What drawing programs add beside the drawing is removed first: the XML declaration, comments, a
DOCTYPE that only names the SVG DTD and the `metadata` block. So are Inkscape's own elements and
attributes, such as its editor settings and path effects. A CDATA section becomes the text it
holds. The drawing may be at most 2 MiB, unless the operator or the template sets another limit
(`limits.block.svgBytes`), up to its [ceiling](configuration.md#ceilings) of 8 MiB. A drawing
over 4 MiB also needs a larger SVG budget of the report (`limits.budget.totalSvgBytes`). Without a
`viewBox`, it takes its size from its `width` and `height`.

What passes goes into the PDF as an image with a `data:` address, so even what the check missed runs
no script and loads nothing. Text that names `font-family: Inter` prints in the bundled body font;
text in another font prints in whatever font the server has
([fonts](../concepts/svg.md#fonts)). [Diagrams](#diagram) go through the same check.

## Diagram

A diagram you send as its [Mermaid](https://mermaid.js.org/) source, such as a flowchart or a
sequence. Pagestone draws it and places it as an image.

```json
{
  "type": "diagram",
  "format": "mermaid",
  "content": "flowchart LR\n  accTitle: Order flow\n  Order --> Invoice --> Payment"
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `format` | yes | how the source is written: `mermaid` |
| `content` | yes | the diagram's source, at most 50 KiB by default (`limits.diagram.sourceBytes`, [limits](../concepts/diagrams.md#limits)) |

The image's alternative text is the diagram's `accTitle`, written in the source as above. The
image takes its size from the diagram, at most the full width and the height of a page. A report
draws at most 20 diagrams, as its [print budget](../concepts/limits.md#the-print-budget) says.
What a diagram can do, how it is drawn safely, its limits and its errors are on the
[diagrams page](../concepts/diagrams.md).

## Chart

A chart of columns of a data set: lines, bars, a pie, a gauge or a heatmap. With the `services`
data set of the [table](#table):

```json
{
  "type": "chart",
  "chart": "bar",
  "data": "services",
  "category": "service",
  "series": [{ "column": "incidents", "label": "Incidents" }],
  "labels": true
}
```

prints a bar for each service, with its number of incidents on it. The
[charts page](../concepts/charts.md#fields) lists the fields of each chart type.

Each row of the data set is one category, one slice or one cell, in the order of the data. The chart
adds nothing up; a [pivot](#pivot) does. A line, a bar or a heatmap over a data set with no rows
prints its empty plot with a dash (–) in the middle, with the warning `chart-data-empty`. A pie and a gauge over one fail the render, as
they have nothing to show: a pie with `chart-shape`, a gauge with `block-value`. A field the chart
type needs and lacks fails validation with `required` at that field, and a field of another chart
type with `not`. Text in a column of values fails the render with `block-value` and names its row;
an empty value is a gap. A CSV column, or numbers written as JSON strings, need the type `number` in
the data set's [`types`](../concepts/data.md#types).

A chart is drawn at the width of its room, at 16:9: the text width of the page, 482 points on A4,
or the width of its [column](layout-blocks.md#columns). A pie or a gauge in a column is higher.
A chart is never scaled down, so its text prints at the size of the design's `font.size.chart`
in a column too. A report draws at most 20 charts, as its [print budget](../concepts/limits.md#the-print-budget) says.

## Address

```json
{ "type": "address", "label": "Bill to", "lines": ["Example Ltd", "Accounts", "1 Main Street", "London EC1A 1AA"] }
```

| Field | Required | What it is |
| --- | --- | --- |
| `lines` | yes | the lines of the address, in order, 1 to 10. An empty line between two lines leaves a gap |
| `label` | no | a word above the address, such as `Bill to` |

Each line prints as you send it. Pagestone does not order, check or complete an address. Two
addresses side by side, such as the sender's and the recipient's, go into
[columns](layout-blocks.md#columns).

## Key-value pairs

Labels with their values, one pair to a line, such as the number, date and due date of an invoice.

```json
{
  "type": "keyvalue",
  "items": [
    { "label": "Invoice", "value": "2026-0042" },
    { "label": "Date", "value": "2026-12-01", "date": { "style": "long" } },
    { "label": "Amount due", "value": "1144.97", "number": { "style": "currency", "currency": "EUR" } }
  ]
}
```

This prints `2026-0042`, `December 1, 2026` and `€1,144.97` in `en-US`.

| Field | Required | What it is |
| --- | --- | --- |
| `items` | yes | the pairs, in order, 1 to 100 |
| `items[].label` | yes | what the value is |
| `items[].value` | yes | the value: text or a number |
| `items[].number` | no | a [number format](formats.md#number-formats): text is then read as a [decimal](formats.md#exact-numbers) |
| `items[].date` | no | a [date format](formats.md#date-formats): text is then read as a date |

- Text prints as it is, and a number in the locale of numbers.
- With `date`, the text is a date such as `2026-12-31`, or a date and time such as
  `2026-12-31T14:30`. A time with an offset or `Z` shows in the report's time zone.
- A pair has a number format or a date format, not both.
- Each pair counts two cells of the [print budget](../concepts/limits.md).

## Line items

The lines of an invoice. Each line has a quantity and a unit price. Pagestone computes each line's
amount, the net total, the tax of each rate and the total.

```json
{
  "type": "lineitems",
  "currency": "EUR",
  "labels": {
    "description": "Description",
    "quantity": "Quantity",
    "unitPrice": "Unit price",
    "taxRate": "VAT",
    "amount": "Amount",
    "net": "Net",
    "tax": "VAT {rate} on {net}",
    "total": "Total"
  },
  "items": [
    { "description": "Consulting", "quantity": "8", "unit": "h", "unitPrice": "120.00", "taxRate": "19" },
    { "description": "Book", "quantity": 3, "unitPrice": "0.335", "taxRate": "7" }
  ]
}
```

In `en-US`, this prints the lines with the amounts `€960.00` and `€1.01`, then `Net` `€961.01`,
`VAT 7% on €1.01` `€0.07`, `VAT 19% on €960.00` `€182.40` and `Total` `€1,143.48`.

| Field | Required | What it is |
| --- | --- | --- |
| `currency` | yes | the ISO 4217 code of every amount, such as `EUR` |
| `items` | yes | the lines, in order, 1 to 1000 |
| `items[].description` | yes | what was supplied |
| `items[].quantity` | yes | how many, as a [decimal](formats.md#exact-numbers); below zero for a credit |
| `items[].unit` | no | the unit, such as `h`, printed after the quantity |
| `items[].unitPrice` | yes | the price of one unit, without tax |
| `items[].taxRate` | no | the tax rate in percent, from 0 to 100, such as `19` or `"7.7"`. Without it, the line is not taxed |
| `labels` | yes | the words the block prints: the headings `description`, `quantity`, `unitPrice` and `amount`, and the label `total`. With a taxed line, also the heading `taxRate` and the labels `net` and `tax` |

The label `tax` prints once for each rate. Two placeholders in it stand for the numbers of that rate:

- `{rate}` is the rate. With more than one rate, the label must hold it.
- `{net}` is the net amount the rate applies to. It is optional. A line without a tax rate counts in
  the net total, but in no rate's `{net}`.

How the amounts are computed:

- A line's amount is its quantity times its unit price, rounded to the currency's digits, such as
  2 for `EUR` and 0 for `JPY`. A half rounds away from zero.
- The net total adds the rounded amounts of the lines.
- The tax of a rate is that rate of the net amount of its lines, rounded the same way. `19` and
  `19.0` are one rate. The rates print from the lowest to the highest.
- The total adds the net total and the taxes.

So every printed amount adds up, digit for digit, to the amounts printed under it. This is how
EN 16931, the European standard for e-invoices, computes VAT: once per rate, over its lines. A unit
price keeps all its digits, such as `€0.0125`. Pagestone computes with decimals throughout,
never with floating point. Without a taxed line, the block prints only the total, and no tax column.

The block makes a designed invoice, not an e-invoice such as ZUGFeRD or XRechnung; a
[recipe](../recipes/e-invoice.md) makes one from it. A long invoice
prints like a [long table](#long-tables), its sums after the last line. Its cells count towards the
[print budget](../concepts/limits.md): the heading, the lines and the sums, times the columns.

## Errors

A block that passed the schema can still fail when it is rendered. The error names the field of the
block as a [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901), such as `/columns/1/column`. It
never repeats a value from the data, and by default no column name and no data set name, since all
of them can be customer data. The operator's setting `render.namesInProblems` adds the names
([names in problems](problems.md#names-in-problems)).

Its code starts with `block-`; the [problems](problems.md#blocks-charts-text-and-diagrams) page
lists each with what it means and what to do.

A block can also take the whole report over its print budget. The report then fails with
`report-too-large` at that block's path ([limits](../concepts/limits.md#a-report-over-its-budget)).

A `block-view` error names the first issue's place in the request, such as
`/report/sections/0/blocks/2/view/filters/0`. It lists every issue with pivotkit's code and its
place in the request in `issues`, without pivotkit's message, which names columns of the data;
with `render.namesInProblems`, the message names the fields the issues are about. The
[command line](cli.md#errors) prints each issue on a line of its own. pivotkit's
[issue codes](https://pivotkit.eize.dev/concepts/views/#issues-for-developers) say what each means.

A text block fails with the codes on the [text page](../concepts/text.md#limits). A diagram fails
with the codes on the [diagrams page](../concepts/diagrams.md#limits). A chart over a limit of its
own fails with the codes on the [charts page](../concepts/charts.md#limits).

## Blocks in a template

The engine renders each block on its own into a fragment of HTML, and a
[template](../concepts/templates.md) places the fragments on the page. The fragment is safe
by construction: every value from a request passes one escaping helper, and text passes the
sanitiser. A template places it as a value, never as template source, and does not escape it again.
The fragments use classes that start with `ps-`, and a stylesheet that comes with the engine styles
them with the [design tokens](../concepts/design-tokens.md); a template places it with the rest of
its `stylesheet`.
