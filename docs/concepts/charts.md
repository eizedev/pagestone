---
title: Charts
description: How Pagestone draws line, bar, pie, gauge and heatmap charts of a data set on the server as SVG with ECharts - what a chart shows, how it takes the design and the locale, why labels stay text, and its limits.
---

# Charts

A chart shows numbers from the report as lines, bars, a pie, a gauge or a heatmap. Pagestone draws
it on the server with [ECharts](https://echarts.apache.org/) and places the finished SVG in the
page. The print page runs no script, so nothing is drawn there. The SVG passes the chart's profile
of the [SVG check](svg.md#a-charts-profile) on its way.

A report names what the chart shows: a chart type, a data set and its columns. Pagestone decides how
it looks. ECharts options, formatter functions and template strings are not part of a chart, and a
chart block with any field it does not know is refused. The report schema also says which
[fields](#fields) each chart type needs and takes, so validation refuses a pie with `series` at that
field, before any data is read. Whether a column exists in the data set is checked when the data is
read, by `validate` and by a render.

A column of values holds numbers. A CSV column holds text, and so does a JSON number written as a
string, such as `"10.5"`, until the data set's [`types`](data.md#types) give the column the type
`number`, as the [chart example](chart-example.md) does. Without it, the chart fails with `block-value` at
the field that names the column, a series' `column` or `value`, and names the first row that holds
text. A blank cell of such a column is empty text too, and a gap only once the type is `number`.

## Fields

| Field | Chart types | What it is |
| --- | --- | --- |
| `chart` | all, required | `line`, `bar`, `pie`, `gauge` or `heatmap` |
| `data` | all, required | the name of a data set of the request |
| `title` | all | a title above the chart; a report usually prints a heading block instead |
| `category` | line, bar, pie: required | the column of the categories or slices, text or dates |
| `series` | line, bar: required | the columns of values, each with `column` and an optional `label` for the legend (default: the column's name); at most 24 by default (`limits.chart.series`, [limits](#limits)) |
| `value` | pie, gauge, heatmap: required | the column of the values; a gauge reads the one row of its data set |
| `x`, `y` | heatmap: required | the column that names each cell's column, and the one that names its row |
| `min`, `max` | gauge | the start and end of the scale, 0 and 100 by default. A value that prints beyond `max` fills the arc and gets ▴ after it, such as 120 ▴; one below `min` leaves the arc empty and gets ▾. Both warn: `gauge-above-max`, `gauge-below-min` |
| `label` | gauge | a word under the value, such as Availability |
| `area` | line | fill the area under each line |
| `stacked`, `horizontal` | bar | stack the series; bars from left to right |
| `donut` | pie | a ring with a hole in the middle |
| `share` | pie | print each slice's share of the whole below its value, or after it where the labels would crowd, with one fraction digit. A slice too small for 0.1% prints <0.1%, and one too large for 99.9% beside others >99.9% |
| `labels` | line, bar, heatmap | print each value, where each fits its bar, point or cell; where one does not, the chart prints none. Beside horizontal bars the bars get shorter, so that each value prints whole; the plot keeps at least a quarter of the chart's width |
| `target` | line, bar | one value the others are measured against, with its `label`: a dashed line across the plot; see [target](#target) |
| `valueAxis` | line, bar | the value axis: a `title` that names what it counts and its unit, such as Downtime (min), and its `min` and `max`; see [line and bar](#line-and-bar) |
| `categoryAxis` | line, bar | the category axis: a `title`, such as Service |
| `number` | all | how every value shows: a [number format](../reference/formats.md#number-formats) |
| `date` | all | how categories that are dates show: a [date format](../reference/formats.md#date-formats) |

## Chart types

A category is text, a date, or a whole number such as a year, shown as its digits. Categories stand
at equal distances in the order of the data, which a chart does not sort, and so do dates and times.
A gap in time is not drawn: a month without a row looks like any other step, and so does the hour a
clock change skips. On a line or bar chart, a row for the missing month with an empty value in a
column of type `number` shows the gap. When the clock goes back, a line, a bar or a pie prints the
times of the repeated hour twice, and a heatmap fails with `block-value`, as two of its cells would
share one place. The time zone `UTC`, the default unless the request or the operator sets another in
the [locale](locale.md#resolution-order), avoids both: a `datetime` with an offset or `Z` then shows
its time in UTC rather than local time.

### Line and bar

One category per row of the data set, and one series per value column.
Nothing is summed: a [pivot](../reference/blocks.md#pivot) does that. An empty value is a gap: no
bar, a break in the line. A chart with more than one series has a legend. Where the value axis
starts and ends:

| Chart | Value axis | Why |
| --- | --- | --- |
| Bars, and a line with `area` | from zero | their length or area shows the value |
| A plain line | from the lowest to the highest value | a change between values close together shows, such as availability between 99.7 and 100 % |
| A plain line whose number format shows two labels of the axis as the same text, or when it has one value or all values equal | from zero | the labels could not tell the values apart, so 0.3 and 0.1 + 0.2 draw a flat line; more `digits` in `number` let the axis span them |
| Any of them whose values are all 0, unless `max` is above 0 or `min` is below 0 | 0 to 1, with these two labels alone; with a `max` of 0 or less, -1 to 0 | a month without incidents reads as counts, not as fractions |
| Any of them with `valueAxis.min`, `valueAxis.max` or both | from `min` where it is set, to `max` where it is set; the other end as above | the report sets the span, such as 99 to 100 % for an availability target; a value or a target beyond either extends the axis to it and is never cut off |

Bars and areas keep zero on their axis: a `min` above 0 or a `max` below 0 fails with `chart-value`
at that field. A plain line's value axis often does not start at 0. Such an axis has no base line:
a break mark at its foot, two zigzags across the start of the lowest grid line, shows that this
line is not zero.

An end set with `min` or `max` has its label. A step label less than half a step from it gives
way, so 49 stands below 60 rather than beside 50. Beside horizontal bars, a step label that would
touch it gives way too. In a very narrow chart with very long numbers, the end you set or the
outermost step can still have no label.

#### Axis titles

`valueAxis.title` and `categoryAxis.title` name what an axis counts and its unit, such as
Downtime (min). Each title prints in one line in the chart's label colour, shortened with an
ellipsis where it is wider than the plot. The title of the axis that runs up the chart is not
turned: it stands above the axis and starts at it, higher where the label of a value (`labels`)
would reach it. The title of the axis across stands centred below its labels. Beside horizontal
bars the categories run up the chart, so their title stands above them. Each title takes its room
from the plot; the chart keeps its size. Where two points of a line are only just a
line of text apart, the smaller plot can leave their labels no room, and the chart then prints none.

```json
{
  "type": "chart",
  "chart": "line",
  "data": "availability",
  "category": "month",
  "series": [{ "column": "availability", "label": "Availability" }],
  "number": { "style": "percent", "digits": 2 },
  "target": { "value": 99.9, "label": "Target" },
  "valueAxis": { "title": "Availability", "min": 99, "max": 100 },
  "categoryAxis": { "title": "Month" }
}
```

#### Target

`target` draws one value that the others are measured against, such as an agreed availability or a
budget. Its fields have the names of a [key figure's](../reference/blocks.md#key-figure) target: `value`,
which a [named value](values.md) can give, and `label`, the word before it. The chart above
sets one.

It prints as a thin dashed line in the text colour. It is no series: it has no points and no entry in
the legend, and no series has its width and dash, so it stands apart in black and white print too. The
value axis always reaches it, also where all values lie on one side of it.

The label and the value, such as Target 99.90%, stand at the line's end, right of the plot or above
horizontal bars. No line, bar or value reaches that place. A long label is shortened to a quarter of
the chart's width; the value always prints whole. Where the line crosses a value
(`labels`), the value keeps a clear edge around it.

A target that changes over time is a series of its own.

### Pie

One slice per row, named in the legend below and labelled outside with its name, its value and,
with [`share`](#fields), its share. Each slice has its own colour and legend entry, also where two
rows have the same name. In a narrow column a slice carries only its share, or its value
without `share`, and a slice too small for it has its figure in the legend. A slice of 0 has no
area, so it gets no label, and the render
[warns](../reference/problems.md#pie-slice-unlabelled) that its category is missing from the pie.

A negative slice, which has no size, fails with `chart-value`. A pie that prints but may mislead
warns. Slices that are all 0 share no whole, so they draw no pie (`pie-all-zero`). Slices in the
`percent` number format that do not add up to 100, give or take one point, show percentages their
slices do not have (`pie-percent-sum`). For shares of other values, use `share`. More than 12
slices crowd their labels away from the slices (`pie-many-slices`): a bar chart shows them better.

### Gauge

The value of a data set of one row, on a scale from `min` to `max`, 0 to 100 by default. `min` is
less than `max`. The arc spans two thirds of a circle, and the value prints between its ends. The
labels of `min` and `max` print inside the arc's ends, a gap away from the arc.

### Heatmap

One row of the data set per cell, with its column, its row and its value. Columns and rows come in
the order they first appear. A cell nobody gives prints in the page colour with an outline and a
dash, so a reader can tell it apart from the lowest value and from the page.

The scale has about six steps with round bounds, and each cell takes the shade of its step. A
value on a bound belongs to the step that starts there; the highest value belongs to the last
step. The legend names each step with its bounds in the chart's number format, one per line where
they do not fit side by side; `labels` prints the exact values.

The colour says the sign: steps above 0 take shades of `color.accent`, steps below 0 shades of
`color.chart.negative`. Values all on one side run from `color.surface.subtle` at the step nearest
0 to the full colour at the step farthest from it. Values on both sides take
`color.surface.subtle` at 0 and reach the full colour at the same distance from 0 on each side,
so -4 and 4 look equally strong. In black and white print the two sides look alike: set `labels` where the sign matters.

## Labels are text

Titles, categories, series names and slice labels are printed as written. Markup, a link, or a
`{name}` in a label shows as those characters and is never read as HTML or as an ECharts template.
Control characters (Unicode's C0 and C1) are dropped, a tab too; a line break starts a new line.
Formatting characters stay, such as a zero-width space or a right-to-left override, which changes
the order its label prints in.

Every category, every row and column of a heatmap, and every series in the legend prints:

| Where | A label's room | Lines |
| --- | --- | --- |
| Below the plot | the category's share of the plot's width | two |
| Beside horizontal bars and heatmap rows | a quarter of the chart's width | two, one where a bar or row is too low |
| In the legend | a third of the chart's width, a whole line in a pie's | one |
| A dense axis: less room than the first three characters of its widest label and an ellipsis, or a row lower than a line | every k-th label from the first, at the smallest fixed interval that keeps them a line apart, as for a line over 365 days | one, in full where its k categories hold it, else at least a quarter of the chart's width |

A label wraps at spaces, and its last line ends with an ellipsis when more would follow. A word
wider than its room is shortened with an ellipsis; a label of one such word alone breaks inside it.
Two labels side by side keep half a line apart. The room is measured with the widths of the body
font, Inter, as the PDF prints it; see [fonts](#fonts). At the text width of an A4 page, six
categories have room for about 15 characters on each line, fewer beside wide value labels. Two
names or dates that print alike, shortened or formatted, warn with `chart-labels-ambiguous` at
their field, such as `category`; a dense axis warns with `chart-labels-skipped`
([problems](../reference/problems.md)).

## Numbers and dates

A chart shows numbers and dates in the request's [locale](locale.md), with the same
[formats](locale.md#formats) as tables and KPIs. Every number, on an axis, on a bar, in a gauge or
on the scale of a heatmap, takes one number format, such as a percentage or a currency. Categories
that are dates take one date format: the block's `number` and `date`. Neither ECharts' own formats
nor the machine's locale or time zone ever show.

Every label of a value axis shows the same fraction digits: those its steps need, such as 99.70 %
to 100.00 % in steps of 0.05. It never shows fewer than the format always shows, such as a
currency's two. Values between one and two thousandths get labels 0.0005 apart. An end set off the
steps gets the digits it needs: with a `min` of 1.5, the labels read 1.5, 2.0, 4.0 and so on. A
large currency amount prints in full on the axis: `compact` shortens it.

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
| Font, label and title size, the gauge's value | `font.family.body`, `font.size.chart`, `font.size.h3`, `font.size.kpi` |
| The target's line, half as wide as a series, and its label | `color.text.default` |
| Line widths, gaps | `border.width.default`, `border.width.strong`, `space.3`, `space.4` |

Some chart colours are light. A bar, a slice, a point or a line whose colour has less than 3:1
contrast against the page gets an outline in `color.line.strong`, as WCAG 2.2 asks for graphics. A
line's outline is a wider line beneath it, with its dash. A value printed on a fill takes
`color.text.default` or `color.text.on-accent`, whichever stands out more.

A colour token with an `alpha` below 1 fails with `chart-design` at the token, such as
`/tokens/tokens/color/chart/1`: the contrast above cannot be judged on a fill the page shows
through. So does a list of font names over 200 characters, and a length beyond 1000 `px`: 750 `pt`,
about 264.6 `mm` or 62.5 `rem`. Below that, a chart reads a length in every unit and with every
digit the [design tokens](design-tokens.md) take.

### Telling series apart

The default colours have different hues and lightness, so that neighbouring series stay apart for
readers with a colour vision deficiency (protanopia, deuteranopia, tritanopia) too. A test measures
each pair. In black-and-white print only the lightness is left, and eight colours cannot all differ
clearly in it, so a line chart does not rely on colour alone:

- Each line marks its points with a shape, in turn a circle, a square, a triangle and a diamond.
  The legend shows each series with its colour and shape. Over 60 points a line shows no points,
  and lines of one colour differ in their dash.
- After the last colour, the colours start again. A line of the second round is dashed, of the
  third dotted, and its shapes are shifted by one. So no two of the 24 series a chart may hold by
  default share colour and shape, in a design with six chart colours or more. A chart of more
  series, which `limits.chart.series` may allow, can repeat them.
- Bars have no pattern: from the ninth series on, a bar takes the colour of the series eight
  before it, unless the design adds `color.chart.9` and up.

## Fonts

The PDF prints charts in the body font. To lay out labels, legends and titles, Pagestone measures
text with the advance widths of the regular and bold faces of Inter, in its Latin and Latin
Extended subsets. They come from the font files of Inter, and a test fails when they differ from
them. A character outside those subsets, such as a Greek or a Chinese one, counts as one em wide.
A Greek or Cyrillic letter prints in DejaVu Sans, on average 0.6 to 0.8 em wide. So such a label
mostly gets more room than it takes, but a few letters, such as some bold Cyrillic ones, are wider
than one em ([#389](https://github.com/eizedev/pagestone/issues/389)). A design with another body font
is measured as Inter, so its labels can be a little shorter or longer than the room ECharts leaves.

A chart goes into the page inline, not as an image, so its text takes the fonts of the page. The
default design names DejaVu Sans after Inter, so a symbol in a label, such as `→` or `≥`, prints in
the symbol font where the page embeds it. A design with its own body font names `DejaVu Sans`
after it to keep that ([fonts](templates.md#fonts)). A diagram or an SVG
drawing is an image and carries only the body font ([SVG](svg.md#fonts)).

## Limits

A chart over a limit fails the render with a clear error, and nothing of it is drawn. ECharts lays
out a chart in one step that no timeout can stop, so the limits are checked before it starts. The
limits of each chart are the operator's
[settings](../reference/configuration.md#the-limits-of-a-render). The last two rows of the table, the
range a value may have, are fixed: no setting changes them.

| Limit | Setting | Default | Code | Why |
| --- | --- | --- | --- | --- |
| Label | `limits.chart.labelLength` | 200 characters | `chart-label-too-long` | a title, label, category or series name; longer text would be shortened anyway |
| Series | `limits.chart.series` | 24 per chart | `chart-too-many-series` | a legend with more is not readable on a page |
| Categories | `limits.chart.categories` | 1,000 per axis, or slices per pie | `chart-too-many-categories` | a label each needs room, and most would be hidden |
| Values | `limits.chart.values` | 10,000 per chart | `chart-too-many-values` | series times categories, or heatmap cells: each becomes at least one shape |
| SVG | `limits.chart.outputBytes` | 4 MiB per chart | `chart-output-too-large` | the page carries every chart, and printing takes time in proportion to it |
| Value | fixed | -10<sup>15</sup> to 10<sup>15</sup> | `chart-value` | past any amount a report shows; the sums and ranges of the layout stay finite and exact. It holds for a value axis's `min` and `max` too |
| Largest value at least | fixed | 10<sup>-15</sup> either sign, unless all values are 0 | `chart-value` | the mirror of the largest value; an axis of values all below about 10<sup>-19</sup> could not show its labels. A smaller value beside larger ones, such as the remainder of a sum, draws |

A report draws at most 20 charts, counted before the first, and its charts draw at most 10,000
values together, each chart's counted before it is drawn. Both are part of its
[print budget](limits.md#the-print-budget): `limits.budget.charts` and
`limits.budget.chartValues`. What one chart's values cost the server, measured:
[charts](../reference/operations.md#charts).

An error names the block's field and, for a value from the data, its row, counted from 1:
`Row 3: The value must be a number from ...` at `/series/1/column`, never a label or a value from
the data. It names the column only with the operator's setting `render.namesInProblems`
([names in problems](../reference/problems.md#names-in-problems)). A value that is no number or a
missing column is a [block error](../reference/blocks.md#errors). Every code: [problems](../reference/problems.md#blocks-charts-text-and-diagrams).
