---
title: Templates
description: Which templates Pagestone brings, how an operator adds their own, how a template places a report's blocks on the page with the design tokens and the bundled fonts, which fields it gets, and the limits it renders within.
---

# Templates

A template turns a report into one HTML page for printing. It places the blocks, which the engine
has already rendered to HTML, and styles them with the design tokens and the bundled fonts. This
page is for operators and developers who choose or write templates.

## Choosing a template

A request picks a template by its name in the field `template`
([render request](../reference/schemas.md#the-render-request)). Without one, it gets the
[default template](../reference/templates.md#the-default-template).
A name the operator does not offer fails the render with `template-unknown`, whose message lists
the names on offer. Callers pick from the operator's templates only; sending a template of their
own comes later ([#44](https://github.com/eizedev/pagestone/issues/44)).

Pagestone brings five, each with an example request on the
[templates page](../reference/templates.md). An operator offers their own beside them
([your own templates](#your-own-templates)).

| Name | What it prints |
| --- | --- |
| `report` | the report's title, then each section with its title and its blocks |
| `report-landscape` | the same on landscape pages, for wide tables and pivots |
| `sla` | a service level report: the labels of key figures in capitals, each section title over a line |
| `invoice` | an invoice or a letter: a quiet title, the total of the lines set off |
| `documentation` | each section's title numbered, as a chapter |

## The page

The built-in templates print each page alike:

- The report's title stands at the top of each page, and the page number of all pages at the foot,
  as `3 / 12`: a number without words reads the same in every language. The first page shows the
  title as its headline, so its header stays empty. A title longer than 80 characters is cut
  short there and ends in an ellipsis.
- A [cover](../reference/layout-blocks.md#cover) has a page of its own, without header and page
  number. It still counts as a page.
- A table repeats its headings at the top of each page it goes on to.
- `report-landscape` turns the design's page, so a page that is already wide turns tall. There a
  pivot prints up to 18 columns of values instead of 12: 1.5 times as many, on a page 1.5 times as
  wide. The limit follows the template, not the page's size.
- A [section](../reference/schemas.md#landscape-sections) can turn its pages. Its limit of
  columns goes with the page: 1.5 times as many in landscape as upright.

A request's [design](design-tokens.md) can give a page of any size and margins. The header and the
page number stand in the top and bottom margins, so margins of less than about 10 mm leave them no
room.

## What a template gets

Templates are written in [Liquid](https://liquidjs.com/), rendered by LiquidJS. Each template has a
name, a version and a contract: the fields it expects, each required or optional. A template gets
the fields of its contract and nothing else. A render without a required field fails with
`template-contract` before the template runs.

| Field | What it holds |
| --- | --- |
| `title` | the report's title, when it has one |
| `lang` | the language of the report's text, from its [locale](locale.md), for `<html lang>` |
| `sections` | the sections in order, each with an optional `title`, its `blocks`, and an `orientation` when its page is turned |
| `stylesheet` | the CSS of the bundled fonts, the default design, the request's design and the blocks |

Each [block](../reference/blocks.md) is a finished HTML fragment. It is safe where it is made: every value from the caller is
escaped and text passes the [sanitiser](text.md). So a template places a block as it is, with
`raw`, and never as template source:

```liquid
<style>{{ stylesheet | raw }}</style>
{% for section in sections %}
  {% if section.title %}<h2>{{ section.title }}</h2>{% endif %}
  {% for block in section.blocks %}{{ block | raw }}{% endfor %}
{% endfor %}
```

Every other value a template writes with `{{ }}`, `echo` or `cycle` is escaped. A field that is missing is an error, not empty text,
except in an `if`, which can test an optional field.

Escaping for HTML is wrong inside a `<style>` element, where the browser reads CSS. Text from the
report goes into the stylesheet only through the filter `css_escape`, inside quotes: it turns every
character but a letter, a digit and a space into a CSS escape. The built-in templates write the
report's title into the page header this way:

```liquid
@page { @top-left { content: "{{ title | css_escape }}"; } }
```

## Writing a template

A template is a set of Liquid files: one it starts with and its partials. `include`, `render` and
`layout` name a partial of the same template, without quotes: `{% include header %}`. The name is
the file's name as written, never a path and never a value from the data. A template reads no file
from the disk. Its output starts with `<!doctype html>`, with nothing but white space before it: a
comment there makes the page print in quirks mode ([the print page](printing.md#the-print-page)).

A template takes every colour, font, size and distance from the
[design tokens](design-tokens.md) as CSS custom properties, such as
`font-size: var(--ps-font-size-body)`. The page's size, margins and colour come from them too, as
[`quarterly.css`](#your-own-templates) shows. The colour goes on the page, not the body, to fill the
margins.

The request's design comes after the default one in the stylesheet, so its tokens win.

A template whose page holds more than a portrait page can raise the block limits that depend on the
page, in its `blockLimits`. There is one: `pivotValueColumns`, the columns of values of a pivot, a
whole number of at least 1. `report-landscape` sets it to 18. A limit the operator sets for the
renders wins over the template's ([limits](limits.md#setting-the-limits)).

A template whose CSS prints each row of a table at least as high as the design's tokens make it
names its `page`: `portrait` for the design's page, `landscape` for the design's page turned. The
rows of its tables then count towards the report's pages before printing
([limits](limits.md#the-print-budget)), and a table too wide for the page prints in
[smaller text or in parts](tables.md#wide-tables). Every built-in template names it. Its columns
are measured with the design's body size, cell padding and page margins, so its CSS keeps to them. A
template whose CSS makes rows lower must leave it out. Its pages are then counted only while
printing, and a table too wide for them neither changes nor warns.

A template that names its `page` can also turn the pages of a
[section](../reference/schemas.md#landscape-sections). It sets `turnsSections` to `true`, takes the
field `stylesheet`, and gives each section with an `orientation` a class in quotes, on an element around the
section's title and blocks:

```liquid
<section{% if section.orientation %} class="ps-section-{{ section.orientation }}"{% endif %}>
```

The report's title goes with a turned first section when it stands right before it, in an `h1` or a
`header`. In any other element, it prints on a page of its own.

## Your own templates

The setting `templates.dir`, or the variable `PAGESTONE_TEMPLATES_DIR`, names a folder with the
operator's own templates ([configuration](../reference/configuration.md#the-templates)). Each folder
in it is one template, and a request picks it by the folder's name. The command line, the REST
server and MCP offer them beside the built-in ones. A running server
[takes changes over](folders.md).
In the [container image](../getting-started/container.md#what-the-compose-file-sets), mount it
read-only, such as `/srv/pagestone/templates:/templates:ro`, with
`PAGESTONE_TEMPLATES_DIR: /templates`; the container's user 10001 must be able to read its files.
A template is a folder like this:

```text
templates/
  quarterly/
    template.json
    quarterly.liquid
    quarterly.css
```

`template.json` says what the template is besides its files:

```json
{
  "version": "1.0.0",
  "fields": {
    "title": "optional",
    "lang": "required",
    "sections": "required",
    "stylesheet": "required"
  },
  "entry": "quarterly.liquid"
}
```

| Field | What it holds |
| --- | --- |
| `version` | `major.minor.patch`, such as `1.0.0` |
| `fields` | the [fields](#what-a-template-gets) it gets, each `required` or `optional` |
| `entry` | the file the render starts with, one of the template's files |
| `blockLimits` | optional: the block limits its page holds ([writing a template](#writing-a-template)) |
| `page` | optional: `portrait` or `landscape` ([writing a template](#writing-a-template)) |
| `turnsSections` | optional: `true` when it turns the pages of a section ([writing a template](#writing-a-template)) |

`quarterly.liquid` places the report, and includes its stylesheet by the file's name:

```liquid
<!doctype html>
<html lang="{{ lang }}">
<head>
<meta charset="utf-8">
<style>
{{ stylesheet | raw }}
{% include quarterly.css %}
</style>
</head>
<body>
{% if title %}<h1>{{ title }}</h1>{% endif %}
{% for section in sections %}
  {% if section.title %}<h2>{{ section.title }}</h2>{% endif %}
  {% for block in section.blocks %}{{ block | raw }}{% endfor %}
{% endfor %}
</body>
</html>
```

`quarterly.css` takes the page and the headings from the design tokens:

```css
@page {
  size: var(--ps-page-width) var(--ps-page-height);
  margin: var(--ps-page-margin-top) var(--ps-page-margin-outside) var(--ps-page-margin-bottom)
    var(--ps-page-margin-inside);
  background: var(--ps-color-surface-page);
}
h1 { font-size: var(--ps-font-size-h1); color: var(--ps-color-text-default); }
h2 { font-size: var(--ps-font-size-h2); color: var(--ps-color-text-default); }
```

With `PAGESTONE_TEMPLATES_DIR=/srv/pagestone/templates`, a request with `"template": "quarterly"`
prints with it. The [templates reference](../reference/templates.md#your-own-templates) holds the
rules of the folder, its limits, the trial render and what happens to a
[broken template](../reference/templates.md#a-broken-template).

An own template renders in the same worker, within the same [limits](#limits), as a built-in one.
It is trusted, as the operator's own code: it prints whatever its files hold. The worker bounds its
time, memory and output, but does not defend against the template's author. So the folder belongs
to the operator alone: whoever may write to it changes every report that picks its templates.

## Fonts

Pagestone brings Inter for text and JetBrains Mono for code, each in its regular and bold faces.
Each comes in its Latin and Latin Extended subsets, which cover the languages of Western, Central
and Northern Europe. No italic face is bundled, so italic text prints in a slanted form of the
regular face. They are installed with Pagestone from the
[Fontsource](https://fontsource.org/) packages, under the SIL Open Font License, and the
stylesheet embeds them as `data:` addresses: the print page loads nothing else. A diagram carries
the subsets of the body font its text uses in its image, so its labels print as they were
measured. That adds about 85 KB of HTML per diagram for Latin text, and about 210 KB when its text
also uses Latin Extended.

Arrows, check marks, shapes and maths operators such as `≥` are not in these subsets, nor are the
letters of other scripts. They print in DejaVu Sans, regular and bold, which the default design
names after Inter and after JetBrains Mono. It has Greek, Cyrillic, Armenian, Georgian and Hebrew
letters, about 165 Arabic characters, and about 1,900 symbols such as arrows and shapes. In code,
these characters break the column grid: DejaVu Sans is not a monospace font. Its
[licence](https://github.com/dejavu-fonts/dejavu-fonts/blob/master/LICENSE) allows commercial use,
changes and redistribution. A document gets the symbol font, about 950 KB of HTML, only when it
prints a character Inter has no glyph for. That character may be in the report's text or in the
template's files, written as itself or as a reference such as `&rarr;` or `\2192` in CSS. A design
that names its own font families can name `DejaVu Sans` after them to keep it. A symbol in a diagram
or an SVG drawing prints in a font of the machine: an image carries only the body font
([SVG](svg.md#fonts)).

A design's `fontFamily` token, such as `font.family.body`, prints in the first family of its list
that the document embeds or the machine has. Every document embeds `Inter` and `JetBrains Mono`;
`DejaVu Sans` only for a character they lack. Any other family, a generic one such as `sans-serif`
included, comes from the machine where it has one. So a design whose list starts with another
family, `DejaVu Sans` included, prints differently from machine to machine. The PDF still prints,
with the warning [`text-font-unavailable`](../reference/problems.md#text-font-unavailable) at that token.

No bundled font has Chinese, Japanese, Korean, Thai or Devanagari letters. DejaVu Sans has only a
few emoji, and lacks some symbols such as `ⓘ` or `⏱`. Such a character prints in a font of the
machine where it has one. The [container image](../getting-started/container.md) brings no other
font. There it falls back to DejaVu Sans, which has no glyph for it, so it prints as a missing-glyph
sign. The image check renders a Chinese title and finds only Inter and DejaVu Sans in the PDF. So a
report in these scripts prints differently from machine to machine. A render or a check of such a
report warns with [`text-glyph-missing`](../reference/problems.md#text-glyph-missing), which says
how many such characters it prints, never which. Fonts of an organisation's own are for the operator
to add ([#316](https://github.com/eizedev/pagestone/issues/316)); a request cannot bring font files.

## Limits

A template renders in a worker of its own. The worker ends at the first limit it meets, and the
render fails with the limit's code. The limits are fixed in this version: no setting changes them,
and every template, built-in or the operator's own, renders within them.

| Limit | Value | Code |
| --- | --- | --- |
| characters of template source parsed | 1,000,000 | `template-limit` |
| time LiquidJS renders, checked between the parts of a template | 5 s | `template-limit` |
| what filters and loops allocate, in characters and items | 50,000,000 | `template-limit` |
| the worker's heap | 512 MiB | `template-memory` |
| the template's render, from starting the worker | 10 s | `template-timeout` |
| the HTML, in UTF-8 bytes, counted while it renders | 64 MiB | `template-output` |

The largest report measured, 500 sections of 1,000 text blocks, rendered in about a second. The
heap stays at least six times the output limit, so a large page never comes close to the heap
limit. Each render gets a fresh worker, which sees no environment variable and none of an earlier
render. Each running render can take up to its heap; the server's slots bound them together
([capacity](../reference/operations.md#capacity)).

A worker is a thread of the Node.js process, not a process of its own. The limits end a template
that runs away, but an error that ends Node.js itself, rather than the worker, ends the whole
service. So Pagestone renders only the operator's templates for now, with LiquidJS pinned to a
checked release. A template from a caller needs a separate process;
[#44](https://github.com/eizedev/pagestone/issues/44) decides how.

## Errors

A render that fails ends with one of the codes above, or another code of the
[templates](../reference/problems.md#templates) section of the problems page, which says what each
means and what to do.

The message is Pagestone's own text with the template file, line and column. It holds no value from
the data and no path of the machine.
