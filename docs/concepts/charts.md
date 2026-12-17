---
title: Charts
description: How Pagestone draws line, bar, pie, gauge and heatmap charts on the server as SVG with ECharts - what a chart holds, how it takes the design and the locale, why labels stay text, and its limits.
---

# Charts

A chart shows numbers from the report as lines, bars, a pie, a gauge or a heatmap. Pagestone draws
it on the server with [ECharts](https://echarts.apache.org/) and places the finished SVG in the
page. The print page runs no script, so nothing is drawn there.

A caller sends what the chart shows: a type, labels and numbers. Pagestone decides how it looks.
ECharts options, formatter functions and template strings are not part of a chart, and a chart
with any field it does not know is refused.

```json
{
  "type": "bar",
  "title": "Tickets per quarter",
  "categories": ["Q1", "Q2", "Q3"],
  "series": [
    { "name": "Opened", "values": [120, 98, 143] },
    { "name": "Closed", "values": [110, 102, null] }
  ],
  "labels": true
}
```

The report schema has no chart block yet
([#155](https://github.com/eizedev/pagestone/issues/155)): it will take these fields and add where
the values come from in the data.

## Chart types

| Type | Fields | Options |
| --- | --- | --- |
| `line` | `categories`, `series` | `area`: fill under each line; `labels`: print each value |
| `bar` | `categories`, `series` | `stacked`, `horizontal`, `labels` |
| `pie` | `slices`, each with `label` and `value` | `donut`: a ring |
| `gauge` | `value` | `min` (default 0), `max` (default 100), `label`: a word under the value |
| `heatmap` | `x`, `y`, `values`: one row per `y`, one value per `x` | `labels` |

- Every type takes a `title`. A template usually prints the block's heading instead.
- A series has a `name` and one value per category. `null` is a gap: no bar, a break in the line.
- A category is text or a date. A date is shown in the request's date format.
- A pie slice has no negative value, and a gauge's `min` is less than its `max`.
- A line or bar chart with more than one series has a legend. A pie labels each slice instead.

## Labels are text

Titles, categories, series names and slice labels are printed as written. Markup, a link, or a
`{name}` in a label shows as those characters and is never read as HTML or as an ECharts template.
Control characters are dropped, a tab too; a line break starts a new line.

A label longer than its room is shortened with an ellipsis. ECharts measures the room with the
widths of the body font, Inter, as the PDF prints it; see [fonts](#fonts).

## Numbers and dates

A chart shows numbers and dates in the request's [locale](locale.md), with the same
[formats](locale.md#formats) as tables and KPIs. Every number, on an axis, on a bar, in a gauge or
on the scale of a heatmap, takes one number format, such as a percentage or a currency. Categories
that are dates take one date format. The chart block of the report schema will name both
([#155](https://github.com/eizedev/pagestone/issues/155)). Neither ECharts' own formats nor the
machine's locale or time zone ever show.

## Design

A chart takes its look from the [design tokens](design-tokens.md):

| What | Token |
| --- | --- |
| Series, in order; the ninth starts again at the first | `color.chart.1` to `color.chart.8` |
| The arc of a gauge, and the highest value of a heatmap | `color.accent`, with the track and grid lines in `color.line.default` |
| The lowest value of a heatmap | `color.surface.subtle` |
| Text, and axis labels | `color.text.default`, `color.text.muted` |
| Axis lines and outlines | `color.line.strong` |
| Font, label and title size, the gauge's value | `font.family.body`, `font.size.small`, `font.size.h3`, `font.size.kpi` |
| Line widths, gaps | `border.width`, `border.width-strong`, `space.3`, `space.4` |

Some chart colours are light, so that neighbouring series stand apart. A bar, a slice or a point
whose colour has less than 3:1 contrast against the page gets an outline in `color.line.strong`,
which has more, as WCAG 2.2 asks for graphics. A value printed on a fill takes `color.text.default`
or `color.text.on-accent`, whichever stands out more. A line has no outline: on a line chart,
the points carry the outline, and they show while a series has 60 points or fewer.

A colour token must be six-digit hex, and the font family plain names. A design with any other
value fails the chart with `chart-design`.

## Fonts

The PDF prints charts in the body font. To lay out labels, legends and titles, Pagestone measures
text with the advance widths of the regular and bold faces of Inter, in its Latin and Latin
Extended subsets. They come from the font files of Inter, and a test fails when they differ from
them. A character outside those subsets, such as a Greek or a Chinese one, counts as one em wide. A
design with another body font is measured as Inter, so its labels can be a little shorter or longer
than the room ECharts leaves.

A chart goes into the page inline, not as an image, so its text takes the fonts of the page. The
default design names DejaVu Sans after Inter, so a symbol in a label, such as `→` or `≥`, prints in
the symbol font where the page embeds it. A design with its own body font names `DejaVu Sans`
after it to keep that ([fonts](templates.md#fonts)). A diagram or an SVG
drawing is an image and carries only the body font ([SVG](svg.md#fonts)).

## Safe by more than one layer

Pagestone builds the ECharts options itself, from the checked chart and the design tokens. The SVG
ECharts returns then passes the chart's profile of the [SVG check](svg.md), with an allowlist:
shapes, text, gradients and clip paths, with each attribute checked for its form. A `style`
attribute keeps only font declarations. Anything else is dropped, such as links, images, scripts,
style elements, event handlers and foreign content. What stays keeps within the bounds and the
drawing cost every SVG of a report keeps within. Every id in the SVG starts with an id the template
gives, so two charts on one page never share one, and the same chart always gives the same SVG.

The SVG is meant for the HTML of the print page, placed inline as a template places it. It is no
standalone SVG file.

The print page is the other layer: it runs without JavaScript and loads nothing but `data:` URLs
([network requests](../network-requests.md)). ECharts makes no request of its own.

## Limits

A chart over a limit fails the render with a clear error, and nothing of it is drawn. ECharts lays
out a chart in one step that no timeout can stop, so the limits are checked before it starts.

| Limit | Default | Why |
| --- | --- | --- |
| Label | 200 characters | a title, label, category or series name; longer text would be shortened anyway |
| Series | 24 per chart | a legend with more is not readable on a page |
| Categories | 1,000 per axis, or slices per pie | a label each needs room, and most would be hidden |
| Values | 10,000 per chart | series times categories, or heatmap cells: each becomes at least one shape |
| SVG | 4 MiB per chart | the page carries every chart, and printing takes time in proportion to it |
| Size | 36 to 1,200 points wide and high | from a small inline chart to an A3 page |
| Value | -10<sup>15</sup> to 10<sup>15</sup> | past any amount a report shows; the sums and ranges of the layout stay finite and exact |

An error has a code and names the field and the limit, never a label or a value from the data:
`chart-shape`, `chart-value`, `chart-label-too-long`, `chart-too-many-series`,
`chart-too-many-categories`, `chart-too-many-values`, `chart-option`, `chart-design` and
`chart-output-too-large`. A value or date format the locale module cannot use fails with its own
`format` or `currency` error ([locale](locale.md#formats)).
