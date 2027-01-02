---
title: A layout of your own
description: How to write the Liquid and CSS of a template whose layout is its own, which fields it gets, how it turns pages and places pictures, and a complete example.
---

# A layout of your own

Most [templates](templates.md#your-own-templates) need no Liquid: a design, a logo and a few rules in
`layout.css` change the look of a built-in layout. Write a layout of your own when the report's parts
have to stand in another order or in other HTML. This page is for whoever writes one.

A template gets a layout of its own in one of two ways:

- **`layout.liquid`** takes the place of the layout of the template it extends. The files of that template
  stay, so yours can build on them: `{% layout document.liquid %}` starts from the page of the built-in
  ones, with its header and page number.
- **`entry`** in `template.json` names the Liquid file to start with. Without `extends`, such a template stands
  alone, as [`quarterly`](#an-example) does: it takes nothing from another template.

A layout that does not start from `document.liquid` prints on a page of its own making. Unless its CSS takes them from
the [design tokens](#writing-the-liquid), it gets the browser's default paper, without your margins, and no page number. The
report's title in the header is missing too: only the `header` and `footer` of `template.json` still print.

Either way, `page`, `turnsSections` and `blockLimits` describe the layout, so a template with Liquid of its own sets
them itself. The `fields` come from the template it extends unless it names its own.

## What a layout gets

Templates are written in [Liquid](https://liquidjs.com/), rendered by LiquidJS. Each template has a
name, a version and a contract: the fields it expects, each required or optional. A template gets
the fields of its contract and nothing else. A render without a required field fails with
`template-contract` before the template runs.

| Field | What it holds |
| --- | --- |
| `title` | the report's title, when it has one |
| `lang` | the language of the report's text, from its [locale](locale.md), for `<html lang>` |
| `sections` | the sections in order, each with an optional `title`, its `blocks`, and an `orientation` when its page is turned |
| `stylesheet` | the CSS of the fonts, the default design, the template's design and the blocks |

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
{% if title %}
@page { @top-left { content: "{{ title | css_escape }}"; } }
{% endif %}
```

## Writing the Liquid

A template is a set of Liquid files: one it starts with and its partials. `include`, `render` and
`layout` name a partial of the same template, without quotes: `{% include header %}`. The name is
the file's name as written, never a path and never a value from the data. A template reads no file
from the disk. Its output starts with `<!doctype html>`, with nothing but white space before it: a
comment there makes the page print in quirks mode ([the print page](printing.md#the-print-page)).

A template takes every colour, font, size and distance from the
[design tokens](design-tokens.md) as CSS custom properties, such as
`font-size: var(--ps-font-size-body)`. The page's size, margins and colour come from them too, as
[`quarterly.css`](#an-example) shows. The colour goes on the page, not the body, to fill the
margins.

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

## Pictures

The filter `picture` gives the address of a [picture](templates.md#pictures) of the template by its file's name:

```liquid
<img src="{{ "stamp.svg" | picture }}" alt="">
```

A name that no picture has fails the trial render, with the file and the line.

## An example

A layout with a contract of its own is a folder like this:

```text
templates/
  quarterly/
    template.json
    quarterly.liquid
    quarterly.css
```

`template.json` says which fields it gets, and the file it starts with:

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

`quarterly.css` takes the page, the font and the headings from the design tokens:

```css
@page {
  size: var(--ps-page-width) var(--ps-page-height);
  margin: var(--ps-page-margin-top) var(--ps-page-margin-outside) var(--ps-page-margin-bottom)
    var(--ps-page-margin-inside);
  background: var(--ps-color-surface-page);
}
body { font-family: var(--ps-font-family-body); }
h1 { font-size: var(--ps-font-size-h1); color: var(--ps-color-text-heading); }
h2 { font-size: var(--ps-font-size-h2); color: var(--ps-color-text-heading); }
```

A request with `"template": "quarterly"` prints with it once the folder lies in `templates.dir`.
