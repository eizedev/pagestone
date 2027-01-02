---
title: Templates
description: The five templates Pagestone brings, for reports on portrait and landscape pages, SLA reports, invoices and documentation, what each prints with an example request, the list of templates, the default template, and the files, fields and rules of an operator's own.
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

## The list

Every interface lists the templates a request may name: `pagestone templates`, `GET /v1/templates` and the
MCP tool `list_templates`. As JSON, each one has:

| Field | What it holds |
| --- | --- |
| `name` | what a request gives as its `template`, or as `extends` in [one it sends](../concepts/templates.md#a-look-for-one-print) |
| `description` | one line on what it looks like, when it has one |
| `builtin` | `true` for one that comes with Pagestone, `false` for one of the operator's |
| `extends` | the template it builds on, when it does |
| `default` | `true` on the [default template](#the-default-template) |

`pagestone templates` also names every [broken template](#a-broken-template), then ends with exit code 1.

## The default template

A request or a [report on the server](../concepts/reports.md) that names no template prints with the one of the
setting `templates.default`, or the variable `PAGESTONE_TEMPLATES_DEFAULT`. Unset, that is `report`. It
takes the name of a built-in template or of one of your own.

Its look also lies under that of every other template: its colours, fonts, logo, header and footer print
wherever the other one sets none ([the order](../concepts/templates.md#the-order-of-the-look)). So a server with
your company's template as the default prints invoices and landscape reports in the company's look as well.

A name no template has, or a template that is [broken](#a-broken-template), does not stop the server. Its log
says so at the start. But every print needs the default template, so each fails with
[`template-unknown`](problems.md#template-unknown) or [`template-broken`](problems.md#template-broken) until it is
corrected: no report leaves without the company's look unnoticed. The message names the template and what is wrong.
Only a [broken logo](#a-broken-logo) fails fewer prints.

## Your own templates

An operator offers their own templates in the folder `templates.dir` names. The
[templates page](../concepts/templates.md#your-own-templates) shows how to make one.

### The files

Every file is optional. A folder with a `design.json`, a logo, a `layout.css`, a `template.json` or a `.liquid`
file is a template. Any other entry of `templates.dir` is left out, such as a stray file or `lost+found`.

| File | What it is |
| --- | --- |
| `design.json` | the [design tokens](../concepts/design-tokens.md) that differ from those of the template it extends, at most 1 MiB |
| `logo.svg`, `logo.png` or `logo.jpg` | the logo, one of the three: on each [cover](layout-blocks.md#cover) without its own, and in the header and footer that ask for it |
| `layout.css` | [CSS](#the-classes-of-a-layoutcss) after everything else, its base's first. It may use Liquid. With an `entry` in `template.json`, it is a file like any other |
| `layout.liquid` | [a layout of its own](../concepts/template-layout.md), in place of the one of the template it extends |
| `template.json` | the fields below, at most 64 KiB |
| other `.liquid` and `.css` files | partials of a layout of its own; without one, nothing uses them and they are a problem |
| other `.svg`, `.png` and `.jpg` files | the [pictures](#pictures) its CSS and its layout place |

### The fields of `template.json`

| Field | What it holds |
| --- | --- |
| `extends` | the template it [builds on](#extends). Default `report`; with an `entry`, none |
| `description` | one line for the [list](#the-list), at most 200 characters |
| `header`, `footer` | the [line](#header-and-footer) at the top and at the foot: `logo`, `true` or `false`, in the header also `"left"`, and `text`, one line of at most 200 characters |
| `version` | `major.minor.patch`. Default `1.0.0` |

The others describe [a layout of its own](../concepts/template-layout.md):

| Field | What it holds |
| --- | --- |
| `entry` | the Liquid file the render starts with. Without it, that is `layout.liquid`, if there is one |
| `fields` | the [fields](../concepts/template-layout.md#what-a-layout-gets) it gets, each `required` or `optional`. Default: those of the template it extends |
| `page` | `portrait` or `landscape`, for a layout whose rows are as high as the design makes them |
| `turnsSections` | `true` when it turns the pages of a section |
| `blockLimits` | the block limits its page holds |

### Extends

A template wins over the one it extends value by value: a token, the logo, the `logo` and the `text` of the header or
footer. An empty text, `""`, takes away an inherited one. What it leaves out comes from the other one. The rules of its `layout.css` come after those of the
other one. At most five templates build on each other, and never in a circle.

### Header and footer

They print on every page but a cover, in landscape too.

| Value | Where it stands |
| --- | --- |
| `header` with `"logo": true`, or only a `text` | at the top right, across from the report's title |
| `header` with `"logo": "left"` | at the top left, also on the first page. The report's title stands at the right, from the second page on |
| `footer` | at the foot on the left, across from the page number |

- The text stands beside the logo. It is one line, printed as it is: the [named values](../concepts/values.md) of a
  report are not filled in.
- A line too long for the room beside the title or the page number ends in an ellipsis, with the warning
  [`page-line-cut`](problems.md#page-line-cut).
- The logo is as high as two and a half lines of small text, and smaller where the margin of the page is narrow.

### Pictures

A template has the pictures of those it extends too, and its own win by name. They pass the same checks as the
[pictures](blocks.md#image) and [SVG files](../concepts/svg.md) of a report. A name in `layout.css` that no picture has
makes the template [broken](#a-broken-template), with the file and the line.

### The classes of a `layout.css` { #the-classes-of-a-layoutcss }

These names stay as they are ([versioning](../versioning.md#what-is-public-interface)). Any other class may change with a
release.

| Class | What it is on |
| --- | --- |
| `.ps-cover`, and the page `@page ps-cover` | a [cover](layout-blocks.md#cover) and its page |
| `.ps-cover-head`, `.ps-cover-logo`, `.ps-cover-title`, `.ps-cover-subtitle` | the upper part of a cover, and in it the logo, the title and the subtitle |
| `.ps-report-title` | the report's title on the first page |
| `.ps-section-title` | the title of a section |
| `.ps-kpi` | a [key figure](blocks.md#key-figure) |
| `.ps-keyvalue` | labels with their values, also the details of a cover |
| `.ps-table`, `.ps-table-total` | a [table](blocks.md#table), and its total row |
| `.ps-text` | a [text](blocks.md#text) block |

A band takes its own `color`: on `.ps-cover-head` or a table's `thead` or `tr`, it wins over `color.text.heading`. A
cover's subtitle and any other heading in a band, such as an `h2`, need the colour in a rule of their own.
So do the `th` of an HTML table whose `thead` also holds text in a `td`, over `sla` or `invoice` in a design without
that token.

A `layout.css` may use Liquid, such as the report's `title`. What it prints there is CSS, not HTML, so it needs the filter
`css_escape`, inside quotes. A report may have no title, so ask for it first
([why](../concepts/template-layout.md#what-a-layout-gets)):

```liquid
{% if title %}
.ps-text::after { content: "{{ title | css_escape }}"; }
{% endif %}
```

### The rules of the folder

- The folder's name is the template's name. It starts with a lower-case letter or a digit, then
  holds only those, `-`, `_` and dots, at most 64 characters. A built-in template's name is refused,
  so an own template never takes the place of a built-in one unseen. Callers see the names in the
  [list](#the-list).
- The files lie directly in the template's folder, no other kind and no folder. A file's name follows the rule
  of a template's name. A name that starts with a dot is skipped, in `templates.dir` and in each template's
  folder: systems and editors put such files there.
- A link may lead to a file elsewhere in `templates.dir`, never out of it. Where `--template`, `template check` or
  `template preview` takes a folder outside `templates.dir`, a link may lead only to a file in that folder. The
  same holds for the folder of a template it extends, which may not be a link itself.
- The folder holds at most 32 templates, a template at most 32 files. Of more templates, the first 32 by name
  are loaded. A template's Liquid and CSS files have at most 1,000,000 bytes together: what the worker
  [parses](../concepts/templates.md#limits) for one render. Its pictures have at most 10 MiB together, and each
  keeps the limits of an [image](blocks.md#image) or an [SVG file](../concepts/svg.md).
- Each list of fonts in the design starts with Inter, JetBrains Mono or a font of `fonts.dir`
  ([a font without a file](../concepts/fonts.md#a-font-without-a-file)).
- The design has to print over the one of the template it extends and over the one of the default template. A
  page whose margins leave no room there is a problem ([what a design must
  keep](../concepts/design-tokens.md#what-a-design-must-keep)).
- A running server [takes changes over](../concepts/folders.md) within about 20 seconds, for a template
  and all that extend it at once. A command of the command line reads the folder when it starts. A render reads no file,
  and prints with the templates as they were when it began.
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
starts, and every report that uses another template prints. Only the templates that extend it are broken with it,
and the default template stops every print. The operator and the caller learn of it:

- The [log](operations.md#events) has an `error` line for each broken template, with the event `template_broken`, the file and the first problem in it. Templates beyond the first 32
  share one line.
- A request that names the template fails with [`template-broken`](problems.md#template-broken), with the
  same file and problem. So does one for a [report on the server](../concepts/reports.md) that uses it. A
  template that was fine before still prints as it was
  ([a broken file](../concepts/folders.md#a-broken-file)).
- `pagestone templates` and `pagestone reports` name the problems of each broken template and end with exit code 1.
  So check a template before you bring it to the server:

```text
pagestone: 1 template is broken and cannot be used. (template-broken)
  templates.dir, quarterly/template.json: Its version is major.minor.patch, such as 1.0.0.
```

A problem never quotes a Liquid or CSS file, apart from the name of a picture that does not exist; of
`template.json` it quotes at most the name of a field it does not know.

Only a folder that is missing or cannot be read is a wrong setting. It stops the start, and every
command that reads the settings, with [`settings-invalid`](cli.md#errors).

#### A broken logo

A logo is broken when it is no picture, is too large, or is one of several. It stops only the prints that show it:

- a cover without a logo of its own
- a report whose template has a `logo` in its header or footer

They fail with [`template-broken`](problems.md#template-broken), with the file and the reason. Everything else prints,
also with the templates that extend this one. One of them that has a logo of its own prints that. A logo that was
fine before still prints. The log, `pagestone templates` and `pagestone reports` name a broken logo as they name a
broken template.

A template whose `layout.css` or Liquid places the logo by its file name is broken as a whole.
