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
Format Module 2025.10). A token has a `$type` and a `$value`; groups nest tokens.

```json
{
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
```

Pagestone understands these types:

| `$type` | `$value` |
| --- | --- |
| `color` | an sRGB colour: `colorSpace` `srgb`, three `components` from 0 to 1, an optional `alpha` |
| `dimension` | a `value` and a `unit`: `px`, `rem`, `pt` or `mm` |
| `fontFamily` | a font name, or a list of names from first choice to fallback |
| `fontWeight` | a number from 1 to 1000 |
| `number` | a number, such as a line height |

Today the only design is Pagestone's own default, so these values are not checked yet. The token
schema of [#11](https://github.com/eizedev/pagestone/issues/11) will check each value of a design
from outside against its type. Token names use letters, digits, `_` and `-`.

DTCG allows only `px` and `rem` as units. Pagestone adds `pt` and `mm`, because a printed page is
measured in them ([decision 0003](../decisions/0003-design-tokens.md)).

A token can refer to another one: `{ "$value": "{color.accent}" }` takes the value of
`color.accent`. A group's `$type` passes to the tokens inside it that have none.

## The default design

The default design is neutral: a white page, one blue accent, Inter for text, JetBrains Mono for
code, and quiet grey lines on A4. Templates will fall back to it. A design of your own, checked
by the token schema, comes with [#11](https://github.com/eizedev/pagestone/issues/11). The groups:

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
colours and strong lines at least 3:1, as WCAG 2.2 asks. A test checks each pair. The chart
colours are not checked against the page yet; that comes with the charts
([#16](https://github.com/eizedev/pagestone/issues/16)).

## In a template

Each token is a CSS custom property: `--ps-` and its path, joined with hyphens. A template writes
`color: var(--ps-color-text-muted)` and `margin-block: var(--ps-space-4)`.

Pagestone's own code and stylesheets use no colour or absolute length of their own. A check fails
on a hex colour, a colour function or a `px`, `pt` or `mm` value outside the tokens. In CSS it
also fails on a colour name, and in code on a number given to a style property such as `fontSize`.
It reads TypeScript, JavaScript and CSS files; template files join it with the templates.
[Contributing](https://github.com/eizedev/pagestone/blob/main/CONTRIBUTING.md#check-your-change)
says how it works.
