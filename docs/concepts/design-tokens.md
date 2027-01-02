---
title: Design tokens
description: How Pagestone describes the look of a PDF with design tokens in the DTCG format, the token groups of the default design, and the CSS custom properties templates read.
---

# Design tokens

Design tokens hold every colour, font, size and distance of a PDF. The
[templates](templates.md) refer to them by name and write no value of their own, so a change to a
token reaches every template that uses it.

## The format

Tokens follow the [DTCG format](https://www.designtokens.org/tr/2025.10/format/) (Design Tokens
Format Module 2025.10). A token has a `$type` and a `$value`; groups nest tokens. A design
holds the tree under `tokens`, beside the `schemaVersion` of the
[token schema](../reference/schemas.md#design-tokens):

```json
{
  "$schema": "https://pagestone.dev/schemas/tokens-1.json",
  "schemaVersion": 1,
  "tokens": {
    "color": {
      "accent": {
        "$type": "color",
        "$value": { "colorSpace": "srgb", "components": [0.15, 0.39, 0.92] }
      }
    },
    "space": {
      "4": { "$type": "dimension", "$value": { "value": 8, "unit": "pt" } }
    }
  }
}
```

Pagestone understands these types:

| `$type` | `$value` |
| --- | --- |
| `color` | an sRGB colour: `colorSpace` `srgb`, three `components` from 0 to 1, an optional `alpha`, which [charts](charts.md#design) and [diagrams](diagrams.md#the-design) refuse below 1 |
| `dimension` | a `value` and a `unit`: `px`, `rem`, `pt` or `mm`, at most 14400 `pt` (5080 `mm`) either way, the largest PDF page side ([limits](../reference/schemas.md#limits)) |
| `fontFamily` | a font name, or a list of names from first choice to fallback; a first name other than `Inter`, `JetBrains Mono` or a font of the operator's is [refused](fonts.md#a-font-without-a-file) |
| `fontWeight` | a number from 1 to 1000 |
| `number` | a number from -1000 to 1000, such as a line height ([limits](../reference/schemas.md#limits)) |

To turn a hex colour or values from 0 to 255 into `components`, divide each channel by 255:
`#ff6600` is 255, 102, 0, so `[1, 0.4, 0]`.

The token schema checks each value of a design against its type, so text such as `</style>` never
reaches a stylesheet. Token names use letters, digits, `_` and `-`, so each is a valid part of a CSS
name, and no name a JavaScript object already has, such as `constructor`.

DTCG allows only `px` and `rem` as units. Pagestone adds `pt` and `mm`, because a printed page is
measured in them ([decision 0003](../decisions/0003-design-tokens.md)). It reads a part of DTCG and
ignores the data of other tools in `$extensions`; the
[token schema](../reference/schemas.md#design-tokens) lists that part.

A token can refer to another one: `{ "$value": "{color.accent}" }` takes the value of
`color.accent`. A group's `$type` passes to the tokens inside it that have none.

## Where a design stands

A design is the file `design.json` in the folder of a [template](templates.md#your-own-templates), in
[the format](#the-format) above and at most 1 MiB. It holds only the tokens that differ. Each other one comes
from the template it extends, then from the operator's default template, then from Pagestone's
[default design](#the-default-design) ([the order of the look](templates.md#the-order-of-the-look)). A
request can also send the same document [for one print](templates.md#a-look-for-one-print), as `template.design`. A report on
the server holds none: it names a template.
[Make your own template](../getting-started/own-template.md) leads from a finished design to yours.

A token that refers to another one follows it across the designs. When the company's template has
`color.link` as `{color.accent}` and a template that extends it sets `color.accent`, its links change too. Where
a token takes the place of a whole group below it, or the other way round, the stronger one stands and the
other is left out.

The file is checked when it is read, and a sent design with its request: against the schema, [what a design must keep](#what-a-design-must-keep),
and what a [chart](charts.md#design) and a [diagram](diagrams.md#the-design) need of one. With a problem in
the file, the template is [broken](../reference/templates.md#a-broken-template), and `pagestone templates` and
`template check` name all they find in it, each with its place and the reason. A mistake in another file, such as
`template.json`, can hide some until it is corrected. A list of fonts that starts with one neither Pagestone nor the operator brings is
[a problem too](fonts.md#a-font-without-a-file): no PDF embeds it.

## The default design

The default design is neutral: a white page, one blue accent, Inter for text, JetBrains Mono for
code, and quiet grey lines on A4. [A template](#where-a-design-stands) takes the
place of its tokens. The groups:

| Group | Holds |
| --- | --- |
| `color` | the accent, text and headings, surfaces, lines, the lines of a diagram, status colours (`ok`, `critical`), the chart series (eight in the default design, and a design may add more) and `chart.negative` for the values of a heatmap below 0 |
| `font` | the families, a size for each role (`body`, `h1` to `h3`, `small`, `chart`, `code`, ...), weights and line heights |
| `space` | one scale for every gap, padding and margin, from `1` (smallest) to `6` |
| `border` | line widths and the corner radius |
| `page` | the sheet's width and height, and its margins |
| `logo` | the width and height a cover's logo fits in |

`color.text.heading` colours every heading, the title of a cover, and the headings over a table's columns. Unset, each keeps
the colour it has in its template: the text colour, or the muted one over the tables of `sla` and `invoice`.

[Design token names](../reference/design-tokens.md) lists every token with its CSS property and
its value, and says how the names are built. Token names are public interface: a release may add
one, and renaming or removing one is a break ([versioning](../versioning.md#what-is-public-interface)).

Text in the default design has a contrast of at least 4.5:1 against its background, as have the status
colours, in which a key figure prints its deviation. Strong lines have at least 3:1, as WCAG 2.2 asks. A test checks each pair. Some chart colours
are lighter, so that neighbouring series stand apart: a chart outlines their bars, slices, points
and lines in `color.line.strong` ([charts](charts.md#design)). In a design of your own, these
contrasts are up to you: Pagestone checks only the default design's. On a dark page, for example,
set light values for `color.status.ok` and `color.status.critical`, 4.5:1 against `color.surface.page`, and
for `color.line.strong` and `color.chart.negative`, 3:1.

The built-in templates paint the whole sheet in `color.surface.page`: the margins, with the header
and the page number in them, as well as the content.

## What a design must keep

The templates read the default design's tokens as lengths and numbers of the page. A design is
checked against them when it is read, as it will print: over the design of the template it extends, over the
one of the default template, and with the default design's tokens where none of them has one. A token of a
design below that refers to one of this design prints its value, so it is checked with it. Each error sits at a token of the design; a
`pageMargins` error also names the other tokens of its side.

| Rule | Tokens | Code |
| --- | --- | --- |
| The margins across each side leave room on the page. | `page.margin.inside` and `page.margin.outside` within `page.width`; `page.margin.top` and `page.margin.bottom` within `page.height` | `pageMargins` |
| The page, the type and the logo have a size. | `page.width`, `page.height`, the `font.size`, `font.line-height` and `logo` tokens above zero | `tokenRange` |
| Distances are not negative. | the `page.margin`, `space` and `border` tokens zero or more | `tokenRange` |
| These tokens keep their type. | the tokens above are `dimension`s, `font.line-height` tokens `number`s | `typeMismatch` |
| No two tokens make one CSS property ([in a template](#in-a-template)). A token of the design changes a default token only at that token's own path: `border.width-strong` is refused, with the hint to write `border.width.strong`. | every token of the design, against the design and the default design | `cssNameClash` |
| A token stands where the default design has a token or nothing. Where it has a group, such as `border.width`, a token is refused with one of the group's tokens as the hint; inside a default token, such as `color.accent.hover`, too. | every token of the design, against the default design | `tokenPath` |

Lengths compare across units: 72 `pt` or 25.4 `mm` to the inch, 96 `px`, and a `rem` as 16 `px`.
The margins are checked against the page as the design sets it, upright: a landscape template turns
it. A token the default design does not have, such as a design's own `border.color` or
`brand.offset`, is free. `template check`, and the answer to a request that sends the design, warn of one that nothing uses, which is often a slip in the name
([`design-token-unknown`](../reference/problems.md#design-token-unknown)).

The smallest text has a floor that warns instead of failing. When a design sets `font.size.small`
or `font.size.chart` below 7 pt, the report still prints, with the warning
[`text-too-small`](../reference/problems.md#text-too-small), which names the token. The default design's
7.5 pt is above the floor.

## In a template

Each token is a CSS custom property: `--ps-` and its path, joined with hyphens. A template writes
`color: var(--ps-color-text-muted)` and `margin-block: var(--ps-space-4)`.

Pagestone's own code and stylesheets take their colours and absolute lengths from the tokens. A
check fails on any other, apart from a short list of exceptions with their reasons.
[Contributing](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#check-your-change)
says what it reads and how the exceptions work.
