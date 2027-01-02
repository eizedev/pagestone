---
title: Layout blocks
description: The blocks that lay out the page - columns, page break and cover - with an example of each and how they print.
---

# Layout blocks

These blocks place other blocks on the page, or start a new one. They stand in a section, like the
blocks on the [blocks page](blocks.md), but not in a column.

| `type` | What it does |
| --- | --- |
| [`columns`](#columns) | places blocks side by side |
| [`pagebreak`](#page-break) | ends the page |
| [`cover`](#cover) | prints a cover on a page of its own |

## Columns

Columns side by side, each with blocks of its own: the sender's and the recipient's address of an
invoice, or a key figure beside a short text.

```json
{
  "type": "columns",
  "columns": [
    { "width": 2, "blocks": [{ "type": "address", "label": "Bill to", "lines": ["Example Ltd", "1 Main Street"] }] },
    { "blocks": [{ "type": "keyvalue", "items": [{ "label": "Invoice", "value": "2026-0042" }] }] }
  ]
}
```

The address takes two thirds of the width, the invoice number one third.

| Field | Required | What it is |
| --- | --- | --- |
| `columns` | yes | the columns, from left to right, 2 to 4 |
| `columns[].blocks` | yes | the blocks of the column, from top to bottom: any block of the [blocks page](blocks.md) but `columns`, `pagebreak` and `cover` |
| `columns[].width` | no | the column's share of the width, 1 to 12, against the other columns' shares. Default 1, so columns without a width are equally wide |

- A block in a column prints as it does in a section, in the column's width. A chart is drawn at
  that width and keeps the size of its text. A pie is up to as high as wide there, and a gauge
  three quarters as high. A pie in a narrow column labels its slices as the
  [pie](../concepts/charts.md#pie) section says.
- When a block does not fit its column, the columns [stack](#when-columns-stack).
- A column longer than the page goes on over the next pages, its table headings repeated.
- The blocks in the columns count towards the report's
  [print budget](../concepts/limits.md), like any other block.
- An error in a block of a column names its place through the column, such as
  `/sections/0/blocks/2/columns/1/blocks/0/data`.

### When columns stack

When a block does not fit its column, the columns stack: each prints at the full width, one below
the other, and the render warns with
[`columns-stacked`](problems.md#columns-stacked) at the block that did not fit. Its message says
how many columns, or whether a [landscape page](schemas.md#landscape-sections), would fit. A block needs a column at least as wide
as this table says:

| Block | Narrowest column |
| --- | --- |
| line, bar or heatmap chart | 180 points |
| pie or gauge chart | 120 points |
| table | 45 points per column it shows |
| any other block | any width |

A chart also needs room for what it shows:

- a line or bar chart its legend, with the plot at least a third as high as the chart
- a pie every name and figure uncut
- a gauge its value between the arc's ends

On A4 a half column is 234 points wide and a third 151 points. A pie or a gauge fits a third, a bar
chart a half, and a table of six columns does not fit a half. A table that fits its column by this
rule, but not with its numbers, prints as a [wide table](../concepts/tables.md#wide-tables) there:
in smaller text, or in parts. So in a half column, a table with names and four amounts such as
`£1,450,000.50` prints in two parts. With five amounts the columns stack, and it prints whole. To
print the first one whole too, place it outside the `columns` block.

## Page break

```json
{ "type": "pagebreak" }
```

The next block starts on a new page, even with half a page left: put one at the end of a chapter,
and the next one starts the page. A page break has no fields besides `type`, and works in every
template, in a section or between sections.

To start every section on a new page, set the report's `newPagePerSection` to `true` instead of a
page break per section ([report](schemas.md#the-report)). A section that ends with a page break or a
cover gets no second one, so no page stays empty.

## Cover

A cover page: a logo, a title, a subtitle and details such as the date and who the report is for.

```json
{
  "type": "cover",
  "logo": {
    "mediaType": "image/png",
    "content": "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAD0lEQVR4nGNQTX79//9/AAx6BHE7f23gAAAAAElFTkSuQmCC",
    "alt": "Example Ltd"
  },
  "title": "Service report",
  "subtitle": "December 2026",
  "details": [
    { "label": "Prepared for", "value": "Example Ltd" },
    { "label": "Date", "value": "2026-12-31", "date": { "style": "long" } }
  ]
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `title` | yes | the title on the cover |
| `subtitle` | no | a line under the title |
| `details` | no | labels with their values at the foot of the cover, up to 100, as the pairs of a [key-value block](blocks.md#key-value-pairs) |
| `logo` | no | a picture above the title: `mediaType`, `content` and `alt` as in an [image block](blocks.md#image), without `width`. It can also be an SVG, with the `mediaType` `image/svg+xml` and the file as base64. Without it, the cover shows the template's logo, if there is one |

- The cover stands on a page of its own: the title at the top, the details at the foot. The next
  block starts on a new page. Details that do not fit go on over the next page.
- The cover's page is the CSS page `ps-cover`. A template can give it margins, a header and a
  footer of its own with `@page ps-cover`. The built-in templates print neither header nor page
  number on it.
- In the built-in templates, a cover at the start of a section takes the place of the report's
  title and the section's title. They do not print before it, so the cover is the first page.
  The report's title stays the title of the PDF.
- Each detail counts two cells of the [print budget](../concepts/limits.md), as a pair does.
- The logo is the cover's own, else the one of the
  [template](../concepts/templates.md#the-order-of-the-look), else none: a cover without either looks as it would without the field. It passes the checks of an
  image block, an SVG those of an [SVG drawing](blocks.md#svg-drawing). It counts as one image of the
  print budget, with its pixels and its bytes, or an SVG with its drawing cost and its bytes.
- The logo keeps its proportions within 60 mm of width and 18 mm of height, the
  [design tokens](../concepts/design-tokens.md) `logo.width` and `logo.height`. A smaller PNG or JPEG
  prints in its own size; an SVG always fills this frame. A template can place the logo with the
  class `ps-cover-logo`.
- Convert the text of an SVG logo to paths, unless it is in a [font that
  Pagestone embeds](../concepts/svg.md#fonts): any other looks different on each machine.
