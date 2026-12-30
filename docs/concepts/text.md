---
title: Text
description: How Pagestone prints Markdown and HTML fragments from wikis, GitHub or GitLab in the report's design - what a text block keeps, what it drops, where links may point, and its limits.
---

# Text

A text block holds Markdown or an HTML fragment, for example a page from a wiki, GitHub or GitLab.
Pagestone prints it in the report's design. Both formats take the same path, which treats the
caller's text as untrusted: Pagestone keeps the words and their structure, and drops everything that
could run code, load something or change the design. A block that lost something prints with the
warning [`text-content-dropped`](../reference/problems.md#text-content-dropped). It counts what
went by kind, such as link addresses, images and `style` attributes, and names none of it.

```json
{ "type": "text", "format": "markdown", "content": "## Uptime\n\nAll services met the **SLA**." }
```

`format` is `markdown` or `html`. Pagestone never guesses it from the content.

In the built-in templates, the headings of a text print below the section's title, all bold:

- `#` and `##` print in the size of a level 3 heading block.
- `###` to `######` print in the body's size.

A table looks like a [table block](../reference/blocks.md#table), with a rule under its header,
and keeps the alignment of its columns. A code block stands on `color.surface.subtle`. A quote
(`>` in Markdown, `blockquote` in HTML) has a rule in `color.line.strong` at its start. A link
prints in `color.accent` and underlined, so it reads as a link in grey too; a link that lost its
address prints as plain text.

## Markdown

Markdown follows [CommonMark](https://commonmark.org/), with GitHub's
[tables and strikethrough](https://github.github.com/gfm/).

- Raw HTML in Markdown is printed as text, as you wrote it.
- An image prints as its alternative text, and the block warns that it left an image out. Images
  come as image blocks, with their own limits ([#14](https://github.com/eizedev/pagestone/issues/14)).
- A bare address stays text. Write a link as `[text](https://...)` or `<https://...>`.

## HTML fragments

An HTML fragment is a part of a page: headings, paragraphs, lists, tables. A whole page with its own
styles and scripts is a template, not a text block. Pagestone keeps these elements and drops
every other one:

| Kind | Elements |
| --- | --- |
| Structure | `p`, `br`, `hr`, `div`, `span`, `h1` to `h6`, `blockquote`, `figure`, `figcaption` |
| Inline | `a`, `strong`, `b`, `em`, `i`, `u`, `s`, `del`, `ins`, `mark`, `small`, `sub`, `sup`, `abbr`, `cite`, `dfn`, `q`, `time` |
| Code | `code`, `pre`, `kbd`, `samp`, `var` |
| Lists | `ul`, `ol`, `li`, `dl`, `dt`, `dd` |
| Tables | `table`, `caption`, `colgroup`, `col`, `thead`, `tbody`, `tfoot`, `tr`, `th`, `td` |

- A dropped element keeps its text, except scripts, styles and the like, which go with their
  content.
- The attributes that stay are `href`, `id`, `title`, `lang`, `dir`, `datetime`, and the layout
  attributes of lists and tables: `align`, `colspan`, `rowspan`, `scope`, `span`, `start`,
  `reversed` and `type`.
- `style` and `class` are dropped: the text takes the report's design.
- An `id` stays as written, so a link to `#name` can reach it. Choose ids that no other block uses.
  An id that is also the name of a property of a web page, such as `title`, `links` or `forms`, is
  dropped. So is an id that starts with `ps-`, as the ids Pagestone gives the page do, such as a
  chart's.
- Images, SVG, MathML, forms, frames, audio and video are dropped.

## Links

A link points to `https`, `mailto` or a place in the document (`#name`), as in every PDF Pagestone
makes. Any other address is dropped:

- In HTML, and in Markdown for `http` or a relative path, the link keeps its text and loses its
  address. The block warns that it left a link address out.
- The same goes for an address that is not valid, and for a `mailto` link with a field other than
  `subject`, `body`, `cc` and `bcc`: some mail programs attach a file for `attach`.
- With [named values](values.md#a-value-is-data), an address also goes when a value would break it or
  change where it leads, such as to another host. The warning then says that a value is the cause.
- In Markdown, a link to `javascript:`, `vbscript:`, `file:` or `data:` is no link at all: its source
  is printed as written.

## Safe by more than one layer

Sanitising is one layer of its own. The print page is another: it runs without JavaScript and loads
nothing but `data:` URLs ([network requests](../network-requests.md)). Neither relies on the other.
A template places the result as HTML, as a value and never as template source: text that looks like
a template expression, such as `{{ name }}`, is printed as it is. Only a report that declares
[named values](values.md) has its own placeholders filled in. That happens after sanitising, and
each value stands there escaped.

## Limits

A block over a limit fails the render, and nothing of the block is printed. The error has the
limit's code and points at the block's `content`, such as `/report/sections/0/blocks/1/content`.
Its message names the limit, a size in KiB, and the setting that raises it, where there is one.

| Limit | Setting | Default | Code | Why |
| --- | --- | --- | --- | --- |
| Source | `limits.text.sourceBytes` | 256 KiB | `text-source-too-large` | a long chapter is well under it, and every step takes time in proportion to it |
| HTML | `limits.text.outputBytes` | 1 MiB | `text-output-too-large` | HTML can grow far beyond its source: a Markdown link reference is written once and used many times, and the HTML parser repeats formatting left open. The limit is checked while the HTML is read, before sanitising |
| Table cells | `limits.text.tableCells` | 20,000 per block | `text-table-too-large` | as many as the report's [print budget](limits.md) prints. In Markdown, a row with fewer cells than its header is filled up to its width, so a short source can describe a huge table. The count of a Markdown table runs to the next blank line, so leave one after the table: other text right below it counts as rows |
| Nesting | `limits.text.nestingDepth` | 100 elements deep | `text-nesting-too-deep` | no printed text needs more, and deep nesting makes sanitising slow; elements left open count as nested |
| Parts of an element | none, it is fixed | 1,000 attributes of one element, and 1,000 `option` and `slot` elements | `text-too-complex` | a report prints few attributes and neither element, and many of them make sanitising slow |

The limits are the operator's [settings](../reference/configuration.md#the-limits-of-a-render). The
table cells of every text block also count towards the report's print budget, with the cells of
its other blocks. So do the elements and the bytes of the sanitised HTML of every text block
([text elements and bytes](limits.md#the-print-budget)).

A text block is converted and sanitised in Node.js, on the thread that answers every other request.
What that costs, measured: [text blocks](../reference/operations.md#text-blocks).
