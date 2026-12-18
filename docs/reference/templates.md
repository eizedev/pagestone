---
title: Templates
description: The five templates Pagestone brings, for reports on portrait and landscape pages, SLA reports, invoices and documentation, what each prints, and an example request for each with its printed pages.
---

# Templates

Pagestone brings five templates. A request picks one by its name in `template`; without one, it
gets `report`. Each is minimal and neutral, takes its colours, fonts and page from the
[design tokens](../concepts/design-tokens.md), and prints the page header and page numbers the
[templates page](../concepts/templates.md#the-page) describes. This page is for callers who choose
a template, and shows the example request of each with the pages it prints.

The examples are in the repository's `examples` folder, one file per template. Each is a complete
render request with invented data, a fixed locale and a fixed time zone, so it prints the same
anywhere. The tests render every example and compare each page with a reference image; those
images are the pages shown under each template. Select a page to see it in full size.

## `report`

A plain report: the report's title, then each section with its title and its blocks. It is the
template a request gets without `template`.

[![Page 1 of the printed example](../assets/templates/report-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/report-1.png)

```json
--8<-- "examples/report.json"
```

## `report-landscape`

The plain report on landscape pages: the design's page turned. A pivot prints up to 18 columns of
values here instead of 12, so a year of months fits beside its row labels and total.

[![Page 1 of the printed example](../assets/templates/report-landscape-1.png){ .page-preview width="400" height="283" loading="lazy" }](../assets/templates/report-landscape-1.png)

```json
--8<-- "examples/report-landscape.json"
```

## `sla`

A service level report. Key figures are cards with their state as a bar along the top, green when
the target is met and red when it is missed. Each section title stands over a line, and the
headings of tables are small, in capitals and a muted colour.

[![Page 1 of the printed example](../assets/templates/sla-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/sla-1.png)
[![Page 2 of the printed example](../assets/templates/sla-2.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/sla-2.png)
[![Page 3 of the printed example](../assets/templates/sla-3.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/sla-3.png)

```json
--8<-- "examples/sla.json"
```

## `invoice`

An invoice or a letter. The title is a heading, not a headline, the headings of tables are small,
and the total of the [line items](blocks.md#line-items) stands out. The amounts are exact decimals,
rounded to the currency's digits per line and per tax rate, so they add up digit for digit.

The invoice is a designed PDF, not an e-invoice. It carries no machine-readable invoice data, as
ZUGFeRD or XRechnung require; those may come later
([#52](https://github.com/eizedev/pagestone/issues/52)).

[![Page 1 of the printed example](../assets/templates/invoice-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/invoice-1.png)

```json
--8<-- "examples/invoice.json"
```

## `documentation`

Documentation in chapters. Each section starts on a new page, and its title carries its number.
The headings in a section's text are not numbered.

[![Page 1 of the printed example](../assets/templates/documentation-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/documentation-1.png)
[![Page 2 of the printed example](../assets/templates/documentation-2.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/documentation-2.png)
[![Page 3 of the printed example](../assets/templates/documentation-3.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/documentation-3.png)
[![Page 4 of the printed example](../assets/templates/documentation-4.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/documentation-4.png)

```json
--8<-- "examples/documentation.json"
```
