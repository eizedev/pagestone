---
title: Limits
description: The print budget of a report - printed cells, text elements and bytes, pages, images, their pixels and bytes, diagrams, charts, chart values, drawing cost and SVG bytes over the whole report - with the reason for each default, the error a report over it fails with, the limits of each block, the size of a request, and how the settings set them.
---

# Limits

Pagestone bounds what one report prints, so that one job fits the memory an operator gives it. A
report that is too large fails before Chromium prints it, with an error that says which limit it
is over. Pagestone never cuts a report short and prints the rest as if it were all of it.

There are two layers:

- The **print budget** counts over the whole report, across all its blocks.
- The **limits of each block** and of each step, such as reading data or rendering a template, are
  a second guard. Each is on the page of its topic ([below](#other-limits)).

## The print budget

| Setting | Default | What it counts |
| --- | --- | --- |
| `printedCells` | 20,000 | the cells of every table, pivot and line items block and of the tables in text blocks, with their header and total rows; two cells for each key-value pair and each cover detail |
| `totalTextElements` | 20,000 | the HTML elements of all text blocks of the report |
| `totalTextBytes` | 2,097,152 | the UTF-8 bytes (2 MiB) of the sanitised HTML of all text blocks of the report |
| `totalOtherTextBytes` | 2,097,152 | the UTF-8 bytes (2 MiB) of the text all other blocks print: tables, pivots, line items, key-value pairs, addresses, headings, key figures and covers |
| `pages` | 100 | the pages of the PDF |
| `images` | 20 | the image and SVG blocks of the report, and each cover's logo |
| `totalImagePixels` | 50,000,000 | the pixels of all PNG and JPEG images of the report, width times height of each |
| `totalImageBytes` | 16,777,216 | the bytes (16 MiB) of all PNG and JPEG images of the report, each image's file |
| `diagrams` | 20 | the diagram blocks of the report |
| `charts` | 20 | the chart blocks of the report |
| `chartValues` | 10,000 | the values all charts of the report draw: series times categories, heatmap cells, pie slices, a gauge's one value |
| `drawingCost` | 100,000 | the [drawing cost](svg.md#drawing-cost) of all SVG blocks and SVG logos of the report |
| `totalSvgBytes` | 4,194,304 | the UTF-8 bytes of all SVG blocks, SVG logos and drawn diagrams of the report, 4 MiB |

- **Printed cells.** Chromium's memory grows with the cells of the whole report, not of the largest
  table. Ten tables of 5,000 cells cost about as much as one of 50,000. So the cells of all blocks
  add up, including the blocks in a column. A table's cells are its rows times its columns, with the
  header and the total row. In a table that prints [in parts](tables.md#wide-tables), the first
  column counts in each part. A pivot's are the rows times the columns of its grid, headers
  included. A cell of a text block's table that spans several columns or rows counts each of them,
  as its `colspan` and `rowspan` say, even where the table has fewer rows. A line items block's
  cells are its heading, lines and sums, times its columns.
- **Text elements.** Each text block counts the elements of its HTML, such as each paragraph, list
  item, link and bold word. They are counted in the block's HTML, after any Markdown conversion and
  before sanitising, so an element the sanitiser then removes counts too. Laying out text costs
  Chromium memory by its elements for short paragraphs, so the limit counts elements; long
  paragraphs count by their bytes (below). The cells of a text block's tables count as printed cells
  instead, and the rows that hold them count nowhere, so a text table keeps its reach of 20,000
  cells. The table itself, its body and what a cell holds, such as a bold word, count as text
  elements, and so does a row without cells. A `col` or a `colgroup` counts as many
  elements as it spans columns. A text block holds far more elements within its
  [own limits](text.md#limits) than the report may, and fails at the block that goes over.
- **Text bytes.** Long paragraphs have few elements, but Chromium's memory still grows with their
  bytes. So each text block also counts the bytes of its sanitised HTML, the text Chromium lays
  out. A block may hold up to 1 MiB of HTML, so two such blocks reach the default.
  In a report with [named values](values.md#limits-and-errors), an address that was dropped counts too,
  and a block counts at least the bytes it had with its placeholders.
- **Text outside text blocks.** A cell counts as one printed cell, however long its text is. So the
  text of every other block adds up too, the blocks in a column and the text that
  a table repeats in its parts included. It is counted as it stands in the HTML, without the
  markup: `&` takes 5 bytes there, as `&amp;`. The text in charts, diagrams and drawings does not
  count here; they have limits of their own. In the default design, 100 pages held at most 0.5 MiB
  of such text, so a report meets the page limit first. Larger pages or smaller type hold more. An
  operator who raises the pages may need
  to raise this limit too ([measured](../reference/operations.md#the-print-budget)).
- **Pivots.** pivotkit's own limits on the groups it builds, the cells it aggregates and the cells
  of its table follow from the cells the budget has left. pivotkit aggregates a cell for every row
  and column group the rows pair, at each level of subtotal, so that limit is the printable pairs
  times those levels. So a pivot past the budget stops while pivotkit computes it, or before it
  builds its table. A view that collapses groups counts as if it showed them all.
- **Pages.** Pagestone knows the pages of a report exactly only once Chromium has laid it out, and
  laying them out takes the memory the limit protects. So the rows of tables and pivots count
  first. Each row that prints text is at least one line high, in the size the table's text prints in,
  with its padding. So the rows together fill at least so many pages of the template's page. A report
  whose rows alone fill more than the limit fails at the table that took it over, before Chromium
  is touched. Rows without text, a total row and rows in a `columns` block do not count, nor does
  anything else of the report, so the count never says more than the report prints. A report
  under it is checked again while printing: Chromium prints at most one page past the limit, and
  the job fails.
- **Tables in parts.** A [wide table](tables.md#wide-tables) may print in parts, which repeat cells
  and rows. When a report with such parts goes over its cells, its text, its pages or the bytes of
  its HTML, Pagestone renders it once more without parts. Both attempts share the job's time limit.
  So one request does at most twice the work.
- **Images, diagrams and charts.** These limits count the blocks that place an image or draw a
  diagram or a chart: `image` and `svg` count as images, `diagram` as a diagram and `chart` as a
  chart. Blocks in a column of a `columns` block count too. A cover with a logo, its own or the
  template's, counts as one image too. Each block type names in one place what it counts, so a new
  type cannot leave the budget out, and the blocks are counted before the first one renders.
- **Image pixels.** Each `image` block and each cover's logo counts its pixels, read from its file's
  header before anything decodes it. Unlike the count of images, they are counted as each block
  renders, since only the file says them; Chromium is still not touched. 50 million pixels are two
  images at the [limit of one image](../reference/blocks.md#image). An SVG drawing or logo has no pixels: it
  counts as an image, with its drawing cost and its bytes.
- **Image bytes.** The document carries each picture as text, and Node.js and Chromium hold that
  text several times on its way to the print. So the bytes cost memory of their own, which the
  pixels do not bound: a small picture that does not compress has few pixels and many bytes. Each
  `image` block and each cover's logo counts the bytes of its file as it renders. 16 MiB hold one
  picture at the [limit of one image](../reference/blocks.md#image) of 10 MiB. The bytes of SVG
  drawings count against `totalSvgBytes` instead. A render at 16 MiB takes more memory than one at
  the other defaults, so the server sizes its slots for this setting: raising it gives fewer
  renders at once ([capacity](../reference/operations.md#capacity)).
- **Drawing cost.** A drawing's cost to print does not follow from its size: a few kilobytes of
  reused, filtered elements can take Chromium more memory than a page of tables. The SVG check
  weighs each drawing in units of one plain element drawn once, more for each filter, mask or
  pattern, as [its page](svg.md#drawing-cost) explains. One drawing may cost at most 50,000; the
  budget sums the costs of all SVG blocks, each counted once the check has weighed it. A drawing
  at 50,000 took Chromium about 0.2 GB to print on a laptop, so two such fit the memory of a job.
- **SVG bytes.** The check of a drawing runs in Node.js and holds up every other job of the server
  while it runs. Its time grows with the drawing's bytes, not with its cost: on a laptop, the
  slowest drawings measured took about 0.7 seconds per MiB, some at a cost of only 1,600. So the
  bytes of these drawings add up, each counted before its check: every SVG block, and the SVG
  Mermaid draws for every diagram, which runs through the same check. 4 MiB are two drawings at the
  [limit of one](../reference/blocks.md#svg-drawing) and take about 3 seconds. At the default,
  one drawing at the limit of one, 2 MiB, always fits this budget; a limit of one raised past
  4 MiB needs this budget raised with it. The counts of images and diagrams bound how many
  drawings a report has. A diagram block placed twice by code is drawn and checked once, so its
  bytes count once.
- **Chart values.** ECharts lays out a chart in one step that no timeout can stop. The chart's
  profile of the SVG check then reads its SVG in Node.js, holding up the server's other jobs and its
  health check too. Both take time that grows with the values the chart draws. So the values of all
  charts add up, each chart counted after its [own limits](charts.md#limits) and before ECharts
  draws it. The default allows about one chart at its own limit of 10,000 values, or the same
  values spread over several ([measured](../reference/operations.md#the-print-budget)). 10,000 values are also
  far more than a page shows readably.

## Where the defaults come from

The defaults come from measurements of what a report costs the server: memory and time for each
limit. [What the limits cost](../reference/operations.md#limit-costs) has the numbers.

## A report over its budget

Pagestone checks the budget while it renders the blocks, before the template runs and before
Chromium is touched. The pages are checked then from the rows of tables, and again while
printing. A report over a limit fails with
`report-too-large`:

```json
{
  "code": "report-too-large",
  "message": "The report has at least 20008 printed cells, more than its limit of 20000 (limits.budget.printedCells).",
  "hint": "Print less, such as fewer rows with a table's `limit`, split the report, or ask the operator to raise limits.budget.printedCells.",
  "path": "/report/sections/1/blocks/3",
  "budget": { "setting": "printedCells", "limit": 20000, "counted": 20008 }
}
```

| Field | What it is |
| --- | --- |
| `budget.setting` | the setting an operator raises |
| `budget.limit` | its value |
| `budget.counted` | what was counted when the count went over: at least this many, since counting stops at the first block or page over the limit |
| `path` | the block that took the report over the limit; none for pages counted while printing |

Print less of the data, such as with a table's `limit`, or split the report into several. The hint
names the setting to raise, and says so when the setting is [at its ceiling](../reference/problems.md#a-limit-and-who-raises-it)
and cannot be raised.

## The limits of each block

Each block has limits of its own as well. They are set to fit the budget: by default, no single
block prints more cells than the whole report may. A text block can hold more elements than the
budget allows, and fails on it. An operator who raises the budget may need to raise these too.

| Limit | Default | Why |
| --- | --- | --- |
| Rows of a table | 20,000 | about as many as a table of one column can print within `printedCells`; its header takes one cell more |
| Rows of a pivot | 20,000 | as for a table, subtotals and totals included |
| Cells of a pivot | 20,000 | as many as `printedCells`, counted by pivotkit before it builds the table |
| Columns of values of a pivot | 12 | a field on the columns can add hundreds; total columns do not count. It bounds what a pivot prints: on an A4 page, five-digit numbers stay on one line only up to 9 columns, 15 on landscape ([wide pivots](../reference/blocks.md#wide-and-long-pivots)). The template [`report-landscape`](../reference/templates.md#report-landscape) raises it to 18, unless the operator set it |
| Table cells of a text block | 20,000 | as many as `printedCells`, in Markdown and in HTML |
| HTML of a block | 32 MiB | the page carries every block |

The [blocks page](../reference/blocks.md) and the [text page](text.md#limits) say more about each.

## The size of a request

A request may have at most 64 MiB by default. A larger one is refused before it is parsed, so a wrong file,
such as a large log, costs no memory. The command line holds a request file to the same bound
([command line](../reference/cli.md)). The data sets inline in a request may hold 32 MiB together
by default, the setting `limits.data.totalBytes` ([data](data.md#limits)). At the defaults, twice that leaves room for the report, which for a
hundred pages is well under 1 MiB. The two are settings of their own: raising the size of a request
does not raise `limits.data.totalBytes`. Raising that does not raise the size of a request, which
inline data sets also count against, so an operator raises both for larger inline data.

## Setting the limits

The limits are the operator's. A request cannot change them. The settings set the size of a
request, the time of a render and the print budget. They also set the limits of each block, data
set, text block, diagram and chart. They go in a configuration file or in environment variables.
The command line and the [REST server](../reference/rest-api.md) read the same ones. The
[configuration](../reference/configuration.md) lists each with its key, its environment variable
and its default. A budget limit must be a whole number of at least 0, and a limit of 0 forbids
what it counts. Every other limit must be a whole number of at least 1. Each setting stops at its
measured [ceiling](../reference/configuration.md#ceilings).

A template can raise the columns of a pivot for its page
([templates](template-layout.md#writing-the-liquid)); a block limit the operator sets wins over it.

## Other limits

Each step has limits on the page of its topic, with a link to what raising them costs:

- [data](data.md#limits): size, rows, columns and cells of each data set and of all of them
- [text](text.md#limits): source, HTML, table cells and nesting of each text block
- [charts](charts.md#limits) and [diagrams](diagrams.md#limits): each chart and diagram
- [SVG check](svg.md#bounds): nesting, elements and drawing cost of each SVG, which are fixed
- [templates](templates.md#limits): time, memory and output of the template's worker
- [schemas](../reference/schemas.md#limits): the nesting, values and lists of each document of a request
