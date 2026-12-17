---
title: Limits
description: The print budget of a report - printed cells, text elements, pages, images, their pixels, diagrams and drawing cost over the whole report - with the reason and source of each default, the error a report over it fails with, and the limits of each block.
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
| `printedCells` | 20,000 | the cells of every table and pivot, and of the tables in text blocks, with their header and total rows |
| `totalTextElements` | 20,000 | the HTML elements of all text blocks of the report |
| `pages` | 100 | the pages of the PDF |
| `images` | 20 | the image and SVG blocks of the report |
| `totalImagePixels` | 50,000,000 | the pixels of all PNG and JPEG images of the report, width times height of each |
| `diagrams` | 20 | the diagram blocks of the report |
| `drawingCost` | 100,000 | the [drawing cost](svg.md#drawing-cost) of all SVG blocks of the report |

- **Printed cells.** Chromium's memory grows with the cells of the whole report, not of the largest
  table. Ten tables of 5,000 cells cost about as much as one of 50,000. So the cells of all blocks
  add up. A table's cells are its rows times its columns, with the header and the total row. A
  pivot's are the rows times the columns of its grid, headers included. A cell of a text block's
  table that spans several columns or rows counts each of them, as its `colspan` and `rowspan`
  say, even where the table has fewer rows. A line items block counts as a table: its heading,
  lines and sums, times its columns. A key-value pair and a detail of a cover count two cells.
- **Text elements.** Each text block counts the elements of its HTML, such as each paragraph, list
  item, link and bold word. They are counted in the block's HTML, after any Markdown conversion and
  before sanitising, so an element the sanitiser then removes counts too. Laying out text costs
  Chromium memory by its elements, not its bytes, so the limit counts elements. The cells of a text
  block's tables count as printed cells instead, and the rows that hold them count nowhere, so a
  text table keeps its reach of 20,000 cells. The table itself, its body and what a cell holds, such
  as a bold word, count as text elements, and so does a row without cells. A text block holds far
  more elements within its [own limits](text.md#limits) than the report may, and fails at the block
  that goes over. The budget does not count the bytes of text: long paragraphs with few elements are
  bounded only by the limits of each block
  ([#205](https://github.com/eizedev/pagestone/issues/205)).
- **Pivots.** pivotkit's own limits on the groups it builds, the cells it aggregates and the cells
  of its table follow from the cells the budget has left. pivotkit aggregates a cell for every row
  and column group the rows pair, at each level of subtotal, so that limit is the printable pairs
  times those levels. So a pivot past the budget stops while pivotkit computes it, or before it
  builds its table. A view that collapses groups counts as if it showed them all.
- **Pages.** Pagestone can only know the pages of a report once Chromium has laid it out. Chromium
  then prints at most one page past the limit, and the job fails. So a report of 2,000 pages costs
  no memory for printing its pages. Laying it out still costs memory, which the other limits
  bound.
- **Images and diagrams.** These limits count the blocks that place an image or draw a diagram:
  `image` and `svg` count as images, also in a column of a `columns` block. No block of a report
  draws a diagram yet. Each block type names in one place what it counts, so a new type cannot
  leave the budget out, and the blocks are counted before the first one renders.
- **Image pixels.** Each `image` block counts its pixels, read from its file's header before
  anything decodes it. Unlike the count of images, they are counted as each block renders, since
  only the file says them; Chromium is still not touched. 50 million pixels are two images at the
  [limit of one image](../reference/blocks.md#image). An SVG drawing has no pixels and counts only
  as an image.
- **Drawing cost.** A drawing's cost to print does not follow from its size: a few kilobytes of
  reused, filtered elements can take Chromium more memory than a page of tables. The SVG check
  weighs each drawing in units of one plain element drawn once, more for each filter, mask or
  pattern, as [its page](svg.md#drawing-cost) explains. One drawing may cost at most 50,000; the
  budget sums the costs of all SVG blocks, each counted once the check has weighed it. A drawing
  at 50,000 took Chromium about 0.2 GB to print on a laptop, so two such fit the memory of a job.

## Where the defaults come from

The defaults come from a measurement in a container: Linux with cgroup v2 and Docker, on arm64,
with Node.js 24. It took the peak memory the container's cgroup recorded. Every number is
approximate, and your server's numbers differ. The default of 20 images is not measured yet, and
the pixels of images and the elements of text were measured on a laptop (below).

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
- When a job ran out of memory under plain Docker, only Chromium's renderer was ended. Kubernetes
  may behave differently ([#33](https://github.com/eizedev/pagestone/issues/33)).

For an image, the count alone does not bound the memory. Chromium decodes each image to four
bytes per pixel, so a few large photos can take more than the slot. A measurement on a laptop
(macOS, arm64), with different JPEG images of 25 million pixels each:

| Images | Pixels | Growth of Chromium's renderer | Peak of all Chromium processes |
| --- | --- | --- | --- |
| none | | | about 420 MiB |
| 1 | 25 million | about 145 MiB | about 580 MiB |
| 2 | 50 million | about 250 MiB | about 680 MiB |
| 4 | 100 million | about 255 MiB | about 690 MiB |

So the default of 50 million pixels costs Chromium's renderer about 250 MiB on its own. Like the
other limits, it is not added up with them, and a report at several limits at once has not been
measured. Past two such images, the renderer grew little more on the laptop; a container on Linux
has not confirmed that, so the default does not rely on it. The pixels do not bound the bytes of
the image files, which a report also carries several times on its way to Chromium.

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
| 16 of long paragraphs | about 2,700 | 3.9 MiB | about 580 MiB |

Each of these failed on the page limit, but only after the layout. In the default template, even the
block of 3,840 short paragraphs printed more than 100 pages. Paragraphs with links or bold words
have more elements per page, so the default of 20,000 elements leaves room for 100 pages of such
text. Plain short paragraphs reach the page limit first, which still fails after the layout, but at
a cost the element limit bounds. Long paragraphs cost far less per byte, but not nothing, and the
element limit does not bound them. Estimated from the row of 16,000 elements, 20,000 grow Chromium
by about 330 MiB over what it takes before. The limits are not added up: a report near several of
them at once may take more than the slot, and has not been measured. A container has not confirmed
these numbers.

An operator with more memory raises the limits, for example on a separate instance for large
reports.

## A report over its budget

Pagestone checks the budget while it renders the blocks, before the template runs and before
Chromium is touched. Only the pages are checked while printing. A report over a limit fails with
`report-too-large`:

```json
{
  "code": "report-too-large",
  "message": "The report has at least 20008 printed cells, more than its limit of 20000. Print less of the data, split the report, or ask the operator to raise the setting printedCells.",
  "path": "/report/sections/1/blocks/3",
  "budget": { "setting": "printedCells", "limit": 20000, "counted": 20008 }
}
```

| Field | What it is |
| --- | --- |
| `budget.setting` | the setting an operator raises |
| `budget.limit` | its value |
| `budget.counted` | what was counted when the count went over: at least this many, since counting stops at the first block or page over the limit |
| `path` | the block that took the report over the limit; none for pages |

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
| Columns of values of a pivot | 12 | a field on the columns can add hundreds; total columns do not count. It bounds what a pivot prints: on an A4 page, numbers stay on one line only up to 8 columns, 13 on landscape ([wide pivots](../reference/blocks.md#wide-and-long-pivots)). The template [`report-landscape`](../reference/templates.md#report-landscape) raises it to 18, unless the operator set it |
| Table cells of a text block | 20,000 | as many as `printedCells`, in Markdown and in HTML |
| HTML of a block | 32 MiB | the page carries every block |

The [blocks page](../reference/blocks.md) and the [text page](text.md#limits) say more about each.

## Setting the limits

The limits are the operator's. A request cannot change them. The settings of the server's
configuration will set them ([#30](https://github.com/eizedev/pagestone/issues/30)). Until then the
command line uses the defaults, and code that calls the engine's `renderPdf` passes `budget` and
`blockLimits` in its options. A budget limit must be a whole number of at least 0. A limit of 0
forbids what it counts. A block limit must be a whole number of at least 1. A wrong value or an
unknown name fails the render with a `RangeError` that names the setting, before any data is read.
A template can raise the columns of a pivot for its page
([templates](templates.md#writing-a-template)); a block limit the operator sets wins over it.

## Other limits

Each step has limits on the page of its topic:

- [data](data.md#limits): size, rows, columns and cells of each data set
- [text](text.md#limits): source, HTML, table cells and nesting of each text block
- [charts](charts.md#limits) and [diagrams](diagrams.md#limits): each chart and diagram
- [SVG check](svg.md#bounds): nesting, elements and drawing cost of each SVG
- [templates](templates.md#limits): time, memory and output of the template's worker
- [schemas](../reference/schemas.md#limits): the size of the request itself
