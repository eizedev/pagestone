---
title: Limits
description: The print budget of a report - printed cells, pages, images, diagrams and drawing cost over the whole report - with the reason and source of each default, the error a report over it fails with, and the limits of each block.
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
| `printedCells` | 25,000 | the cells of every table and pivot, and of the tables in text blocks, with their header and total rows |
| `pages` | 120 | the pages of the PDF |
| `images` | 20 | the image and SVG blocks of the report |
| `diagrams` | 20 | the diagram blocks of the report |
| `drawingCost` | 100,000 | the [drawing cost](svg.md#drawing-cost) of all SVG blocks of the report |

- **Printed cells.** Chromium's memory grows with the cells of the whole report, not of the largest
  table. Ten tables of 5,000 cells cost about as much as one of 50,000. So the cells of all blocks
  add up. A table's cells are its rows times its columns, with the header and the total row. A
  pivot's are the rows times the columns of its grid, headers included. A cell of a text block's
  table that spans several columns or rows counts each of them, as its `colspan` and `rowspan`
  say, even where the table has fewer rows.
- **Pivots.** pivotkit's own limits on the groups it builds and the cells of its table are set to
  the cells the budget has left. So a pivot past the budget stops while pivotkit computes it, or
  before it builds its table.
- **Pages.** Pagestone can only know the pages of a report once Chromium has laid it out. Chromium
  then prints at most one page past the limit, and the job fails. So a report of 2,000 pages costs
  no memory for printing its pages. Laying it out still costs memory, which the other limits
  bound.
- **Images and diagrams.** These limits count the blocks that place an image or draw a diagram:
  `image` and `svg` count as images. No block of a report draws a diagram yet. Each block type
  names in one place what it counts, so a new type cannot leave the budget out, and the blocks
  are counted before the first one renders.
- **Drawing cost.** A drawing's cost to print does not follow from its size: a few kilobytes of
  reused, filtered elements can take Chromium more memory than a page of tables. The SVG check
  weighs each drawing in units of one plain element drawn once, more for each filter, mask or
  pattern, as [its page](svg.md#drawing-cost) explains. One drawing may cost at most 50,000; the
  budget sums the costs of all SVG blocks, each counted once the check has weighed it. A drawing
  at 50,000 took Chromium about 0.2 GB to print on a laptop, so two such fit the memory of a job.

## Where the defaults come from

The defaults are **provisional**. They come from measurements on a laptop running macOS, not yet
from the container image. They will change once the print step has been measured in a container.

The measurements took the resident memory of all Chromium processes, sampled every 100 ms. Pages
that processes share count more than once, so every number is approximate:

| Measured | About |
| --- | --- |
| Chromium with nothing to print | 0.45 GB |
| each printed cell, in the print step | 20 KB |
| each printed page | 4 MB |
| Node.js beside it, even for a table of 100,000 rows | under 0.5 GB |
| 50 charts | under 0.1 GB |
| 20 Mermaid diagrams | 0.25 GB |

The target is a small container with 1 GB of memory, where one job takes about 512 MiB:

- 25,000 cells at 20 KB each take about 0.5 GB.
- 120 pages at 4 MB each take about 0.5 GB.
- A table of five columns at the cell limit prints about 115 pages. The two limits measure much
  the same memory, seen two ways, so their costs do not add up.

For an image, the count alone does not bound the memory. Chromium decodes each image to four
bytes per pixel, so a few large photos can take more than the slot. One picture at the
[limit of 25 million pixels](../reference/blocks.md#image) took Chromium to about 0.6 GB.

An operator with more memory raises the limits, for example on a separate instance for large
reports.

## A report over its budget

Pagestone checks the budget while it renders the blocks, before the template runs and before
Chromium is touched. Only the pages are checked while printing. A report over a limit fails with
`report-too-large`:

```json
{
  "code": "report-too-large",
  "message": "The report has at least 25008 printed cells, more than its limit of 25000. Print less of the data, split the report, or ask the operator to raise the setting printedCells.",
  "path": "/report/sections/1/blocks/3",
  "budget": { "setting": "printedCells", "limit": 25000, "counted": 25008 }
}
```

| Field | What it is |
| --- | --- |
| `budget.setting` | the setting an operator raises |
| `budget.limit` | its value |
| `budget.counted` | what was counted when the count went over: at least this many, since counting stops at the first block over the limit |
| `path` | the block that took the report over the limit; none for pages |

Print less of the data, such as with a table's `limit`, or split the report into several.

## The limits of each block

Each block has limits of its own as well. They are set to fit the budget: by default, no single
block prints more than the whole report may. An operator who raises the budget may need to raise
these too.

| Limit | Default | Why |
| --- | --- | --- |
| Rows of a table | 25,000 | about as many as a table of one column can print within `printedCells`; its header takes one cell more |
| Rows of a pivot | 25,000 | as for a table, subtotals and totals included |
| Cells of a pivot | 25,000 | as many as `printedCells`, counted by pivotkit before it builds the table |
| Columns of values of a pivot | 12 | from about 12 columns, five-digit numbers break over two lines on an A4 page; total columns do not count |
| Table cells of a text block | 25,000 | as many as `printedCells`, in Markdown and in HTML |
| HTML of a block | 32 MiB | the page carries every block |

The [blocks page](../reference/blocks.md) and the [text page](text.md#limits) say more about each.

## Setting the limits

The limits are the operator's. A request cannot change them. The settings of the server's
configuration will set them ([#30](https://github.com/eizedev/pagestone/issues/30)). Until then the
command line uses the defaults, and code that calls the engine's `renderPdf` passes `budget` and
`blockLimits` in its options. A budget limit must be a whole number of at least 0. A limit of 0
forbids what it counts.

## Other limits

Each step has limits on the page of its topic:

- [data](data.md#limits): size, rows, columns and cells of each data set
- [text](text.md#limits): source, HTML, table cells and nesting of each text block
- [charts](charts.md#limits) and [diagrams](diagrams.md#limits): each chart and diagram
- [SVG check](svg.md#bounds): nesting, elements and drawing cost of each SVG
- [templates](templates.md#limits): time, memory and output of the template's worker
- [schemas](../reference/schemas.md#limits): the size of the request itself
