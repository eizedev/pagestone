---
title: Charts
description: How Pagestone draws line, bar, pie, gauge and heatmap charts of a data set on the server as SVG with ECharts - what a chart shows, how it takes the design and the locale, why labels stay text, and its limits.
---

# Charts

A chart shows numbers from the report as lines, bars, a pie, a gauge or a heatmap. Pagestone draws
it on the server with [ECharts](https://echarts.apache.org/) and places the finished SVG in the
page. The print page runs no script, so nothing is drawn there. The SVG passes the chart's profile
of the [SVG check](svg.md#a-charts-profile) on its way.

A report names what the chart shows: a chart type, a data set and its columns. Pagestone decides
how it looks. ECharts options, formatter functions and template strings are not part of a chart,
and a chart block with any field it does not know is refused. The report schema also says which
[fields](#fields) each chart type needs and takes, so validation refuses a pie with `series` at
that field, before any data is read. Whether a column is in the data set shows when the data is
read, as `validate` and a render read it.

A column of values holds numbers. A CSV column holds text, and so does a JSON number written as a
string, such as `"10.5"`, until the data set's [`types`](data.md#types) give the column the type
`number`, as the [example](#example) does. Without it, the chart fails with `block-value` at the
field that names the column, a series' `column` or `value`, and names the first row that holds
text. A blank cell of such a column is empty text too, and a gap only once the type is `number`.

## Fields

| Field | Chart types | What it is |
| --- | --- | --- |
| `chart` | all, required | `line`, `bar`, `pie`, `gauge` or `heatmap` |
| `data` | all, required | the name of a data set of the request |
| `title` | all | a title above the chart; a report usually prints a heading block instead |
| `category` | line, bar, pie: required | the column of the categories or slices, text or dates |
| `series` | line, bar: required | the columns of values, each with `column` and an optional `label` for the legend (default: the column's name); at most 24 |
| `value` | pie, gauge, heatmap: required | the column of the values; a gauge reads the one row of its data set |
| `x`, `y` | heatmap: required | the column that names each cell's column, and the one that names its row |
| `min`, `max` | gauge | the start and end of the scale, 0 and 100 by default |
| `label` | gauge | a word under the value, such as Availability |
| `area` | line | fill the area under each line |
| `stacked`, `horizontal` | bar | stack the series; bars from left to right |
| `donut` | pie | a ring with a hole in the middle |
| `share` | pie | print each slice's share of the whole below its value, or after it where the labels would crowd, with one fraction digit. A slice too small for 0.1% prints <0.1%, and one too large for 99.9% beside others >99.9% |
| `labels` | line, bar, heatmap | print each value |
| `number` | all | how every value shows: a [number format](../reference/formats.md#number-formats) |
| `date` | all | how categories that are dates show: a [date format](../reference/formats.md#date-formats) |

## Chart types

A category is text, a date, or a whole number such as a year, shown as its digits.

### Line and bar

One category per row of the data set, in the order of the data, and one series per value column.
Nothing is summed: a [pivot](../reference/blocks.md#pivot) does that. An empty value is a gap: no
bar, a break in the line. A chart with more than one series has a legend. Where the value axis
starts:

| Chart | Value axis | Why |
| --- | --- | --- |
| Bars, and a line with `area` | from zero | their length or area shows the value |
| A plain line | from the lowest to the highest value | a change between values close together shows, such as availability between 99.7 and 100 % |
| A plain line whose number format shows two labels of the axis as the same text, or when it has one value or all values equal | from zero | the labels could not tell the values apart, so 0.3 and 0.1 + 0.2 draw a flat line; more `digits` in `number` let the axis span them |

### Pie

One slice per row, labelled with its category and value instead of a legend, and with its share
with [`share`](#fields). A slice of 0 has no area, so it gets no label.

A pie that would mislead fails with `chart-value`: a negative slice, which has no size, and slices
that are all 0, which share no whole. So do slices in the `percent` number format that do not add
up to 100, give or take one point: each label would show a percentage its slice does not have. For
shares of other values, use `share`.

### Gauge

The value of a data set of one row, on a scale from `min` to `max`, 0 to 100 by default. `min` is
less than `max`.

### Heatmap

One row of the data set per cell, with its column, its row and its value. Columns and rows come in
the order they first appear. A cell nobody gives prints in the page colour with an outline and a
dash, so a reader tells it from the lowest value and from the page.

The scale has about six steps with round bounds, and each cell takes the shade of its step. A
value on a bound belongs to the step that starts there. The legend names each step with its
bounds in the chart's number format, one per line where they do not fit side by side; `labels`
prints the exact values. Values above 0, or all below it, run from `color.surface.subtle` to
`color.accent`. Values below 0 that reach 0 or above run from `color.chart.negative` through
`color.surface.subtle` at 0 to `color.accent`, each side up to the largest amount, so equal
amounts look equally strong. In black and white print the two sides look alike: set `labels`
where the sign matters.

## Example

This request draws a line, a bar, a pie, a gauge and a heatmap chart, each from its own data set.
It renders as written, such as with `pagestone render charts.json -o charts.pdf`.

```json
{
  "schemaVersion": 1,
  "data": [
    {
      "name": "uptime",
      "format": "csv",
      "types": [{ "column": "availability", "type": "number" }],
      "content": "month,availability\nJul,99.95\nAug,99.71\nSep,99.98\nOct,99.9\n"
    },
    {
      "name": "tickets",
      "format": "csv",
      "types": [
        { "column": "opened", "type": "number" },
        { "column": "closed", "type": "number" }
      ],
      "content": "quarter,opened,closed\nQ1,120,110\nQ2,98,102\nQ3,143,131\n"
    },
    {
      "name": "channels",
      "format": "csv",
      "types": [{ "column": "tickets", "type": "number" }],
      "content": "channel,tickets\nEmail,120\nPhone,45\nChat,80\n"
    },
    {
      "name": "current",
      "format": "csv",
      "types": [{ "column": "availability", "type": "number" }],
      "content": "availability\n99.95\n"
    },
    {
      "name": "incidents",
      "format": "csv",
      "types": [{ "column": "count", "type": "number" }],
      "content": "day,team,count\nMon,Web,3\nTue,Web,1\nMon,Mail,2\nTue,Mail,4\n"
    }
  ],
  "report": {
    "schemaVersion": 1,
    "sections": [
      {
        "blocks": [
          {
            "type": "chart",
            "chart": "line",
            "data": "uptime",
            "category": "month",
            "series": [{ "column": "availability", "label": "Availability" }],
            "number": { "style": "percent", "digits": 2 }
          },
          {
            "type": "chart",
            "chart": "bar",
            "data": "tickets",
            "title": "Tickets per quarter",
            "category": "quarter",
            "series": [
              { "column": "opened", "label": "Opened" },
              { "column": "closed", "label": "Closed" }
            ],
            "labels": true
          },
          {
            "type": "chart",
            "chart": "pie",
            "data": "channels",
            "category": "channel",
            "value": "tickets",
            "donut": true
          },
          {
            "type": "chart",
            "chart": "gauge",
            "data": "current",
            "value": "availability",
            "min": 99,
            "max": 100,
            "label": "Availability",
            "number": { "style": "percent", "digits": 2 }
          },
          {
            "type": "chart",
            "chart": "heatmap",
            "data": "incidents",
            "x": "day",
            "y": "team",
            "value": "count",
            "labels": true
          }
        ]
      }
    ]
  }
}
```

## Labels are text

Titles, categories, series names and slice labels are printed as written. Markup, a link, or a
`{name}` in a label shows as those characters and is never read as HTML or as an ECharts template.
Control characters are dropped, a tab too; a line break starts a new line.

Every category, every row and column of a heatmap, and every series in the legend prints:

| Where | A label's room | Lines |
| --- | --- | --- |
| Below the plot | the category's share of the plot's width | two |
| Beside horizontal bars and heatmap rows | a quarter of the chart's width | two, one where a bar or row is too low |
| In the legend | a third of the chart's width | one |
| A dense axis: less room than the first three characters of its widest label and an ellipsis, or a row lower than a line | every k-th label from the first, at the smallest fixed interval that keeps them a line apart, as for a line over 365 days | one, in full where its k categories hold it, else at least a quarter of the chart's width |

A label wraps at spaces, and its last line ends with an ellipsis when more would follow. A word
wider than its room is shortened with an ellipsis; a label of one such word alone breaks inside it.
Two labels side by side keep half a line apart. The room is measured with the widths of the body
font, Inter, as the PDF prints it; see [fonts](#fonts). Two different names that print as the same
label fail the chart with `chart-labels-ambiguous` at the field that holds them, such as `category`,
`x`, `y` or `series`: shorten them so they differ early on. At 480 points wide, six categories have
room for about 15 characters on each line, fewer beside wide value labels.

## Numbers and dates

A chart shows numbers and dates in the request's [locale](locale.md), with the same
[formats](locale.md#formats) as tables and KPIs. Every number, on an axis, on a bar, in a gauge or
on the scale of a heatmap, takes one number format, such as a percentage or a currency. Categories
that are dates take one date format: the block's `number` and `date`. Neither ECharts' own formats
nor the machine's locale or time zone ever show.

A value axis whose steps need more fraction digits than the format shows gets them, so values
between one and two thousandths get labels 0.0005 apart. A format with a fixed number of digits,
such as `digits` or a currency's own, then shows that many on every label of that axis, such as
0.0005 and 0.0010 on it. A large currency amount prints in full on the axis: `compact` shortens
it.

## Design

A chart takes its look from the [design tokens](design-tokens.md):

| What | Token |
| --- | --- |
| Series, in order; after the last, the first again ([telling series apart](#telling-series-apart)) | `color.chart.1` to `color.chart.8`, and on: a design may add `9` and up |
| The arc of a gauge, and the highest value of a heatmap | `color.accent`, with the track and grid lines in `color.line.default` |
| The lowest value of a heatmap, or 0 where its values cross it | `color.surface.subtle` |
| Values of a heatmap below 0, where they cross it | `color.chart.negative` |
| Text, and axis labels | `color.text.default`, `color.text.muted` |
| Axis lines and outlines | `color.line.strong` |
| Font, label and title size, the gauge's value | `font.family.body`, `font.size.small`, `font.size.h3`, `font.size.kpi` |
| Line widths, gaps | `border.width`, `border.width-strong`, `space.3`, `space.4` |

Some chart colours are light. A bar, a slice, a point or a line whose colour has less than 3:1
contrast against the page gets an outline in `color.line.strong`, as WCAG 2.2 asks for graphics. A
line's outline is a wider line beneath it, with its dash. A value printed on a fill takes
`color.text.default` or `color.text.on-accent`, whichever stands out more.

A colour token must be six-digit hex, and the font family plain names. A design with any other
value fails the chart with `chart-design`.

### Telling series apart

The default colours have different hues and lightness, so that neighbouring series stay apart for
readers with a colour vision deficiency (protanopia, deuteranopia, tritanopia) too. A test measures
each pair. In black-and-white print only the lightness is left, and eight colours cannot all differ
clearly in it, so a line chart does not rely on colour alone:

- Each line marks its points with a shape, in turn a circle, a square, a triangle and a diamond.
  The legend shows each series with its colour and shape. Over 60 points a line shows no points,
  and lines of one colour differ in their dash.
- After the last colour, the colours start again. A line of the second round is dashed, of the
  third dotted, and its shapes are shifted by one. So no two of the 24 series a chart may hold
  share colour and shape, in a design with six chart colours or more.
- Bars have no pattern: from the ninth series on, a bar takes the colour of the series eight
  before it, unless the design adds `color.chart.9` and up.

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

## Limits

A chart over a limit fails the render with a clear error, and nothing of it is drawn. ECharts lays
out a chart in one step that no timeout can stop, so the limits are checked before it starts. A
report draws at most 20 charts, counted before the first. Its charts draw at most 10,000 values
together, each chart's counted before it is drawn. Both are part of its
[print budget](limits.md#the-print-budget).

| Limit | Default | Why |
| --- | --- | --- |
| Label | 200 characters | a title, label, category or series name; longer text would be shortened anyway |
| Series | 24 per chart | a legend with more is not readable on a page |
| Categories | 1,000 per axis, or slices per pie | a label each needs room, and most would be hidden |
| Values | 10,000 per chart | series times categories, or heatmap cells: each becomes at least one shape |
| SVG | 4 MiB per chart | the page carries every chart, and printing takes time in proportion to it |
| Value | -10<sup>15</sup> to 10<sup>15</sup> | past any amount a report shows; the sums and ranges of the layout stay finite and exact |
| Largest value at least | 10<sup>-15</sup> either sign, unless all values are 0 | the mirror of the largest value; an axis of values all below about 10<sup>-19</sup> could not show its labels. A smaller value beside larger ones, such as the remainder of a sum, draws |

An error has a code and names the field and the limit, never a label or a value from the data:
`chart-shape`, `chart-value`, `chart-label-too-long`, `chart-labels-ambiguous`, `chart-too-many-series`,
`chart-too-many-categories`, `chart-too-many-values`, `chart-option`, `chart-design` and
`chart-output-too-large`. Its path is the block's place in the report; for `chart-design`, whose
cause is the request's design, it is the first chart that read it. What the block itself
names fails with a [block error](../reference/blocks.md#errors) at its field: a missing column, a
value that is no number, with its row, or a number or date format that cannot be used.
