---
title: Wide and long tables
description: How a table prints that is wider than its page - in smaller text, then in several parts - with the warnings it gives, and how a table of many rows prints over many pages, with what it costs.
---

# Wide and long tables

The [blocks page](../reference/blocks.md#table) has the fields of a table. This page says what
happens to a table that does not fit its page, in width or in height.

## Wide tables

A number or a date that breaks across two lines reads like two values. So a table whose columns are
too narrow for their numbers and dates changes until they fit, in this order:

1. **Smaller text.** The whole table prints in smaller text, in up to four steps from the design's
   `font.size.body`, 9.5 pt by default, down to 7.5 pt. This gives no warning. A design whose body
   is 7.5 pt or smaller keeps its size.
2. **Parts.** Where 7.5 pt is still too wide, the columns print in several parts, one below the
   other. Each part repeats the first column, all rows and the total row. All parts have the same
   text size: the largest that needs no more parts. The table warns with
   [`table-split`](../reference/problems.md#table-split).

A number still breaks where it is too long for the page beside the first column. It also breaks
where the parts would take the report over a [limit](limits.md#the-print-budget). Pagestone then
prints the report once more without parts: a table that would print in parts prints whole, in 7.5
pt. Both cases warn with [`table-too-wide`](../reference/problems.md#table-too-wide). Where a limit
is the reason, the message names it. An operator can raise every such limit but the one of the
template's HTML, which is fixed. A check, such as `pagestone validate` or `/v1/validate`, prints
nothing, so it does not know the pages. For a table whose parts only the print finds to be over the
pages, it warns with `table-split`, and the render with `table-too-wide`.

On an A4 page in the default design, a column of short names, such as `Bluewater`, prints like this
beside amounts such as `£1,450,000.50`:

| Amounts beside the names | Portrait | Landscape |
| --- | --- | --- |
| 5 | body size | body size |
| 6 | smaller text | body size |
| 8 | 2 parts | body size |
| 12 | 2 parts | 2 parts |

The example [`wide-tables`](../getting-started/examples.md) shows both steps, and the same
table in a landscape section.

- Put the column that names a row first: it stands in every part.
- The repeated column and the rows of each part count towards the print budget. A report that they
  take over its cells, its text, its pages or the bytes of its HTML prints once more without them,
  within the same [time limit](../reference/rest-api.md#the-time-limit).
- Longer names need more room, so their table splits earlier.
- The total row has its label in each part. In a part whose columns are all added up, it takes the
  place of the first column's sum, which stands in another part.
- Only numbers and dates start these steps. A word that is too long for its column breaks, and the
  text keeps its size. A column with very long words, such as a checksum, gets narrower before a
  number would break.
- In a [column](../reference/layout-blocks.md#columns) of a columns block, the table fits itself to
  the width of that column.
- A pivot and line items print in smaller text, but never in parts. Where 7.5 pt is not enough, they
  warn with `table-too-wide`.
- A template of your own takes these steps only when it names its [`page`](template-layout.md#writing-the-liquid). Without it,
  Pagestone does not know how wide the page is.

To print all columns side by side, print the section on
[landscape pages](../reference/schemas.md#landscape-sections) with `"orientation": "landscape"`, or
the whole report with the template
[`report-landscape`](../reference/templates.md#report-landscape). Fewer digits in the
[number format](../reference/formats.md#number-formats) help too.

## Long tables

Chromium lays out a table as a whole, and one of 50,000 rows does not print at all. So Pagestone
prints the rows in chunks of 1,000, each a table with the same column widths and heading. Where a
chunk starts in the middle of a page, the heading shows there again, with at least three rows.

| Rows | Pages | Time to print | Memory of Chromium, at its peak |
| --- | --- | --- | --- |
| 10,000 | about 230 | under a second | about 0.8 GB |
| 50,000 | about 1,140 | about 4 seconds | about 3.6 GB |
| 100,000 | about 2,280 | about 8 seconds | about 4.5 GB |

Measured with five short columns on a laptop, with the limits below raised; your server's numbers
differ. The report's [print budget](limits.md#the-print-budget) limits the cells and the pages of all
its blocks together. A table of five columns reaches the default limit of 100 pages before the one
of 20,000 cells.
