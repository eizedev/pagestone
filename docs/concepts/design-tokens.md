---
title: Design tokens
description: How Pagestone describes the look of a PDF with design tokens in the DTCG format, the token groups of the default design, and the CSS custom properties templates read.
---

# Design tokens

Design tokens hold every colour, font, size and distance of a PDF. The templates, which come with
[#19](https://github.com/eizedev/pagestone/issues/19), will refer to them by name and write no
value of their own, so a change to a token reaches every template that uses it.

## The format

Tokens follow the [DTCG format](https://www.designtokens.org/tr/2025.10/format/) (Design Tokens
Format Module 2025.10). A token has a `$type` and a `$value`; groups nest tokens. A design file
holds the tree under `tokens`, beside the `schemaVersion` of the
[token schema](../reference/schemas.md#design-tokens):

```json
{
  "$schema": "https://pagestone.eize.dev/schemas/tokens-1.json",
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
| `color` | an sRGB colour: `colorSpace` `srgb`, three `components` from 0 to 1, an optional `alpha` |
| `dimension` | a `value` and a `unit`: `px`, `rem`, `pt` or `mm`, at most 14400 `pt` (5080 `mm`) either way, the largest PDF page side ([limits](../reference/schemas.md#limits)) |
| `fontFamily` | a font name, or a list of names from first choice to fallback |
| `fontWeight` | a number from 1 to 1000 |
| `number` | a number from -1000 to 1000, such as a line height ([limits](../reference/schemas.md#limits)) |

The token schema checks each value of a design against its type, so text such as `</style>` never
reaches a stylesheet. Token names use letters, digits, `_` and `-`, so each is a valid part of a CSS
name, and no name a JavaScript object already has, such as `constructor`.

DTCG allows only `px` and `rem` as units. Pagestone adds `pt` and `mm`, because a printed page is
measured in them ([decision 0003](../decisions/0003-design-tokens.md)). It reads a part of DTCG and
ignores the data of other tools in `$extensions`; the
[token schema](../reference/schemas.md#design-tokens) lists that part.

A token can refer to another one: `{ "$value": "{color.accent}" }` takes the value of
`color.accent`. A group's `$type` passes to the tokens inside it that have none.

## The default design

The default design is neutral: a white page, one blue accent, Inter for text, JetBrains Mono for
code, and quiet grey lines on A4. Templates will fall back to it. The groups:

| Group | Holds |
| --- | --- |
| `color` | the accent, text, surfaces, lines, status colours (`ok`, `warn`, `bad`) and eight chart series |
| `font` | the families, a size for each role (`body`, `h1` to `h3`, `small`, `code`, ...), weights and line heights |
| `space` | one scale for every gap, padding and margin, from `1` (smallest) to `6` |
| `border` | line widths and the corner radius |
| `page` | the sheet's width and height, and its margins |

The [generated stylesheet](https://github.com/eizedev/pagestone/blob/main/src/engine/tokens/generated/default.css)
lists every token with its value. Token names are public interface: a release may add one, and
renaming or removing one is a break ([versioning](../versioning.md#what-is-public-interface)).

Text in the default design has a contrast of at least 4.5:1 against its background, and status
colours and strong lines at least 3:1, as WCAG 2.2 asks. A test checks each pair. Some chart
colours are lighter, so that neighbouring series stand apart: a chart outlines them in
`color.line.strong` ([charts](charts.md#design)).

## In a template

Each token is a CSS custom property: `--ps-` and its path, joined with hyphens. A template writes
`color: var(--ps-color-text-muted)` and `margin-block: var(--ps-space-4)`.

Pagestone's own code and stylesheets take their colours and absolute lengths from the tokens. A
check fails on any other, apart from a short list of exceptions with their reasons.
[Contributing](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#check-your-change)
says what it reads and how the exceptions work.
