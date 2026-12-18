---
title: Server configuration
description: Every setting of the server - its key, environment variable, default and the values it allows, with a link to its reason - and how the server checks them before it starts.
---

# Server configuration

!!! note "Not read yet"

    The settings and their check exist, but no command reads them yet. The REST server
    ([#31](https://github.com/eizedev/pagestone/issues/31)) is the first to read them. Until then,
    setting a variable changes nothing, and the command line renders with the defaults.

The settings of the server are the operator's. A request cannot change them. Today they are the
limits of a render: the size of a request, the time of a render, the
[print budget](../concepts/limits.md#the-print-budget) and the
[limits of each block](../concepts/limits.md#the-limits-of-each-block). The settings that follow
are listed in [#237](https://github.com/eizedev/pagestone/issues/237).

Each key has an environment variable made from it: `PAGESTONE_`, then the key in capitals with an
underscore between its words and parts. So `limits.budget.totalImagePixels` is
`PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS`. How the server reads its configuration file, and
which source wins when both set a key, is still being decided
([#30](https://github.com/eizedev/pagestone/issues/30)).

## The settings

Every value is a whole number. A key that ends in `Bytes` counts bytes, one that ends in `Ms`
milliseconds. A budget limit of 0 forbids what it counts. The reason of each default is on the page
the last column links.

Leave a block limit unset to keep a template's own value. The template `report-landscape` allows
18 columns of values in a pivot; setting `limits.block.pivotValueColumns`, even to its default of
12, replaces that ([templates](../concepts/templates.md#writing-a-template)).

<!-- The table below is written by npm run settings. Do not edit it by hand. -->

| Key | Environment variable | Default | Allowed | Reason |
| --- | --- | --- | --- | --- |
| `limits.requestBytes` | `PAGESTONE_LIMITS_REQUEST_BYTES` | 67,108,864 (64 MiB) | 1 or more | [why](../concepts/limits.md#the-size-of-a-request) |
| `limits.jobTimeoutMs` | `PAGESTONE_LIMITS_JOB_TIMEOUT_MS` | 60,000 (60 s) | 1 to 2,147,483,647 | [why](../concepts/index.md#the-time-limit-of-a-render) |
| `limits.budget.printedCells` | `PAGESTONE_LIMITS_BUDGET_PRINTED_CELLS` | 20,000 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalTextElements` | `PAGESTONE_LIMITS_BUDGET_TOTAL_TEXT_ELEMENTS` | 20,000 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.pages` | `PAGESTONE_LIMITS_BUDGET_PAGES` | 100 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.images` | `PAGESTONE_LIMITS_BUDGET_IMAGES` | 20 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalImagePixels` | `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_PIXELS` | 50,000,000 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalImageBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_IMAGE_BYTES` | 16,777,216 (16 MiB) | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.diagrams` | `PAGESTONE_LIMITS_BUDGET_DIAGRAMS` | 20 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.charts` | `PAGESTONE_LIMITS_BUDGET_CHARTS` | 20 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.drawingCost` | `PAGESTONE_LIMITS_BUDGET_DRAWING_COST` | 100,000 | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.budget.totalSvgBytes` | `PAGESTONE_LIMITS_BUDGET_TOTAL_SVG_BYTES` | 4,194,304 (4 MiB) | 0 or more | [why](../concepts/limits.md#the-print-budget) |
| `limits.block.tableRows` | `PAGESTONE_LIMITS_BLOCK_TABLE_ROWS` | 20,000 | 1 or more | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.outputBytes` | `PAGESTONE_LIMITS_BLOCK_OUTPUT_BYTES` | 33,554,432 (32 MiB) | 1 or more | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotValueColumns` | `PAGESTONE_LIMITS_BLOCK_PIVOT_VALUE_COLUMNS` | 12 | 1 or more | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotRows` | `PAGESTONE_LIMITS_BLOCK_PIVOT_ROWS` | 20,000 | 1 or more | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.pivotCells` | `PAGESTONE_LIMITS_BLOCK_PIVOT_CELLS` | 20,000 | 1 or more | [why](../concepts/limits.md#the-limits-of-each-block) |
| `limits.block.imageBytes` | `PAGESTONE_LIMITS_BLOCK_IMAGE_BYTES` | 10,485,760 (10 MiB) | 1 or more | [why](../reference/blocks.md#image) |
| `limits.block.imagePixels` | `PAGESTONE_LIMITS_BLOCK_IMAGE_PIXELS` | 25,000,000 | 1 or more | [why](../reference/blocks.md#image) |
| `limits.block.svgBytes` | `PAGESTONE_LIMITS_BLOCK_SVG_BYTES` | 2,097,152 (2 MiB) | 1 or more | [why](../reference/blocks.md#svg-drawing) |

<!-- End of the written table. -->

## Checked before the start

The server will check every setting before it starts. When one is wrong, it does not start. It writes
every problem at once to standard error and exits with code 2. Each line names where the value was
set (the variable, or the file and the key in it) and what is allowed:

```text
The server does not start: 2 settings are wrong.
PAGESTONE_LIMITS_BUDGET_PAGES: "ten" is not a whole number of at least 0.
the configuration file, limits.budget.page: There is no such setting. Did you mean pages?
```

- An empty variable, or one of only spaces, counts as not set.
- A variable that starts with `PAGESTONE_LIMITS_` but names no setting is a problem, so a typo
  after the prefix does not leave a limit at its default unnoticed. Other `PAGESTONE_` variables
  are not checked here.
- A problem quotes at most 40 characters of a wrong value and 80 of a name, without control
  characters.

What the check lets through, the engine accepts, so a render will never fail for a wrong setting.
