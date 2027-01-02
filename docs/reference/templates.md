---
title: Templates
description: The five templates Pagestone brings, for reports on portrait and landscape pages, SLA reports, invoices and documentation, what each prints, an example request for each with its printed pages, and the rules of an operator's own templates.
---

# Templates

Pagestone brings five templates. A request picks one by its name in `template`; without one, it
gets `report`. Each is minimal and neutral, takes its colours, fonts and page from the
[design tokens](../concepts/design-tokens.md), and prints the page header and page numbers the
[templates page](../concepts/templates.md#the-page) describes. This page is for callers who choose
a template, and shows the example request of each with the pages it prints. An operator may offer
their own beside them; [your own templates](#your-own-templates) gives the rules of their folder.

Each template has an [example](../getting-started/examples.md) of its name, which
`pagestone example <name>` writes. Each is a complete render request with invented data, a fixed
locale and a fixed time zone, so it prints the same anywhere. The tests render every example and compare each page with a reference image; those
images are the pages shown under each template. Select a page to see it in full size.

## `report`

A plain report: the report's title, then each section with its title and its blocks. It is the
template a request gets without `template`.

[![Page 1 of the printed example](../assets/templates/report-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/report-1.png)

Download the [PDF](../assets/examples/report.pdf) or the [request](../assets/examples/report.json):

```json
--8<-- "examples/report.json"
```

## `report-landscape`

The plain report on landscape pages: the design's page turned. A pivot prints up to 18 columns of
values here instead of 12, so a year of months fits beside its row labels and total.

[![Page 1 of the printed example](../assets/templates/report-landscape-1.png){ .page-preview width="400" height="283" loading="lazy" }](../assets/templates/report-landscape-1.png)

Download the [PDF](../assets/examples/report-landscape.pdf) or the [request](../assets/examples/report-landscape.json):

```json
--8<-- "examples/report-landscape.json"
```

## `sla`

A service level report. The labels of key figures are in capitals. Each section title stands
over a line, and the headings of tables are small, in capitals and a muted colour.

[![Page 1 of the printed example](../assets/templates/sla-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/sla-1.png)
[![Page 2 of the printed example](../assets/templates/sla-2.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/sla-2.png)
[![Page 3 of the printed example](../assets/templates/sla-3.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/sla-3.png)

Download the [PDF](../assets/examples/sla.pdf) or the [request](../assets/examples/sla.json):

```json
--8<-- "examples/sla.json"
```

## `invoice`

An invoice or a letter. The title is a heading, not a headline, the headings of tables are small,
and the total of the [line items](blocks.md#line-items) stands out. The amounts are exact decimals,
rounded to the currency's digits per line and per tax rate, so they add up digit for digit.

The invoice is a designed PDF, not an e-invoice. It carries no machine-readable invoice data, as
ZUGFeRD or XRechnung require. A [recipe](../recipes/e-invoice.md) adds it with a script.

[![Page 1 of the printed example](../assets/templates/invoice-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/invoice-1.png)

Download the [PDF](../assets/examples/invoice.pdf) or the [request](../assets/examples/invoice.json):

```json
--8<-- "examples/invoice.json"
```

## `documentation`

Documentation in chapters. Each section's title carries its number; the headings in a section's
text are not numbered. With the report's [`newPagePerSection`](schemas.md#the-report), each chapter
starts on a new page.

[![Page 1 of the printed example](../assets/templates/documentation-1.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/documentation-1.png)
[![Page 2 of the printed example](../assets/templates/documentation-2.png){ .page-preview width="200" height="283" loading="lazy" }](../assets/templates/documentation-2.png)

Download the [PDF](../assets/examples/documentation.pdf) or the [request](../assets/examples/documentation.json):

```json
--8<-- "examples/documentation.json"
```

## The default template

A request or a [report on the server](../concepts/reports.md) that names no template prints with the one of the
setting `templates.default`, or the variable `PAGESTONE_TEMPLATES_DEFAULT`. Unset, that is `report`. It
takes the name of a built-in template or of one of your own.

A name no template has, or a template that is [broken](#a-broken-template), does
not stop the server. Its log says so at the start. Requests that name a template print, and the others
fail with [`template-unknown`](problems.md#template-unknown) or
[`template-broken`](problems.md#template-broken); the message names the template.

## Your own templates

An operator offers their own templates in the folder `templates.dir` names. The
[templates page](../concepts/templates.md#your-own-templates) shows how to write one. The rules of
the folder:

- The folder's name is the template's name. It starts with a lower-case letter or a digit, then
  holds only those, `-`, `_` and dots, at most 64 characters. A built-in template's name is refused,
  so an own template never takes the place of a built-in one unseen. Callers see the names in the
  message of `template-unknown`.
- A folder with a `template.json` or a `.liquid` file is a template. Any other entry of
  `templates.dir` is left out, such as a stray file or `lost+found`.
- The files lie directly in the template's folder: Liquid files (`.liquid`), CSS files (`.css`) and
  `template.json`, no other kind and no folder. A file's name follows the rule of a template's name.
  A name that starts with a dot is skipped, in `templates.dir` and in each template's folder: systems
  and editors put such files there.
- A link may lead to a file elsewhere in `templates.dir`, never out of it. So a second template can
  link a stylesheet of the first, or one in a folder whose name starts with a dot.
- The folder holds at most 32 templates, a template at most 32 files, `template.json` included.
  Of more templates, the first 32 by name are loaded.
  `template.json` has at most 64 KiB. A template's Liquid and CSS files have at most 1,000,000
  bytes together: what the worker [parses](../concepts/templates.md#limits) for one render.
- A running server [takes changes over](../concepts/folders.md) within about 20 seconds. A command of
  the command line reads the folder when it starts. A render reads no file.
- Each template then renders twice as a trial. The first time it gets a short report: the title
  `Trial` and one section that holds one empty block, turned when the template sets
  `turnsSections`. The second time it gets no title and none of
  the template's optional fields, and two sections: one with a title and no block, one with a block
  and no title. So Liquid that does not parse, or a variable or a partial that does not exist,
  shows when the template is read rather than in the first report. The problem names the file, line and column. When
  the missing variable is a field a contract can name, the problem names it too: an optional field
  printed without `{% if %}`, or one the contract leaves out. It names no other variable, since a
  problem never quotes the template. A template must print such short reports too: guard a second
  section with `{% if sections.size > 1 %}`. What only longer content reaches shows when that
  report renders.

### A broken template

A template that breaks one of these rules is a broken template. It stops only itself: the server
starts, and every report that uses another template prints. The operator and the caller learn of it:

- The [log](operations.md#events) has an `error` line for each broken template, with the event `template_broken`, the file and the first problem found in it. Templates beyond the first 32
  share one line.
- A request that names the template fails with [`template-broken`](problems.md#template-broken), with the
  same file and problem. So does one for a [report on the server](../concepts/reports.md) that uses it. A
  template that was fine before still prints as it was
  ([a broken file](../concepts/folders.md#a-broken-file)).
- `pagestone reports` names every broken template and report and ends with exit code 1. So check a
  template before you bring it to the server:

```text
pagestone: 1 template is broken and cannot be used. (template-broken)
  templates.dir, quarterly/template.json: Its version is major.minor.patch, such as 1.0.0.
```

A problem never quotes a Liquid or CSS file; of `template.json` it quotes at most the name of a field
it does not know.

Only a folder that is missing or cannot be read is a wrong setting. It stops the start, and every
command that reads the settings, with [`settings-invalid`](cli.md#errors).
