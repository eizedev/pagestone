---
title: Templates
description: How a Pagestone template places a report's blocks on the page with the design tokens and the bundled fonts, which fields it gets, and the limits a template renders within.
---

# Templates

A template turns a report into one HTML page for printing. It places the blocks, which the engine
has already rendered to HTML, and styles them with the design tokens and the bundled fonts. This
page is for operators and developers who choose or write templates.

## Choosing a template

A request picks a template by its name in the field `template`
([render request](../reference/schemas.md#the-render-request)). Without one, it gets `report`.
A name the operator does not offer fails the render with `template-unknown`. Callers pick from the
operator's templates only; sending a template of their own comes later
([#44](https://github.com/eizedev/pagestone/issues/44)).

Pagestone brings one template today. An operator's own templates come with the server's
configuration ([#30](https://github.com/eizedev/pagestone/issues/30)); until then only code that
uses the engine can offer its own.

| Name | What it prints |
| --- | --- |
| `report` | the report's title, then each section with its title and its blocks |

The default templates for an SLA report, an invoice and documentation come with
[#20](https://github.com/eizedev/pagestone/issues/20).

## What a template gets

Templates are written in [Liquid](https://liquidjs.com/), rendered by LiquidJS. Each template has a
name, a version and a contract: the fields it expects, each required or optional. A template gets
the fields of its contract and nothing else. A render without a required field fails with
`template-contract` before the template runs.

| Field | What it holds |
| --- | --- |
| `title` | the report's title, when it has one |
| `lang` | the language of the report's text, from its [locale](locale.md), for `<html lang>` |
| `sections` | the sections in order, each with an optional `title` and its `blocks` |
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

## Writing a template

A template is a set of Liquid files: one it starts with and its partials. `include`, `render` and
`layout` name a partial of the same template, without quotes: `{% include header %}`. The name is
the file's name as written, never a path and never a value from the data. A template reads no file
from the disk.

A template takes every colour, font, size and distance from the
[design tokens](design-tokens.md) as CSS custom properties, such as
`font-size: var(--ps-font-size-body)`. The page size and margins come from them too:

```css
@page {
  size: var(--ps-page-width) var(--ps-page-height);
  margin: var(--ps-page-margin-top) var(--ps-page-margin-outside) var(--ps-page-margin-bottom)
    var(--ps-page-margin-inside);
}
```

The request's design follows the default design in the stylesheet, so each of its tokens takes the
place of the default one.

## Fonts

Pagestone brings Inter for text, in its regular and bold faces, and JetBrains Mono for code, in its
regular face. Each comes in its Latin and Latin Extended subsets, which cover the languages of
Western, Central and Northern Europe. No italic face is bundled, so italic text prints in a slanted
form of the regular face. They are installed with Pagestone from the
[Fontsource](https://fontsource.org/) packages, under the SIL Open Font License, and the
stylesheet embeds them as `data:` addresses: the print page loads nothing else. A diagram carries
the subsets of the body font its text uses in its image, so its labels print as they were
measured. That adds about 85 KB of HTML per diagram for Latin text, and about 210 KB when its text
also uses Latin Extended. A character outside the
subsets prints in a font of the machine.

## Limits

A template renders in a worker of its own. The worker ends at the first limit it meets, and the
render fails with the limit's code:

| Limit | Default | Code |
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
render. Each running render can take up to its heap; the limit on parallel jobs
([#33](https://github.com/eizedev/pagestone/issues/33)) bounds them together.

A worker is a thread of the Node.js process, not a process of its own. The limits end a template
that runs away, but an error that ends Node.js itself, rather than the worker, ends the whole
service. So Pagestone renders only the operator's templates for now, with LiquidJS pinned to a
checked release. A template from a caller needs a separate process;
[#44](https://github.com/eizedev/pagestone/issues/44) decides how.

## Errors

A render that fails ends with one of the codes above, or:

| Code | What it means |
| --- | --- |
| `template-unknown` | the request names a template the operator does not offer |
| `template-contract` | the template requires a field the render does not have |
| `template-syntax` | the template is no valid Liquid, or names a filter that does not exist |
| `template-render` | rendering failed, for example on a variable or a partial that does not exist |
| `template-crash` | the worker ended without a result |

The message is Pagestone's own text with the template file, line and column. It holds no value from
the data and no path of the machine.
