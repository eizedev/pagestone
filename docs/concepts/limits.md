---
title: Limits
description: The print budget of a report - printed cells, text elements and bytes, pages, images, their pixels and bytes, diagrams, charts, chart values, drawing cost and SVG bytes over the whole report - with the reason and source of each default, the error a report over it fails with, the limits of each block, the size of a request, and how the settings set them.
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
| `pages` | 100 | the pages of the PDF |
| `images` | 20 | the image and SVG blocks of the report, and each cover's logo |
| `totalImagePixels` | 50,000,000 | the pixels of all PNG and JPEG images of the report, width times height of each |
| `totalImageBytes` | 16,777,216 | the bytes (16 MiB) of all PNG and JPEG images of the report, each image's file |
| `diagrams` | 20 | the diagram blocks of the report |
| `charts` | 20 | the chart blocks of the report |
| `chartValues` | 10,000 | the values all charts of the report draw: series times categories, heatmap cells, pie slices, a gauge's one value |
| `drawingCost` | 100,000 | the [drawing cost](svg.md#drawing-cost) of all SVG blocks of the report |
| `totalSvgBytes` | 4,194,304 | the UTF-8 bytes of all SVG blocks and drawn diagrams of the report, 4 MiB |

- **Printed cells.** Chromium's memory grows with the cells of the whole report, not of the largest
  table. Ten tables of 5,000 cells cost about as much as one of 50,000. So the cells of all blocks
  add up, including the blocks in a column. A table's cells are its rows times its columns, with the
  header and the total row. A pivot's are the rows times the columns of its grid, headers included.
  A cell of a text block's table that spans several columns or rows counts each of them, as its
  `colspan` and `rowspan` say, even where the table has fewer rows. A line items block's cells are
  its heading, lines and sums, times its columns.
- **Text elements.** Each text block counts the elements of its HTML, such as each paragraph, list
  item, link and bold word. They are counted in the block's HTML, after any Markdown conversion and
  before sanitising, so an element the sanitiser then removes counts too. Laying out text costs
  Chromium memory by its elements for short paragraphs, so the limit counts elements; long
  paragraphs count by their bytes (below). The cells of a text block's tables count as printed cells
  instead, and the rows that hold them count nowhere, so a text table keeps its reach of 20,000
  cells. The table itself, its body and what a cell holds, such as a bold word, count as text
  elements, and so does a row without cells. A text block holds far more elements within its
  [own limits](text.md#limits) than the report may, and fails at the block that goes over.
- **Text bytes.** Long paragraphs have few elements, but Chromium's memory still grows with their
  bytes. So each text block also counts the bytes of its sanitised HTML, the text Chromium lays
  out. A block may hold up to 1 MiB of HTML, so two such blocks reach the default.
- **Pivots.** pivotkit's own limits on the groups it builds, the cells it aggregates and the cells
  of its table follow from the cells the budget has left. pivotkit aggregates a cell for every row
  and column group the rows pair, at each level of subtotal, so that limit is the printable pairs
  times those levels. So a pivot past the budget stops while pivotkit computes it, or before it
  builds its table. A view that collapses groups counts as if it showed them all.
- **Pages.** Pagestone knows the pages of a report exactly only once Chromium has laid it out, and
  laying them out takes the memory the limit protects. So the rows of tables and pivots count
  first. Each row that prints text is at least one line of the design's body text high, with its
  padding. So the rows together fill at least so many pages of the template's page. A report
  whose rows alone fill more than the limit fails at the table that took it over, before Chromium
  is touched. Rows without text, a total row and rows in a `columns` block do not count, nor does
  anything else of the report, so the count never says more than the report prints. A report
  under it is checked again while printing: Chromium prints at most one page past the limit, and
  the job fails.
- **Images, diagrams and charts.** These limits count the blocks that place an image or draw a
  diagram or a chart: `image` and `svg` count as images, `diagram` as a diagram and `chart` as a
  chart. Blocks in a column of a `columns` block count too. A cover with a logo, its own or the
  operator's, counts as one image too. Each block type names in one place what it counts, so a new
  type cannot leave the budget out, and the blocks are counted before the first one renders.
- **Image pixels.** Each `image` block and each cover's logo counts its pixels, read from its file's
  header before anything decodes it. Unlike the count of images, they are counted as each block
  renders, since only the file says them; Chromium is still not touched. 50 million pixels are two
  images at the [limit of one image](../reference/blocks.md#image). An SVG drawing has no pixels: it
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
  draws it. The [capacity measurement](../reference/operations.md#capacity) renders a report of one
  heatmap at the limit of one chart, 10,000 cells. It took about 4 seconds in all on 1 CPU and 2
  seconds on 2 CPUs, the print in Chromium included. Meanwhile the server answered `/healthz` after
  up to 3 seconds on 1 CPU and 1.3 seconds on 2 CPUs. It added about 230 MiB to the server's memory,
  less than the 420 MiB of a render at the budget's defaults. On a laptop, drawing and checking the
  heatmap alone took 0.4 seconds; how the runner's longer wait divides between drawing, the data and
  Chromium on the same CPU is not measured. The labels of the heatmap print only where every one
  fits, so none were drawn. With every label drawn, at 1,200 points wide, the laptop took 0.9
  seconds for 3 MiB of SVG instead of 1 MiB. So the budget allows about one such chart, or the same
  values spread over several. 10,000 values are also far more than a page shows readably.

## Where the defaults come from

The defaults come from a measurement in a container: Linux with cgroup v2 and Docker, on arm64,
with Node.js 24. It took the peak memory the container's cgroup recorded. Every number is
approximate, and your server's numbers differ. The default of 20 images is not measured yet. What the
defaults of image pixels and bytes cost was measured later, on GitHub's runners, and the elements
of text on a laptop (below).

| Measured | About |
| --- | --- |
| a container with nothing to print | 300 MiB |
| each printed cell, in Chromium's renderer | 21 KB |
| each printed page, in Chromium's renderer | 4.3 MiB |
| 20 charts | 50 to 90 MiB |
| 20 Mermaid diagrams | 185 MiB |

The target is one job in a slot of 512 MiB, on top of what the container takes with nothing to
print:

- At 25,000 cells and 120 pages, the renderer took about 585 MiB, more than the slot. Estimated from
  the measurements, 20,000 cells and 100 pages take it about 450 MiB.
- At 25,000 cells, a table of five columns laid out 132 pages, and one of ten columns 120. So at
  the cell limit, a table of five columns would print about 106 pages, and fails on the page limit
  first. The two limits measure much the same memory, seen two ways, so their costs do not add up.
- A table of 20,000 rows of one column, within the cell limit, laid out 527 pages before the page
  limit refused it. Counted from its rows, it fills at least 486, and fails before Chromium.
- When a job ran out of memory under plain Docker, only Chromium's renderer was ended. Kubernetes
  may behave differently ([#33](https://github.com/eizedev/pagestone/issues/33)).

For an image, the count alone does not bound the memory. Chromium decodes each image to four bytes
per pixel, which the pixel budget bounds. The [capacity
measurement](../reference/operations.md#capacity) renders two kinds of PNG pictures, each scenario
in a fresh container. Pictures of 25 million pixels each are at the limit of one image. Pictures of
noise of about 2 MiB each do not compress and have few pixels, so mainly their bytes cost memory.
The table gives the medians of three runs: how much the container's memory grew, and the time. After
one small render it held about 220 MiB with 1 CPU and 240 MiB with 2 CPUs:

| Pictures | 1 CPU, 1 GiB: growth, time | 2 CPUs, 2 GiB: growth, time |
| --- | --- | --- |
| 1 of 25 million pixels | about 360 MiB, 0.5 s | about 370 MiB, 0.4 s |
| 2 of 25 million pixels, the default of 50 million | about 385 MiB, 1.1 s | about 395 MiB, 0.8 s |
| 4 of 25 million pixels, the budget raised, as a job | about 405 MiB, 2.0 s | about 420 MiB, 1.5 s |
| 4 of 2 MiB, 8 MiB in all | about 380 MiB, 2.2 s | about 365 MiB, 1.7 s |
| 8 of 2 MiB, the default of 16 MiB | about 630 MiB, 4.3 s | about 630 MiB, 3.2 s |
| 16 of 2 MiB, the budget raised, as a job | killed out of memory in each run | about 1085 MiB, 7.3 s |

So the pixels cost little past the first picture, as if Chromium did not keep the decoded pictures:
the default of 50 million pixels stays within the slot, and so do 100 million. The bytes cost about
30 MiB of memory for each MiB past 8 MiB. At the default of 16 MiB a job takes about 630 MiB, more
than the slot of 512 MiB, but one such job fits a container of 1 GiB. At 32 MiB the kernel ended a
process of the render in 1 GiB, and the server went on. So the server counts each slot with the
memory of the pictures this setting allows
([capacity](../reference/operations.md#capacity)). The document also carries the SVG
drawings: up to the 4 MiB of `totalSvgBytes`, plus the font subsets the check embeds, about 80 to
210 KB per drawing. The limits are not added up.

For text, the pages bound printing but not laying out: Chromium lays out the whole document before
it knows the pages. A measurement on the same laptop took the peak of all Chromium processes, at
about 280 MiB before. Each text block is Markdown of 250 KiB source, just under its limit, unless
the row says otherwise:

| Text blocks | Elements | HTML | Peak of all Chromium processes |
| --- | --- | --- | --- |
| 1 of 3,840 short paragraphs, 60 KiB source | 3,840 | 0.08 MiB | about 350 MiB |
| 1 of short paragraphs | 16,000 | 0.34 MiB | about 550 MiB |
| 4 of short paragraphs | 64,000 | 1.4 MiB | about 1,230 MiB |
| 16 of short paragraphs | 256,000 | 5.4 MiB | about 3,710 MiB |
| 4 of long paragraphs | about 670 | 0.97 MiB | about 390 MiB |
| 16 of long paragraphs | about 2,700 | 3.9 MiB | about 580 MiB |
| 64 of long paragraphs | about 10,750 | 15.6 MiB | about 1,390 MiB |
| 64 of a single paragraph each | 64 | 15.6 MiB | about 1,340 MiB |

Each of these failed on the page limit, but only after the layout. In the default template, even the
block of 3,840 short paragraphs printed more than 100 pages. Paragraphs with links or bold words
have more elements per page, so the default of 20,000 elements leaves room for 100 pages of such
text. Plain short paragraphs reach the page limit first, which still fails after the layout, but at
a cost the element limit bounds. Estimated from the row of 16,000 elements, 20,000 grow Chromium
by about 330 MiB over what it takes before.

Long paragraphs cost far less per byte than short ones. Chromium still grew by about 70 to 100 MiB
per MiB of their HTML, more per byte in small reports, and blocks of a single paragraph each pass
the element limit at any size. At the default of 100 pages, such prose holds less than 1 MiB of
HTML: the four blocks of 0.97 MiB already failed on the page limit. So the default of 2 MiB leaves
room for twice that and grows Chromium by about 150 to 170 MiB, between the rows of four and 16
blocks. An operator who raises the pages may need to raise the text bytes too. The limits are not
added up: a report near several of them at once may take more than the slot, and has not been
measured. A container has not confirmed these numbers.

An operator with more memory may raise the limits up to their
[ceilings](../reference/configuration.md#ceilings), for example on a separate instance for large
reports.

## A report over its budget

Pagestone checks the budget while it renders the blocks, before the template runs and before
Chromium is touched. The pages are checked then from the rows of tables, and again while
printing. A report over a limit fails with
`report-too-large`:

```json
{
  "code": "report-too-large",
  "message": "The report has at least 20008 printed cells, more than its limit of 20000. Print less of the data, split the report, or ask the operator to raise the setting limits.budget.printedCells.",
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

Print less of the data, such as with a table's `limit`, or split the report into several.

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

Code that calls the engine's `renderPdf` passes the limits in its options, without the ceilings:
`budget`, `blockLimits`, `dataLimits`, `requestDataLimits`, `textLimits`, `diagramLimits` and
`chartLimits`, each with the names of its group of settings. `requestDataLimits` holds `bytes` and
`cells`, the settings `limits.data.totalBytes` and `totalCells`. A wrong value or an unknown name
fails the render with a `RangeError` before any data is read. It names the option and the limit,
such as `dataLimits.rows`; the budget and the block limits name the limit alone.

A template can raise the columns of a pivot for its page
([templates](templates.md#writing-a-template)); a block limit the operator sets wins over it.

## Other limits

Each step has limits on the page of its topic, with what raising them costs:

- [data](data.md#limits): size, rows, columns and cells of each data set and of all of them
- [text](text.md#limits): source, HTML, table cells and nesting of each text block
- [charts](charts.md#limits) and [diagrams](diagrams.md#limits): each chart and diagram
- [SVG check](svg.md#bounds): nesting, elements and drawing cost of each SVG, which are fixed
- [templates](templates.md#limits): time, memory and output of the template's worker
- [schemas](../reference/schemas.md#limits): the nesting, values and lists of each document of a request
