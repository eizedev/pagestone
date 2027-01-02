---
title: Examples
description: The examples that come with Pagestone, each with its files and its finished PDF - the showcase goes the whole way from a CSV file through the report and its design to the printed pages.
---

# Examples

Pagestone brings an example for each kind of document. Take one, print it, then put your own data
and words in its place. All names and figures in them are invented.

With the [package installed](quick-start.md#install), two commands give you a PDF. Run them in an
empty folder:

```bash
pagestone example
pagestone render showcase.json --data energy=showcase.csv --output showcase.pdf
```

The first writes the files of the showcase and names the second. `pagestone example <name>` writes
another example, and `pagestone example --list` names them all. It replaces no file, and writes
nothing where a file of the example or its PDF is there already.

## All examples

| Name | What it prints | Files | PDF |
| --- | --- | --- | --- |
| `showcase` | a year of three solar parks: key figures, charts, a table and a design | [data](../assets/examples/showcase.csv), [request](../assets/examples/showcase.json) | [PDF](../assets/examples/showcase.pdf) |
| `report` | a support report on one page | [request](../assets/examples/report.json) | [PDF](../assets/examples/report.pdf) |
| `report-landscape` | a year of months in a pivot table, on a landscape page | [request](../assets/examples/report-landscape.json) | [PDF](../assets/examples/report-landscape.pdf) |
| `wide-tables` | amounts by month, too wide for the page: in smaller text, in parts and on a landscape page | [request](../assets/examples/wide-tables.json) | [PDF](../assets/examples/wide-tables.pdf) |
| `sla` | a service level report with a cover | [request](../assets/examples/sla.json) | [PDF](../assets/examples/sla.pdf) |
| `invoice` | an invoice with line items and tax | [request](../assets/examples/invoice.json) | [PDF](../assets/examples/invoice.pdf) |
| `documentation` | a guide in numbered chapters | [request](../assets/examples/documentation.json) | [PDF](../assets/examples/documentation.pdf) |

All but the showcase and `wide-tables` are named after the [template](../reference/templates.md)
they use. That page shows their pages and their requests. `wide-tables` renders with the warning
`table-split`, which the page on [wide tables](../concepts/tables.md#wide-tables) explains.

## `showcase`

Two files become this PDF. Select a page to see it in full size, or open the
[PDF](../assets/examples/showcase.pdf).

[![Page 1 of the printed example](../assets/templates/showcase-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/showcase-1.png)
[![Page 2 of the printed example](../assets/templates/showcase-2.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/showcase-2.png)

### The data

[`showcase.csv`](../assets/examples/showcase.csv) holds one row per month. Both charts and the table
read it. The key figures and the texts do not: they stand in the request, so change them there when
your figures change.

```text
--8<-- "examples/showcase.csv"
```

### The request

[`showcase.json`](../assets/examples/showcase.json) says what becomes of the data. Its parts, in
order:

1. `locale` sets how numbers and dates print.
2. `data` names the data set `energy` and the columns that hold numbers. It has no `content`, so
   `--data energy=showcase.csv` gives it the file.
3. `report` holds two sections of [blocks](../reference/blocks.md): key figures, text, a bar chart,
   a line chart and a table with a total.
4. `template` holds the design, [for this print alone](../concepts/templates.md#a-look-for-one-print): the colours
   of the charts, the text and the lines, and two font sizes. Every other
   [design token](../concepts/design-tokens.md) keeps its value. Without `template`, the same report prints in
   Pagestone's own look, or in that of your [default template](company-design.md).

```json
--8<-- "examples/showcase.json"
```

## `wide-tables`

The first table prints in smaller text, the second in two parts, and the third on a
[landscape page](../reference/schemas.md#landscape-sections) of its own. The page on
[wide tables](../concepts/tables.md#wide-tables) says when a table takes which step. Open the
[PDF](../assets/examples/wide-tables.pdf) or the [request](../assets/examples/wide-tables.json).

[![Page 1 of the printed example](../assets/templates/wide-tables-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/wide-tables-1.png)
[![Page 2 of the printed example](../assets/templates/wide-tables-2.png){ .page-preview width="400" height="283" loading="lazy" }](../assets/templates/wide-tables-2.png)

## Send an example to the server { #server }

The [REST service](../reference/rest-api.md) takes the same two files as the parts of one
multipart request. With the server running on your machine:

```bash
curl --fail-with-body --form 'request=<showcase.json' --form 'energy=@showcase.csv' \
  http://127.0.0.1:8080/v1/render --output showcase.pdf
```

Every other example is one file with its data inside:

```bash
pagestone example invoice
curl --fail-with-body --json @invoice.json http://127.0.0.1:8080/v1/render --output invoice.pdf
```
